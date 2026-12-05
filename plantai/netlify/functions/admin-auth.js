// PAI Admin Auth — server-side admin verification
// Never trust client-side admin checks alone
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'paibusiness@outlook.com';
const ADMIN_PASS  = process.env.ADMIN_PASSWORD || '';
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY;
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || process.env.SUPABASE_SERVICE_KEY;
const AdminToken = require('./lib/admin-token');

const cors = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': process.env.SITE_URL || 'https://www.plantai.uk',
  'Access-Control-Allow-Headers': 'Content-Type',
};

const crypto = require('crypto');
// constant-time password compare
function safeEqual(a, b) {
  const h = (x) => crypto.createHash('sha256').update(String(x || '')).digest();
  return crypto.timingSafeEqual(h(a), h(b));
}
// Slow down guessing: a delay on every attempt, growing with recent attempts from the same IP
// (per warm function instance; add a Netlify rate-limit rule for a hard limit).
const attempts = new Map();
async function throttle(event) {
  const h = event.headers || {};
  const ip = h['x-nf-client-connection-ip'] || h['x-forwarded-for'] || 'unknown';
  const now = Date.now();
  const list = (attempts.get(ip) || []).filter(t => now - t < 15 * 60 * 1000);
  list.push(now); attempts.set(ip, list);
  const wait = Math.min(800 * Math.max(0, list.length - 3), 8000) + 300;
  await new Promise(r => setTimeout(r, wait));
}

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers: cors, body: '' };
  if (event.httpMethod !== 'POST') return { statusCode: 405, headers: cors, body: 'Method Not Allowed' };

  let action, payload;
  try { ({ action, payload } = JSON.parse(event.body)); }
  catch { return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Invalid request' }) }; }

  // ── VERIFY ADMIN ──────────────────────────────────────────
  if (action === 'verify') {
    const { email, password } = payload || {};
    await throttle(event);
    if (String(email || '').toLowerCase() !== String(ADMIN_EMAIL).toLowerCase()) {
      return { statusCode: 401, headers: cors, body: JSON.stringify({ error: 'Not authorised' }) };
    }
    // 1. Env-var password — the deterministic path, checked first
    if (ADMIN_PASS && safeEqual(password, ADMIN_PASS)) {
      return { statusCode: 200, headers: cors, body: JSON.stringify({ success: true, token: AdminToken.issue() }) };
    }

    // 2. Supabase Auth — works if an admin user exists there too
    if (SUPABASE_URL && SUPABASE_SERVICE_KEY) {
      try {
        const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
          method: 'POST',
          headers: { 'apikey': SUPABASE_ANON_KEY, 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password }),
        });
        const txt = await res.text();
        let data = {};
        try { data = JSON.parse(txt); } catch { console.error('PAI admin: non-JSON from auth', res.status, txt.slice(0,150)); }
        if (data.access_token && AdminToken.isAdminUser(data.user)) {
          return { statusCode: 200, headers: cors, body: JSON.stringify({ success: true, token: AdminToken.issue() }) };
        }
      } catch (err) {
        console.error('PAI admin: Supabase unreachable —', err.message);
      }
    }

    // 3. Neither worked — say why, so a missing env var is obvious
    if (!ADMIN_PASS) {
      console.error('PAI admin: ADMIN_PASSWORD env var is not set');
      return { statusCode: 500, headers: cors, body: JSON.stringify({ error: 'Admin login is not available.' }) };
    }
    return { statusCode: 401, headers: cors, body: JSON.stringify({ error: 'Invalid credentials' }) };
  }


  // ── Every action below needs a valid admin token (signed, 12h) ──
  if (true) { // every action below needs the admin token
    const tok = (payload || {}).token;
    if (!(await AdminToken.isAdmin(tok))) {
      return { statusCode: 401, headers: cors, body: JSON.stringify({ error: 'Admin session expired — please sign in again.', relogin: true }) };
    }
  }

  // ── WEBSITE VISITS (live analytics) ───────────────────────
  if (action === 'visits') {
    const days = Math.min(365, Math.max(1, parseInt((payload || {}).days, 10) || 7));
    try {
      const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/site_visit_stats`, {
        method: 'POST',
        headers: { 'apikey': SUPABASE_SERVICE_KEY, 'Authorization': `Bearer ${SUPABASE_SERVICE_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ days }),
      });
      const txt = await r.text();
      if (!r.ok) {
        const missing = /site_visit_stats|site_visits|PGRST202|42P01|42883/.test(txt);
        return { statusCode: 200, headers: cors, body: JSON.stringify({ success: false, setup: missing, error: missing ? 'Run PAI-site-visits.sql in Supabase to switch on visit tracking.' : 'Could not load visits.' }) };
      }
      return { statusCode: 200, headers: { ...cors, 'Cache-Control': 'no-store' }, body: JSON.stringify({ success: true, stats: JSON.parse(txt) }) };
    } catch (err) {
      return { statusCode: 500, headers: cors, body: JSON.stringify({ error: err.message }) };
    }
  }

  // ── GET ALL ACCOUNTS (server-side, reads Supabase) ────────
  if (action === 'accounts') {
    const { token } = payload;
    if (!token) return { statusCode: 401, headers: cors, body: JSON.stringify({ error: 'No token' }) };
    try {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/companies?select=*&order=created_at.desc`, {
        headers: { 'apikey': SUPABASE_SERVICE_KEY, 'Authorization': `Bearer ${SUPABASE_SERVICE_KEY}` },
      });
      const companies = await res.json();
      return { statusCode: 200, headers: cors, body: JSON.stringify({ success: true, companies }) };
    } catch (err) {
      return { statusCode: 500, headers: cors, body: JSON.stringify({ error: err.message }) };
    }
  }

  // ── CREATE / RESET A USER (admin only, auto-confirmed) ────
  if (action === 'create-user') {
    const { token, email, password, company, plan } = payload || {};
    if (!token) return { statusCode: 401, headers: cors, body: JSON.stringify({ error: 'No token' }) };
    if (!email || !password) return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Email and password required' }) };
    try {
      // Create the auth user with email already confirmed (admin endpoint)
      const r = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
        method: 'POST',
        headers: { 'apikey': SUPABASE_SERVICE_KEY, 'Authorization': `Bearer ${SUPABASE_SERVICE_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, email_confirm: true, user_metadata: { company } }),
      });
      const u = await r.json();
      if (u.error || u.msg || (u.code && u.code>=400)) {
        const m = (u.error_description || u.msg || u.error || '').toString();
        // if already exists, update the password + confirm instead
        if (/already|exists|registered/i.test(m)) {
          // find the user
          const lr = await fetch(`${SUPABASE_URL}/auth/v1/admin/users?filter=email.eq.${encodeURIComponent(email)}`, {
            headers: { 'apikey': SUPABASE_SERVICE_KEY, 'Authorization': `Bearer ${SUPABASE_SERVICE_KEY}` } });
          const list = await lr.json();
          const existing = (list.users||list||[]).find(x=>x.email===email);
          if (existing) {
            await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${existing.id}`, {
              method: 'PUT',
              headers: { 'apikey': SUPABASE_SERVICE_KEY, 'Authorization': `Bearer ${SUPABASE_SERVICE_KEY}`, 'Content-Type': 'application/json' },
              body: JSON.stringify({ password, email_confirm: true }),
            });
            return { statusCode: 200, headers: cors, body: JSON.stringify({ success: true, reset: true, message: 'Existing account updated — password reset and email confirmed.' }) };
          }
        }
        return { statusCode: 400, headers: cors, body: JSON.stringify({ error: m || 'Could not create user' }) };
      }
      const userId = u.id;
      // create the company row if missing
      const existing = await fetch(`${SUPABASE_URL}/rest/v1/companies?auth_user_id=eq.${userId}&select=id`, {
        headers: { 'apikey': SUPABASE_SERVICE_KEY, 'Authorization': `Bearer ${SUPABASE_SERVICE_KEY}` } });
      const ex = await existing.json();
      if (!Array.isArray(ex) || !ex.length) {
        await fetch(`${SUPABASE_URL}/rest/v1/companies`, {
          method: 'POST',
          headers: { 'apikey': SUPABASE_SERVICE_KEY, 'Authorization': `Bearer ${SUPABASE_SERVICE_KEY}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ auth_user_id: userId, name: company || email, email, plan: plan||'solo', plan_status:'trial', country:'GB', currency:'GBP', trial_ends_at: new Date(Date.now()+7*864e5).toISOString(), ai_credits_monthly: ({records:0,solo:75,starter:150,growth:300,professional:600,business:1500,enterprise:5000})[plan||'solo'] }),
        });
      }
      return { statusCode: 200, headers: cors, body: JSON.stringify({ success: true, created: true, message: 'Account created and confirmed. Sign in now.' }) };
    } catch (err) {
      return { statusCode: 500, headers: cors, body: JSON.stringify({ error: err.message }) };
    }
  }

  // ── OPEN ONE ACCOUNT (full data, admin only) ──────────────
  if (action === 'account-data') {
    const { token, companyId } = payload;
      if (!/^[0-9a-f-]{8,64}$/i.test(String(companyId || ''))) return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Invalid account' }) };
    if (!token) return { statusCode: 401, headers: cors, body: JSON.stringify({ error: 'No token' }) };
    try {
      const cRes = await fetch(`${SUPABASE_URL}/rest/v1/companies?id=eq.${companyId}&select=*`, {
        headers: { 'apikey': SUPABASE_SERVICE_KEY, 'Authorization': `Bearer ${SUPABASE_SERVICE_KEY}` },
      });
      const comps = await cRes.json();
      const company = Array.isArray(comps) ? comps[0] : null;
      if (!company) return { statusCode: 404, headers: cors, body: JSON.stringify({ error: 'Account not found' }) };

      const dRes = await fetch(`${SUPABASE_URL}/rest/v1/account_data?company_id=eq.${companyId}&select=payload,updated_at`, {
        headers: { 'apikey': SUPABASE_SERVICE_KEY, 'Authorization': `Bearer ${SUPABASE_SERVICE_KEY}` },
      });
      const blobs = await dRes.json();
      const blob = Array.isArray(blobs) ? blobs[0] : null;

      return { statusCode: 200, headers: cors, body: JSON.stringify({
        success: true, company, data: blob?.payload || null, updatedAt: blob?.updated_at || null
      })};
    } catch (err) {
      return { statusCode: 500, headers: cors, body: JSON.stringify({ error: err.message }) };
    }
  }

  // ── CHANGE A PLAN / ADD CREDITS (admin only) ──────────────
  if (action === 'update-account') {
    const { token, companyId, fields } = payload;
    if (!/^[0-9a-f-]{8,64}$/i.test(String(companyId || ''))) return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Invalid account' }) };
    if (!token) return { statusCode: 401, headers: cors, body: JSON.stringify({ error: 'No token' }) };
    const allowed = ['plan','plan_status','ai_credits_used','ai_credits_topup','ai_credits_monthly','trial_ends_at','name','contact_name','vat_number','vat_number_ie','phone','email','custom_price','custom_machine_limit','custom_note','country','currency','address_line1','address_line2','city','county','postcode'];
    const patch = {};
    Object.keys(fields || {}).forEach(k => { if (allowed.includes(k)) patch[k] = fields[k]; });
    if (!Object.keys(patch).length) return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Nothing to update' }) };
    try {
      const r = await fetch(`${SUPABASE_URL}/rest/v1/companies?id=eq.${companyId}`, {
        method: 'PATCH',
        headers: { 'apikey': SUPABASE_SERVICE_KEY, 'Authorization': `Bearer ${SUPABASE_SERVICE_KEY}`, 'Content-Type': 'application/json', 'Prefer': 'return=representation' },
        body: JSON.stringify(patch),
      });
      const d = await r.json();
      return { statusCode: 200, headers: cors, body: JSON.stringify({ success: true, company: Array.isArray(d) ? d[0] : d }) };
    } catch (err) {
      return { statusCode: 500, headers: cors, body: JSON.stringify({ error: err.message }) };
    }
  }

  // ── DELETE ACCOUNT ────────────────────────────────────────
  if (action === 'delete-account') {
    const { token, companyId, email } = payload || {};
    if (companyId && !/^[0-9a-f-]{8,64}$/i.test(String(companyId))) return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Invalid account' }) };
    if (!token) return { statusCode: 401, headers: cors, body: JSON.stringify({ error: 'No token' }) };
    if (!companyId && !email) return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'companyId or email required' }) };
    try {
      const svc = { 'apikey': SUPABASE_SERVICE_KEY, 'Authorization': `Bearer ${SUPABASE_SERVICE_KEY}`, 'Content-Type': 'application/json' };
      // delete the company row (and its account_data) by id or email
      const match = companyId ? `id=eq.${companyId}` : `email=eq.${encodeURIComponent((email||'').toLowerCase())}`;
      // remove linked account_data first (best-effort)
      try { await fetch(`${SUPABASE_URL}/rest/v1/account_data?${companyId ? `company_id=eq.${companyId}` : `email=eq.${encodeURIComponent((email||'').toLowerCase())}`}`, { method: 'DELETE', headers: svc }); } catch(e){}
      const r = await fetch(`${SUPABASE_URL}/rest/v1/companies?${match}`, { method: 'DELETE', headers: { ...svc, 'Prefer': 'return=representation' } });
      const d = await r.json();
      return { statusCode: 200, headers: cors, body: JSON.stringify({ success: true, deleted: Array.isArray(d) ? d.length : 1 }) };
    } catch (err) {
      return { statusCode: 500, headers: cors, body: JSON.stringify({ error: err.message }) };
    }
  }

  // ── ENV VAR STATUS (names only, never values) ─────────────
  if (action === 'env-status') {
    const { token } = payload || {};
    if (!token) return { statusCode: 401, headers: cors, body: JSON.stringify({ error: 'No token' }) };
    const keys = [
      'SITE_URL',
      'SUPABASE_URL','SUPABASE_ANON_KEY','SUPABASE_SERVICE_KEY',
      'ANTHROPIC_API_KEY','ADMIN_EMAIL','ADMIN_PASSWORD',
      'STRIPE_SECRET_KEY','STRIPE_WEBHOOK_SECRET',
      'STRIPE_PRICE_RECORDS','STRIPE_PRICE_SOLO','STRIPE_PRICE_STARTER','STRIPE_PRICE_GROWTH',
      'STRIPE_PRICE_PROFESSIONAL','STRIPE_PRICE_BUSINESS','STRIPE_PRICE_ENTERPRISE',
      'STRIPE_PRICE_RECORDS_EUR','STRIPE_PRICE_SOLO_EUR','STRIPE_PRICE_STARTER_EUR','STRIPE_PRICE_GROWTH_EUR',
      'STRIPE_PRICE_PROFESSIONAL_EUR','STRIPE_PRICE_BUSINESS_EUR','STRIPE_PRICE_ENTERPRISE_EUR'
    ];
    const status = {};
    keys.forEach(k => { status[k] = !!process.env[k]; });
    const stripePlans = keys.filter(k => k.startsWith('STRIPE_PRICE_'));
    return { statusCode: 200, headers: cors, body: JSON.stringify({
      success: true, status,
      plansSet: stripePlans.filter(k => status[k]).length,
      plansTotal: stripePlans.length
    })};
  }

  // ── ENFORCE AI CREDIT CAPS ────────────────────────────────
  if (action === 'check-credits') {
    const { companyId } = payload;
    if (!/^[0-9a-f-]{8,64}$/i.test(String(companyId || ''))) return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Invalid account' }) };
    const PLAN_CAPS = { records:0, solo:75, starter:150, growth:300, professional:600, business:1500, enterprise:5000 };
    try {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/companies?id=eq.${companyId}&select=plan,ai_credits_used,ai_credits_topup`, {
        headers: { 'apikey': SUPABASE_SERVICE_KEY, 'Authorization': `Bearer ${SUPABASE_SERVICE_KEY}` },
      });
      const data = await res.json();
      const company = Array.isArray(data) ? data[0] : data;
      if (!company) return { statusCode: 404, headers: cors, body: JSON.stringify({ error: 'Company not found' }) };
      const cap = PLAN_CAPS[company.plan] || 0;
      const used = company.ai_credits_used || 0;
      const topup = company.ai_credits_topup || 0;
      const allowed = (used < cap + topup);
      return { statusCode: 200, headers: cors, body: JSON.stringify({ allowed, used, cap, topup, remaining: Math.max(0, cap + topup - used) }) };
    } catch (err) {
      return { statusCode: 200, headers: cors, body: JSON.stringify({ allowed: true }) }; // fail open
    }
  }

  return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Unknown action' }) };
};
