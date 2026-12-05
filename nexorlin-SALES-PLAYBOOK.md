# Nexorlin — Sales Playbook

This file is internal. It sits outside the site folder, so it is never published.

## 1. Fix these before you spend anything on traffic

| # | Fix | Why it costs you sales |
|---|-----|-------------------------|
| 1 | **Terms and privacy pages.** These were built but left out of the deploy because you chose not to publish your name or company details. The drafts are in git history and can be put back at any time. | The UK E-Commerce Regulations 2002 require your legal name, a geographic address and an email address on the site. UK GDPR requires a privacy notice wherever you collect enquiries. Buyers also check these things before they pay £300 to £1,500 upfront. |
| 2 | **Show an email address and, ideally, a phone or WhatsApp number.** The site currently says "No public email address is displayed". | You ask for full payment upfront, yet the site gives no direct way to reach you. That is the biggest drop-off point for this kind of service. |
| 3 | **Reviews and claims.** The 4 sample reviews, "5★ Rated" and "97%" have been removed. "Every site scores 100/100" and "18 sectors" are still on the site, so keep them only if you can prove them. | Since April 2025 the DMCC Act 2024 bans fake or unverifiable reviews outright, and the CMA can fine up to 10% of turnover. Replace them with reviews from real clients, even just one or two, and link them to your Google Business Profile. No review star markup has been added to the schema, deliberately. |
| 4 | **Set up Google Business Profile** as a service-area business (Northern Ireland, with UK and Ireland as service areas). Use the categories "Website designer" and "Internet marketing service". | This drives local and AI search more than anything on the website itself. It is also where real reviews should go. |
| 5 | **Add analytics.** The forms already push `generate_lead` and `lead_thank_you` events to `dataLayer`. Add GA4 through Google Tag Manager (you will then need a consent banner), or use Plausible or Netlify Analytics (no cookies, so no banner). | Without it you can't tell which page or advert produces sales. |

## 2. What changed on the site to lift conversion

- Every landing page now has its **own quote form**, so visitors no longer get sent back to the homepage.
- Clicking **"Choose this package"** or **"Ask about this package"** fills in the package on the form automatically.
- After submitting, visitors land on a **thank-you page** (`/thanks/`) that lists what to prepare. That cuts the back-and-forth before payment.
- **Lead source tracking**: every enquiry email now includes `landing_page`, `referrer` and `utm`, so you can see which page or advert produced each lead.
- A **sticky "Get a fixed-price quote" button** shows on mobile once the visitor scrolls past the hero, and hides when the form is on screen.
- The **cookie banner was removed**. The site sets no cookies, so the banner only got in the way and claimed something untrue.
- The **Launch Package (£249)** was added to the form and to the structured data.

## 3. Respond fast: reply template

Reply within an hour during working hours. Leads go cold within a day.

> Hi {name}, thanks for getting in touch about a website for {business}.
>
> From what you've said, the **{package} (£{price} + VAT)** fits best. It includes {2–3 bullets}. If you also want to show up on Google and in AI search, the SEO & GEO setup is £200 (or £249 total with the Micro site).
>
> To start, I just need: your logo, a list of your services, the areas you cover, and 5–15 photos of your work. Once that and payment are in, you'll have a full preview within 3–5 working days, and nothing goes live until you approve it.
>
> Payment link: {Worldpay link} — or bank transfer: {details}.
>
> Any questions, just reply here. {Your name}, Nexorlin Digital

If there's no reply, follow up on day 2 (one line: "any questions I can answer?") and again on day 7 (offer a quick call). Then stop.

## 4. Outbound: find tradespeople with no website or a poor one

Who to target: plumbers, electricians, roofers, builders, cleaners and salons in Northern Ireland first, then the rest of the UK and Ireland.

**Where to find them:** Google Maps results that show no "Website" button, Facebook-only businesses, Checkatrade or MyBuilder profiles with no site, and new Companies House registrations (SIC 43xxx construction).

**Daily routine (about 45 minutes):** find 20 businesses and send 20 personalised messages. On Facebook or Instagram, a DM to the business page works better than email for trades.

**DM or email template:**

> Hi {first name} — I came across {business} on Google Maps. Your reviews are great, but there's no website, so when people search "{trade} in {town}" they land on competitors who have one.
>
> I build simple, professional sites for trades at a fixed price: £299 for a one-page site with your services, areas and a Google Maps location, ready in 3–5 days, and you see it before you pay anything more. Here's an example for a {trade}: {link to a demo}.
>
> Worth a look?

**Demo trick:** build two or three sample sites (for example "Example Plumbing NI"), host them on Netlify subdomains, and link the matching one in each message. Seeing their kind of site lifts reply rates more than any other change.

**Keep it legal:** cold emails to limited companies are allowed under PECR, but to sole traders they need consent. DMs, phone calls, or emails to a company's generic address are safer. Always give a way to opt out.

## 5. Inbound channels, ranked by cost

1. **Google Business Profile + real reviews.** Free, and it brings the highest-intent leads.
2. **The new trade pages.** Share each one in local trade Facebook groups when it's relevant, not as spam.
3. **Partnerships.** Accountants, sign writers, van-livery firms and trade suppliers (merchant counters) all meet new sole traders every week. Offer them £30 to £50 per referral that converts.
4. **Google Ads, small test.** Spend £5–10 a day on exact-match terms ("website for plumber", "web design northern ireland", "cheap website for small business"), send each to its matching page, and tag the links `?utm_source=google&utm_medium=cpc&utm_campaign=trades`. The form then records the source.
5. **Instagram.** Post before-and-after redesigns ("this plumber's Facebook page → this website in 4 days").

## 6. Upsells: raise the value of each order

- Pitch the **Launch Package (£249)** to every Micro buyer.
- Offer **£29/month maintenance** at handover. Ten clients is £290 a month of recurring revenue.
- Offer **SEO & GEO (£200)** to every Starter, Business or Business Plus buyer at checkout.
- About 6 months after launch, contact Sole Trader clients about upgrading to Business (£995) once they want a gallery or service pages.

## 7. After deploying

1. In Google Search Console, submit `https://www.nexorlin.com/sitemap.xml` and request indexing for the 6 new pages.
2. In Bing Webmaster Tools, import from Search Console. ChatGPT search uses Bing's index, so this matters for AI visibility.
3. Test the form once on the live site and confirm the submission appears in Netlify → Forms with the `landing_page` field filled in.
4. Check rich results at https://search.google.com/test/rich-results for `/` and `/websites-for-roofers/`.
