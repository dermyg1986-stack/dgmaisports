// IndexNow: tells Bing, Yandex, Seznam, Naver (and through Bing, ChatGPT/Copilot search) about new or changed URLs. Free.
export async function submitIndexNow(urls, { site, key, fetchImpl = fetch }) {
  if (!urls.length) return { submitted: 0, status: "nothing to submit" };
  const host = new URL(site).host;
  const res = await fetchImpl("https://api.indexnow.org/indexnow", {
    method: "POST",
    headers: { "content-type": "application/json; charset=utf-8" },
    body: JSON.stringify({ host, key, keyLocation: `${site}/${key}.txt`, urlList: urls }),
    signal: AbortSignal.timeout(10000),
  });
  // 200 OK and 202 Accepted are both success; 403 means the key file is missing on the site.
  return { submitted: res.ok ? urls.length : 0, status: res.status, ok: res.ok };
}
