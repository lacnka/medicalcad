/* Order entry, results, medication administration and the department worklist. */
(() => {
  'use strict';
  const { h, raw, P, U, ui, field, check, dialog, commit, need, can, MIN, HOUR } = MC, A = MC.actions;
  const O = (id, oid) => P(id).orders.find((o) => o.id === oid), now = () => Date.now();

  A.order = ({ id }) => {
    if (!need('order')) return;
    const p = P(id), basket = [];
    const all = [...Object.keys(MC.LABS).map((n) => ['lab', n]), ...MC.IMAGING.map((n) => ['img', n]), ...MC.MEDS.map((m) => ['med', m.name]), ...MC.NURSING.map((n) => ['nurs', n])];
    const KIND = { lab: 'Lab', img: 'Imaging', med: 'Medication', nurs: 'Nursing' };
    const add = (type, name) => {
      if (basket.some((b) => b.name === name)) return;
      const m = type === 'med' ? MC.med(name) || { dose: '', route: 'PO', freq: 'once', tags: [], high: false } : {};
      basket.push({ type, name, dose: m.dose, route: m.route, freq: m.freq, tags: m.tags, high: m.high, reason: '' });
    };
    const checks = (b) => MC.checkMed({ ...p, orders: [...p.orders, ...basket.filter((x) => x !== b && x.type === 'med').map((x) => ({ ...x, status: 'active' }))] }, b.name, b.tags);
    dialog({
      title: `Orders: ${p.name}`, submit: can('sign') ? 'Sign orders' : 'Place for co-signature', wide: true,
      body: h`<div class="orderbox"><div><p class="lab">Order sets</p><div class="sets">${Object.entries(MC.SETS).map(([n, s]) => h`<button type="button" data-set="${n}"><b>${n}</b><small>${s.why}</small></button>`)}</div>
        <label class="field"><span class="lab">Find an order</span><input type="search" id="oq" autofocus placeholder="Troponin, CT head, ceftriaxone…" autocomplete="off"></label><div class="picks" id="picks"></div></div>
        <div><div class="grid2">${field('Priority', 'priority', { options: ['Routine', 'STAT'], value: p.enc.esi <= 2 ? 'STAT' : 'Routine' })}<p class="small muted">Allergies: ${p.allergies.map((a) => a.name).join(', ') || (p.nka ? 'none known' : 'not recorded')}<br>Weight: ${p.weight ? p.weight + ' kg' : 'not recorded'}</p></div><div id="basket"></div></div></div>`,
      onOpen: (d) => {
        const picks = MC.$('#picks', d), bk = MC.$('#basket', d), q = MC.$('#oq', d);
        const drawPicks = () => {
          const t = q.value.trim().toLowerCase(), hit = t ? all.filter(([, n]) => n.toLowerCase().includes(t)).slice(0, 12) : [];
          picks.innerHTML = MC.out(h`${hit.map(([k, n]) => h`<button type="button" data-k="${k}" data-n="${n}"><span>${n}</span><small>${KIND[k]}</small></button>`)}${t.length > 2 && !hit.some(([, n]) => n.toLowerCase() === t) && h`<button type="button" data-k="nurs" data-n="${q.value.trim()}"><span>Add “${q.value.trim()}”</span><small>Written instruction</small></button><button type="button" data-k="med" data-n="${q.value.trim()}"><span>Add “${q.value.trim()}”</span><small>Unlisted medication</small></button>`}`);
        };
        const draw = () => {
          bk.innerHTML = MC.out(basket.length ? basket.map((b, i) => {
            const c = b.type === 'med' ? checks(b) : null;
            return h`<div class="bitem ${c && c.stop.length ? 'stop' : ''}"><div class="bh"><strong>${b.name}</strong> ${b.high && ui.tag('High alert', 'warn')}<button type="button" class="iconbtn" data-rm="${i}" aria-label="Remove ${b.name}">${MC.icon('x')}</button></div>
              ${b.type === 'med' && h`<div class="medrow"><input aria-label="Dose of ${b.name}" data-i="${i}" data-f="dose" value="${b.dose}" placeholder="Dose">${[['route', MC.ROUTES], ['freq', Object.keys(MC.FREQ)]].map(([f, os]) => h`<select aria-label="${f} of ${b.name}" data-i="${i}" data-f="${f}">${os.map((x) => h`<option${raw(x === b[f] ? ' selected' : '')}>${x}</option>`)}</select>`)}</div>
              ${c.stop.map((t) => h`<p class="crit">${t}</p>`)}${c.stop.length > 0 && h`<input aria-label="Reason to override the allergy" data-i="${i}" data-f="reason" value="${b.reason}" placeholder="Reason to give it anyway (required)">`}${c.note.map((t) => h`<p class="small hint">${t}</p>`)}${c.unchecked.length > 0 && h`<p class="small hint">Not checked against: ${c.unchecked.join(', ')}. Check by hand.</p>`}`}</div>`;
          }) : h`<p class="muted">Pick an order set or search. Everything here is signed together.</p>`);
        };
        d.addEventListener('click', (e) => {
          const s = e.target.closest('[data-set]'), k = e.target.closest('[data-n]'), r = e.target.closest('[data-rm]');
          if (s) MC.SETS[s.dataset.set].items.forEach(([t, n]) => add(t, n)); else if (k) { add(k.dataset.k, k.dataset.n); q.value = ''; drawPicks(); q.focus(); } else if (r) basket.splice(Number(r.dataset.rm), 1); else return;
          draw();
        });
        const edit = (e) => { const { i, f } = e.target.dataset; if (i) basket[i][f] = e.target.value; };
        d.addEventListener('input', (e) => { if (e.target === q) drawPicks(); else edit(e); });
        q.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); const f = MC.$('button', picks); if (f && q.value) f.click(); } });
        draw();
      },
      onSubmit: (f, { fail }) => {
        if (!basket.length) return fail('Add at least one order.');
        const nd = basket.find((b) => b.type === 'med' && !b.dose.trim()); if (nd) return fail(`${nd.name} needs a dose.`);
        const ns = basket.find((b) => b.type === 'med' && checks(b).stop.length && !b.reason.trim()); if (ns) return fail(`${ns.name} conflicts with an allergy. Remove it, or give a reason.`);
        const sign = can('sign');
        const ok = commit(sign ? 'Orders signed' : 'Orders placed for co-signature', p.name, basket.map((b) => b.name + (b.dose ? ` ${b.dose} ${b.route} ${b.freq}` : '') + (b.reason ? ` (allergy override: ${b.reason})` : '')).join('; '), () => {
          basket.forEach((b) => P(id).orders.push({ id: MC.uid(), type: b.type, name: b.name, priority: f.priority, status: b.type === 'med' ? 'active' : 'ordered', at: now(), by: MC.user().id, ...(sign ? {} : { cosign: true }), ...(b.type === 'med' ? { dose: b.dose.trim(), route: b.route, freq: b.freq, high: b.high, admin: [], ...(b.reason ? { override: b.reason } : {}) } : {}) }));
          return true;
        }, { p: id });
        if (!ok) return false;
        MC.toast(`${basket.length} order${basket.length > 1 ? 's' : ''} ${sign ? 'signed' : 'sent for co-signature'}`);
      },
    });
  };

  const simple = (cap, action, fn) => ({ id, oid }) => { if (need(cap)) commit(action, P(id).name, O(id, oid).name, () => fn(O(id, oid)), { p: id }); };
  A.cosign = simple('sign', 'Order co-signed', (o) => { delete o.cosign; o.cosigned = { by: MC.user().id, at: now() }; });
  A.ack = simple('ack', 'Result reviewed', (o) => { o.ack = { by: MC.user().id, at: now() }; });
  A.collect = simple('collect', 'Specimen collected', (o) => { o.status = 'collected'; o.collected = now(); });
  A['nurs-done'] = simple('vitals', 'Nursing order done', (o) => { o.status = 'done'; o.doneAt = now(); });
  A['cancel-order'] = simple('order', 'Order cancelled', (o) => { o.status = 'cancelled'; delete o.cosign; });
  A['stop-med'] = ({ id, oid }) => { if (need('order')) MC.confirm(`Stop ${O(id, oid).name}?`, 'No more doses can be charted. The history stays in the chart.', 'Stop medication', () => commit('Medication stopped', P(id).name, O(id, oid).name, () => { const o = O(id, oid); o.status = 'stopped'; o.stoppedAt = now(); }, { p: id })); };

  A.result = ({ id, oid }) => {
    if (!need('result')) return;
    const o = O(id, oid), def = o.type === 'lab' && MC.LABS[o.name];
    dialog({ title: `${o.name}: ${P(id).name}`, submit: 'File result', body: def ? h`<div class="grid2">${def.map((d, i) => field(d[0], 'r' + i, { type: 'number', step: 'any', hint: `${d[2]} to ${d[3]} ${d[1]}` }))}</div>` : h`${field('Result', 'text', { rows: 5, required: true })}${check('Critical: needs someone’s attention now', 'critical')}`,
      onSubmit: (f, { fail }) => {
        let r;
        if (def) {
          const values = def.map((d, i) => f['r' + i] === '' ? null : { name: d[0], unit: d[1], lo: d[2], hi: d[3], val: Number(f['r' + i]), flag: MC.flag(d, Number(f['r' + i])) }).filter(Boolean);
          if (!values.length) return fail('Enter at least one value.'); r = { values };
        } else r = { text: f.text.trim(), critical: !!f.critical };
        Object.assign(r, { at: now(), by: MC.user().id });
        commit('Result filed', P(id).name, o.name, () => { const x = O(id, oid); x.result = r; x.status = 'resulted'; }, { p: id });
        if (MC.isCrit({ result: r })) MC.toast('Critical result filed. It is now first in the attention queue.', 'bad');
      } });
  };

  /* Chart a dose. Identity is confirmed from the wristband; high-alert drugs need a second person. */
  A.give = ({ id, oid }) => {
    if (!need('med')) return;
    const p = P(id), o = O(id, oid), me = MC.user().id, due = MC.nextDue(o), early = due && due - now() > HOUR, lastGiven = [...o.admin].reverse().find((a) => a.action === 'given');
    const again = o.freq === 'once' && lastGiven;
    dialog({ title: `${o.name} ${o.dose} ${o.route}`, submit: 'Chart dose', body: h`<p><strong>${p.name}</strong>, born ${p.dob}. Allergies: ${p.allergies.map((a) => a.name).join(', ') || (p.nka ? 'none known' : 'not recorded')}.</p>
      ${lastGiven && h`<p class="muted small">Last given ${MC.stamp(lastGiven.at)}, ${MC.dur(now() - lastGiven.at)} ago.</p>`}${early && h`<p class="callout">Next dose is due ${MC.stamp(due)}. Giving it now needs a reason.</p>`}${again && h`<p class="callout">This was ordered once and has been given. Another dose needs a reason.</p>`}${o.cosign && h`<p class="callout">A physician has not co-signed this order yet.</p>`}
      ${field('Action', 'action', { options: [['given', 'Given'], ['held', 'Held'], ['refused', 'Patient refused']] })}${field('Last 4 digits of the wristband MRN', 'mrn', { inputmode: 'numeric', maxlength: 8, hint: 'Scan or type it from the patient, not from the screen' })}
      ${o.high && field('Second checker (high-alert medication)', 'second', { options: [['', 'Choose'], ...MC.S.users.filter((u) => u.active && u.id !== me && ['nurse', 'physician', 'admin'].includes(u.role)).map((u) => [u.id, u.name])], hint: 'They check the drug, dose and patient, then type their own password' })}${o.high && field('Second checker’s password', 'spw', { type: 'password', ac: 'off' })}${field('Note or reason', 'note', {})}`,
      onSubmit: async (f, { fail }) => {
        if (f.action === 'given') {
          if (f.mrn.trim().slice(-4) !== p.mrn.slice(-4)) return fail('The wristband number does not match this patient. Stop and check identity.');
          if (o.high && !f.second) return fail('A second person must check this medication.');
          if (o.high && !(await MC.auth.vouch(f.second, f.spw))) return fail('The second checker’s password is not right.');
          if ((early || again) && !f.note.trim()) return fail('Give a reason for this dose.');
        } else if (!f.note.trim()) return fail('Say why the dose was not given.');
        commit('Dose ' + f.action, p.name, `${o.name} ${o.dose}${f.note ? ': ' + f.note : ''}`, () => { const x = O(id, oid); if (x.status !== 'active') throw new Error('this order was stopped'); x.admin.push({ at: now(), by: me, action: f.action, note: f.note.trim(), ...(f.second ? { second: f.second } : {}) }); }, { p: id });
      } });
  };

  MC.views.orders = () => {
    const kind = MC.tab.okind || 'lab', rows = MC.S.patients.flatMap((p) => p.orders.filter((o) => (kind === 'med' ? o.type === 'med' && MC.nextDue(o) && p.enc.status !== 'discharged' && MC.nextDue(o) < now() + HOUR : o.type === kind && ['ordered', 'collected'].includes(o.status))).map((o) => ({ p, o, t: kind === 'med' ? MC.nextDue(o) : o.at }))).sort((a, b) => (a.o.priority === 'STAT' ? 0 : 1) - (b.o.priority === 'STAT' ? 0 : 1) || a.t - b.t);
    return h`${ui.head('Orders', 'Open work for the lab, imaging and the floor. STAT first, then oldest.')}<div class="bar">${ui.seg('okind', kind, [['lab', 'Lab'], ['img', 'Imaging'], ['nurs', 'Nursing'], ['med', 'Doses due']])}</div>
      ${rows.length ? h`<div class="tablewrap"><table><thead><tr><th>Order</th><th>Patient</th><th>Bed</th><th>${kind === 'med' ? 'Due' : 'Waiting'}</th><th>Status</th><th></th></tr></thead><tbody>${rows.map(({ p, o, t }) => h`<tr><td><strong>${o.name}</strong> ${o.priority === 'STAT' && ui.tag('STAT', 'bad')}${o.dose && h`<div class="small muted">${o.dose} ${o.route} ${o.freq}</div>`}</td><td>${ui.link(p)}</td><td class="mono">${(MC.bedOf(p) || {}).id || 'Waiting'}</td><td>${kind === 'med' ? h`<span class="${now() - t > 30 * MIN ? 'crit' : ''}">${MC.stamp(t)}</span>` : ui.since(t, '', o.priority === 'STAT' ? 30 : 120, o.priority === 'STAT' ? 60 : 240)}</td><td>${o.cosign ? 'Needs co-signature' : o.status}</td>
        <td class="r">${kind === 'med' ? ui.btn('give', 'Chart dose', { id: p.id, oid: o.id }, 'sm primary') : h`${o.type === 'lab' && o.status === 'ordered' && ui.btn('collect', 'Collected', { id: p.id, oid: o.id }, 'sm')}${o.type === 'nurs' ? ui.btn('nurs-done', 'Done', { id: p.id, oid: o.id }, 'sm primary') : ui.btn('result', 'Enter result', { id: p.id, oid: o.id }, 'sm primary')}`}</td></tr>`)}</tbody></table></div>` : ui.empty('All caught up', 'Nothing is waiting in this list.')}`;
  };
})();
