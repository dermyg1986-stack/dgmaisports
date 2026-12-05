// PAI · Xero and Sage Accounting connections
// The customer clicks "Connect", signs in to THEIR OWN Xero or Sage account and approves PAI (OAuth 2.0).
// PAI never sees their Xero/Sage password. Access keys are stored encrypted (AES-256-GCM) and can be removed
// at any time with "Disconnect" (which also revokes them at Xero/Sage).
//
// What PAI does with the connection (and nothing else):
//   • sends PAI invoices to Xero / Sage as invoices (Xero: as DRAFT for the customer to approve)
//   • creates the customer as a contact there if it is not already there
//   • reads back whether those invoices have been paid, so "Money owed" stays right
//
// POST {action, token, companyId, provider?, invoice?, ids?}
//   status · connect (returns the sign-in link) · disconnect · push · paid
// GET  ?code=…&state=…   (Xero / Sage send the customer back here after they approve)
//
// env: XERO_CLIENT_ID, XERO_CLIENT_SECRET, SAGE_CLIENT_ID, SAGE_CLIENT_SECRET,
//      ACCOUNTING_ENC_KEY (recommended: any long random text), SUPABASE_URL, SUPABASE_SERVICE_KEY, SUPABASE_ANON_KEY, SITE_URL
// Redirect URI to register with BOTH Xero and Sage:  https://www.plantai.uk/.netlify/functions/accounting
const crypto = require('crypto');
const SB_URL  = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
const SB_KEY  = process.env.SUPABASE_SERVICE_KEY;
const SB_ANON = process.env.SUPABASE_ANON_KEY || process.env.SUPABASE_SERVICE_KEY;
const SITE    = (process.env.SITE_URL || 'https://www.plantai.uk').replace(/\/+$/, '');
const REDIRECT = `${SITE}/.netlify/functions/accounting`;
const KEY = crypto.createHash('sha256').update(process.env.ACCOUNTING_ENC_KEY || ((SB_KEY || '') + '|pai-accounting')).digest();

const P = {
  xero: {
    name: 'Xero', id: process.env.XERO_CLIENT_ID, secret: process.env.XERO_CLIENT_SECRET,
    auth: 'https://login.xero.com/identity/connect/authorize',
    token: 'https://identity.xero.com/connect/token',
    scope: 'openid profile email offline_access accounting.invoices accounting.contacts accounting.settings.read',
  },
  sage: {
    name: 'Sage', id: process.env.SAGE_CLIENT_ID, secret: process.env.SAGE_CLIENT_SECRET,
    auth: 'https://www.sageone.com/oauth2/auth/central?filter=apiv3.1',
    token: 'https://oauth.accounting.sage.com/token',
    scope: 'full_access',
  },
};
const XAPI = 'https://api.xero.com/api.xro/2.0';
const SAPI = 'https://api.accounting.sage.com/v3.1';

