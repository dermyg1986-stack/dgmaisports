// PAI — Cross-device data sync via Supabase
// Every account's data stored server-side, scoped by auth token
// env: SUPABASE_URL, SUPABASE_SERVICE_KEY

const SB_URL  = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
const SB_KEY  = process.env.SUPABASE_SERVICE_KEY;
// Auth endpoints expect the anon/publishable key. The service key is for REST only.
const SB_ANON = process.env.SUPABASE_ANON_KEY || process.env.SUPABASE_SERVICE_KEY;

const cors = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': process.env.SITE_URL || 'https://www.plantai.uk',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

async function sbAuth(path, body, token) {
  const headers = { 'apikey': SB_ANON, 'Content-Type': 'application/json' };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  let r;
  try {
    r = await fetch(`${SB_URL}/auth/v1/${path}`, { method: 'POST', headers, body: JSON.stringify(body) });
  } catch (e) {
    console.error('PAI sbAuth network error:', e.message);
    return { _netError: e.message };
  }
  const text = await r.text();
  try {
    return JSON.parse(text);
  } catch {
    // Supabase returned HTML (gateway error, rate limit, wrong URL). Never throw on it.
    console.error('PAI sbAuth non-JSON response', r.status, text.slice(0, 200));
    return { _status: r.status, _raw: text.slice(0, 200) };
  }
}

async function sbUpsert(table, row, conflictCol) {
  const r = await fetch(`${SB_URL}/rest/v1/${table}?on_conflict=${conflictCol}`, {
    method: 'POST',
    headers: {
      'apikey': SB_KEY,
      'Authorization': `Bearer ${SB_KEY}`,
      'Content-Type': 'application/json',
      'Prefer': 'resolution=merge-duplicates,return=representation',
    },
    body: JSON.stringify(row),
  });
  const text = await r.text();
  let parsed; try { parsed = JSON.parse(text); } catch { parsed = { _raw: text }; }
  if (!r.ok) {
    console.error('PAI sbUpsert ' + table + ' → ' + r.status + ': ' + text.slice(0, 300));
    return { _error: true, _status: r.status, _message: (parsed && parsed.message) || text.slice(0, 200) };
  }
  return parsed;
}

async function sbRest(path, method = 'GET', body = null) {
  const r = await fetch(`${SB_URL}/rest/v1/${path}`, {
    method,
    headers: {
      'apikey': SB_KEY,
      'Authorization': `Bearer ${SB_KEY}`,
      'Content-Type': 'application/json',
      'Prefer': method === 'POST' ? 'return=representation' : '',
    },
    body: body ? JSON.stringify(body) : null,
  });
  const text = await r.text();
  let parsed;
  try { parsed = JSON.parse(text); } catch { parsed = { _raw: text }; }
  if (!r.ok) {
    console.error('PAI sbRest '+method+' '+path+' → '+r.status+': '+text.slice(0,300));
    return { _error: true, _status: r.status, _message: (parsed && parsed.message) || text.slice(0,200), _raw: text };
  }
  return parsed;
}

