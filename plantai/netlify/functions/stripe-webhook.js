// PAI — Stripe Webhook
// Receives Stripe events and activates / updates the customer's plan.
// Point your Stripe webhook at: https://www.plantai.uk/.netlify/functions/stripe-webhook
// Listen for: checkout.session.completed, customer.subscription.updated,
//             customer.subscription.deleted, invoice.payment_failed
//
// env vars:
//   STRIPE_WEBHOOK_SECRET   signing secret from the Stripe webhook (whsec_...)
//   SUPABASE_URL, SUPABASE_SERVICE_KEY   to update the company's plan/status
//
// Signature verification uses the raw body + the webhook secret (HMAC-SHA256).

const crypto = require('crypto');

const TOLERANCE_S = 300; // reject events signed more than 5 minutes ago (replay protection)
const PLAN_CREDITS = { records: 0, solo: 75, starter: 150, growth: 300, professional: 600, business: 1500, enterprise: 5000 };

function verify(event) {
  const h = event.headers || {};
  const sig = h['stripe-signature'] || h['Stripe-Signature'];
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!sig || !secret) return null;
  const raw = event.isBase64Encoded ? Buffer.from(event.body || '', 'base64').toString('utf8') : (event.body || '');
  let t = null; const v1 = [];
  for (const kv of sig.split(',')) {
    const i = kv.indexOf('='); if (i < 0) continue;
    const k = kv.slice(0, i).trim(), v = kv.slice(i + 1).trim();
    if (k === 't') t = v; else if (k === 'v1') v1.push(v);
  }
  if (!t || !/^\d+$/.test(t) || Math.abs(Date.now() / 1000 - Number(t)) > TOLERANCE_S) return null;
  const expected = Buffer.from(crypto.createHmac('sha256', secret).update(t + '.' + raw, 'utf8').digest('hex'));
  // any v1 signature may match (Stripe sends several while a secret is being rolled)
  const ok = v1.some(s => { const b = Buffer.from(s); return b.length === expected.length && crypto.timingSafeEqual(expected, b); });
  if (!ok) return null;
  try { return JSON.parse(raw); } catch { return null; }
}

async function supabase(method, path, body) {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_KEY;
  if (!url || !key) throw new Error('Supabase not configured');
  const res = await fetch(`${url}/rest/v1/${path}`, {
    method,
    headers: { 'apikey': key, 'Authorization': 'Bearer ' + key, 'Content-Type': 'application/json',
               'Prefer': method === 'GET' ? '' : 'return=representation' },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`Supabase ${method} ${path.split('?')[0]} -> ${res.status}`);
  const txt = await res.text();
  return txt ? JSON.parse(txt) : [];
}
const supabasePatch = (table, match, body) => supabase('PATCH', `${table}?${match}`, body);

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return { statusCode: 405, body: 'Method Not Allowed' };

  const evt = verify(event);
  if (!evt) return { statusCode: 400, body: 'Invalid signature' };

  try {
    const type = evt.type;
    const obj = evt.data && evt.data.object ? evt.data.object : {};

    if (type === 'checkout.session.completed') {
      // metadata.plan is written by stripe-subscribe on the server from a validated price, never by the browser
      const plan = obj.metadata && PLAN_CREDITS[obj.metadata.plan] !== undefined ? obj.metadata.plan : null;
      const update = {
        plan_status: 'active',
        stripe_customer: obj.customer || null,
        stripe_subscription: obj.subscription || null,
      };
      if (plan) { update.plan = plan; update.ai_credits_monthly = PLAN_CREDITS[plan]; }
      let match = null;
      if (obj.client_reference_id && /^[0-9a-f-]{8,}$/i.test(obj.client_reference_id)) {
        match = 'id=eq.' + encodeURIComponent(obj.client_reference_id);
      } else {
        // legacy sign-ups (no account id on the session): match by email, but never take over
        // an account that already has a different subscription
        const email = (obj.customer_email || (obj.customer_details && obj.customer_details.email) || '').toLowerCase();
        if (email) match = 'email=ilike.' + encodeURIComponent(email) + '&stripe_subscription=is.null';
      }
      if (match) {
        const rows = await supabasePatch('companies', match, update);
        if (!rows.length) console.error('PAI Stripe: checkout completed but no matching company', evt.id);
      }
    }

    if (type === 'customer.subscription.updated' || type === 'customer.subscription.deleted') {
      const sub = obj;
      const planStatus = type === 'customer.subscription.deleted' ? 'cancelled'
                       : (sub.status === 'active' || sub.status === 'trialing' ? 'active' : sub.status);
      if (sub.id) {
        const update = { plan_status: planStatus };
        const plan = sub.metadata && sub.metadata.plan;
        if (type === 'customer.subscription.updated' && PLAN_CREDITS[plan] !== undefined) {
          update.plan = plan; update.ai_credits_monthly = PLAN_CREDITS[plan];
        }
        await supabasePatch('companies', 'stripe_subscription=eq.' + encodeURIComponent(sub.id), update);
      }
    }

    if (type === 'invoice.payment_failed') {
      const sub = obj.subscription;
      if (sub) await supabasePatch('companies', 'stripe_subscription=eq.' + encodeURIComponent(sub), { plan_status: 'past_due' });
    }

    return { statusCode: 200, body: JSON.stringify({ received: true }) };
  } catch (e) {
    // 500 makes Stripe retry, so a failed activation is never silently lost
    console.error('PAI Stripe webhook error:', e.message);
    return { statusCode: 500, body: JSON.stringify({ received: false }) };
  }
};
