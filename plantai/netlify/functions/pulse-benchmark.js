// PAI Pulse — anonymous peer benchmark
// Each opted-in account stores ONLY {month, byType:{machineType:[profit per engine hour, ...]}} in its
// account_data payload (payload.pulse.share). This function averages those numbers per machine type
// across fleets and returns a class ONLY when 5+ different fleets contribute to it (k-anonymity).
// No company, machine, customer or site names ever leave an account. Caller must be opted in.
// env: SUPABASE_URL, SUPABASE_SERVICE_KEY, SUPABASE_ANON_KEY, SITE_URL

const SB_URL  = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
const SB_KEY  = process.env.SUPABASE_SERVICE_KEY;
const SB_ANON = process.env.SUPABASE_ANON_KEY || process.env.SUPABASE_SERVICE_KEY;
const MIN_FLEETS = 5;

const cors = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': process.env.SITE_URL || 'https://www.plantai.uk',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (code, obj) => ({ statusCode: code, headers: cors, body: JSON.stringify(obj) });

async function sbGet(path) {
  const r = await fetch(`${SB_URL}/rest/v1/${path}`, { headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}` } });
  const t = await r.text();
  if (!r.ok) { console.error('PAI benchmark', path, r.status, t.slice(0, 200)); return null; }
  try { return JSON.parse(t); } catch { return null; }
}
async function verifyToken(token) {
  if (!token) return null;
  try {
    const r = await fetch(`${SB_URL}/auth/v1/user`, { headers: { apikey: SB_ANON, Authorization: `Bearer ${token}` } });
    if (!r.ok) return null;
    return (await r.json())?.id || null;
  } catch { return null; }
}
const median = a => { const s = a.slice().sort((x, y) => x - y); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

// Months that count: this month and last month (so early in a month there is still data)
function recentMonths() {
  const d = new Date(); const k = x => x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0');
  const prev = new Date(d.getFullYear(), d.getMonth() - 1, 1);
  return [k(d), k(prev)];
}

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers: cors, body: '' };
  if (event.httpMethod !== 'POST') return reply(405, { error: 'Method Not Allowed' });
  if (!SB_URL || !SB_KEY) return reply(500, { error: 'Server is missing Supabase settings.' });

  let body; try { body = JSON.parse(event.body || '{}'); } catch { return reply(400, { error: 'Invalid request' }); }
  const userId = await verifyToken(body.token);
  if (!userId) return reply(401, { error: 'Please sign in again.' });
  const companyId = String(body.companyId || '');
  if (!/^[0-9a-f-]{8,}$/i.test(companyId)) return reply(400, { error: 'Missing company.' });
  const own = await sbGet(`companies?id=eq.${companyId}&auth_user_id=eq.${userId}&select=id`);
  if (!Array.isArray(own) || !own.length) return reply(403, { error: 'Not your account.' });

  // Only pull the pulse part of each payload — never whole account blobs
  const rows = await sbGet('account_data?select=company_id,pulse:payload->pulse');
  if (!Array.isArray(rows)) return reply(500, { error: 'Benchmark unavailable.' });

  const mine = rows.find(r => r.company_id === companyId);
  const optedIn = !!(mine && mine.pulse && mine.pulse.optIn);
  if (!optedIn) return reply(200, { optedIn: false });

  const months = recentMonths();
  const perType = {}; // type -> [fleet mean pph]
  let fleets = 0;
  for (const r of rows) {
    const p = r.pulse;
    if (!p || !p.optIn || !p.share || !months.includes(p.share.month) || typeof p.share.byType !== 'object') continue;
    let counted = false;
    for (const [type, vals] of Object.entries(p.share.byType)) {
      const nums = (Array.isArray(vals) ? vals : []).map(Number).filter(v => isFinite(v) && Math.abs(v) < 2000);
      if (!nums.length) continue;
      const t = String(type).slice(0, 60);
      (perType[t] = perType[t] || []).push(nums.reduce((s, v) => s + v, 0) / nums.length);
      counted = true;
    }
    if (counted) fleets++;
  }
  const classes = {};
  for (const [t, arr] of Object.entries(perType)) {
    if (arr.length >= MIN_FLEETS) classes[t] = { median: Math.round(median(arr) * 10) / 10, n: arr.length };
  }
  return reply(200, { optedIn: true, fleets, minFleets: MIN_FLEETS, classes, months });
};
