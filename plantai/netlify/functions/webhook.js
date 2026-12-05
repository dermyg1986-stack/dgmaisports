// PAI — PayPal Webhook
// env vars: PAYPAL_CLIENT_ID, PAYPAL_SECRET, PAYPAL_WEBHOOK_ID
// Events handled:
//   BILLING.SUBSCRIPTION.ACTIVATED  → trial started / subscription live
//   BILLING.SUBSCRIPTION.CANCELLED  → user cancelled
//   BILLING.SUBSCRIPTION.SUSPENDED  → payment failed, access suspended
//   PAYMENT.SALE.COMPLETED          → payment received
//   PAYMENT.SALE.DENIED             → payment denied

async function verifyWebhook(headers, body, clientId, secret, webhookId) {
  const tokenRes = await fetch('https://api-m.paypal.com/v1/oauth2/token', {
    method: 'POST',
    headers: {
      'Authorization': 'Basic ' + Buffer.from(`${clientId}:${secret}`).toString('base64'),
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials',
  });
  const { access_token } = await tokenRes.json();

  const verifyRes = await fetch('https://api-m.paypal.com/v1/notifications/verify-webhook-signature', {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${access_token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      auth_algo:         headers['paypal-auth-algo'],
      cert_url:          headers['paypal-cert-url'],
      transmission_id:   headers['paypal-transmission-id'],
      transmission_sig:  headers['paypal-transmission-sig'],
      transmission_time: headers['paypal-transmission-time'],
      webhook_id:        webhookId,
      webhook_event:     JSON.parse(body),
    }),
  });
  const { verification_status } = await verifyRes.json();
  return verification_status === 'SUCCESS';
}


const SB_URL = process.env.SUPABASE_URL;
const SB_SVC = process.env.SUPABASE_SERVICE_KEY;
async function sbGet(path){
  const r = await fetch(`${SB_URL}/rest/v1/${path}`, { headers:{ 'apikey':SB_SVC, 'Authorization':`Bearer ${SB_SVC}` }});
  try { return await r.json(); } catch { return null; }
}
async function sbPatch(path, body){
  const r = await fetch(`${SB_URL}/rest/v1/${path}`, { method:'PATCH', headers:{ 'apikey':SB_SVC, 'Authorization':`Bearer ${SB_SVC}`, 'Content-Type':'application/json', 'Prefer':'return=minimal' }, body: JSON.stringify(body) });
  return r.ok;
}

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return { statusCode: 405, body: 'Method Not Allowed' };

  const clientId = process.env.PAYPAL_CLIENT_ID;
  const secret   = process.env.PAYPAL_SECRET;
  const webhookId = process.env.PAYPAL_WEBHOOK_ID;

  if (!clientId || !secret || !webhookId) {
    console.error('PAI webhook: missing env vars');
    return { statusCode: 500, body: 'Server config error' };
  }

  try {
    const valid = await verifyWebhook(event.headers, event.body, clientId, secret, webhookId);
    if (!valid) {
      console.error('PAI webhook: signature verification failed');
      return { statusCode: 400, body: 'Invalid webhook signature' };
    }
  } catch (err) {
    console.error('PAI webhook verify error:', err.message);
    return { statusCode: 400, body: 'Webhook verification error' };
  }

  const evt  = JSON.parse(event.body);
  const data = evt.resource;

  switch (evt.event_type) {

    case 'BILLING.SUBSCRIPTION.ACTIVATED': {
      const custom   = JSON.parse(data.custom_id || '{}');
      const email    = data.subscriber?.email_address || custom.email;
      const plan     = custom.plan || 'unknown';
      const company  = custom.company || '';
      const subId    = data.id;
      // PayPal gives us the subscriber's name (and sometimes phone) — capture them back into PAI.
      const sn       = data.subscriber?.name || {};
      const contactName = [sn.given_name, sn.surname].filter(Boolean).join(' ').trim();
      const phone    = data.subscriber?.phone?.phone_number?.national_number
                     || data.subscriber?.shipping_address?.phone || '';
      console.log(`PAI: Subscription activated — ${email} on ${plan} (${company}) sub: ${subId} contact: ${contactName}`);
      try {
        // Find the company by subscription ID first, else by email
        let comps = await sbGet(`companies?paypal_subscription_id=eq.${encodeURIComponent(subId)}&select=id`);
        if (!(Array.isArray(comps) && comps[0]) && email) {
          comps = await sbGet(`companies?email=eq.${encodeURIComponent(email)}&select=id`);
        }
        if (Array.isArray(comps) && comps[0]) {
          const patch = { plan_status: 'active', paypal_subscription_id: subId };
          if (contactName) patch.contact_name = contactName;
          if (phone)       patch.phone = phone;
          await sbPatch(`companies?id=eq.${comps[0].id}`, patch);
        }
      } catch(e){ console.error('PAI webhook activate-capture failed', e.message); }
      break;
    }

    case 'BILLING.SUBSCRIPTION.CANCELLED': {
      const subId = data.id;
      console.log(`PAI: Subscription cancelled — ${subId}`);
      if (subId) await sbPatch(`companies?paypal_subscription_id=eq.${encodeURIComponent(subId)}`, { plan_status: 'cancelled' });
      break;
    }

    case 'BILLING.SUBSCRIPTION.SUSPENDED': {
      const subId = data.id;
      console.log(`PAI: Subscription suspended (payment failed) — ${subId}`);
      if (subId) await sbPatch(`companies?paypal_subscription_id=eq.${encodeURIComponent(subId)}`, { plan_status: 'suspended' });
      break;
    }

    case 'PAYMENT.SALE.COMPLETED': {
      const amount = data.amount?.total;
      const currency = data.amount?.currency;
      // PayPal breaks out the tax when the plan has a taxes block
      const taxAmt = data.amount?.details?.tax || null;
      console.log(`PAI: Payment received — ${currency} ${amount} (tax ${taxAmt||'n/a'})`);
      try {
        const subId = data.billing_agreement_id;
        if (subId) {
          const comps = await sbGet(`companies?paypal_subscription_id=eq.${encodeURIComponent(subId)}&select=id`);
          if (Array.isArray(comps) && comps[0]) {
            await sbPatch(`companies?id=eq.${comps[0].id}`, {
              plan_status: 'active',
              last_payment_at: new Date().toISOString(),
              last_payment_amount: amount || null,
              last_payment_tax: taxAmt,
              invoice_due: true,
              next_billing_date: new Date(Date.now()+30*864e5).toISOString(),
            });
          }
        }
      } catch(e){ console.error('PAI webhook invoice flag failed', e.message); }
      break;
    }

    case 'PAYMENT.SALE.DENIED': {
      console.log(`PAI: Payment denied — ${data.id}`);
      const subId = data.billing_agreement_id;
      if (subId) await sbPatch(`companies?paypal_subscription_id=eq.${encodeURIComponent(subId)}`, { plan_status: 'past_due' });
      break;
    }

    default:
      console.log(`PAI webhook: unhandled event ${evt.event_type}`);
  }

  return { statusCode: 200, body: JSON.stringify({ received: true }) };
};
