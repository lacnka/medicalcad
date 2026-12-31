/* Computer-aided dispatch: incident queue, live map, units, and a typed command line. */
(() => {
  'use strict';
  const { h, raw, U, ui, field, dialog, commit, need, MIN } = MC, A = MC.actions, now = () => Date.now();
  const LABEL = { available: 'Available', dispatched: 'Dispatched', enroute: 'En route', onscene: 'On scene', transport: 'Transporting', athospital: 'At hospital', oos: 'Out of service' };
  const NEXT = { dispatched: 'enroute', enroute: 'onscene', onscene: 'transport', transport: 'athospital', athospital: 'available' };
  const STEPS = [['received', 'Call received'], ['dispatched', 'Dispatched'], ['enroute', 'En route'], ['onscene', 'On scene'], ['transport', 'Transporting'], ['athospital', 'At hospital'], ['toc', 'Handover'], ['closed', 'Closed']];
  const inc = (id) => MC.S.incidents.find((i) => i.id === id), unit = (id) => MC.S.units.find((u) => u.id === id);
  const open = () => MC.S.incidents.filter((i) => i.status === 'open').sort((a, b) => a.pri - b.pri || a.times.received - b.times.received);
  const eta = (a, b, air) => Math.max(1, Math.round(air ? 2 + Math.hypot(a.x - b.x, a.y - b.y) * 0.08 : 1 + (Math.abs(a.x - b.x) + Math.abs(a.y - b.y)) * 0.2));
  const pos = (u) => {
    if (!u.eta) return u.to;
    const k = Math.min(1, (now() - u.since) / (u.eta * MIN)), dx = u.to.x - u.from.x, dy = u.to.y - u.from.y;
    if (u.type === 'Helicopter') return { x: u.from.x + dx * k, y: u.from.y + dy * k };
    const L = Math.abs(dx) + Math.abs(dy), go = L * k, gx = Math.min(go, Math.abs(dx)); // along the street grid: across, then up or down
    return { x: u.from.x + Math.sign(dx) * gx, y: u.from.y + Math.sign(dy) * (go - gx) };
  };
  const sq = (x, y) => 'ABCDEFGHIJKL'[Math.min(11, Math.max(0, Math.floor(x / 10)))] + (Math.min(5, Math.max(0, Math.floor(y / 12))) + 1);
  const unsq = (t) => { const m = /^([A-L])([1-6])$/i.exec(t.trim()); return m && { x: 'ABCDEFGHIJKL'.indexOf(m[1].toUpperCase()) * 10 + 5, y: (Number(m[2]) - 1) * 12 + 6 }; };
  const rank = (i) => MC.S.units.filter((u) => u.status === 'available' && u.type !== 'Supervisor').map((u) => ({ u, m: eta(pos(u), i, u.type === 'Helicopter') })).sort((a, b) => (a.m + (i.pri <= 2 && a.u.type === 'BLS' ? 6 : 0) + (a.u.type === 'Helicopter' ? (i.pri === 1 ? 8 : 60) : 0)) - (b.m + (i.pri <= 2 && b.u.type === 'BLS' ? 6 : 0) + (b.u.type === 'Helicopter' ? (i.pri === 1 ? 8 : 60) : 0)));
  const say = (i, text, by) => i.log.push({ at: now(), by: by || (MC.user() || {}).id || '', text });

  /* State changes (called inside commit) */
  const assign = (s, uid, iid) => {
    const u = unit(uid), i = inc(iid), p = pos(u);
    if (u.status !== 'available') throw new Error(`${uid} is not available`);
    Object.assign(u, { status: 'dispatched', since: now(), inc: iid, from: p, to: p, eta: 0 });
    i.units.push(uid); i.times.dispatched = i.times.dispatched || now(); say(i, `${uid} dispatched.`);
  };
  const setStatus = (s, uid, st) => {
    const u = unit(uid), i = u.inc && inc(u.inc), p = pos(u), t = now(), H = s.settings.hospital;
    if (u.status === st) return;
    if (!i && !['available', 'oos'].includes(st)) throw new Error(`${uid} has no incident`);
    if (i && st === 'oos') throw new Error(`clear ${uid} from #${i.n} first`);
    const to = { enroute: i, onscene: i, transport: H, athospital: H, available: u.post }[st] || p;
    const moving = ['enroute', 'transport', 'available'].includes(st), from = moving || st === 'oos' ? p : to;
    Object.assign(u, { status: st, since: t, from: { x: from.x, y: from.y }, to: { x: to.x, y: to.y }, eta: moving && (from.x !== to.x || from.y !== to.y) ? eta(from, to, u.type === 'Helicopter') : 0 });
    if (!i) return;
    if (st !== 'available') { i.times[st] = i.times[st] || t; say(i, `${uid} ${LABEL[st].toLowerCase()}.`); return; }
    u.inc = null; i.units = i.units.filter((x) => x !== uid); i.hist.push(uid); say(i, `${uid} clear.`);
    if (!i.units.length) {
      if (i.times.onscene) { if (i.times.athospital) i.times.toc = i.times.toc || t; i.times.closed = t; i.status = 'closed'; } else { delete i.times.dispatched; delete i.times.enroute; }
    }
  };
  const create = (s, f) => { const n = ++s.seq.inc, i = { id: 'i' + n, n, type: f.type, pri: f.pri, x: f.x, y: f.y, where: f.where, caller: f.caller || '', patient: f.patient || '', status: 'open', times: { received: now() }, units: [], hist: [], log: [] }; say(i, f.text || 'Call received.'); s.incidents.push(i); return i; };
  MC.cad = { assign, setStatus, create, open, eta, pos, rank, NEXT, LABEL, sq };

  A['new-incident'] = (d) => {
    if (!need('dispatch')) return;
    const x = d.x ? Number(d.x) : null;
    dialog({ title: 'New call', submit: 'Open incident', wide: true, body: h`<div class="grid2">${field('Problem', 'type', { options: MC.CALLS.map(([n]) => n), autofocus: true })}${field('Priority', 'pri', { options: [[1, 'P1: life-threatening'], [2, 'P2: emergency'], [3, 'P3: urgent'], [4, 'P4: planned or low']], value: MC.CALLS[0][1] })}
      ${field('Address', 'where', { required: true, ph: 'Alder Street 44' })}${field('Map square', 'sq', { required: true, value: x === null ? '' : sq(x, Number(d.y)), ph: 'D3', maxlength: 2, hint: 'A1 to L6. Clicking the map fills this in.' })}
      ${field('Patient', 'patient', { ph: '68 F, conscious' })}${field('Caller and phone', 'caller', {})}</div>${field('What’s happening', 'text', { rows: 3 })}`,
      onOpen: (el) => MC.$('[name=type]', el).addEventListener('change', (e) => { MC.$('[name=pri]', el).value = MC.CALLS.find((c) => c[0] === e.target.value)[1]; }),
      onSubmit: (f, { fail }) => {
        const p = unsq(f.sq); if (!p) return fail('Map square must be a letter A to L and a number 1 to 6, such as D3.');
        const at = x !== null && sq(x, Number(d.y)) === f.sq.toUpperCase() ? { x, y: Number(d.y) } : p;
        const i = commit('Incident opened', (r) => '#' + r.n, `P${f.pri} ${f.type}, ${f.where}`, (s) => create(s, { ...f, ...at, pri: Number(f.pri) })); if (i) { MC.tab.inc = i.id; MC.render(); }
      } });
  };
  A['pick-inc'] = ({ id }) => { MC.tab.inc = id; MC.render(); };
  A.assign = ({ unit: u, id }) => { if (need('dispatch')) commit('Unit dispatched', u, '#' + inc(id).n, (s) => assign(s, u, id)); };
  A['unit-next'] = ({ unit: u, to }) => { if (need('dispatch')) commit('Unit status', u, LABEL[to], (s) => setStatus(s, u, to)); };
  A['unit-menu'] = ({ unit: id }) => {
    if (!need('dispatch')) return;
    const u = unit(id), opts = u.inc ? ['enroute', 'onscene', 'transport', 'athospital', 'available'] : ['available', 'oos'];
    dialog({ title: `${id}: ${LABEL[u.status]}`, submit: 'Set status', body: field('Status', 'st', { options: opts.map((o) => [o, o === 'available' && u.inc ? 'Clear, available' : LABEL[o]]), value: NEXT[u.status] || u.status }), onSubmit: (f) => A['unit-next']({ unit: id, to: f.st }) });
  };
  A['inc-note'] = ({ id }) => { if (need('dispatch')) dialog({ title: `Add to #${inc(id).n}`, submit: 'Add', body: field('Update', 'text', { rows: 3, required: true }), onSubmit: (f) => { commit('Incident note', '#' + inc(id).n, f.text, () => say(inc(id), f.text)); } }); };
  A['inc-pri'] = ({ id }) => { if (need('dispatch')) dialog({ title: `Priority of #${inc(id).n}`, body: field('Priority', 'p', { options: [1, 2, 3, 4].map((n) => [n, 'P' + n]), value: inc(id).pri }), onSubmit: (f) => { commit('Priority changed', '#' + inc(id).n, `P${inc(id).pri} → P${f.p}`, () => { inc(id).pri = Number(f.p); say(inc(id), `Priority set to P${f.p}.`); }); } }); };
  A['inc-close'] = ({ id }) => {
    if (!need('dispatch')) return; const i = inc(id);
    if (i.units.length) return MC.toast(`Clear ${i.units.join(', ')} first.`, 'bad');
    dialog({ title: `Close #${i.n}`, submit: 'Close incident', body: field('Reason', 'why', { options: ['Resolved', 'Cancelled by caller', 'Duplicate call', 'Handled by another agency', 'No patient found'] }), onSubmit: (f) => { commit('Incident closed', '#' + i.n, f.why, () => { const x = inc(id); x.status = 'closed'; x.times.closed = now(); say(x, `Closed: ${f.why}.`); }); } });
  };

  /* ---------- typed commands ---------- */
  const HELP = 'A M2 1004 assign · EN M2 en route · OS on scene · TR transport · AH at hospital · AV clear · OOS out of service · N D3 Chest pain / Alder St 4 new call · C 1004 text add note · X 1004 close · S 1004 select';
  const hist = []; let hi = 0;
  const run = (line) => {
    const [c0, ...rest] = line.trim().split(/\s+/), c = (c0 || '').toUpperCase(), bad = (m) => { MC.toast(m, 'bad'); return false; };
    const ST = { EN: 'enroute', OS: 'onscene', TR: 'transport', AH: 'athospital', AV: 'available', OOS: 'oos' };
    if (c === '?' || c === 'HELP') { MC.toast(HELP, 'bad'); return true; }
    if (!need('dispatch')) return false;
    const findInc = (n) => MC.S.incidents.find((i) => String(i.n) === String(n || '').replace('#', '') && i.status === 'open');
    if (ST[c] || c === 'A') {
      const u = unit((rest[0] || '').toUpperCase()); if (!u) return bad(`No unit called “${rest[0] || ''}”. Units: ${MC.S.units.map((x) => x.id).join(', ')}.`);
      if (c === 'A') { const i = rest[1] ? findInc(rest[1]) : MC.tab.inc && inc(MC.tab.inc); if (!i || i.status !== 'open') return bad('No open incident with that number.'); A.assign({ unit: u.id, id: i.id }); MC.tab.inc = i.id; } else A['unit-next']({ unit: u.id, to: ST[c] });
      return true;
    }
    if (c === 'N') {
      const p = unsq(rest[0] || ''), [type, where] = rest.slice(1).join(' ').split('/').map((x) => x.trim());
      if (!p || !type) return bad('Use: N square problem / address. Example: N D3 Chest pain / Alder Street 4');
      const k = MC.CALLS.find(([n]) => n.toLowerCase().startsWith(type.toLowerCase())) || [type, 3];
      const i = commit('Incident opened', (r) => '#' + r.n, `P${k[1]} ${k[0]}, ${where || 'square ' + rest[0]}`, (s) => create(s, { type: k[0], pri: k[1], ...p, where: where || 'Square ' + rest[0].toUpperCase() })); if (i) MC.tab.inc = i.id; MC.render(); return true;
    }
    if (['C', 'X', 'S'].includes(c)) {
      const i = findInc(rest[0]); if (!i) return bad('No open incident with that number.');
      if (c === 'S') A['pick-inc'](i); else if (c === 'X') A['inc-close'](i); else { const t = rest.slice(1).join(' '); if (!t) return bad('Add the text after the number.'); commit('Incident note', '#' + i.n, t, () => say(inc(i.id), t)); }
      return true;
    }
    return bad(`Unknown command “${c0}”. Type ? for the list.`);
  };
  MC.cmdSubmit = (inp) => { const v = inp.value; if (!v.trim()) return; if (run(v)) { hist.push(v); hi = hist.length; const el = MC.$('#cmd'); if (el) el.value = ''; } };
  MC.cmdKey = (e) => { if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return; hi = Math.max(0, Math.min(hist.length, hi + (e.key === 'ArrowUp' ? -1 : 1))); e.target.value = hist[hi] || ''; e.preventDefault(); };

  /* ---------- map ---------- */
  const map = (sel) => {
    const H = MC.S.settings.hospital;
    return h`<svg class="map" id="map" viewBox="0 0 120 72" role="img" aria-label="Schematic map of units and open incidents">
      <rect class="land" width="120" height="72"/><path class="park" d="M42 26h16v10H42zM96 48h14v12H96z"/><path class="water" d="M0 66C20 58 30 64 46 56S70 48 84 50 108 34 120 30"/>
      ${Array.from({ length: 11 }, (_, i) => h`<line class="st ${i % 3 === 1 ? 'main' : ''}" x1="${(i + 1) * 10}" x2="${(i + 1) * 10}" y1="0" y2="72"/>`)}${Array.from({ length: 5 }, (_, i) => h`<line class="st ${i % 2 ? 'main' : ''}" y1="${(i + 1) * 12}" y2="${(i + 1) * 12}" x1="0" x2="120"/>`)}
      ${Array.from({ length: 12 }, (_, i) => h`<text class="gl" x="${i * 10 + 5}" y="2.600">${'ABCDEFGHIJKL'[i]}</text>`)}${Array.from({ length: 6 }, (_, i) => h`<text class="gl" x="1.500" y="${i * 12 + 7}">${i + 1}</text>`)}
      <g class="hosp" transform="translate(${H.x} ${H.y})"><rect x="-2.600" y="-2.600" width="5.200" height="5.200" rx=".8"/><path d="M0-1.600V1.600M-1.600 0H1.600"/></g>
      ${open().map((i) => h`<g class="mi p${i.pri} ${i.id === sel ? 'on' : ''}" transform="translate(${i.x} ${i.y})" data-act="pick-inc" data-id="${i.id}" data-tip="#${i.n} P${i.pri} ${i.type}">${!i.units.length && h`<circle class="ping" r="3"/>`}<path d="M0-2.700L2.700 0 0 2.700-2.700 0z"/><text y=".75">${i.pri}</text></g>`)}
      ${MC.S.units.map((u, n) => { const p = pos(u), under = MC.S.units.slice(0, n).filter((o) => { const q = pos(o); return Math.abs(q.x - p.x) < 5 && Math.abs(q.y - p.y) < 1.5; }).length; return h`<g class="mu ${u.status}" data-unit="${u.id}" transform="translate(${p.x.toFixed(2)} ${p.y.toFixed(2)})" data-tip="${u.id} ${LABEL[u.status]}"><circle r="1.500"/><text x="2.100" y="${0.8 + under * 2.3}">${u.id}</text></g>`; })}</svg>`;
  };
  MC.tickMap = () => document.querySelectorAll('.mu').forEach((g) => { const u = unit(g.dataset.unit); if (u) { const p = pos(u); g.setAttribute('transform', `translate(${p.x.toFixed(2)} ${p.y.toFixed(2)})`); } });
  MC.mapClick = (e) => { const s = e.target.closest('#map'); if (!s || e.target.closest('.mi')) return; const m = s.getScreenCTM(), x = (e.clientX - m.e) / m.a, y = (e.clientY - m.f) / m.d; if (x >= 0 && y >= 0 && x <= 120 && y <= 72) A['new-incident']({ x, y }); };
  const arr = (u) => u.eta && ['enroute', 'transport'].includes(u.status) ? h`<span class="muted small">ETA ${Math.max(0, Math.ceil(u.eta - (now() - u.since) / MIN))}m</span>` : '';

  const detail = (i) => {
    if (!i) return h`<section class="card">${ui.empty('Nothing selected', 'Pick an incident from the queue or the map.')}</section>`;
    return h`<section class="card incd"><h2>${ui.pri(i.pri)} #${i.n} ${i.type}</h2><p>${i.where} <span class="muted">square ${sq(i.x, i.y)}</span>${i.patient && h`<br>${i.patient}`}${i.caller && h`<br><span class="muted">Caller: ${i.caller}</span>`}</p>
      <ol class="steps">${STEPS.map(([k, l]) => h`<li class="${i.times[k] ? 'done' : ''}"><b>${i.times[k] ? MC.time(i.times[k]) : '–'}</b>${l}</li>`)}</ol>
      ${i.status === 'open' && h`<h3>${i.units.length ? 'Add a unit' : 'Closest units'}</h3><div class="recs">${rank(i).slice(0, 3).map(({ u, m }, k) => ui.btn('assign', h`${u.id} <small>${u.type}, ${m} min</small>`, { unit: u.id, id: i.id }, k || i.units.length ? '' : 'primary'))}${!rank(i).length && h`<p class="crit">No unit is available.</p>`}</div>`}
      <h3>Log</h3><ul class="ilog">${[...i.log].reverse().map((l) => h`<li><time class="mono">${MC.time(l.at)}</time><span>${l.text}</span></li>`)}</ul>
      ${i.status === 'open' && h`<div class="actions">${ui.btn('inc-note', 'Add update', { id: i.id }, 'sm')}${ui.btn('inc-pri', 'Change priority', { id: i.id }, 'sm')}${!i.units.length && ui.btn('inc-close', 'Close incident', { id: i.id }, 'sm ghost')}</div>`}</section>`;
  };

  MC.views.dispatch = () => {
    const list = open(), show = MC.tab.incs || 'open', closed = MC.S.incidents.filter((i) => i.status === 'closed').sort((a, b) => b.times.closed - a.times.closed).slice(0, 30), rows = show === 'open' ? list : closed;
    const sel = inc(MC.tab.inc) || list.find((i) => !i.units.length) || list[0], order = ['dispatched', 'enroute', 'onscene', 'transport', 'athospital', 'available', 'oos'];
    return h`${ui.head('Dispatch', `${list.filter((i) => !i.units.length).length} waiting for a unit, ${MC.S.units.filter((u) => u.status === 'available').length} units available`, h`<label class="switch"><input type="checkbox" data-change="sim"${raw(MC.sim ? ' checked' : '')}><span>Simulate activity</span></label>${ui.btn('new-incident', 'New call', {}, 'primary')}`)}
      <div class="cad"><section class="card flush q"><div class="ch">${ui.seg('incs', show, [['open', `Open ${list.length}`], ['closed', 'Closed']])}</div><ul class="queue">${rows.map((i) => h`<li><button type="button" data-act="pick-inc" data-id="${i.id}" class="p${i.pri} ${sel && sel.id === i.id ? 'on' : ''}">${ui.pri(i.pri)}<span class="qi"><b>${i.type}</b><small>${i.where}</small><small class="${i.units.length || i.status === 'closed' ? 'muted' : 'crit'}">#${i.n} ${i.units.join(', ') || (i.status === 'closed' ? i.hist.join(', ') : 'No unit assigned')}</small></span>${i.status === 'open' ? ui.since(i.times.received, 'mono', i.units.length ? 0 : 2, i.units.length ? 0 : 5) : h`<span class="mono small">${MC.time(i.times.closed)}</span>`}</button></li>`)}${!rows.length && h`<li>${ui.empty('No incidents', 'New calls appear here.')}</li>`}</ul></section>
      <div class="mid"><section class="card flush mapcard">${map(sel && sel.id)}</section>
        <form class="cmd" data-form="cmd"><label for="cmd">Command</label><input id="cmd" data-keep autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="A M2 1021   (? for help)"><button class="btn sm">Run</button></form>${detail(sel)}</div>
      <section class="card flush u"><div class="ch"><h2>Units</h2></div><ul class="units">${[...MC.S.units].sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status)).map((u) => { const i = u.inc && inc(u.inc), n = NEXT[u.status]; return h`<li class="${u.status}"><div class="uh"><button type="button" class="linkish" data-act="unit-menu" data-unit="${u.id}"><b>${u.id}</b></button> <small>${u.type}</small>${ui.since(u.since, 'mono')}</div><div class="us"><span class="st-dot"></span>${u.status === 'available' && u.eta && now() - u.since < u.eta * MIN ? 'Available, returning' : LABEL[u.status]} ${i && h`<a href="#/dispatch" data-act="pick-inc" data-id="${i.id}">#${i.n}</a>`} ${arr(u)}${n && ui.btn('unit-next', n === 'available' ? 'Clear unit' : 'Mark ' + LABEL[n].toLowerCase(), { unit: u.id, to: n }, 'sm')}</div></li>`; })}</ul></section></div>`;
  };

  /* Optional simulation for demos and training: one step every few seconds, in this tab only. */
  MC.simStep = () => {
    const as = { name: 'Simulator', role: 'system' }, busy = MC.S.units.filter((u) => NEXT[u.status] && now() - u.since > 12000), r = Math.random();
    const wait = open().find((i) => !i.units.length && now() - i.times.received > 15000);
    if (wait && r < 0.5 && rank(wait)[0]) { const u = rank(wait)[0].u.id; commit('Unit dispatched', u, '#' + wait.n, (s) => assign(s, u, wait.id), { as }); } else if (busy.length && r < 0.85) { const u = busy[Math.floor(Math.random() * busy.length)], to = NEXT[u.status]; commit('Unit status', u.id, LABEL[to], (s) => setStatus(s, u.id, to), { as }); } else if (open().length < 7) {
      const c = MC.CALLS[Math.floor(Math.random() * MC.CALLS.length)], where = ['Alder Street', 'Quayside', 'Mill Lane', 'Station Road', 'Foundry Way'][Math.floor(Math.random() * 5)] + ' ' + Math.ceil(Math.random() * 180);
      commit('Incident opened', (i) => '#' + i.n, `P${c[1]} ${c[0]}, ${where}`, (s) => create(s, { type: c[0], pri: c[1], x: 6 + Math.random() * 108, y: 6 + Math.random() * 60, where }), { as });
    }
  };
})();
