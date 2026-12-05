// PAI — Stripe Create Checkout Subscription (UK / GBP)
// Called when a UK user chooses to pay by card (Stripe) at signup.
// Creates a Stripe Checkout Session in subscription mode with a 7-day free
// trial, then returns the hosted checkout URL to redirect the user.
//
// env vars required:
//   STRIPE_SECRET_KEY            your Stripe secret key (sk_live_... or sk_test_...)
//   STRIPE_PRICE_SOLO            Stripe Price IDs (recurring, GBP) per plan
//   STRIPE_PRICE_STARTER
//   STRIPE_PRICE_GROWTH
//   STRIPE_PRICE_PROFESSIONAL
//   STRIPE_PRICE_BUSINESS
//   STRIPE_PRICE_ENTERPRISE
//   STRIPE_PRICE_RECORDS
//   SITE_URL                     e.g. https://www.plantai.uk
//
// Each Stripe Price should be a recurring monthly GBP price. VAT is handled
// by Stripe Tax if enabled, or add it into the price.

const PLAN_ENV_KEYS = {
  records:      'STRIPE_PRICE_RECORDS',
  solo:         'STRIPE_PRICE_SOLO',
  starter:      'STRIPE_PRICE_STARTER',
  growth:       'STRIPE_PRICE_GROWTH',
  professional: 'STRIPE_PRICE_PROFESSIONAL',
  business:     'STRIPE_PRICE_BUSINESS',
  enterprise:   'STRIPE_PRICE_ENTERPRISE',
};

// Euro Stripe prices for Republic of Ireland customers (Stripe Tax applies 0% reverse charge for VAT-registered IE business).
const PLAN_ENV_KEYS_EUR = {
  records:      'STRIPE_PRICE_RECORDS_EUR',
  solo:         'STRIPE_PRICE_SOLO_EUR',
  starter:      'STRIPE_PRICE_STARTER_EUR',
  growth:       'STRIPE_PRICE_GROWTH_EUR',
  professional: 'STRIPE_PRICE_PROFESSIONAL_EUR',
  business:     'STRIPE_PRICE_BUSINESS_EUR',
  enterprise:   'STRIPE_PRICE_ENTERPRISE_EUR',
};

const corsHeaders = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': process.env.SITE_URL || 'https://www.plantai.uk',
  'Access-Control-Allow-Headers': 'Content-Type',
};

// Minimal Stripe API call via fetch (no SDK dependency) — form-encoded.
async function stripe(path, params) {
  const body = new URLSearchParams(params).toString();
  const res = await fetch('https://api.stripe.com/v1/' + path, {
    method: 'POST',
    headers: {
      'Authorization': 'Bearer ' + process.env.STRIPE_SECRET_KEY,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data && data.error ? data.error.message : 'Stripe error');
  return data;
}

// Ties the checkout to the signed-in PAI account, so the webhook activates exactly that account
// (never "whatever account has this email").
async function accountFor(token) {
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_KEY;
  if (!token || !url || !key) return null;
  try {
    const u = await fetch(`${url}/auth/v1/user`, { headers: { apikey: key, Authorization: `Bearer ${token}` } });
    if (!u.ok) return null;
    const user = await u.json();
    if (!user || !user.id) return null;
    const r = await fetch(`${url}/rest/v1/companies?auth_user_id=eq.${encodeURIComponent(user.id)}&select=id,email&limit=1`,
      { headers: { apikey: key, Authorization: `Bearer ${key}` } });
    const rows = r.ok ? await r.json() : [];
    return rows[0] ? { id: rows[0].id, email: rows[0].email || user.email } : null;
  } catch (e) { return null; }
}

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers: corsHeaders, body: '' };
  if (event.httpMethod !== 'POST') return { statusCode: 405, headers: corsHeaders, body: 'Method Not Allowed' };

  let plan, email, company, name, country, token;
  try { ({ plan, email, company, name, country, token } = JSON.parse(event.body)); }
  catch { return { statusCode: 400, headers: corsHeaders, body: JSON.stringify({ error: 'Invalid request' }) }; }

  const planKey = (plan || '').toLowerCase().trim();
  const siteUrl = process.env.SITE_URL || 'https://www.plantai.uk';

  if (!process.env.STRIPE_SECRET_KEY) {
    return { statusCode: 500, headers: corsHeaders, body: JSON.stringify({ error: 'Card payments are not configured yet. Please email paibusiness@outlook.com.' }) };
  }
  if (!email) return { statusCode: 400, headers: corsHeaders, body: JSON.stringify({ error: 'Email required' }) };

  // Ireland → euro price (Stripe Tax handles the 0% B2B reverse charge). Everyone else → GBP.
  const isIE = (country || '').toUpperCase() === 'IE';
  let priceId = isIE ? process.env[PLAN_ENV_KEYS_EUR[planKey]] : undefined;
  if (!priceId) priceId = process.env[PLAN_ENV_KEYS[planKey]];   // fall back to GBP if EUR not set up yet
  if (!priceId) {
    console.error('PAI Stripe: missing env var ' + (isIE ? PLAN_ENV_KEYS_EUR[planKey] + ' (and GBP fallback)' : PLAN_ENV_KEYS[planKey]));
    return { statusCode: 500, headers: corsHeaders, body: JSON.stringify({ error: 'That plan is not available right now. Please email paibusiness@outlook.com.' }) };
  }

  const acct = await accountFor(token);
  if (acct && acct.email) email = acct.email;

  try {
    const params = {
      'mode': 'subscription',
      'customer_email': email,
      'line_items[0][price]': priceId,
      'line_items[0][quantity]': '1',
      'subscription_data[trial_period_days]': '7',
      'allow_promotion_codes': 'true',
      // Stripe Tax: auto-calculate VAT (UK 20% added; ROI VAT-registered B2B = 0% reverse charge)
      'automatic_tax[enabled]': 'true',
      // Let business customers enter their VAT number (triggers the ROI reverse charge → 0%)
      'tax_id_collection[enabled]': 'true',
      // Billing address needed so Stripe Tax can work out the right country/VAT
      'billing_address_collection': 'required',
      'success_url': siteUrl + '/login.html?paid=stripe&welcome=1',
      'cancel_url': siteUrl + '/login.html?canceled=1',
      'metadata[plan]': planKey,
      'metadata[company]': company || '',
      'metadata[name]': name || '',
      'metadata[country]': (country || 'GB').toUpperCase(),
      'subscription_data[metadata][plan]': planKey,
      'subscription_data[metadata][email]': email,
    };
    if (acct) {
      params.client_reference_id = String(acct.id);
      params['subscription_data[metadata][company_id]'] = String(acct.id);
    }
    const session = await stripe('checkout/sessions', params);
    return { statusCode: 200, headers: corsHeaders, body: JSON.stringify({ url: session.url, id: session.id }) };
  } catch (e) {
    console.error('PAI Stripe error:', e.message);
    return { statusCode: 500, headers: corsHeaders, body: JSON.stringify({ error: 'Card checkout could not start — please try again or email paibusiness@outlook.com.' }) };
  }
};
