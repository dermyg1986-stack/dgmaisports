// Supabase access through two secret-gated RPCs, so only the public anon key is needed.
export function supabaseDb({ url, anonKey, secret, fetchImpl = fetch }) {
  if (!url || !anonKey || !secret) throw new Error("SUPABASE_URL, SUPABASE_ANON_KEY and SEO_AUTOPILOT_SECRET must be set");
  const rpc = async (fn, args) => {
    const res = await fetchImpl(`${url.replace(/\/$/, "")}/rest/v1/rpc/${fn}`, {
      method: "POST",
      headers: { apikey: anonKey, authorization: `Bearer ${anonKey}`, "content-type": "application/json" },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(15000),
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`Supabase ${fn}: HTTP ${res.status} ${text.slice(0, 200)}`);
    return text ? JSON.parse(text) : null;
  };
  return {
    state: () => rpc("seo_autopilot_state", { p_secret: secret }),
    save: (runDate, pages, snapshot, report) =>
      rpc("seo_autopilot_save", { p_secret: secret, p_run_date: runDate, p_pages: pages, p_snapshot: snapshot, p_report: report }),
  };
}

/** In-memory stand-in for local dry runs. */
export function memoryDb() {
  return { state: async () => ({ pages: [], prev_run: null }), save: async () => {} };
}