// Verify the user's token and return their auth user id
async function verifyToken(token) {
  if (!token) return null;
  try {
    const r = await fetch(`${SB_URL}/auth/v1/user`, {
      headers: { 'apikey': SB_ANON, 'Authorization': `Bearer ${token}` },
    });
    if (!r.ok) return null;
    const u = await r.json();
    return u?.id || null;
  } catch { return null; }
}

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers: cors, body: '' };
  if (event.httpMethod !== 'POST') return { statusCode: 405, headers: cors, body: 'Method Not Allowed' };

  let action, payload;
  try { ({ action, payload } = JSON.parse(event.body)); }
  catch { return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Bad request' }) }; }

  // Config check — a missing env var is the usual cause of a hard failure
  if (!SB_URL || !SB_KEY) {
    const missing = [!SB_URL && 'SUPABASE_URL', !SB_KEY && 'SUPABASE_SERVICE_KEY'].filter(Boolean);
    console.error('PAI sync: missing env vars —', missing.join(', '));
    return { statusCode: 500, headers: cors, body: JSON.stringify({
      error: 'Server not configured: ' + missing.join(' and ') + ' is missing in Netlify.',
      _diag: 'missing_env'
    })};
  }
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.(co|in)$/i.test(SB_URL)) {
    console.error('PAI sync: SUPABASE_URL is not a project API URL —', SB_URL);
    return { statusCode: 500, headers: cors, body: JSON.stringify({
      error: 'SUPABASE_URL is wrong. It must be the project API URL like https://xxxx.supabase.co — not the dashboard link. Currently set to: ' + (SB_URL || '(empty)'),
      _diag: 'bad_url'
    })};
  }

  try {
    // ── HEALTH CHECK ────────────────────────────────────────
    if (action === 'health') {
      let authReachable = false, authStatus = 0, tablesOk = {};
      try {
        const r = await fetch(`${SB_URL}/auth/v1/settings`, { headers: { 'apikey': SB_KEY } });
        authStatus = r.status;
        authReachable = r.ok;
      } catch (e) { authReachable = false; }

      for (const t of ['companies', 'account_data']) {
        try {
          const r = await fetch(`${SB_URL}/rest/v1/${t}?select=id&limit=1`, {
            headers: { 'apikey': SB_KEY, 'Authorization': `Bearer ${SB_KEY}` },
          });
          tablesOk[t] = r.status;
        } catch (e) { tablesOk[t] = 'error'; }
      }

      return { statusCode: 200, headers: cors, body: JSON.stringify({
        supabaseUrlSet: !!SB_URL,
        serviceKeySet: !!SB_KEY,
        serviceKeyLooksValid: /^(eyJ|sb_)/.test(SB_KEY || ''),
        authReachable, authStatus, tables: tablesOk
      })};
    }

    // ── REGISTER ────────────────────────────────────────────
    if (action === 'register') {
      const { password, name, company, plan, country, phone, vat, addr1, addr2, city, county, postcode } = payload;
      const email = String(payload.email || '').trim().toLowerCase();
      // the admin address can never be self-registered (it would otherwise pass email-based admin checks)
      if (email === String(process.env.ADMIN_EMAIL || 'paibusiness@outlook.com').toLowerCase()) {
        return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'That email address cannot be used.' }) };
      }
      if (!phone || String(phone).replace(/\D/g,'').length < 9) { return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'A phone number with local code is required.' }) }; }
      if (!email || !password) return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Email and password required' }) };
      if (password.length < 8) return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Password must be at least 8 characters' }) };
      if (country && country !== 'GB' && country !== 'IE') {
        return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'PAI is available in the United Kingdom and Republic of Ireland only' }) };
      }

      // Create the auth user ALREADY CONFIRMED via the admin endpoint, so they can sign in
      // immediately — regardless of the project's "Confirm email" setting. This prevents the
      // "email/password doesn't exist" lockout after sign-up.
      let auth;
      try {
        const ar = await fetch(SB_URL + '/auth/v1/admin/users', {
          method: 'POST',
          headers: { 'apikey': SB_KEY, 'Authorization': 'Bearer ' + SB_KEY, 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password, email_confirm: true, user_metadata: { name, company } }),
        });
        auth = await ar.json();
      } catch (e) {
        console.error('PAI register: admin create network error', e.message);
        return { statusCode: 503, headers: cors, body: JSON.stringify({ error: 'Could not reach the sign-up service. Try again in a moment.' }) };
      }
      if (auth.error || auth.msg || auth.error_description) {
        const m = auth.error?.message || auth.error_description || auth.msg || '';
        console.error('PAI register failed:', JSON.stringify(auth).slice(0, 300));
        if (/already registered|already exists|user already/i.test(m)) {
          return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'That email already has an account. Try signing in instead.' }) };
        }
        return { statusCode: 400, headers: cors, body: JSON.stringify({ error: m || 'Could not create account' }) };
      }

      const userId = auth.id || auth.user?.id;
      // The admin create endpoint doesn't return a session — sign in now to get one.
      let token = auth.access_token;
      if (userId && !token) {
        try {
          const li = await sbAuth('token?grant_type=password', { email, password });
          token = li.access_token || null;
        } catch(e){ console.error('PAI register: auto-login after create failed', e.message); }
      }

      // Fallback (should not happen now): if still no token, flag confirmation.
      if (userId && !token) {
        // still create the company row so their data is ready once confirmed
        try {
          await sbRest('companies', 'POST', {
            auth_user_id: userId, name: company || name || email, contact_name: name || null, email,
            plan: plan || 'professional', plan_status: 'trial',
            country: country || 'GB', phone: phone || null, vat_number: (vat && vat.toUpperCase().startsWith('IE')) ? null : (vat||null), vat_number_ie: (vat && vat.toUpperCase().startsWith('IE')) ? vat : null,
            currency: country === 'IE' ? 'EUR' : 'GBP',
            trial_ends_at: new Date(Date.now() + 7*24*60*60*1000).toISOString(),
            ai_credits_monthly: ({records:0,solo:75,starter:150,growth:300,professional:600,business:1500,enterprise:5000})[plan] || 600,
          });
        } catch(e){}
        return { statusCode: 200, headers: cors, body: JSON.stringify({
          success: true, needsConfirmation: true, userId,
          message: 'Account created. Please confirm your email before signing in — check your inbox.'
        })};
      }

      // Core columns that definitely exist — insert these first
      const coreRow = {
        auth_user_id: userId,
        name: company || name || email,
        email,
        plan: plan || 'professional',
        plan_status: 'trial',
        country: country || 'GB',
        trial_ends_at: new Date(Date.now() + 7*24*60*60*1000).toISOString(),
        ai_credits_monthly: ({records:0,solo:75,starter:150,growth:300,professional:600,business:1500,enterprise:5000})[plan] || 600,
      };
      // optional columns — added only if the table has them
      const optional = {
        phone: phone || null, vat_number: (vat && vat.toUpperCase().startsWith('IE')) ? null : (vat||null), vat_number_ie: (vat && vat.toUpperCase().startsWith('IE')) ? vat : null,
        contact_name: name || null,
        address_line1: addr1 || null, address_line2: addr2 || null,
        city: city || null, county: county || null, postcode: postcode || null,
        currency: country === 'IE' ? 'EUR' : 'GBP',
      };

      let comp = await sbRest('companies', 'POST', { ...coreRow, ...optional });
      if (comp && comp._error) {
        // a column is missing or rejected — retry with core columns only so the account still saves
        console.error('PAI register: full company insert failed, retrying core only');
        comp = await sbRest('companies', 'POST', coreRow);
      }
      if (comp && comp._error) {
        // even core failed — tell the truth instead of pretending success
        return { statusCode: 500, headers: cors, body: JSON.stringify({ error: 'Account auth created but company record failed: '+(comp._message||comp._status)+'. Contact support.' }) };
      }

      const row = Array.isArray(comp) ? comp[0] : comp;
      return { statusCode: 200, headers: cors, body: JSON.stringify({ success: true, token, userId, company: row }) };
    }

    // ── LOGIN ───────────────────────────────────────────────
    if (action === 'login') {
      const { email, password } = payload || {};
      if (!email || !password) {
        return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Enter your email and password' }) };
      }

      const emailLc = (email || '').toLowerCase();
      let auth = await sbAuth('token?grant_type=password', { email: emailLc, password });

      // AUTO-CONFIRM: old signups left accounts unconfirmed, which blocks login.
      // If login failed, find the user via admin API, confirm them, and retry once.
      if (!auth.access_token && SB_URL && SB_KEY) {
        try {
          const listRes = await fetch(`${SB_URL}/auth/v1/admin/users?email=${encodeURIComponent(emailLc)}`, {
            headers: { 'apikey': SB_KEY, 'Authorization': `Bearer ${SB_KEY}` },
          });
          const listData = await listRes.json();
          let u = null;
          if (listData && Array.isArray(listData.users)) u = listData.users.find(x => (x.email || '').toLowerCase() === emailLc) || listData.users[0];
          else if (Array.isArray(listData)) u = listData.find(x => (x.email || '').toLowerCase() === emailLc) || listData[0];
          if (u && u.id && !u.email_confirmed_at) {
            await fetch(`${SB_URL}/auth/v1/admin/users/${u.id}`, {
              method: 'PUT',
              headers: { 'apikey': SB_KEY, 'Authorization': `Bearer ${SB_KEY}`, 'Content-Type': 'application/json' },
              body: JSON.stringify({ email_confirm: true }),
            });
            auth = await sbAuth('token?grant_type=password', { email: emailLc, password });
          }
        } catch (e) { console.error('PAI auto-confirm failed:', e.message); }
      }

      if (auth._netError) {
        return { statusCode: 503, headers: cors, body: JSON.stringify({ error: 'Could not reach the login service. Try again in a moment.' }) };
      }
      if (auth._raw !== undefined) {
        const snippet = (auth._raw || '').replace(/\s+/g, ' ').slice(0, 120);
        return { statusCode: 503, headers: cors, body: JSON.stringify({
          error: 'Supabase returned HTML instead of JSON (HTTP ' + auth._status + '). Check SUPABASE_URL in Netlify is https://<project>.supabase.co — Response started: ' + snippet
        })};
      }
      if (!auth.access_token) {
        const msg = (auth.error_description || auth.msg || auth.error || '').toString().toLowerCase();
        console.error('PAI login failed:', JSON.stringify(auth).slice(0, 300));
        if (msg.includes('not confirmed') || msg.includes('confirm')) {
          return { statusCode: 401, headers: cors, body: JSON.stringify({ error: 'Your email has not been confirmed yet. Check your inbox, or email paibusiness@outlook.com and we will activate it.' }) };
        }
        if (msg.includes('invalid') || msg.includes('credentials') || msg.includes('grant')) {
          return { statusCode: 401, headers: cors, body: JSON.stringify({ error: 'Incorrect email or password' }) };
        }
        return { statusCode: 401, headers: cors, body: JSON.stringify({ error: auth.error_description || auth.msg || 'Could not sign you in' }) };
      }

      const userId = auth.user?.id;

      // Company row — never let a missing row break the login
      let company = null;
      try {
        const comps = await sbRest(`companies?auth_user_id=eq.${userId}&select=*`);
        if (Array.isArray(comps) && comps.length) company = comps[0];
      } catch (e) {
        console.error('PAI login: companies lookup failed —', e.message);
      }

      // No company row (signup was interrupted) — create one now, resilient
      if (!company) {
        const core = {
          auth_user_id: userId,
          name: auth.user?.user_metadata?.company || auth.user?.user_metadata?.name || email,
          email, plan: 'professional', plan_status: 'trial', country: 'GB',
          trial_ends_at: new Date(Date.now() + 7*24*60*60*1000).toISOString(),
          ai_credits_monthly: 600,
        };
        let made = await sbRest('companies', 'POST', { ...core, currency: 'GBP' });
        if (made && made._error) made = await sbRest('companies', 'POST', core);
        if (made && !made._error) {
          company = Array.isArray(made) ? made[0] : made;
          console.log('PAI login: created missing company row for', email);
        } else {
          console.error('PAI login: could not create company row —', made && made._message);
        }
      }

      // Saved data — optional, never fatal
      let data = null;
      if (company?.id) {
        try {
          const blobs = await sbRest(`account_data?company_id=eq.${company.id}&select=payload,updated_at`);
          if (Array.isArray(blobs) && blobs[0]) data = blobs[0].payload;
        } catch (e) {
          console.error('PAI login: account_data lookup failed —', e.message);
        }
      }

      return { statusCode: 200, headers: cors, body: JSON.stringify({ success: true, token: auth.access_token, refreshToken: auth.refresh_token || null, userId, company, data }) };
    }

    // ── REFRESH TOKEN ───────────────────────────────────────
    if (action === 'refresh') {
      const { refreshToken } = payload;
      if (!refreshToken) return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'No refresh token' }) };
      try {
        const auth = await sbAuth('token?grant_type=refresh_token', { refresh_token: refreshToken });
        if (!auth.access_token) return { statusCode: 401, headers: cors, body: JSON.stringify({ error: 'Session expired — please sign in again' }) };
        return { statusCode: 200, headers: cors, body: JSON.stringify({ success: true, token: auth.access_token, refreshToken: auth.refresh_token || refreshToken }) };
      } catch(e) {
        return { statusCode: 401, headers: cors, body: JSON.stringify({ error: 'Session expired — please sign in again' }) };
      }
    }

    // ── PUSH (save data to cloud) ───────────────────────────
    if (action === 'push') {
      const { token, companyId, data } = payload;
      if (!/^[0-9a-f-]{8,64}$/i.test(String(companyId || ''))) return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Invalid account' }) };
      const userId = await verifyToken(token);
      if (!userId) return { statusCode: 401, headers: cors, body: JSON.stringify({ error: 'Not authorised' }) };

      // Verify this company belongs to this user
      const comps = await sbRest(`companies?id=eq.${companyId}&auth_user_id=eq.${userId}&select=id`);
      if (!Array.isArray(comps) || !comps.length) {
        return { statusCode: 403, headers: cors, body: JSON.stringify({ error: 'Not your account' }) };
      }

      // Conflict check (multi-device / multi-user): if the cloud copy changed since this device last synced,
      // send it back instead of overwriting, so the dashboard can merge (chats, users, logs) and save again.
      const { baseAt } = payload;
      if (baseAt) {
        const cur = await sbRest(`account_data?company_id=eq.${companyId}&select=payload,updated_at`);
        const row = Array.isArray(cur) && cur[0];
        if (row && row.updated_at && new Date(row.updated_at).getTime() > new Date(baseAt).getTime() + 1000) {
          return { statusCode: 409, headers: cors, body: JSON.stringify({ conflict: true, data: row.payload, updatedAt: row.updated_at }) };
        }
      }
      const savedAt = new Date().toISOString();
      const saved = await sbUpsert('account_data', {
        company_id: companyId,
        payload: data,
        updated_at: savedAt,
      }, 'company_id');
      if (saved && saved._error) {
        return { statusCode: 500, headers: cors, body: JSON.stringify({ error: 'Save failed: ' + (saved._message || saved._status) }) };
      }
      return { statusCode: 200, headers: cors, body: JSON.stringify({ success: true, savedAt }) };
    }

    // ── PULL (load data from cloud) ─────────────────────────
    if (action === 'pull') {
      const { token, companyId } = payload;
      if (!/^[0-9a-f-]{8,64}$/i.test(String(companyId || ''))) return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Invalid account' }) };
      const userId = await verifyToken(token);
      if (!userId) return { statusCode: 401, headers: cors, body: JSON.stringify({ error: 'Not authorised' }) };

      const comps = await sbRest(`companies?id=eq.${companyId}&auth_user_id=eq.${userId}&select=*`);
      if (!Array.isArray(comps) || !comps.length) {
        return { statusCode: 403, headers: cors, body: JSON.stringify({ error: 'Not your account' }) };
      }

      const blobs = await sbRest(`account_data?company_id=eq.${companyId}&select=payload,updated_at`);
      const blob = Array.isArray(blobs) ? blobs[0] : null;
      return { statusCode: 200, headers: cors, body: JSON.stringify({ success: true, company: comps[0], data: blob?.payload || null, updatedAt: blob?.updated_at || null }) };
    }

    // ── CREDITS (server-side enforcement) ───────────────────
    if (action === 'use-credit') {
      const { token, companyId } = payload;
      if (!/^[0-9a-f-]{8,64}$/i.test(String(companyId || ''))) return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Invalid account' }) };
      const userId = await verifyToken(token);
      if (!userId) return { statusCode: 401, headers: cors, body: JSON.stringify({ error: 'Not authorised' }) };

      const comps = await sbRest(`companies?id=eq.${companyId}&auth_user_id=eq.${userId}&select=plan,ai_credits_used,ai_credits_topup,ai_credits_monthly`);
      const c = Array.isArray(comps) ? comps[0] : null;
      if (!c) return { statusCode: 403, headers: cors, body: JSON.stringify({ error: 'Not your account' }) };

      const cap  = c.ai_credits_monthly ?? 0;
      const used = c.ai_credits_used ?? 0;
      const top  = c.ai_credits_topup ?? 0;
      if (used >= cap + top) {
        return { statusCode: 200, headers: cors, body: JSON.stringify({ allowed: false, used, cap, topup: top, left: 0 }) };
      }

      await fetch(`${SB_URL}/rest/v1/companies?id=eq.${companyId}`, {
        method: 'PATCH',
        headers: { 'apikey': SB_KEY, 'Authorization': `Bearer ${SB_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ai_credits_used: used + 1 }),
      });

      return { statusCode: 200, headers: cors, body: JSON.stringify({ allowed: true, used: used+1, cap, topup: top, left: Math.max(0, cap+top-used-1) }) };
    }

    // ── PASSWORD RESET ──────────────────────────────────────
    if (action === 'reset-password') {
      const { email } = payload;
      await sbAuth('recover', { email });
      return { statusCode: 200, headers: cors, body: JSON.stringify({ success: true }) };
    }

    return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Unknown action' }) };

  } catch (err) {
    console.error('PAI sync error [' + action + ']:', err.message, err.stack?.split('\n')[1] || '');
    return { statusCode: 500, headers: cors, body: JSON.stringify({
      error: err.message || 'Something went wrong on our side.',
      _diag: 'exception',
      _where: action
    })};
  }
};
