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

function verify(event) {
  const sig = event.headers['stripe-signature'] || event.headers['Stripe-Signature'];
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!sig || !secret) return null;
  const parts = Object.fromEntries(sig.split(',').map(kv => kv.split('=')));
  const payload = parts.t + '.' + event.body;
  const expected = crypto.createHmac('sha256', secret).update(payload, 'utf8').digest('hex');
  // timing-safe compare
  const a = Buffer.from(expected); const b = Buffer.from(parts.v1 || '');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try { return JSON.parse(event.body); } catch { return null; }
}

async function supabasePatch(table, match, body) {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_KEY;
  if (!url || !key) return;
  await fetch(`${url}/rest/v1/${table}?${match}`, {
    method: 'PATCH',
    headers: {
      'apikey': key,
      'Authorization': 'Bearer ' + key,
      'Content-Type': 'application/json',
      'Prefer': 'return=minimal',
    },
    body: JSON.stringify(body),
  });
}

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return { statusCode: 405, body: 'Method Not Allowed' };

  const evt = verify(event);
  if (!evt) return { statusCode: 400, body: 'Invalid signature' };

  try {
    const type = evt.type;
    const obj = evt.data && evt.data.object ? evt.data.object : {};

    if (type === 'checkout.session.completed') {
      const email = (obj.customer_email || (obj.customer_details && obj.customer_details.email) || '').toLowerCase();
      const plan = obj.metadata && obj.metadata.plan;
      if (email) {
        await supabasePatch('companies', 'email=eq.' + encodeURIComponent(email), {
          plan: plan || undefined,
          plan_status: 'active',
          stripe_customer: obj.customer || null,
          stripe_subscription: obj.subscription || null,
        });
      }
    }

    if (type === 'customer.subscription.updated' || type === 'customer.subscription.deleted') {
      const sub = obj;
      const planStatus = type === 'customer.subscription.deleted' ? 'cancelled'
                       : (sub.status === 'active' || sub.status === 'trialing' ? 'active' : sub.status);
      if (sub.id) {
        await supabasePatch('companies', 'stripe_subscription=eq.' + encodeURIComponent(sub.id), { plan_status: planStatus });
      }
    }

    if (type === 'invoice.payment_failed') {
      const sub = obj.subscription;
      if (sub) await supabasePatch('companies', 'stripe_subscription=eq.' + encodeURIComponent(sub), { plan_status: 'past_due' });
    }

    return { statusCode: 200, body: JSON.stringify({ received: true }) };
  } catch (e) {
    console.error('PAI Stripe webhook error:', e.message);
    return { statusCode: 200, body: JSON.stringify({ received: true, note: 'handled with error' }) };
  }
};
