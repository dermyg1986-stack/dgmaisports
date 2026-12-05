// PAI — Supabase Auth & Data Functions
// Handles: register, login, save data, load data
// env vars: SUPABASE_URL, SUPABASE_SERVICE_KEY

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_KEY;

const ALLOWED = ['https://www.plantai.uk','https://plantai.uk'];
const cors = (origin) => ({
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': ALLOWED.includes(origin) ? origin : ALLOWED[0],
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
});

async function sb(path, method='GET', body=null, token=null) {
  const headers = {
    'apikey': SUPABASE_KEY,
    'Authorization': `Bearer ${token || SUPABASE_KEY}`,
    'Content-Type': 'application/json',
    'Prefer': method==='POST' ? 'return=representation' : '',
  };
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    method, headers,
    body: body ? JSON.stringify(body) : null,
  });
  return res.json();
}

async function sbAuth(path, body) {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/${path}`, {
    method: 'POST',
    headers: {
      'apikey': SUPABASE_KEY,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  return res.json();
}

exports.handler = async (event) => {
  const origin = event.headers?.origin || event.headers?.Origin || '';
  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers: cors(origin), body: '' };

  let action, payload;
  try { ({ action, payload } = JSON.parse(event.body)); }
  catch { return { statusCode: 400, headers: cors(origin), body: JSON.stringify({ error: 'Invalid request' }) }; }

  try {
    // ── REGISTER ──────────────────────────────────────────────
    if (action === 'register') {
      const { email, password, name, company, plan } = payload;
      const emailLc = (email || '').toLowerCase();

      // Create the auth user ALREADY CONFIRMED via the admin API, so they can log in immediately.
      // (Plain /signup leaves the user unconfirmed, which makes password login fail.)
      const adminRes = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
        method: 'POST',
        headers: { 'apikey': SUPABASE_KEY, 'Authorization': `Bearer ${SUPABASE_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: emailLc, password, email_confirm: true }),
      });
      const adminData = await adminRes.json();
      if (!adminRes.ok) {
        const msg = (adminData && (adminData.msg || adminData.message || adminData.error_description || adminData.error)) || 'Could not create account';
        if (/already|registered|exists/i.test(msg)) return { statusCode: 400, headers: cors(origin), body: JSON.stringify({ error: 'An account with that email already exists. Please sign in.' }) };
        return { statusCode: 400, headers: cors(origin), body: JSON.stringify({ error: msg }) };
      }
      const authUserId = adminData.id;

      // Insert company row
      const compRes = await sb('companies', 'POST', {
        auth_user_id: authUserId,
        name: company,
        email: emailLc,
        plan: plan || 'professional',
        plan_status: 'trial',
        trial_ends_at: new Date(Date.now() + 7*24*60*60*1000).toISOString(),
      });

      // Immediately sign them in to return a working token + auto-login
      const loginRes = await sbAuth('token?grant_type=password', { email: emailLc, password });

      return { statusCode: 200, headers: cors(origin), body: JSON.stringify({
        success: true,
        token: loginRes.access_token || null,
        userId: authUserId,
        user: adminData,
        company: Array.isArray(compRes) ? compRes[0] : compRes,
      })};
    }

    // ── LOGIN ─────────────────────────────────────────────────
    if (action === 'login') {
      const { email, password } = payload;
      const emailLc = (email || '').toLowerCase();
      let authRes = await sbAuth('token?grant_type=password', { email: emailLc, password });

      // If login failed, it may be an UNCONFIRMED account (old signup bug). Try to confirm it, then retry once.
      if (authRes.error) {
        try {
          const list = await fetch(`${SUPABASE_URL}/auth/v1/admin/users?email=${encodeURIComponent(emailLc)}`, {
            headers: { 'apikey': SUPABASE_KEY, 'Authorization': `Bearer ${SUPABASE_KEY}` },
          });
          const ld = await list.json();
          const u = (ld && (ld.users ? ld.users[0] : (Array.isArray(ld) ? ld[0] : null)));
          if (u && u.id && !u.email_confirmed_at) {
            await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${u.id}`, {
              method: 'PUT',
              headers: { 'apikey': SUPABASE_KEY, 'Authorization': `Bearer ${SUPABASE_KEY}`, 'Content-Type': 'application/json' },
              body: JSON.stringify({ email_confirm: true }),
            });
            authRes = await sbAuth('token?grant_type=password', { email: emailLc, password });
          }
        } catch (e) {}
      }
      if (authRes.error) return { statusCode: 401, headers: cors(origin), body: JSON.stringify({ error: 'Incorrect email or password' }) };

      // Get company row
      const companies = await sb(`companies?auth_user_id=eq.${authRes.user.id}&select=*`, 'GET', null, authRes.access_token);
      const company = Array.isArray(companies) ? companies[0] : null;

      return { statusCode: 200, headers: cors(origin), body: JSON.stringify({
        success: true,
        token: authRes.access_token,
        user: authRes.user,
        company,
      })};
    }

    // ── SAVE DATA ─────────────────────────────────────────────
    if (action === 'save') {
      const { companyId, table, rows, token } = payload;
      if (!companyId || !table || !rows) return { statusCode: 400, headers: cors(origin), body: JSON.stringify({ error: 'Missing fields' }) };

      // Delete existing rows for this company then reinsert
      await fetch(`${SUPABASE_URL}/rest/v1/${table}?company_id=eq.${companyId}`, {
        method: 'DELETE',
        headers: { 'apikey': SUPABASE_KEY, 'Authorization': `Bearer ${SUPABASE_KEY}` },
      });

      if (rows.length > 0) {
        const insertRows = rows.map(r => ({ ...r, company_id: companyId }));
        await sb(table, 'POST', insertRows);
      }

      return { statusCode: 200, headers: cors(origin), body: JSON.stringify({ success: true }) };
    }

    // ── LOAD DATA ─────────────────────────────────────────────
    if (action === 'load') {
      const { companyId, tables } = payload;
      const result = {};
      for (const table of tables) {
        result[table] = await sb(`${table}?company_id=eq.${companyId}&select=*`);
      }
      return { statusCode: 200, headers: cors(origin), body: JSON.stringify({ success: true, data: result }) };
    }

    return { statusCode: 400, headers: cors(origin), body: JSON.stringify({ error: 'Unknown action' }) };

  } catch (err) {
    console.error('PAI supabase-auth error:', err.message);
    return { statusCode: 500, headers: cors(origin), body: JSON.stringify({ error: err.message }) };
  }
};
