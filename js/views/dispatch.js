/* Computer-aided dispatch: incident queue, live map, units, and a typed command line. */
(() => {
  'use strict';
  const { h, raw, U, ui, field, dialog, commit, need, MIN } = MC, A = MC.actions, now = () => Date.now();
  const LABEL = { available: 'Available', dispatched: 'Dispatched', enroute: 'En route', onscene: 'On scene', transport: 'Transporting', athospital: 'At hospital', oos: 'Out of service' };
  const NEXT = { dispatched: 'enroute', enroute: 'onscene', onscene: 'transport', transport: 'athospital', athospital: 'available' };
  const STEPS = [['received', 'Call received'], ['dispatched', 'Dispatched'], ['enroute', 'En route'], ['onscene', 'On scene'], ['transport', 'Transporting'], ['athospital', 'At hospital'], ['toc', 'Handover'], ['closed', 'Closed']];
  const inc = (id) => MC.S.incidents.find((i) => i.id === id), unit = (id) => MC.S.units.find((u) => u.id === id);
  const open = () => MC.S.incidents.filter((i) => i.status === 'open').sort((a, b) => a.pri - b.pri || a.times.received - b.times.received);
  /* Positions are {lat, lng}. A missing position means "at the hospital"; it is null until that is set. */
  const home = (p) => p || MC.S.settings.hospital || null, placed = (i) => (i && i.lat !== undefined && i.lat !== null ? { lat: i.lat, lng: i.lng } : null);
  const km = (a, b) => { const r = Math.PI / 180, x = Math.sin((b.lat - a.lat) * r / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lng - a.lng) * r / 2) ** 2; return 12742 * Math.asin(Math.sqrt(x)); };
  /* Estimate only: straight line plus 30% for roads at 45 km/h, or direct at 200 km/h by air. */
  const eta = (a, b, air) => (a && b ? Math.max(1, Math.round(air ? 3 + km(a, b) / 200 * 60 : 1 + km(a, b) * 1.3 / 45 * 60)) : 0);
  const pos = (u) => { const a = home(u.from), b = home(u.to); if (!a || !b || !u.eta) return b; const k = Math.min(1, (now() - u.since) / (u.eta * MIN)); return { lat: a.lat + (b.lat - a.lat) * k, lng: a.lng + (b.lng - a.lng) * k }; };
  const rank = (i) => {
    const at = placed(i), cost = ({ u, m }) => (m || 0) + (i.pri <= 2 && u.type === 'BLS' ? 6 : 0) + (u.type === 'Helicopter' ? (i.pri === 1 ? 8 : 60) : 0);
    return MC.S.units.filter((u) => u.status === 'available' && u.type !== 'Supervisor').map((u) => ({ u, m: eta(pos(u), at, u.type === 'Helicopter') })).sort((a, b) => cost(a) - cost(b));
  };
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
    const scene = placed(i) || p, to = { enroute: scene, onscene: scene, transport: H || p, athospital: H || p, available: home(u.post) }[st] || p;
    const moving = ['enroute', 'transport', 'available'].includes(st), from = moving || st === 'oos' ? p : to;
    Object.assign(u, { status: st, since: t, from, to, eta: moving && from && to && km(from, to) > 0.05 ? eta(from, to, u.type === 'Helicopter') : 0 });
    if (!i) return;
    if (st !== 'available') { i.times[st] = i.times[st] || t; say(i, `${uid} ${LABEL[st].toLowerCase()}.`); return; }
    u.inc = null; i.units = i.units.filter((x) => x !== uid); i.hist.push(uid); say(i, `${uid} clear.`);
    if (!i.units.length) {
      if (i.times.onscene) { if (i.times.athospital) i.times.toc = i.times.toc || t; i.times.closed = t; i.status = 'closed'; } else { delete i.times.dispatched; delete i.times.enroute; }
    }
  };
  const create = (s, f) => { const n = ++s.seq.inc, i = { id: 'i' + n, n, type: f.type, pri: f.pri, lat: f.lat ?? null, lng: f.lng ?? null, where: f.where, caller: f.caller || '', patient: f.patient || '', status: 'open', times: { received: now() }, units: [], hist: [], log: [] }; say(i, f.text || 'Call received.'); s.incidents.push(i); return i; };
  MC.cad = { assign, setStatus, create, open, eta, pos, rank, NEXT, LABEL, km };
  const mine = (uid) => { const u = unit(uid), me = MC.user(); return !!u && !!me && MC.can('crew') && u.crew === me.id; };
  const may = (uid) => mine(uid) || need('dispatch');

  A['new-incident'] = (d) => {
    if (!need('dispatch')) return;
    let loc; const at = d.lat ? { lat: Number(d.lat), lng: Number(d.lng) } : null;
    dialog({ title: 'New call', submit: 'Open incident', wide: true, body: h`<div class="callgrid"><div class="stack">${field('Problem', 'type', { options: MC.CALLS.map(([n]) => n), autofocus: true })}${field('Priority', 'pri', { options: [[1, 'P1: life-threatening'], [2, 'P2: emergency'], [3, 'P3: urgent'], [4, 'P4: planned or low']], value: MC.CALLS[0][1] })}
      ${field('Address', 'where', { required: true, ph: 'Street, number, floor' })}${field('Patient', 'patient', { ph: '68 F, conscious' })}${field('Caller and phone', 'caller', {})}${field('What’s happening', 'text', { rows: 3 })}</div>${MC.LOC}</div>`,
      onOpen: (el) => { MC.$('[name=type]', el).addEventListener('change', (e) => { MC.$('[name=pri]', el).value = MC.CALLS.find((c) => c[0] === e.target.value)[1]; }); const w = MC.$('[name=where]', el); loc = MC.locator(el, { at, query: () => w.value, onPick: (n) => { w.value = n; } }); },
      onSubmit: (f) => { const i = commit('Incident opened', (r) => '#' + r.n, `P${f.pri} ${f.type}, ${f.where}`, (s) => create(s, { ...f, ...(loc.get() || {}), pri: Number(f.pri) })); if (!i) return false; MC.tab.inc = i.id; MC.render(); MC.mapGo(i); } });
  };
  A['map-click'] = (p) => {
    const id = MC.tab.placing; if (!id) { if (MC.can('dispatch')) A['new-incident'](p); return; }
    MC.tab.placing = null; commit('Incident placed on map', '#' + inc(id).n, `${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}`, () => { Object.assign(inc(id), p); });
  };
  A['inc-place'] = ({ id }) => { if (need('dispatch')) MC.placeDialog(`Location of #${inc(id).n}`, placed(inc(id)), inc(id).where, (p) => { commit('Incident placed on map', '#' + inc(id).n, `${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}`, () => { Object.assign(inc(id), p); MC.S.units.filter((u) => u.inc === id && u.status === 'onscene').forEach((u) => { u.from = u.to = p; }); }); MC.mapGo(p); }); };
  A['pick-inc'] = ({ id }) => { MC.tab.inc = id; MC.render(); MC.mapGo(placed(inc(id))); };
  A.assign = ({ unit: u, id }) => { if (need('dispatch')) commit('Unit dispatched', u, '#' + inc(id).n, (s) => assign(s, u, id)); };
  A['unit-next'] = ({ unit: u, to }) => { if (may(u)) commit('Unit status', u, LABEL[to], (s) => setStatus(s, u, to)); };
  A['unit-menu'] = ({ unit: id }) => {
    if (!need('dispatch')) return;
    const u = unit(id), opts = u.inc ? ['enroute', 'onscene', 'transport', 'athospital', 'available'] : ['available', 'oos'];
    dialog({ title: `${id}: ${LABEL[u.status]}`, submit: 'Set status', body: field('Status', 'st', { options: opts.map((o) => [o, o === 'available' && u.inc ? 'Clear, available' : LABEL[o]]), value: NEXT[u.status] || u.status }), onSubmit: (f) => A['unit-next']({ unit: id, to: f.st }) });
  };
  A['inc-note'] = ({ id }) => { if (inc(id).units.some(mine) || need('dispatch')) dialog({ title: `Add to #${inc(id).n}`, submit: 'Add', body: field('Update', 'text', { rows: 3, required: true }), onSubmit: (f) => { commit('Incident note', '#' + inc(id).n, f.text, () => say(inc(id), f.text)); } }); };
  A['inc-pri'] = ({ id }) => { if (need('dispatch')) dialog({ title: `Priority of #${inc(id).n}`, body: field('Priority', 'p', { options: [1, 2, 3, 4].map((n) => [n, 'P' + n]), value: inc(id).pri }), onSubmit: (f) => { commit('Priority changed', '#' + inc(id).n, `P${inc(id).pri} → P${f.p}`, () => { inc(id).pri = Number(f.p); say(inc(id), `Priority set to P${f.p}.`); }); } }); };
  A['inc-close'] = ({ id }) => {
    if (!need('dispatch')) return; const i = inc(id);
    if (i.units.length) return MC.toast(`Clear ${i.units.join(', ')} first.`, 'bad');
    dialog({ title: `Close #${i.n}`, submit: 'Close incident', body: field('Reason', 'why', { options: ['Resolved', 'Cancelled by caller', 'Duplicate call', 'Handled by another agency', 'No patient found'] }), onSubmit: (f) => { commit('Incident closed', '#' + i.n, f.why, () => { const x = inc(id); x.status = 'closed'; x.times.closed = now(); say(x, `Closed: ${f.why}.`); }); } });
  };

  /* ---------- typed commands ---------- */
  const HELP = 'A M2 1004 assign · EN M2 en route · OS on scene · TR transport · AH at hospital · AV clear · OOS out of service · N Chest pain / 4 Alder St new call · C 1004 text add note · X 1004 close · S 1004 select';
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
      const [type, where] = rest.join(' ').split('/').map((x) => x.trim()); if (!type || !where) return bad('Use: N problem / address. Example: N Chest pain / 4 Alder Street');
      const k = MC.CALLS.find(([n]) => n.toLowerCase().startsWith(type.toLowerCase())) || [type, 3];
      const i = commit('Incident opened', (r) => '#' + r.n, `P${k[1]} ${k[0]}, ${where}`, (s) => create(s, { type: k[0], pri: k[1], where })); if (i) MC.tab.inc = i.id; MC.render(); return true;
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

  const arr = (u) => u.eta && ['enroute', 'transport'].includes(u.status) ? h`<span class="muted small">ETA ${Math.max(0, Math.ceil(u.eta - (now() - u.since) / MIN))}m</span>` : '';

  const detail = (i) => {
    if (!i) return h`<section class="card">${ui.empty('Nothing selected', 'Pick an incident from the queue or the map.')}</section>`;
    return h`<section class="card incd"><h2>${ui.pri(i.pri)} #${i.n} ${i.type}</h2><p>${i.where}${i.patient && h`<br>${i.patient}`}${i.caller && h`<br><span class="muted">Caller: ${i.caller}</span>`}</p>
      <ol class="steps">${STEPS.map(([k, l]) => h`<li class="${i.times[k] ? 'done' : ''}"><b>${i.times[k] ? MC.time(i.times[k]) : '–'}</b>${l}</li>`)}</ol>
      ${i.status === 'open' && h`${!placed(i) && h`<p class="callout">Not on the map yet, so travel times can’t be worked out. ${ui.btn('inc-place', 'Set location', { id: i.id }, 'sm')}</p>`}<h3>${i.units.length ? 'Add a unit' : 'Closest units'}</h3><div class="recs">${rank(i).slice(0, 3).map(({ u, m }, k) => ui.btn('assign', h`${u.id} <small>${u.type}${m ? `, about ${m} min` : ''}</small>`, { unit: u.id, id: i.id }, k || i.units.length ? '' : 'primary'))}${!rank(i).length && h`<p class="crit">${MC.S.units.length ? 'No unit is available.' : 'No ambulances are set up. An administrator adds them in Settings.'}</p>`}</div>`}
      <h3>Log</h3><ul class="ilog">${[...i.log].reverse().map((l) => h`<li><time class="mono">${MC.time(l.at)}</time><span>${l.text}</span></li>`)}</ul>
      ${i.status === 'open' && h`<div class="actions">${ui.btn('inc-note', 'Add update', { id: i.id }, 'sm')}${ui.btn('inc-pri', 'Change priority', { id: i.id }, 'sm')}${placed(i) && ui.btn('inc-place', 'Move on map', { id: i.id }, 'sm')}${!i.units.length && ui.btn('inc-close', 'Close incident', { id: i.id }, 'sm ghost')}</div>`}</section>`;
  };

  MC.views.dispatch = () => {
    const cq = (MC.tab.iq || '').toLowerCase().trim(), list = open(), show = MC.tab.incs || 'open', closed = MC.S.incidents.filter((i) => i.status === 'closed').filter((i) => !cq || `${i.n} ${i.ref || ''} ${i.type} ${i.where} ${i.patient}`.toLowerCase().includes(cq)).sort((a, b) => b.times.closed - a.times.closed).slice(0, 50), rows = show === 'open' ? list : closed;
    const H = MC.S.settings.hospital, sel = inc(MC.tab.inc) || list.find((i) => !i.units.length) || list[0], order = ['dispatched', 'enroute', 'onscene', 'transport', 'athospital', 'available', 'oos']; MC.tab.sel = sel && sel.id;
    return h`${ui.head('Dispatch', `${list.filter((i) => !i.units.length).length} waiting for a unit, ${MC.S.units.filter((u) => u.status === 'available').length} units available`, h`${MC.S.demo && h`<label class="switch"><input type="checkbox" data-change="sim"${raw(MC.sim ? ' checked' : '')}><span>Simulate activity</span></label>`}${ui.btn('new-incident', 'New call', {}, 'primary')}`)}
      ${!H && h`<p class="callout">The hospital’s location isn’t set, so the map can’t centre on it. ${MC.can('settings') ? ui.btn('hospital-place', 'Set location', {}, 'sm') : 'Ask an administrator to set it.'}</p>`}<div class="cad"><section class="card flush q"><div class="ch">${ui.seg('incs', show, [['open', `Open ${list.length}`], ['closed', 'Closed']])}</div>${show === 'closed' && h`<div class="iq"><input id="iq" type="search" placeholder="Find a closed call" aria-label="Find a closed call" value="${MC.tab.iq || ''}" data-input="iq"></div>`}<ul class="queue">${rows.map((i) => h`<li><button type="button" data-act="pick-inc" data-id="${i.id}" class="p${i.pri} ${sel && sel.id === i.id ? 'on' : ''}">${ui.pri(i.pri)}<span class="qi"><b>${i.type}</b><small>${i.where}</small><small class="${i.units.length || i.status === 'closed' ? 'muted' : 'crit'}">#${i.n} ${i.units.join(', ') || (i.status === 'closed' ? i.hist.join(', ') : 'No unit assigned')}</small></span>${i.status === 'open' ? ui.since(i.times.received, 'mono', i.units.length ? 0 : 2, i.units.length ? 0 : 5) : h`<span class="mono small">${MC.time(i.times.closed)}</span>`}</button></li>`)}${!rows.length && h`<li>${ui.empty('No incidents', 'New calls appear here.')}</li>`}</ul></section>
      <div class="mid"><section class="card flush mapcard"><div id="map" class="mapslot"></div>${ui.btn('map-fit', 'Show everything', {}, 'sm fit')}</section>
        <form class="cmd" data-form="cmd"><label for="cmd">Command</label><input id="cmd" data-keep autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="${MC.S.units.length ? `A ${MC.S.units[0].id} ${list.length ? list[0].n : 1001}   (? for help)` : '? for help'}"><button class="btn sm">Run</button></form>${detail(sel)}</div>
      <section class="card flush u"><div class="ch"><h2>Units</h2></div><ul class="units">${[...MC.S.units].sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status)).map((u) => { const i = u.inc && inc(u.inc), n = NEXT[u.status]; return h`<li class="${u.status}"><div class="uh"><button type="button" class="linkish" data-act="unit-menu" data-unit="${u.id}"><b>${u.id}</b></button> <small>${u.type}</small>${ui.since(u.since, 'mono')}</div><div class="us"><span class="st-dot"></span>${u.status === 'available' && u.eta && now() - u.since < u.eta * MIN ? 'Available, returning' : LABEL[u.status]} ${i && h`<a href="#/dispatch" data-act="pick-inc" data-id="${i.id}">#${i.n}</a>`} ${arr(u)}${n && ui.btn('unit-next', n === 'available' ? 'Clear unit' : 'Mark ' + LABEL[n].toLowerCase(), { unit: u.id, to: n }, 'sm')}</div></li>`; })}${!MC.S.units.length && h`<li>${ui.empty('No ambulances yet', MC.can('settings') ? 'Add your first unit to start dispatching.' : 'An administrator adds them in Settings.', MC.can('settings') && ui.btn('add-unit', 'Add an ambulance', {}, 'sm primary'))}</li>`}</ul></section></div>`;
  };

  /* Optional simulation for demos and training: one step every few seconds, in this tab only. */
  MC.simStep = () => {
    const as = { name: 'Simulator', role: 'system' }, busy = MC.S.units.filter((u) => NEXT[u.status] && now() - u.since > 12000), r = Math.random();
    const wait = open().find((i) => !i.units.length && now() - i.times.received > 15000);
    if (wait && r < 0.5 && rank(wait)[0]) { const u = rank(wait)[0].u.id; commit('Unit dispatched', u, '#' + wait.n, (s) => assign(s, u, wait.id), { as }); } else if (busy.length && r < 0.85) { const u = busy[Math.floor(Math.random() * busy.length)], to = NEXT[u.status]; commit('Unit status', u.id, LABEL[to], (s) => setStatus(s, u.id, to), { as }); } else if (open().length < 7) {
      const c = MC.CALLS[Math.floor(Math.random() * MC.CALLS.length)], where = ['Alder Street', 'Quayside', 'Mill Lane', 'Station Road', 'Foundry Way'][Math.floor(Math.random() * 5)] + ' ' + Math.ceil(Math.random() * 180);
      commit('Incident opened', (i) => '#' + i.n, `P${c[1]} ${c[0]}, ${where}`, (s) => Object.assign(create(s, { type: c[0], pri: c[1], ...(MC.S.settings.hospital ? { lat: MC.S.settings.hospital.lat + (Math.random() - 0.5) * 0.09, lng: MC.S.settings.hospital.lng + (Math.random() - 0.5) * 0.14 } : {}), where }), { demo: true }), { as });
    }
  };

  /* ---------- the crew's own screen ---------- */
  A['crew-on'] = ({ unit: id }) => { if (!MC.can('crew')) return need('crew'); const me = MC.user().id; commit('Crew signed on', id, '', () => { const u = unit(id); if (u.crew && u.crew !== me && MC.S.users.some((x) => x.id === u.crew && x.active)) throw new Error(`${id} already has a crew`); MC.S.units.forEach((x) => { if (x.crew === me) x.crew = null; }); u.crew = me; if (u.status === 'oos') setStatus(MC.S, id, 'available'); }); };
  A['crew-off'] = ({ unit: id }) => { if (unit(id).inc) return MC.toast('Clear the call before signing off.', 'bad'); commit('Crew signed off', id, '', (s) => { unit(id).crew = null; setStatus(s, id, 'oos'); }); };
  MC.views.unit = () => {
    const me = MC.user(), u = MC.S.units.find((x) => x.crew === me.id);
    if (!u) return h`${ui.head('Sign on to a unit', 'Pick the ambulance you’re working on this shift.')}${MC.S.units.length ? h`<div class="pickunits">${MC.S.units.map((x) => { const by = x.crew && U(x.crew); return h`<button type="button" data-act="crew-on" data-unit="${x.id}"${raw(by ? ' disabled' : '')}><b>${x.id}</b><small>${x.type}. ${by ? 'Crew: ' + by : LABEL[x.status]}</small></button>`; })}</div>` : ui.empty('No ambulances yet', 'An administrator adds them in Settings.')}`;
    const i = u.inc && inc(u.inc), n = NEXT[u.status], at = placed(i), dest = ['transport', 'athospital'].includes(u.status) ? MC.S.settings.hospital : at;
    return h`${ui.head(u.id, h`${u.type}. ${LABEL[u.status]} for ${ui.since(u.since)}`, !i && ui.btn('crew-off', 'Sign off unit', { unit: u.id }))}
      ${i ? h`<div class="crew"><section class="card"><h2>${ui.pri(i.pri)} #${i.n} ${i.type}</h2><p class="addr">${i.where}</p>${i.patient && h`<p>${i.patient}</p>`}${i.caller && h`<p class="muted">Caller: ${i.caller}</p>`}<div class="actions">${dest && h`<a class="btn" target="_blank" rel="noreferrer" href="https://www.google.com/maps/dir/?api=1&destination=${dest.lat},${dest.lng}">Directions</a>`}${ui.btn('inc-note', 'Add update', { id: i.id })}</div></section>
        ${ui.btn('unit-next', n === 'available' ? 'Clear, available' : 'Mark ' + LABEL[n].toLowerCase(), { unit: u.id, to: n }, 'primary huge')}${u.status === 'onscene' && ui.btn('unit-next', 'Clear without transport', { unit: u.id, to: 'available' }, 'huge')}
        <section class="card"><h2>Updates</h2><ul class="ilog">${[...i.log].reverse().map((l) => h`<li><time class="mono">${MC.time(l.at)}</time><span>${l.text}</span></li>`)}</ul></section></div>` : h`<section class="card">${ui.empty(u.status === 'oos' ? 'Out of service' : 'No call assigned', 'Calls appear here as soon as dispatch assigns one.')}</section>`}`;
  };
})();
