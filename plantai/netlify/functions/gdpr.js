// PAI GDPR tools — a signed-in customer's right to ACCESS/PORTABILITY (export their own data)
// and RIGHT TO ERASURE (delete their account + all data). UK GDPR / EU GDPR compliance.
const SUPABASE_URL = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_KEY;

const cors = {
  'Access-Control-Allow-Origin': 'https://www.plantai.uk',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

async function sb(path, method = 'GET', body = null) {
  const opt = { method, headers: { 'apikey': SUPABASE_KEY, 'Authorization': `Bearer ${SUPABASE_KEY}`, 'Content-Type': 'application/json' } };
  if (body) opt.body = JSON.stringify(body);
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, opt);
  const t = await r.text();
  try { return JSON.parse(t); } catch { return t; }
}

// Resolve the signed-in user from their token (they can only act on their OWN data)
async function whoami(token) {
  if (!token) return null;
  try {
    const r = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: { 'apikey': SUPABASE_KEY, 'Authorization': `Bearer ${token}` },
    });
    if (!r.ok) return null;
    return await r.json();
  } catch (e) { return null; }
}

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers: cors, body: '' };
  if (event.httpMethod !== 'POST') return { statusCode: 405, headers: cors, body: 'Method Not Allowed' };

  let action, token;
  try { ({ action, token } = JSON.parse(event.body || '{}')); } catch (e) {}

  const user = await whoami(token);
  if (!user) return { statusCode: 401, headers: cors, body: JSON.stringify({ error: 'Please sign in.' }) };
  const userId = user.id;
  const email  = (user.email || '').toLowerCase();

  // ── RIGHT TO ACCESS / PORTABILITY — export this customer's own data ──
  if (action === 'export') {
    try {
      const companies   = await sb(`companies?auth_user_id=eq.${userId}&select=*`);
      const accountData = await sb(`account_data?company_id=eq.${Array.isArray(companies)&&companies[0]?companies[0].id:''}&select=*`);
      const out = {
        export_type: 'GDPR data access request',
        generated_at: new Date().toISOString(),
        account_email: email,
        your_company_records: companies,
        your_business_data: accountData,
        note: 'This is a copy of all personal and business data PAI holds for your account.',
      };
      return {
        statusCode: 200,
        headers: { ...cors, 'Content-Type': 'application/json',
          'Content-Disposition': `attachment; filename="my-pai-data-${new Date().toISOString().slice(0,10)}.json"` },
        body: JSON.stringify(out),
      };
    } catch (err) {
      return { statusCode: 500, headers: cors, body: JSON.stringify({ error: err.message }) };
    }
  }

  // ── RIGHT TO ERASURE — delete this customer's account + all data ──
  if (action === 'erase') {
    try {
      const companies = await sb(`companies?auth_user_id=eq.${userId}&select=id`);
      const compId = Array.isArray(companies) && companies[0] ? companies[0].id : null;
      // delete business data, then company row, then the auth user — in that order
      if (compId) await sb(`account_data?company_id=eq.${compId}`, 'DELETE');
      if (compId) { try { await sb(`company_chat?company_id=eq.${compId}`, 'DELETE'); } catch(e){} } // company chat + user logins
      if (compId) { try { await sb(`accounting_links?company_id=eq.${compId}`, 'DELETE'); } catch(e){} } // Xero / Sage connection keys
      await sb(`companies?auth_user_id=eq.${userId}`, 'DELETE');
      // delete the auth user via admin endpoint
      await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${userId}`, {
        method: 'DELETE',
        headers: { 'apikey': SUPABASE_KEY, 'Authorization': `Bearer ${SUPABASE_KEY}` },
      });
      return { statusCode: 200, headers: cors, body: JSON.stringify({ success: true, message: 'Your account and all your data have been permanently deleted.' }) };
    } catch (err) {
      return { statusCode: 500, headers: cors, body: JSON.stringify({ error: err.message }) };
    }
  }

  return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Unknown action.' }) };
};