const cors = { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': SITE, 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'POST, GET, OPTIONS', 'Cache-Control': 'no-store' };
const reply = (code, obj) => ({ statusCode: code, headers: cors, body: JSON.stringify(obj) });
const back = (q) => ({ statusCode: 302, headers: { Location: `${SITE}/dashboard.html?${q}`, 'Cache-Control': 'no-store' }, body: '' });

// ── helpers ──────────────────────────────────────────────
function enc(text) { const iv = crypto.randomBytes(12); const c = crypto.createCipheriv('aes-256-gcm', KEY, iv); const e = Buffer.concat([c.update(String(text), 'utf8'), c.final()]); return [iv, c.getAuthTag(), e].map(b => b.toString('base64')).join('.'); }
function dec(s) { const [iv, tag, e] = String(s).split('.').map(x => Buffer.from(x, 'base64')); const d = crypto.createDecipheriv('aes-256-gcm', KEY, iv); d.setAuthTag(tag); return Buffer.concat([d.update(e), d.final()]).toString('utf8'); }
function sign(obj) { const b = Buffer.from(JSON.stringify(obj)).toString('base64url'); return b + '.' + crypto.createHmac('sha256', KEY).update(b).digest('base64url'); }
function unsign(s) { const [b, sig] = String(s || '').split('.'); if (!b || !sig) return null; const good = crypto.createHmac('sha256', KEY).update(b).digest('base64url');
  if (sig.length !== good.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return null;
  try { const o = JSON.parse(Buffer.from(b, 'base64url').toString()); return o.exp > Date.now() ? o : null; } catch { return null; } }

async function sb(path, method = 'GET', body = null, extra = {}) {
  const r = await fetch(`${SB_URL}/rest/v1/${path}`, { method, headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, 'Content-Type': 'application/json', ...extra }, body: body ? JSON.stringify(body) : null });
  const t = await r.text(); let j = null; try { j = t ? JSON.parse(t) : null; } catch {}
  if (!r.ok) { const err = new Error(`db ${r.status} ${t.slice(0, 160)}`); err.db = true; throw err; }
  return j;
}
async function verifyUser(token) {
  if (!token) return null;
  try { const r = await fetch(`${SB_URL}/auth/v1/user`, { headers: { apikey: SB_ANON, Authorization: `Bearer ${token}` } }); return r.ok ? (await r.json())?.id || null : null; } catch { return null; }
}
async function getLink(companyId, provider) { const rows = await sb(`accounting_links?company_id=eq.${companyId}&provider=eq.${provider}&select=*`); return Array.isArray(rows) && rows[0] || null; }
async function saveLink(row) { await sb('accounting_links?on_conflict=company_id,provider', 'POST', row, { Prefer: 'resolution=merge-duplicates,return=minimal' }); }

async function tokenCall(p, params) {
  const pv = P[p];
  const headers = { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' };
  const form = new URLSearchParams(params);
  if (p === 'xero') headers.Authorization = 'Basic ' + Buffer.from(`${pv.id}:${pv.secret}`).toString('base64');
  else { form.set('client_id', pv.id); form.set('client_secret', pv.secret); }
  const r = await fetch(pv.token, { method: 'POST', headers, body: form.toString() });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new Error(`${pv.name} sign-in failed (${r.status}) ${j.error || ''}`.trim());
  return j;
}
// A working access token for this company's connection (refreshes and re-saves when needed)
async function access(link) {
  if (link.expires_at && new Date(link.expires_at).getTime() - 60000 > Date.now()) return dec(link.access_token_enc);
  const t = await tokenCall(link.provider, { grant_type: 'refresh_token', refresh_token: dec(link.refresh_token_enc) });
  const upd = { access_token_enc: enc(t.access_token), refresh_token_enc: enc(t.refresh_token || dec(link.refresh_token_enc)), expires_at: new Date(Date.now() + (t.expires_in || 1800) * 1000).toISOString() };
  await sb(`accounting_links?id=eq.${link.id}`, 'PATCH', upd, { Prefer: 'return=minimal' });
  Object.assign(link, upd);
  return t.access_token;
}
async function api(link, method, url, body) {
  const tok = await access(link);
  const h = { Authorization: `Bearer ${tok}`, Accept: 'application/json', 'Content-Type': 'application/json' };
  if (link.provider === 'xero') h['xero-tenant-id'] = link.tenant_id;
  if (link.provider === 'sage' && link.tenant_id) h['X-Business'] = link.tenant_id;
  const r = await fetch(url, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); let j = null; try { j = t ? JSON.parse(t) : null; } catch {}
  if (!r.ok) { const msg = (j && (j.Detail || j.Message || (Array.isArray(j) && j[0] && (j[0].$message || j[0].message)) || (j.Elements && j.Elements[0] && j.Elements[0].ValidationErrors && j.Elements[0].ValidationErrors[0] && j.Elements[0].ValidationErrors[0].Message))) || t.slice(0, 160); const e = new Error(`${P[link.provider].name}: ${msg}`); e.status = r.status; throw e; }
  return j;
}
const esc = s => String(s || '').replace(/'/g, "''").replace(/"/g, '');
const ymd = d => (String(d || '').match(/^\d{4}-\d{2}-\d{2}/) || [new Date().toISOString().slice(0, 10)])[0];
const num = v => { const n = Number(v); return isFinite(n) ? Math.round(n * 100) / 100 : 0; };

// ── send one PAI invoice ─────────────────────────────────
async function pushXero(link, inv) {
  // customer → contact
  const name = String(inv.customer || 'Customer').slice(0, 255);
  let contactId = null;
  const found = await api(link, 'GET', `${XAPI}/Contacts?where=${encodeURIComponent(`Name=="${esc(name)}"`)}`);
  if (found && found.Contacts && found.Contacts[0]) contactId = found.Contacts[0].ContactID;
  else { const c = await api(link, 'POST', `${XAPI}/Contacts`, { Contacts: [{ Name: name, EmailAddress: inv.customerEmail || undefined }] }); contactId = c.Contacts[0].ContactID; }
  // sales account: the organisation's own revenue account ("200 Sales" if it exists)
  if (!link.meta || !link.meta.account) {
    const a = await api(link, 'GET', `${XAPI}/Accounts?where=${encodeURIComponent('Type=="REVENUE"&&Status=="ACTIVE"')}`);
    const list = (a && a.Accounts) || []; const pick = list.find(x => x.Code === '200') || list[0];
    link.meta = Object.assign({}, link.meta, { account: pick ? pick.Code : null });
    await sb(`accounting_links?id=eq.${link.id}`, 'PATCH', { meta: link.meta }, { Prefer: 'return=minimal' });
  }
  const lines = (inv.lines && inv.lines.length ? inv.lines : [{ desc: inv.description, qty: 1, rate: inv.net }]).map(l => ({
    Description: String(l.desc || l.item || inv.description || 'Plant hire').slice(0, 4000), Quantity: num(l.qty || 1), UnitAmount: num(l.rate), AccountCode: link.meta.account || undefined }));
  const body = { Invoices: [{ Type: 'ACCREC', Contact: { ContactID: contactId }, Date: ymd(inv.date), DueDate: ymd(inv.due || inv.date), Reference: String(inv.id || '').slice(0, 255),
    LineAmountTypes: 'Exclusive', Status: 'DRAFT', LineItems: lines }] };
  const r = await api(link, 'POST', `${XAPI}/Invoices`, body);
  const x = r.Invoices[0];
  return { id: x.InvoiceID, number: x.InvoiceNumber || '', status: x.Status };
}
async function pushSage(link, inv) {
  const name = String(inv.customer || 'Customer').slice(0, 200);
  let contactId = null;
  const found = await api(link, 'GET', `${SAPI}/contacts?contact_type_id=CUSTOMER&search=${encodeURIComponent(name)}&items_per_page=50`);
  const hit = found && found.$items && found.$items.find(c => String(c.displayed_as || c.name || '').toLowerCase().startsWith(name.toLowerCase()));
  if (hit) contactId = hit.id;
  else { const c = await api(link, 'POST', `${SAPI}/contacts`, { contact: { name, contact_type_ids: ['CUSTOMER'], email: inv.customerEmail || undefined } }); contactId = c.id; }
  if (!link.meta || !link.meta.ledger) {
    const l = await api(link, 'GET', `${SAPI}/ledger_accounts?visible_in=sales&items_per_page=100&attributes=nominal_code`);
    const items = (l && l.$items) || []; const pick = items.find(x => String(x.nominal_code) === '4000') || items[0];
    const t = await api(link, 'GET', `${SAPI}/tax_rates?items_per_page=100&attributes=percentage`);
    link.meta = Object.assign({}, link.meta, { ledger: pick ? pick.id : null, rates: ((t && t.$items) || []).map(r => ({ id: r.id, p: Number(r.percentage) })) });
    await sb(`accounting_links?id=eq.${link.id}`, 'PATCH', { meta: link.meta }, { Prefer: 'return=minimal' });
  }
  if (!link.meta.ledger) throw new Error('Sage: no sales ledger account found.');
  const pct = inv.reverseCharge ? 0 : Math.round((Number(inv.vatRate) || 0) * 1000) / 10;
  const rate = (link.meta.rates || []).find(r => Math.abs(r.p - pct) < 0.01);
  const lines = (inv.lines && inv.lines.length ? inv.lines : [{ desc: inv.description, qty: 1, rate: inv.net }]).map(l => ({
    description: String(l.desc || l.item || inv.description || 'Plant hire').slice(0, 2000), ledger_account_id: link.meta.ledger, quantity: num(l.qty || 1), unit_price: num(l.rate), tax_rate_id: rate ? rate.id : undefined }));
  const r = await api(link, 'POST', `${SAPI}/sales_invoices`, { sales_invoice: { contact_id: contactId, date: ymd(inv.date), due_date: ymd(inv.due || inv.date), reference: String(inv.id || '').slice(0, 25), invoice_lines: lines } });
  return { id: r.id, number: r.invoice_number || r.displayed_as || '', status: r.status && r.status.id };
}
// ── which of these invoices are now paid? ───────────────
async function paidXero(link, ids) {
  const out = {}; for (let i = 0; i < ids.length; i += 40) {
    const r = await api(link, 'GET', `${XAPI}/Invoices?IDs=${ids.slice(i, i + 40).map(encodeURIComponent).join(',')}&summaryOnly=true`);
    ((r && r.Invoices) || []).forEach(x => { out[x.InvoiceID] = { paid: x.Status === 'PAID', status: x.Status, due: x.AmountDue, date: x.FullyPaidOnDate || null }; });
  } return out;
}
async function paidSage(link, ids) {
  const out = {}; for (const id of ids.slice(0, 60)) {
    try { const x = await api(link, 'GET', `${SAPI}/sales_invoices/${encodeURIComponent(id)}?attributes=status,outstanding_amount`);
      out[id] = { paid: !!(x.status && x.status.id === 'PAID') || Number(x.outstanding_amount) === 0, status: x.status && x.status.id, due: Number(x.outstanding_amount) }; } catch (e) { out[id] = { error: e.message }; }
  } return out;
}

// ── handler ──────────────────────────────────────────────
exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers: cors, body: '' };
  if (!SB_URL || !SB_KEY) return reply(500, { error: 'Server is missing Supabase settings.' });

  // Coming back from Xero / Sage after the customer approved (or cancelled)
  if (event.httpMethod === 'GET') {
    const q = event.queryStringParameters || {};
    const st = unsign(q.state);
    if (!st) return back('acct=error&msg=' + encodeURIComponent('The connection link expired. Please try again.'));
    if (q.error || !q.code) return back(`acct=cancel&provider=${st.p}`);
    try {
      const t = await tokenCall(st.p, { grant_type: 'authorization_code', code: q.code, redirect_uri: REDIRECT });
      let tenantId = null, tenantName = '';
      if (st.p === 'xero') {
        const r = await fetch('https://api.xero.com/connections', { headers: { Authorization: `Bearer ${t.access_token}`, Accept: 'application/json' } });
        const cons = await r.json().catch(() => []);
        const c = Array.isArray(cons) && (cons.find(x => x.tenantType === 'ORGANISATION') || cons[0]);
        if (!c) throw new Error('No Xero organisation was chosen.');
        tenantId = c.tenantId; tenantName = c.tenantName || '';
      } else {
        const r = await fetch(`${SAPI}/businesses`, { headers: { Authorization: `Bearer ${t.access_token}`, Accept: 'application/json' } });
        const b = await r.json().catch(() => ({})); const items = Array.isArray(b) ? b : (b.$items || []);
        const lead = items.find(x => x.is_lead_business) || items[0];
        tenantId = lead ? lead.id : null; tenantName = lead ? (lead.name || lead.displayed_as || '') : '';
      }
      await saveLink({ company_id: st.c, provider: st.p, tenant_id: tenantId, tenant_name: String(tenantName).slice(0, 200),
        access_token_enc: enc(t.access_token), refresh_token_enc: enc(t.refresh_token || ''), expires_at: new Date(Date.now() + (t.expires_in || 1800) * 1000).toISOString(),
        connected_at: new Date().toISOString(), meta: {} });
      return back(`acct=ok&provider=${st.p}`);
    } catch (e) {
      console.error('PAI accounting callback', st.p, e.message);
      return back('acct=error&provider=' + st.p + '&msg=' + encodeURIComponent(e.db ? 'Connections are not switched on yet (database table missing).' : 'Could not finish connecting. Please try again.'));
    }
  }

  if (event.httpMethod !== 'POST') return reply(405, { error: 'Method Not Allowed' });
  let b; try { b = JSON.parse(event.body || '{}'); } catch { return reply(400, { error: 'Invalid request' }); }
  const userId = await verifyUser(b.token);
  if (!userId) return reply(401, { error: 'Please sign in again.' });
  const companyId = String(b.companyId || '');
  if (!/^[0-9a-f-]{8,}$/i.test(companyId)) return reply(400, { error: 'Missing company.' });
  try {
    const own = await sb(`companies?id=eq.${companyId}&auth_user_id=eq.${userId}&select=id`);
    if (!Array.isArray(own) || !own.length) return reply(403, { error: 'Not your account.' });
    const prov = b.provider === 'sage' ? 'sage' : b.provider === 'xero' ? 'xero' : null;

    if (b.action === 'status') {
      const rows = await sb(`accounting_links?company_id=eq.${companyId}&select=provider,tenant_name,connected_at`);
      return reply(200, { ok: true, available: { xero: !!(P.xero.id && P.xero.secret), sage: !!(P.sage.id && P.sage.secret) }, links: rows || [] });
    }
    if (!prov) return reply(400, { error: 'Choose Xero or Sage.' });
    const pv = P[prov];

    if (b.action === 'connect') {
      if (!pv.id || !pv.secret) return reply(503, { error: `${pv.name} connection is not switched on yet.` });
      const state = sign({ c: companyId, u: userId, p: prov, n: crypto.randomBytes(8).toString('hex'), exp: Date.now() + 15 * 60000 });
      const q = new URLSearchParams({ response_type: 'code', client_id: pv.id, redirect_uri: REDIRECT, scope: pv.scope, state });
      return reply(200, { ok: true, url: pv.auth + (pv.auth.includes('?') ? '&' : '?') + q.toString() });
    }
    const link = await getLink(companyId, prov);
    if (b.action === 'disconnect') {
      if (link) {
        try {
          if (prov === 'xero') {
            const tok = await access(link);
            const cons = await fetch('https://api.xero.com/connections', { headers: { Authorization: `Bearer ${tok}` } }).then(r => r.json()).catch(() => []);
            const c = Array.isArray(cons) && cons.find(x => x.tenantId === link.tenant_id);
            if (c) await fetch(`https://api.xero.com/connections/${c.id}`, { method: 'DELETE', headers: { Authorization: `Bearer ${tok}` } });
            await fetch('https://identity.xero.com/connect/revocation', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Authorization: 'Basic ' + Buffer.from(`${pv.id}:${pv.secret}`).toString('base64') }, body: new URLSearchParams({ token: dec(link.refresh_token_enc) }).toString() });
          } else {
            await fetch('https://oauth.accounting.sage.com/revoke', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: dec(link.refresh_token_enc), client_id: pv.id, client_secret: pv.secret }).toString() });
          }
        } catch (e) { console.error('PAI accounting revoke', prov, e.message); }
        await sb(`accounting_links?id=eq.${link.id}`, 'DELETE');
      }
      return reply(200, { ok: true });
    }
    if (!link) return reply(400, { error: `${pv.name} is not connected.`, notConnected: true });

    if (b.action === 'push') {
      const inv = b.invoice || {};
      if (!inv.id || !(Number(inv.net) >= 0)) return reply(400, { error: 'Invoice details missing.' });
      const out = prov === 'xero' ? await pushXero(link, inv) : await pushSage(link, inv);
      return reply(200, { ok: true, provider: prov, ext: out });
    }
    if (b.action === 'paid') {
      const ids = (Array.isArray(b.ids) ? b.ids : []).map(String).filter(x => /^[\w-]{6,64}$/.test(x)).slice(0, 200);
      if (!ids.length) return reply(200, { ok: true, invoices: {} });
      const out = prov === 'xero' ? await paidXero(link, ids) : await paidSage(link, ids);
      return reply(200, { ok: true, invoices: out });
    }
    return reply(400, { error: 'Unknown action' });
  } catch (e) {
    console.error('PAI accounting', b.action, e.message);
    if (e.db && /accounting_links|42P01|PGRST/.test(e.message)) return reply(503, { error: 'Accounting connections are not switched on yet.' });
    if (e.status === 401 || /invalid_grant|sign-in failed/.test(e.message)) return reply(401, { error: 'The connection has expired. Please disconnect and connect again.', reconnect: true });
    return reply(502, { error: e.message.slice(0, 200) });
  }
};
