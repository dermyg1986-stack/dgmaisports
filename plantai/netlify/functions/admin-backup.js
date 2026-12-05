// PAI Admin Backup — exports ALL customer data (companies + account_data) as a single JSON file.
// Admin-only (password-gated via token). Gives you an off-Supabase recovery copy on demand.
const SUPABASE_URL = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_KEY;
const ADMIN_EMAIL  = (process.env.ADMIN_EMAIL || '').toLowerCase();

const cors = {
  'Access-Control-Allow-Origin': 'https://www.plantai.uk',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

async function sb(path) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    headers: { 'apikey': SUPABASE_KEY, 'Authorization': `Bearer ${SUPABASE_KEY}` },
  });
  return r.json();
}

// Verify the caller is the signed-in admin (their Supabase token must resolve to the admin email)
const AdminToken = require('./lib/admin-token');
async function isAdmin(token) {
  if (!token) return false;
  if (AdminToken.checkSigned(token)) return true;
  try {
    const r = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: { 'apikey': SUPABASE_KEY, 'Authorization': `Bearer ${token}` },
    });
    if (!r.ok) return false;
    const u = await r.json();
    return (u.email || '').toLowerCase() === ADMIN_EMAIL;
  } catch (e) { return false; }
}

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers: cors, body: '' };
  if (event.httpMethod !== 'POST') return { statusCode: 405, headers: cors, body: 'Method Not Allowed' };

  let token;
  try { ({ token } = JSON.parse(event.body || '{}')); } catch (e) {}

  if (!(await isAdmin(token))) {
    return { statusCode: 401, headers: cors, body: JSON.stringify({ error: 'Admin sign-in required.' }) };
  }

  try {
    // Pull everything — companies + their data blobs
    const companies   = await sb('companies?select=*');
    const accountData = await sb('account_data?select=*');

    const backup = {
      backup_version: 1,
      generated_at: new Date().toISOString(),
      source: 'plantai.uk',
      counts: {
        companies: Array.isArray(companies) ? companies.length : 0,
        account_data: Array.isArray(accountData) ? accountData.length : 0,
      },
      companies,
      account_data: accountData,
    };

    return {
      statusCode: 200,
      headers: {
        ...cors,
        'Content-Type': 'application/json',
        'Content-Disposition': `attachment; filename="PAI-backup-${new Date().toISOString().slice(0,10)}.json"`,
      },
      body: JSON.stringify(backup),
    };
  } catch (err) {
    return { statusCode: 500, headers: cors, body: JSON.stringify({ error: err.message }) };
  }
};
