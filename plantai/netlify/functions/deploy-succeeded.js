// PAI — IndexNow deploy-succeeded function
// Fires after every successful production deploy.
// Reads sitemap.xml and sitemap-blog.xml, extracts all URLs,
// POSTs them to IndexNow (feeds Bing, ChatGPT Search and Copilot).
// env: SITE_URL (defaults to https://www.plantai.uk)

const INDEXNOW_KEY = 'pai-plantai-indexnow-2026';
const HOST = 'www.plantai.uk';
const SITE = process.env.SITE_URL || 'https://www.plantai.uk';
const SITEMAPS = [`${SITE}/sitemap.xml`, `${SITE}/sitemap-blog.xml`];

async function fetchSitemapUrls(sitemapUrl) {
  try {
    const r = await fetch(sitemapUrl);
    if (!r.ok) return [];
    const xml = await r.text();
    const matches = xml.match(/<loc>(.*?)<\/loc>/g) || [];
    return matches.map(m => m.replace(/<\/?loc>/g, '').trim()).filter(u => u.startsWith('http'));
  } catch (e) {
    console.error('IndexNow: failed to fetch sitemap', sitemapUrl, e.message);
    return [];
  }
}

exports.handler = async (event) => {
  // Only fire on successful production deploys
  try {
    const body = typeof event.body === 'string' ? JSON.parse(event.body || '{}') : (event.body || {});
    if (body.context && body.context !== 'production') {
      return { statusCode: 200, body: JSON.stringify({ skipped: 'not production' }) };
    }
  } catch (e) { /* ignore parse errors */ }

  // Collect all URLs from sitemaps
  const urlArrays = await Promise.all(SITEMAPS.map(fetchSitemapUrls));
  const urls = [...new Set(urlArrays.flat())];

  if (urls.length === 0) {
    console.log('IndexNow: no URLs found in sitemaps');
    return { statusCode: 200, body: JSON.stringify({ submitted: 0 }) };
  }

  // POST to IndexNow
  try {
    const payload = {
      host: HOST,
      key: INDEXNOW_KEY,
      keyLocation: `https://${HOST}/indexnow-key.txt`,
      urlList: urls,
    };

    const r = await fetch('https://api.indexnow.org/indexnow', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify(payload),
    });

    console.log(`IndexNow: submitted ${urls.length} URLs — status ${r.status}`);
    return { statusCode: 200, body: JSON.stringify({ submitted: urls.length, status: r.status }) };
  } catch (e) {
    console.error('IndexNow: POST failed', e.message);
    return { statusCode: 500, body: JSON.stringify({ error: e.message }) };
  }
};
