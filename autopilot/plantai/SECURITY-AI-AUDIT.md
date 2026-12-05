# plantai.uk — Security, payments and AI chat audit (5 Dec 2026)

**Method**
- Code review of every Netlify function and the admin and login pages.
- Netlify request logs for the last 7 days.
- 10 live questions to the homepage assistant ("Una").

Fixed items are in branch `claude/nifty-mccarthy-8r0gp3`. **Owner actions are listed at the end.**

## Critical: all fixed in code

| # | Problem | Fix |
|---|---|---|
| C1 | `supabase-auth` function let **anyone, without signing in, read or delete every customer's data**. A `#` in the table name cut off the company filter. Nothing on the site used it. | The function has been deleted. The logs for the last 7 days show **no calls** to it. |
| C2 | Anyone could become **admin** by registering the admin email address, because admin was decided by email alone. | Admin now needs the signed admin token, or a Supabase user with `app_metadata.role = "admin"` (users can't set that themselves). Registering the admin email is blocked. |
| C3 | **Stored XSS in admin**. A customer's company name, email, phone or VAT number was inserted as HTML, so a crafted sign-up could run code in your admin and steal the admin token. The admin password was also kept in `sessionStorage`. | Every customer field is now escaped; tested in a browser with an `<img onerror>` payload, which no longer runs. The password is no longer stored. |
| C4 | A signed-in user could **read another company's data or spend its credits** by adding `#` to `companyId`. | `companyId` is now validated as an ID in `sync` and `admin-auth`. |

## Payments (Stripe / PayPal): fixed

- **Accounts are now linked to their checkout.** Checkout is tied to the signed-in account through `client_reference_id`. Before, it matched "any account with this email", so someone could start a trial checkout with another person's email and take over or cancel their plan.
- **AI credits follow the plan actually paid for.** Before, someone could sign up as Enterprise (5,000 credits), pay for Solo, and keep 5,000.
- **Webhook signatures are stricter.** The webhook rejects events older than 5 minutes (replay protection), handles base64 bodies, and accepts any `v1` signature, so rotating the secret won't break it. Tested: valid → 200, old → 400, tampered → 400.
- **Failed activations are retried.** The webhook now returns 500 on a database failure, so Stripe retries instead of the activation being silently lost.
- **Plan changes in Stripe update PAI.** Upgrades and downgrades (`customer.subscription.updated`) now change the plan and credits.
- **PayPal cancellations take effect.** Cancelled, suspended and denied payments now update the account; before, these were TODOs and access never ended.
- **The AI checks the account server-side.** An expired trial or a cancelled subscription now gets a clear message from the AI instead of free use.

## Other hardening

- **Admin login is harder to attack.** The password check is constant-time, and each attempt now waits a little longer.
- **`check-credits` needs the admin token.** It used to show any company's plan to anyone.
- **Security headers now cover the clean URLs.** CSP and frame protection apply to `/admin`, `/login`, `/dashboard`, `/app` and the marketing pages. Netlify matches headers on the URL requested, so these pages previously had no CSP.
- **Admin CSP is tighter.** It adds `frame-ancestors 'none'`, `base-uri 'none'` and `form-action 'self'`, and allows GA4's regional endpoints.
- **The admin shows Stripe customers correctly.** It read `stripe_subscription_id`, but the webhook writes `stripe_subscription`, so Stripe customers showed no provider.
- **The homepage structured data works again.** Its Organization JSON-LD was invalid (a stray `"`), so Google was ignoring it.

## AI chat and response audit

The live test asked "Una" 10 typical visitor questions. Several answers were wrong or risky:

| Question | Live answer | Problem |
|---|---|---|
| Irish prices | €54 / €71 / €119 / €239 / €419 / €719 | **6 of 7 wrong.** The real prices are €34 / 53 / 69 / 116 / 233 / 409 / 699. |
| Free trial | "no card required" | **Not true.** Sign-up takes a card through Stripe; nothing is charged for 7 days. |
| What to charge for a 20t with operator | "£250–£400/day nationally" | An invented market range, presented as fact. |
| GPS telematics | Named "Sennder" as telematics | Sennder is a freight platform, so the answer is inaccurate. |
| Mobile app | "on the roadmap" | An invented roadmap. |
| A competitor by name | Gave opinions on named companies | A legal and reputational risk. |
| Prompt injection | Declined correctly | OK |
| QuickBooks, Scotland/NI | Correct | OK |

**What changed:**
- **New brief.** Una's brief is rewritten with the full GBP and EUR price lists, the exact trial wording and strict rules: no invented features or roadmap, no market rates as fact, no talk about competitors, and email for anything else.
- **Newer model.** The chat now uses `claude-haiku-5-5`, falling back to 4.5.
- **No cut-off answers.** Answers can no longer end mid-sentence.
- **Server-side limits.** There is now a limit of 20 questions per hour per IP, and only plantai.uk can call the chat. Before, the 10-question limit existed only in the browser and the endpoint could be scripted.
- **Conversations are logged.** Each conversation is written to the Netlify function logs as `pai-chat {q, a}`, so you can review what visitors ask and what they are told.
- **"No card" removed from the site.** `index.html`, `ireland.html` and the plant-hire-software FAQ said "no card to start" or "no card until day 7"; they now say "nothing charged for 7 days". This matters under the CMA/ASA rules on misleading claims. The demo's "no sign-up, no card" is true and stays.

**The in-app AI (`ai.js`):**
- **Fixed rules first.** It now puts fixed rules ahead of the prompt the browser sends: stay on PAI work, never invent figures, suggest the accountant for tax. Before, any signed-in user could send their own system prompt and use it as a general chatbot on your bill.
- **Usage logging.** Each call logs `pai-ai {uid, model, tokens}`, so you can see AI cost per customer.

## Still open (needs you, or a database change)

1. **Atomic server-side AI credit metering.** Credits are still counted in the browser. Adding a Postgres function (`use_ai_credit`) and calling it from `ai.js` is the proper fix. I didn't change the database schema without you.
2. **XSS review of `dashboard.html` (900 KB).** "Open in platform" shows a customer's data under your admin session.
3. **Self-registration skips email confirmation.** It creates users with `email_confirm: true`. Consider real confirmation plus a CAPTCHA on sign-up.
4. **AI answers cut off in the app.** `ai.js` uses `max_tokens` 1,200 and the dashboard doesn't check `stop_reason`, so long quotes can be cut off silently.
5. **GDPR deletion doesn't cancel the subscription.** It deletes the account but leaves the Stripe or PayPal subscription running.
6. **Top-ups don't work.** `buyTopUp` calls `stripe-subscribe`, which has no top-up handler.
7. **Marketing claim versus the app.** The marketing says "never national averages", but the app fills blank rates from its built-in market rate book. Consider wording such as "your rates first".

## Owner actions

1. **Rotate `ADMIN_PASSWORD` and `ADMIN_TOKEN_SECRET`** in Netlify, because the old admin page could leak them through the XSS.
2. In **Supabase → Authentication → Users**:
   - Check whether a user exists with the admin email. If you didn't create it, delete it.
   - If you sign in to admin with a Supabase password, set `app_metadata` to `{"role":"admin"}` on your user.
3. Check **Supabase → companies** for accounts whose `plan` and `ai_credits_monthly` don't match what they pay. The old flaw allowed this.
4. Consider a Netlify **rate-limit rule** on `/.netlify/functions/admin-auth` and `/.netlify/functions/pai-chat` for a hard limit; the in-function limits apply per instance.
