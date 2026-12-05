// PAI · signed admin tokens (shared by admin functions)
// A token is "pa1.<expiry>.<hmac>" signed with server-only secrets, so it can't be forged.
const crypto = require('crypto');
const SECRET = [process.env.ADMIN_TOKEN_SECRET, process.env.ADMIN_PASSWORD, process.env.SUPABASE_SERVICE_KEY].filter(Boolean).join('|');
const TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

function sign(exp) { return crypto.createHmac('sha256', SECRET).update('pai-admin.' + exp).digest('hex'); }

function issue() {
  const exp = Date.now() + TTL_MS;
  return `pa1.${exp}.${sign(exp)}`;
}

function checkSigned(token) {
  if (!SECRET || typeof token !== 'string') return false;
  const m = token.match(/^pa1\.(\d{10,})\.([a-f0-9]{64})$/);
  if (!m) return false;
  const exp = Number(m[1]);
  if (!(exp > Date.now())) return false;
  const a = Buffer.from(m[2], 'hex'), b = Buffer.from(sign(exp), 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// Accepts a signed admin token, or a Supabase session whose user is ADMIN_EMAIL AND has
// app_metadata.role = "admin" (set in the Supabase dashboard; users cannot set app_metadata themselves).
// Email alone is never enough: anyone could register that address.
function isAdminUser(u) {
  return !!(u && u.app_metadata && u.app_metadata.role === 'admin');
}

async function isAdmin(token) {
  if (!token) return false;
  if (checkSigned(token)) return true;
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_ANON_KEY || process.env.SUPABASE_SERVICE_KEY;
  const adminEmail = (process.env.ADMIN_EMAIL || 'paibusiness@outlook.com').toLowerCase();
  if (!url || !key || token.split('.').length !== 3) return false;
  try {
    const r = await fetch(`${url}/auth/v1/user`, { headers: { apikey: key, Authorization: `Bearer ${token}` } });
    if (!r.ok) return false;
    const u = await r.json();
    return (u.email || '').toLowerCase() === adminEmail && isAdminUser(u);
  } catch (e) { return false; }
}

module.exports = { issue, checkSigned, isAdmin, isAdminUser };
