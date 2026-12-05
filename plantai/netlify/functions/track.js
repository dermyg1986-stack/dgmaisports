// PAI · cookieless page-view counter for the public website
// Stores: time, page path, referring site, device type, country. No IP, no cookies.
// "visitor" is a one-way hash of (secret + today's date + IP + browser) — it changes daily.
const crypto = require('crypto');
const SUPABASE_URL = process.env.SUPABASE_URL;
const SERVICE_KEY  = process.env.SUPABASE_SERVICE_KEY;
const SALT = process.env.VISIT_SALT || SERVICE_KEY || 'pai';

const BOT = /bot|crawl|spider|slurp|preview|facebookexternalhit|embedly|quora|pinterest|vkshare|headless|lighthouse|pagespeed|gtmetrix|curl|wget|python|axios|node-fetch|go-http|java\/|scrapy|monitor|uptime|semrush|ahrefs|mj12|bingpreview|petalbot|yandex|baidu/i;
const ok = { statusCode: 204, headers: { 'Cache-Control': 'no-store' }, body: '' };

function country(h) {
  if (h['x-country']) return String(h['x-country']).slice(0, 2).toUpperCase();
  try { const g = JSON.parse(Buffer.from(h['x-nf-geo'] || '', 'base64').toString()); return (g.country && g.country.code || '').slice(0, 2).toUpperCase(); } catch (e) { return ''; }
}

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return ok;
  const h = Object.fromEntries(Object.entries(event.headers || {}).map(([k, v]) => [k.toLowerCase(), v]));
  const ua = h['user-agent'] || '';
  if (!ua || BOT.test(ua) || !SUPABASE_URL || !SERVICE_KEY) return ok;

  let b = {};
  try { b = JSON.parse(event.body || '{}'); } catch (e) { return ok; }
  let path = String(b.p || '/').split('?')[0].split('#')[0].slice(0, 200);
  if (!path.startsWith('/')) path = '/' + path;
  path = path.replace(/\/index\.html$/, '/');
  if (/^\/(admin|dashboard|login|app)(\.html|\/|$)/.test(path)) return ok;   // public pages only

  let ref = '';
  try { ref = b.r ? new URL(String(b.r)).hostname.replace(/^www\./, '').slice(0, 100) : ''; } catch (e) {}
  if (/(^|\.)plantai\.uk$|netlify\.app$/.test(ref)) ref = '';

  const w = Number(b.w) || 0;
  const device = /ipad|tablet/i.test(ua) || (w >= 600 && w < 1024 && /mobile|android/i.test(ua)) ? 'tablet'
               : /mobi|android|iphone/i.test(ua) ? 'mobile' : 'desktop';
  const ip = (h['x-nf-client-connection-ip'] || (h['x-forwarded-for'] || '').split(',')[0] || '').trim();
  const day = new Date().toISOString().slice(0, 10);
  const visitor = crypto.createHash('sha256').update(`${SALT}|${day}|${ip}|${ua}`).digest('hex').slice(0, 20);

  try {
    await fetch(`${SUPABASE_URL}/rest/v1/site_visits`, {
      method: 'POST',
      headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
      body: JSON.stringify({ path, ref_host: ref || null, device, country: country(h) || null, visitor }),
    });
  } catch (e) { /* never break the page */ }
  return ok;
};
