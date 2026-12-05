// PAI — Company chat + per-user login history
// Everyone in a company signs in with the company login and picks a username (stored in the account).
// Messages and logins are kept here, server-side, so every device sees the same chat.
// env: SUPABASE_URL, SUPABASE_SERVICE_KEY, SUPABASE_ANON_KEY, SITE_URL
// Actions (POST JSON {action, token, companyId, ...}): list | post {username, body, file?} | file {id} | login {username, device}
// Files: photos (sent as JPEG, max ~1.5MB after shrinking) and PDFs (max 3MB). Lists return a small thumbnail only;
// the full file is fetched with action 'file' when someone opens it.

const SB_URL  = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
const SB_KEY  = process.env.SUPABASE_SERVICE_KEY;
const SB_ANON = process.env.SUPABASE_ANON_KEY || process.env.SUPABASE_SERVICE_KEY;
const cors = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': process.env.SITE_URL || 'https://www.plantai.uk',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (code, obj) => ({ statusCode: code, headers: cors, body: JSON.stringify(obj) });

async function sb(path, method = 'GET', body = null) {
  const r = await fetch(`${SB_URL}/rest/v1/${path}`, {
    method,
    headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, 'Content-Type': 'application/json', ...(method === 'POST' ? { Prefer: 'return=representation' } : {}) },
    body: body ? JSON.stringify(body) : null,
  });
  const t = await r.text();
  let j; try { j = t ? JSON.parse(t) : null; } catch { j = { _raw: t }; }
  if (!r.ok) { console.error('PAI chat sb', method, path.split('?')[0], r.status, t.slice(0, 200)); return { _error: true }; }
  return j;
}
async function verifyToken(token) {
  if (!token) return null;
  try {
    const r = await fetch(`${SB_URL}/auth/v1/user`, { headers: { apikey: SB_ANON, Authorization: `Bearer ${token}` } });
    if (!r.ok) return null;
    return (await r.json())?.id || null;
  } catch { return null; }
}
const cleanUser = u => String(u || '').toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 30);

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers: cors, body: '' };
  if (event.httpMethod !== 'POST') return reply(405, { error: 'Method Not Allowed' });
  if (!SB_URL || !SB_KEY) return reply(500, { error: 'Server is missing Supabase settings.' });
  let body; try { body = JSON.parse(event.body || '{}'); } catch { return reply(400, { error: 'Invalid request' }); }
  const { action, token, companyId } = body;
  const userId = await verifyToken(token);
  if (!userId) return reply(401, { error: 'Please sign in again to use the chat.' });
  if (!/^[0-9a-f-]{8,}$/i.test(String(companyId || ''))) return reply(400, { error: 'Missing company.' });
  const own = await sb(`companies?id=eq.${companyId}&auth_user_id=eq.${userId}&select=id`);
  if (!Array.isArray(own) || !own.length) return reply(403, { error: 'Not your account.' });

  if (action === 'list') {
    const msgs = await sb(`company_chat?company_id=eq.${companyId}&kind=eq.msg&select=id,created_at,username,body,file_name,file_type,file_size,file_thumb&order=created_at.desc&limit=200`);
    if (!Array.isArray(msgs)) return reply(500, { error: 'Company chat is not set up yet — run PAI-company-chat.sql in Supabase.' });
    const logins = await sb(`company_chat?company_id=eq.${companyId}&kind=eq.login&select=created_at,username,body&order=created_at.desc&limit=200`);
    return reply(200, { messages: msgs.reverse(), logins: (Array.isArray(logins) ? logins : []).map(l => ({ created_at: l.created_at, username: l.username, device: l.body })) });
  }
  if (action === 'post') {
    const u = cleanUser(body.username), text = String(body.body || '').trim().slice(0, 4000);
    if (!u) return reply(400, { error: 'Pick your username first.' });
    const f = body.file || null; let fileCols = {};
    if (f) {
      const type = String(f.type || '');
      if (!['image/jpeg', 'application/pdf'].includes(type)) return reply(400, { error: 'Send a photo or a PDF.' });
      const data = String(f.data || '').replace(/^data:[^,]+,/, '');
      if (!/^[A-Za-z0-9+/=]+$/.test(data)) return reply(400, { error: 'File could not be read.' });
      const bytes = Math.floor(data.length * 3 / 4);
      const max = type === 'application/pdf' ? 3 * 1048576 : 1.6 * 1048576;
      if (bytes > max) return reply(400, { error: type === 'application/pdf' ? 'PDFs must be under 3MB.' : 'Photo too large.' });
      const thumb = String(f.thumb || '').replace(/^data:[^,]+,/, '');
      fileCols = { file_name: String(f.name || (type === 'application/pdf' ? 'document.pdf' : 'photo.jpg')).replace(/[^\w .()-]/g, '').slice(0, 120) || 'file',
        file_type: type, file_size: bytes, file_data: data, file_thumb: /^[A-Za-z0-9+/=]*$/.test(thumb) ? thumb.slice(0, 120000) : null };
    }
    if (!text && !f) return reply(400, { error: 'Type a message or attach a file.' });
    const r = await sb('company_chat', 'POST', Object.assign({ company_id: companyId, kind: 'msg', username: u, body: text }, fileCols));
    if (r && r._error) return reply(500, { error: 'Company chat is not set up yet — run PAI-company-chat.sql in Supabase.' });
    return reply(200, { ok: true });
  }
  if (action === 'file') {
    if (!/^[0-9a-f-]{8,}$/i.test(String(body.id || ''))) return reply(400, { error: 'Missing file.' });
    const rows = await sb(`company_chat?company_id=eq.${companyId}&id=eq.${body.id}&select=file_name,file_type,file_data`);
    if (!Array.isArray(rows) || !rows[0] || !rows[0].file_data) return reply(404, { error: 'File not found.' });
    return reply(200, { name: rows[0].file_name, type: rows[0].file_type, data: rows[0].file_data });
  }
  if (action === 'login') {
    const u = cleanUser(body.username); if (!u) return reply(400, { error: 'No username.' });
    await sb('company_chat', 'POST', { company_id: companyId, kind: 'login', username: u, body: String(body.device || '').slice(0, 120) });
    return reply(200, { ok: true });
  }
  return reply(400, { error: 'Unknown action' });
};
