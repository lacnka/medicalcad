/* Shell: navigation, rendering, search palette, event wiring. */
(() => {
  'use strict';
  const { h, raw, $, icon, ui, P } = MC, A = MC.actions;
  const NAV = [['unit', 'My unit', 'truck'], ['overview', 'Overview', 'home'], ['dispatch', 'Dispatch', 'radio'], ['ed', 'ED board', 'board'], ['beds', 'Beds', 'bed'], ['patients', 'Patients', 'people'], ['orders', 'Orders', 'flask'], ['surgery', 'Surgery', 'knife'], ['code', 'Code recorder', 'pulse'], ['handoff', 'Handoff', 'swap'], ['logbook', 'Logbook', 'book'], ['reports', 'Reports', 'chart'], ['audit', 'Audit log', 'shield'], ['import', 'Import data', 'download'], ['settings', 'Settings', 'gear']];
  const route = () => { const [r, a, b] = location.hash.replace(/^#\//, '').split('/'); return { r: MC.views[r] ? r : (MC.user() ? MC.ROLES[MC.user().role].pages[0] : 'overview'), a, b }; };
  let shown = '';

  MC.render = () => {
    const root = $('#app'), u = MC.user();
    if (MC.needsGate()) { MC.dropMap(); if (u !== null || shown[0] !== 'g') MC.hush(); const k = 'gate' + MC.gate.view + !!u + !!MC.gate.rc; if (shown === k && root.querySelector('form')) return; root.innerHTML = MC.out(MC.viewGate()); shown = k; document.title = 'CairnMEDICAD'; const f = $('[autofocus]', root); if (f) f.focus(); return; }
    const { r, a, b } = route(), key = [r, a, b].join('/'), same = key === shown, act = document.activeElement;
    const keep = same ? [...root.querySelectorAll('[data-keep]')].map((e) => [e.id, e.value]) : [];
    const foc = same && act && root.contains(act) ? { id: act.id, s: act.selectionStart, e: act.selectionEnd, sel: act.dataset.act ? '[data-act="' + act.dataset.act + '"]' + ['id', 'oid', 'unit', 'k', 'v', 'bed'].filter((k) => act.dataset[k]).map((k) => `[data-${k}="${CSS.escape(act.dataset[k])}"]`).join('') : '' } : null;
    const scr = same ? [...root.querySelectorAll('.tablewrap,.queue,.units,.rail nav')].map((e) => [e.scrollLeft, e.scrollTop]) : [];
    MC.after = null;
    let body; try { body = MC.sees(r === 'patient' ? 'patients' : r) ? MC.views[r](a, b) : ui.empty('This page isn’t part of your role', 'Ask an administrator if you need it.', h`<a class="btn" href="#/${MC.ROLES[u.role].pages[0]}">Go back</a>`); } catch (e) { console.error(e); body = ui.empty('This page could not be shown', e.message, h`<a class="btn" href="#/settings">Settings</a>`); }
    const crit = MC.attention().filter((x) => x.sev === 0 && (u.role === 'admin' || x.roles.includes(u.role))).length, code = MC.S.codes.find((c) => !c.ended), cur = r === 'patient' ? 'patients' : r;
    root.innerHTML = MC.out(h`<a class="skip" href="#main" data-act="skip">Skip to content</a><aside class="rail"><a class="brand" href="#/${MC.ROLES[u.role].pages[0]}"><span>${MC.mark}CairnMEDICAD</span><small>${MC.S.settings.facility}</small></a><nav aria-label="Main">${NAV.filter(([k]) => MC.sees(k)).map(([k, l, i]) => h`<a href="#/${k}"${raw(k === cur ? ' aria-current="page"' : '')}>${icon(i)}<span>${l}</span>${k === 'overview' && crit ? h`<em title="${crit} urgent">${crit}</em>` : k === 'code' && code ? h`<em>Live</em>` : ''}</a>`)}</nav></aside>
      <div class="col-main"><header class="top"><button type="button" class="iconbtn menu" data-act="menu" aria-label="Menu">${icon('menu')}</button><button type="button" class="find" data-act="find">${icon('search')}<span>Find a patient or action</span><kbd>Ctrl K</kbd></button>${MC.S.demo && h`<span class="demo">Practice data on</span>`}<span class="mono now" data-now>${MC.clock(Date.now())}</span><button type="button" class="me" data-act="me" aria-label="${u.name}: account and sign out"><b>${u.name}</b><small>${MC.ROLES[u.role].label}</small></button></header>
      ${code && r !== 'code' && MC.sees('code') && h`<a class="codebar" href="#/code">Code running <b class="mono" data-mmss="${code.started}">${MC.mmss(Date.now() - code.started)}</b> Open recorder</a>`}<main id="main" class="v-${r}" tabindex="-1">${body}</main></div>`);
    document.title = `${r === 'patient' && P(a) ? 'Chart' : (NAV.find((n) => n[0] === r) || [, ''])[1]} · CairnMEDICAD`;
    keep.forEach(([id, v]) => { const e = document.getElementById(id); if (e) e.value = v; });
    if (same) [...root.querySelectorAll('.tablewrap,.queue,.units,.rail nav')].forEach((e, i) => { if (scr[i]) [e.scrollLeft, e.scrollTop] = scr[i]; });
    if (foc) { const e = foc.id ? document.getElementById(foc.id) : foc.sel && root.querySelector(foc.sel); if (e) { e.focus({ preventScroll: true }); if (foc.s !== null && foc.s !== undefined && e.setSelectionRange) try { e.setSelectionRange(foc.s, foc.e); } catch (x) { /* not a text field */ } } }
    if (!same) { window.scrollTo(0, 0); document.body.classList.remove('nav-open'); }
    shown = key; MC.mountMap(); tick(); if (MC.after) MC.after();
  };

  /* Timers repaint themselves; the page is only redrawn when data changes, or once a minute. */
  const tick = () => {
    const n = Date.now();
    document.querySelectorAll('[data-now]').forEach((e) => { e.textContent = MC.clock(n); });
    document.querySelectorAll('[data-since]').forEach((e) => { const m = (n - e.dataset.since) / 60000, w = Number(e.dataset.warn), b = Number(e.dataset.bad); e.textContent = MC.dur(n - e.dataset.since); e.classList.toggle('t-bad', b > 0 && m >= b); e.classList.toggle('t-warn', w > 0 && m >= w && !(b > 0 && m >= b)); });
    document.querySelectorAll('[data-mmss]').forEach((e) => { e.textContent = MC.mmss(n - e.dataset.mmss); });
    document.querySelectorAll('[data-from]').forEach((e) => { if (!e.dataset.from) return; const left = Number(e.dataset.cycle) - (n - e.dataset.from); $('b', e).textContent = left > 0 ? MC.mmss(left + 999) : 'Now'; e.classList.toggle('due', left <= 0); });
    MC.tickMap();
  };
  setInterval(tick, 1000);
  setInterval(() => { if (MC.user() && !document.querySelector('dialog[open]')) MC.render(); }, 60000);
  setInterval(() => { if (MC.sim && MC.user()) MC.simStep(); }, 4000);

  Object.assign(A, {
    me: () => { const u = MC.user(); MC.dialog({ title: u.name, body: h`<p class="muted">${u.username}, ${MC.ROLES[u.role].label}</p><div class="actions"><button type="button" class="btn" data-x="my-password">Change password</button><button type="button" class="btn primary" data-x="sign-out">Sign out</button></div>`, onOpen: (d) => d.addEventListener('click', (e) => { const b = e.target.closest('[data-x]'); if (b) { d.close(); A[b.dataset.x]({}); } }) }); },
    'set-tab': ({ k, v }) => { MC.tab[k] = v; MC.render(); }, print: () => window.print(), menu: () => document.body.classList.toggle('nav-open'), skip: () => $('#main').focus(),
    theme: ({ v }) => { if (v === 'auto') localStorage.removeItem('medicalcad.theme'); else localStorage.setItem('medicalcad.theme', v); MC.applyTheme(); MC.render(); },
    find: () => {
      if ($('dialog[open]')) return;
      const acts = [['Register a patient', 'register', 'register'], ['New call', 'new-incident', 'dispatch'], ['New logbook entry', 'new-log', 'log'], ['Start a code', 'code-start', 'code'], ['Schedule a case', 'new-case', 'or'], ['Add a person', 'user', 'settings'], ['Download a backup', 'backup', 'settings'], ['Sign out', 'sign-out', 'log']].filter((x) => MC.can(x[2]));
      MC.dialog({ title: 'Find', body: h`<input type="search" id="pal" class="search" autofocus placeholder="Name, MRN, bed, page or action" aria-label="Find" autocomplete="off"><div class="picks" id="palr"></div>`, onOpen: (d) => {
        const q = $('#pal', d), out = $('#palr', d); let sel = 0;
        const draw = () => {
          const t = q.value.toLowerCase().trim(), ok = (s) => s.toLowerCase().includes(t);
          const rows = [...(t && MC.sees('patients') ? MC.S.patients.filter((p) => ok(p.name) || p.mrn.includes(t) || ok((MC.bedOf(p) || {}).id || '-')).slice(0, 8).map((p) => [p.name, `${ui.who(p).__raw}, MRN ${p.mrn}, ${(MC.bedOf(p) || {}).id || (p.enc.status === 'discharged' ? 'discharged' : 'waiting')}`, '#/patient/' + p.id]) : []), ...acts.filter(([l]) => ok(l)).map(([l, x]) => [l, 'Action', x]), ...NAV.filter(([k, l]) => MC.sees(k) && ok(l)).map(([k, l]) => [l, 'Page', '#/' + k])];
          sel = Math.min(sel, Math.max(0, rows.length - 1));
          out.innerHTML = MC.out(rows.length ? rows.map(([l, s, go], i) => h`<button type="button" data-go="${go}" class="${i === sel ? 'on' : ''}"><span>${l}</span><small>${s}</small></button>`) : h`<p class="muted">Nothing matches.</p>`);
        };
        const go = (g) => { d.close(); if (g.startsWith('#')) location.hash = g; else A[g]({}); };
        q.addEventListener('input', () => { sel = 0; draw(); });
        q.addEventListener('keydown', (e) => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(0, sel + (e.key === 'ArrowDown' ? 1 : -1)); draw(); const s = $('.on', out); if (s) s.scrollIntoView({ block: 'nearest' }); } if (e.key === 'Enter') { e.preventDefault(); const s = $('.on', out); if (s) go(s.dataset.go); } });
        out.addEventListener('click', (e) => { const b = e.target.closest('[data-go]'); if (b) go(b.dataset.go); }); draw();
      } });
    },
  });

  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]');
    if (el) { if (el.dataset.act === 'skip') e.preventDefault(); if (!el.closest('dialog')) return A[el.dataset.act]({ ...el.dataset }, el); }
    if (document.body.classList.contains('nav-open') && !e.target.closest('.rail')) document.body.classList.remove('nav-open');
  });
  let deb; document.addEventListener('input', (e) => { const k = e.target.dataset.input; if (k) { MC.tab[k] = e.target.value; clearTimeout(deb); deb = setTimeout(MC.render, 120); } });
  document.addEventListener('change', (e) => { const k = e.target.dataset.change; if (!k) return; if (k === 'sim') { if (!MC.can('dispatch')) { e.target.checked = false; return MC.need('dispatch'); } MC.sim = e.target.checked; MC.toast(MC.sim ? 'Simulation on. It changes the data every few seconds.' : 'Simulation off'); } else { MC.tab[k] = e.target.value; MC.render(); } });
  document.addEventListener('submit', (e) => { if (e.target.dataset.form === 'cmd') { e.preventDefault(); MC.cmdSubmit($('#cmd')); } else if (e.target.closest('.gate')) { e.preventDefault(); MC.gateSubmit(e.target); } });
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); if (MC.user()) A.find(); }
    if (e.target.id === 'cmd') MC.cmdKey(e);
    if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(e.target.tagName) && $('#cmd')) { e.preventDefault(); $('#cmd').focus(); }
  });
  /* chart tooltips */
  const tip = $('#tip'), show = (e) => { const t = e.target.closest && e.target.closest('[data-tip]'); if (!t) { tip.hidden = true; return; } tip.textContent = t.dataset.tip; tip.hidden = false; const r = t.getBoundingClientRect(), w = tip.offsetWidth; tip.style.left = Math.max(6, Math.min(innerWidth - w - 6, r.left + r.width / 2 - w / 2)) + 'px'; tip.style.top = (r.top > 44 ? r.top + scrollY - tip.offsetHeight - 6 : r.bottom + scrollY + 6) + 'px'; };
  document.addEventListener('pointerover', show); document.addEventListener('focusin', show); window.addEventListener('hashchange', () => { tip.hidden = true; MC.hush(); MC.render(); });

  MC.applyTheme = window.MC_applyTheme;
  MC.resume(); MC.render();
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
