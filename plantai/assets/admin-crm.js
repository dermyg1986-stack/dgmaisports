/* PAI admin — CRM & Marketing (owner portal only; loaded by admin.html)
   Works on every package: Records, Solo, Starter, Growth, Professional, Business, Enterprise.
   Accounts come from the admin data already loaded (window._adminAccounts).
   Notes / stages / follow-ups are kept in this browser (localStorage) and can be exported as CSV. */
(function () {
  'use strict';
  const PACKAGES = [
    ['records', 'Records Only', 29], ['solo', 'Solo', 45], ['starter', 'Starter', 59], ['growth', 'Growth', 99],
    ['professional', 'Professional', 199], ['business', 'Business', 349], ['enterprise', 'Enterprise', 599]];
  const PKG = Object.fromEntries(PACKAGES.map(p => [p[0], { name: p[1], price: p[2] }]));
  const STAGES = [
    ['trial', 'New trial', 'badge-blue'], ['expiring', 'Trial ending (≤48h)', 'badge-amber'],
    ['active', 'Paying customer', 'badge-green'], ['risk', 'At risk', 'badge-red'], ['lost', 'Cancelled / lapsed', 'badge-gray']];
  const KEY = 'pai_crm_v1';
  const e = v => v == null ? '' : String(v).replace(/[&<>"'`]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;' }[c]));
  const store = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (x) { return {}; } };
  const save = s => localStorage.setItem(KEY, JSON.stringify(s));
  const today = () => new Date().toISOString().slice(0, 10);
  const first = a => String(a.contactName || '').trim().split(/\s+/)[0] || 'there';
  const pkgName = p => (PKG[p] || { name: p || 'Trial' }).name;
  const state = { pkg: 'all', stage: 'all', q: '' };

  function stageOf(a) {
    const s = String(a.planStatus || '').toLowerCase();
    if (['cancelled', 'canceled', 'unpaid', 'incomplete_expired'].includes(s)) return 'lost';
    if (['past_due', 'suspended'].includes(s)) return 'risk';
    if (s === 'active') return 'active';
    const ends = a.trialEnds ? new Date(a.trialEnds).getTime() : 0;
    if (ends && ends < Date.now()) return 'lost';
    if (ends && ends - Date.now() < 48 * 3600e3) return 'expiring';
    return 'trial';
  }

  function accounts() {
    const st = store();
    return (window._adminAccounts || []).map(a => ({ ...a, stage: stageOf(a), crm: st[a.id] || {} }));
  }

  function filtered() {
    const q = state.q.toLowerCase();
    return accounts().filter(a =>
      (state.pkg === 'all' || a.plan === state.pkg) &&
      (state.stage === 'all' || a.stage === state.stage) &&
      (!q || [a.company, a.email, a.contactName, a.phone].join(' ').toLowerCase().includes(q)));
  }

  // ── Render ───────────────────────────────────────────────
  function render() {
    const root = document.getElementById('crm-root');
    if (!root) return;
    const all = accounts();
    const mrr = all.filter(a => a.stage === 'active').reduce((t, a) => t + ((PKG[a.plan] || {}).price || 0), 0);
    const due = all.filter(a => a.crm.next && a.crm.next <= today());
    const kpi = (label, val, color) => `<div class="kpi"><div class="kpi-label">${label}</div><div class="kpi-val"${color ? ` style="color:var(--${color})"` : ''}>${val}</div></div>`;
    const chips = (list, cur, attr) => list.map(([k, label]) =>
      `<button class="btn-ghost-sm crm-chip${cur === k ? ' on' : ''}" data-${attr}="${e(k)}">${e(label)}</button>`).join('');
    const rows = filtered();

    root.innerHTML = `
      <div class="kpi-grid" style="grid-template-columns:repeat(5,1fr)">
        ${kpi('Leads on trial', all.filter(a => a.stage === 'trial' || a.stage === 'expiring').length, 'blue')}
        ${kpi('Paying customers', all.filter(a => a.stage === 'active').length, 'green')}
        ${kpi('At risk', all.filter(a => a.stage === 'risk' || a.stage === 'expiring').length, 'amber')}
        ${kpi('Follow-ups due', due.length, due.length ? 'red' : '')}
        ${kpi('MRR (list price, ex VAT)', '£' + mrr.toLocaleString('en-GB'))}
      </div>

      <div class="panel">
        <h3>Packages</h3>
        <div class="crm-pkgs">${PACKAGES.map(([k, n, p]) => {
          const c = all.filter(a => a.plan === k); const act = c.filter(a => a.stage === 'active').length;
          return `<button class="crm-pkg${state.pkg === k ? ' on' : ''}" data-pkg="${k}"><strong>${e(n)}</strong><span>£${p}/mo</span><em>${c.length} accounts · ${act} paying</em></button>`;
        }).join('')}<button class="crm-pkg${state.pkg === 'all' ? ' on' : ''}" data-pkg="all"><strong>All packages</strong><span>&nbsp;</span><em>${all.length} accounts</em></button></div>
      </div>

      <div class="panel">
        <div class="crm-bar">
          <div>${chips([['all', 'All stages'], ...STAGES.map(s => [s[0], s[1]])], state.stage, 'stage')}</div>
          <input id="crm-q" placeholder="Search company, contact, email, phone" value="${e(state.q)}">
          <button class="btn-ghost-sm" data-act="csv">Export CSV</button>
        </div>
        <div class="tbl-wrap"><table>
          <thead><tr><th>Company</th><th>Package</th><th>Stage</th><th>Contact</th><th>Next follow-up</th><th>Last note</th><th></th></tr></thead>
          <tbody>${rows.length ? rows.map(a => {
            const st = STAGES.find(s => s[0] === a.stage);
            const notes = a.crm.notes || [];
            const wa = String(a.phone || '').replace(/[^\d+]/g, '').replace(/^0/, a.country === 'IE' ? '+353' : '+44');
            return `<tr>
              <td><strong>${e(a.company || '—')}</strong><div class="crm-sub">${e(a.email)}</div></td>
              <td>${e(pkgName(a.plan))}</td>
              <td><span class="badge ${st[2]}">${e(st[1])}</span></td>
              <td>${e(a.contactName || '—')}<div class="crm-sub">${e(a.phone || '')}</div></td>
              <td><input type="date" class="crm-date" data-id="${e(a.id)}" value="${e(a.crm.next || '')}"></td>
              <td class="crm-note">${notes.length ? e(notes[notes.length - 1].t) + `<div class="crm-sub">${e(notes[notes.length - 1].d)}</div>` : '<span class="crm-sub">—</span>'}</td>
              <td style="white-space:nowrap">
                <button class="btn-ghost-sm" data-act="note" data-id="${e(a.id)}">+ Note</button>
                ${a.email ? `<a class="btn-ghost-sm" href="mailto:${e(a.email)}?subject=${encodeURIComponent('PAI — ' + (a.company || ''))}">Email</a>` : ''}
                ${wa.length > 8 ? `<a class="btn-ghost-sm" target="_blank" rel="noopener" href="https://wa.me/${e(wa.replace('+', ''))}">WhatsApp</a>` : ''}
              </td></tr>`;
          }).join('') : '<tr><td colspan="7" style="color:var(--muted);text-align:center;padding:30px">No accounts match</td></tr>'}</tbody>
        </table></div>
      </div>

      <div class="panel">
        <h3>Email campaign</h3>
        <div class="crm-camp">
          <label>Audience<select id="crm-aud">
            ${[['current', 'Current filter (' + rows.length + ')'], ['trial', 'All trials'], ['expiring', 'Trials ending ≤48h'], ['active', 'Paying customers'], ['risk', 'At risk'], ['lost', 'Cancelled / lapsed'], ['all', 'Everyone']]
              .map(([k, l]) => `<option value="${k}">${e(l)}</option>`).join('')}</select></label>
          <label>Template<select id="crm-tpl">${Object.entries(TEMPLATES).map(([k, t]) => `<option value="${k}">${e(t.name)}</option>`).join('')}</select></label>
        </div>
        <label class="crm-full">Subject<input id="crm-subj"></label>
        <label class="crm-full">Message (use {first_name}, {company}, {package})<textarea id="crm-body" rows="9"></textarea></label>
        <div class="crm-bar" style="margin-top:10px">
          <span class="crm-sub" id="crm-count"></span>
          <span>
            <button class="btn-ghost-sm" data-act="copy-emails">Copy email list</button>
            <button class="btn-ghost-sm" data-act="mailchimp">Export for Mailchimp</button>
            <button class="btn-sm" data-act="bcc">Open in email (BCC)</button>
          </span>
        </div>
        <p class="crm-sub" style="margin-top:8px">Personalised fields are filled per contact in the Mailchimp export. "Open in email" sends one message with everyone in BCC (batches of 50), so it uses the un-personalised wording. Only email people who signed up to PAI or agreed to hear from you (UK GDPR / PECR).</p>
      </div>

      <div class="panel">
        <h3>Social media calendar — Facebook &amp; Instagram</h3>
        <div id="crm-social" class="crm-social"><span class="crm-sub">Loading…</span></div>
      </div>`;
    loadTemplate();
    audienceCount();
    loadSocial();
  }

  // ── Campaign templates (truthful: only real PAI features and prices) ──
  const TEMPLATES = {
    welcome: { name: 'Welcome — first steps', subject: 'Getting the most from PAI in your first week',
      body: 'Hi {first_name},\n\nThanks for starting PAI for {company}. Three things that make the biggest difference in week one:\n\n1. Add your machines and their monthly finance, so each one gets its own P&L.\n2. Fill in your rate book — the AI prices every job from your own rates, not national averages.\n3. Record one month of fuel, wages and maintenance, and see which machines are earning.\n\nReply to this email if you want a hand setting up — we\'re happy to help.\n\nThe PAI team\nhttps://www.plantai.uk' },
    nudge: { name: 'Trial — day 3 nudge', subject: 'Have you priced a job with PAI yet?',
      body: 'Hi {first_name},\n\nQuick one — have you tried pricing a job with PAI yet? Describe the job (machine, volume or days, tip distance, margin) and PAI builds the price line by line from your own rate book. One click turns it into an invoice.\n\nIf anything is unclear, just reply.\n\nThe PAI team' },
    ending: { name: 'Trial ending — choose a package', subject: 'Your PAI trial ends soon',
      body: 'Hi {first_name},\n\nYour free PAI trial for {company} ends shortly. To keep your machines, P&L and quotes, choose a package in Settings — every package includes unlimited machines, invoicing with Xero/Sage, LOLER alerts and company chat. Packages differ only by AI pricing credits, from £29/month + VAT.\n\nAny questions, reply here.\n\nThe PAI team\nhttps://www.plantai.uk/#pricing' },
    upgrade: { name: 'Upgrade — more AI credits', subject: 'Pricing more jobs each month?',
      body: 'Hi {first_name},\n\nYou\'re on the {package} package. If you\'re pricing more jobs than your monthly AI credits allow, moving up a package gives you more credits — and Growth and above include PAI Pulse (profit per engine hour). You can change package any time in Settings.\n\nThe PAI team' },
    winback: { name: 'Win-back — come back', subject: 'Your PAI account is still here',
      body: 'Hi {first_name},\n\nWe noticed {company} isn\'t using PAI at the moment. If something didn\'t work for you, we\'d genuinely like to know — just reply.\n\nIf you\'d like to pick up where you left off, choose a package in Settings and your records are ready to go.\n\nThe PAI team' },
    yearend: { name: 'December — year-end review', subject: 'Which machines earned their keep in 2026?',
      body: 'Hi {first_name},\n\nBefore the Christmas break, it\'s worth ten minutes in PAI:\n\n• Year-to-date P&L per machine — which ones earned, which need a rate review\n• Money owed — chase outstanding invoices before sites shut\n• Hire diary — off-hire anything still out over the break\n\nHave a good Christmas,\nThe PAI team' },
  };

  function loadTemplate() {
    const t = TEMPLATES[document.getElementById('crm-tpl').value];
    document.getElementById('crm-subj').value = t.subject;
    document.getElementById('crm-body').value = t.body;
  }

  function audience() {
    const k = document.getElementById('crm-aud').value;
    const list = k === 'current' ? filtered() : accounts().filter(a => k === 'all' || a.stage === k || (k === 'trial' && a.stage === 'expiring'));
    return list.filter(a => a.email && /@/.test(a.email) && !(a.crm.optout));
  }
  function audienceCount() { document.getElementById('crm-count').textContent = audience().length + ' contacts with an email address'; }
  const fill = (s, a) => s.replace(/\{first_name\}/g, first(a)).replace(/\{company\}/g, a.company || 'your business').replace(/\{package\}/g, pkgName(a.plan));

  function download(name, rows) {
    const csv = rows.map(r => r.map(v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"').join(',')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' }));
    a.download = name; a.click();
  }

  // ── Social calendar (built by the autopilot into /social-img/calendar.json) ──
  async function loadSocial() {
    const box = document.getElementById('crm-social');
    try {
      const r = await fetch('/social-img/calendar.json', { cache: 'no-store' });
      const cal = await r.json();
      const t = today();
      const posts = (cal.posts || []).filter(p => p.date >= t).slice(0, 10);
      box.innerHTML = posts.length ? posts.map(p => `<div class="crm-post">
          <img src="/social-img/${e(p.date)}.jpg" alt="" loading="lazy">
          <div><div class="crm-sub">${e(p.date)}${p.date === t ? ' · <strong style="color:var(--green)">TODAY</strong>' : ''} · ${e(p.theme || '')}${p.posted ? ' · <span style="color:var(--green)">posted ✓</span>' : ''}</div>
          <strong>${e(p.headline || '')}</strong>
          <details><summary>Facebook</summary><pre>${e(p.facebook)}</pre><button class="btn-ghost-sm" data-copy="${e(p.facebook)}">Copy</button></details>
          <details><summary>Instagram</summary><pre>${e(p.instagram)}</pre><button class="btn-ghost-sm" data-copy="${e(p.instagram)}">Copy</button></details></div></div>`).join('')
        : '<span class="crm-sub">No upcoming posts. The daily autopilot adds one with each blog post.</span>';
    } catch (x) { box.innerHTML = '<span class="crm-sub">Social calendar not published yet.</span>'; }
  }

  // ── Events ───────────────────────────────────────────────
  document.addEventListener('click', ev => {
    const b = ev.target.closest('#crm-root [data-pkg],#crm-root [data-stage],#crm-root [data-act],#crm-root [data-copy]');
    if (!b) return;
    if (b.dataset.pkg) { state.pkg = b.dataset.pkg; return render(); }
    if (b.dataset.stage) { state.stage = b.dataset.stage; return render(); }
    if (b.dataset.copy != null) { navigator.clipboard.writeText(b.dataset.copy); b.textContent = 'Copied ✓'; return; }
    const act = b.dataset.act;
    if (act === 'note') {
      const t = prompt('Add a note (call outcome, objection, next step):');
      if (!t) return;
      const s = store(); const c = s[b.dataset.id] || {};
      (c.notes = c.notes || []).push({ d: today(), t: t.slice(0, 500) });
      if (/unsubscribe|opt.?out|do not (email|contact)/i.test(t)) c.optout = true;
      s[b.dataset.id] = c; save(s); render();
    }
    if (act === 'csv') {
      download('pai-crm-' + today() + '.csv', [['Company', 'Email', 'Contact', 'Phone', 'Package', 'Stage', 'Status', 'Country', 'Next follow-up', 'Notes'],
        ...filtered().map(a => [a.company, a.email, a.contactName, a.phone, pkgName(a.plan), a.stage, a.planStatus, a.country, a.crm.next || '', (a.crm.notes || []).map(n => n.d + ': ' + n.t).join(' | ')])]);
    }
    if (act === 'copy-emails') { navigator.clipboard.writeText(audience().map(a => a.email).join(', ')); b.textContent = 'Copied ✓'; }
    if (act === 'mailchimp') {
      const subj = document.getElementById('crm-subj').value, body = document.getElementById('crm-body').value;
      download('pai-campaign-' + today() + '.csv', [['Email Address', 'First Name', 'Company', 'Package', 'Subject', 'Message'],
        ...audience().map(a => [a.email, first(a), a.company, pkgName(a.plan), fill(subj, a), fill(body, a)])]);
    }
    if (act === 'bcc') {
      const list = audience().map(a => a.email);
      if (!list.length) return alert('No contacts in this audience.');
      const subj = document.getElementById('crm-subj').value;
      const body = document.getElementById('crm-body').value.replace(/\{first_name\}/g, 'there').replace(/\{company\}/g, 'your business').replace(/\{package\}/g, 'your');
      for (let i = 0; i < list.length; i += 50) {
        window.open('mailto:?bcc=' + encodeURIComponent(list.slice(i, i + 50).join(',')) + '&subject=' + encodeURIComponent(subj) + '&body=' + encodeURIComponent(body), '_blank');
      }
    }
  });
  document.addEventListener('change', ev => {
    if (ev.target.id === 'crm-tpl') loadTemplate();
    if (ev.target.id === 'crm-aud') audienceCount();
    if (ev.target.classList.contains('crm-date')) {
      const s = store(); const c = s[ev.target.dataset.id] || {}; c.next = ev.target.value; s[ev.target.dataset.id] = c; save(s);
    }
  });
  let qt;
  document.addEventListener('input', ev => {
    if (ev.target.id !== 'crm-q') return;
    clearTimeout(qt); qt = setTimeout(() => { state.q = ev.target.value; render(); const i = document.getElementById('crm-q'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }, 250);
  });

  window.crmRender = render;
})();
