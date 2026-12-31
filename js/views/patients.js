/* Patient search, registration, triage, beds moves, disposition and the chart. */
(() => {
  'use strict';
  const { h, raw, P, U, ui, field, check, dialog, commit, need, can, MIN, HOUR } = MC, A = MC.actions;
  const now = () => Date.now(), uid = () => MC.uid();

  /* ---------- shared vitals form ---------- */
  const vitalFields = (v = {}) => h`<div class="grid4">
    ${field('Heart rate', 'hr', { type: 'number', min: 0, max: 350, value: v.hr, hint: 'per min' })}${field('Resp. rate', 'rr', { type: 'number', min: 0, max: 100, value: v.rr, hint: 'per min' })}
    ${field('Systolic BP', 'sbp', { type: 'number', min: 0, max: 320, hint: 'mmHg' })}${field('Diastolic BP', 'dbp', { type: 'number', min: 0, max: 220, hint: 'mmHg' })}
    ${field('SpO₂', 'spo2', { type: 'number', min: 20, max: 100, hint: '%' })}${field('Oxygen', 'o2', { type: 'number', min: 0, max: 80, step: 'any', value: 0, hint: 'L/min, 0 = room air' })}
    ${field('Temperature', 'temp', { type: 'number', min: 20, max: 115, step: 'any', hint: '°C or °F' })}${field('Pain', 'pain', { type: 'number', min: 0, max: 10, hint: '0 to 10' })}
    ${field('Alertness', 'acvpu', { options: [['A', 'Alert'], ['C', 'New confusion'], ['V', 'Responds to voice'], ['P', 'Responds to pain'], ['U', 'Unresponsive']], cls: 'span2' })}</div>`;
  const parseVitals = (d) => {
    const v = { at: now(), by: MC.user().id, acvpu: d.acvpu };
    ['hr', 'rr', 'sbp', 'dbp', 'spo2', 'o2', 'temp', 'pain'].forEach((k) => { if (d[k] !== '') v[k] = Number(d[k]); });
    if (v.temp > 45) v.temp = Math.round((v.temp - 32) / 1.8 * 10) / 10;
    v.o2 = v.o2 || 0;
    return v;
  };
  const vitalsProblem = (v) => {
    const miss = [['hr', 'heart rate'], ['rr', 'respiratory rate'], ['sbp', 'systolic BP'], ['dbp', 'diastolic BP'], ['spo2', 'SpO₂'], ['temp', 'temperature']].filter(([k]) => v[k] === undefined).map((x) => x[1]);
    if (miss.length) return `Still needed: ${miss.join(', ')}.`;
    if (v.dbp > v.sbp) return 'Diastolic BP is higher than systolic. Check the two values.';
    if (v.temp < 25) return 'Temperature is too low to be a body temperature.';
    return '';
  };

  /* ---------- registration ---------- */
  const parseAllergies = (t) => t.split(/[\n;]/).map((x) => x.trim()).filter(Boolean).map((x) => { const [n, ...r] = x.split(':'); return { name: n.trim(), reaction: r.join(':').trim() }; });
  A.register = (d) => {
    if (!need('register')) return;
    const inc = d.inc && MC.S.incidents.find((i) => i.id === d.inc);
    dialog({
      title: inc ? `Receive ambulance #${inc.n}` : 'Register a patient', submit: 'Register', wide: true,
      body: h`<div class="grid2">${field('Full name', 'name', { hint: 'Leave blank if unknown', maxlength: 80, autofocus: true })}${field('Reason for visit', 'complaint', { required: true, value: inc ? inc.type : '', maxlength: 120 })}
        ${field('Date of birth', 'dob', { type: 'date' })}${field('Or estimated age', 'est', { type: 'number', min: 0, max: 120, hint: 'Used when the date is unknown' })}
        ${field('Sex', 'sex', { options: [['F', 'Female'], ['M', 'Male'], ['X', 'Other / unknown']], value: 'X' })}${field('Arrived by', 'mode', { options: ['Walk-in', 'Ambulance', 'Police', 'Transfer'], value: inc ? 'Ambulance' : 'Walk-in' })}
        ${field('Phone', 'phone', { maxlength: 30 })}${field('Emergency contact', 'contact', { maxlength: 80 })}
        ${field('Allergies', 'allergies', { rows: 2, ph: 'Penicillin: hives', hint: 'One per line, reaction after a colon' })}<div class="stack">${check('No known allergies', 'nka')}${check('Different person from any match shown', 'diff')}</div></div>
        ${inc && h`<p class="quote">From dispatch: ${inc.patient || 'no patient details'}. ${inc.log.map((l) => l.text).join(' ')}</p>`}`,
      onSubmit: (f, { fail }) => {
        if (!f.dob && f.est === '') return fail('Enter a date of birth or an estimated age.');
        if (f.dob && f.dob > MC.isoDay(new Date())) return fail('Date of birth is in the future.');
        const dob = f.dob || `${new Date().getFullYear() - Number(f.est)}-01-01`, name = f.name.trim(), all = parseAllergies(f.allergies);
        if (f.nka && all.length) return fail('Allergies are listed and “No known allergies” is ticked. Keep one.');
        const last = name.toLowerCase().split(' ').pop();
        const dup = name && !f.diff && MC.S.patients.find((p) => p.dob === dob && p.name.toLowerCase().split(' ').pop() === last);
        if (dup) return fail(`Possible match: ${dup.name}, MRN ${dup.mrn}. If this is the same person, cancel and start a new visit from that chart. If not, tick “Different person”.`);
        const id = commit('Patient registered', (p) => p.name, f.complaint, (s) => {
          let mrn; do mrn = String(++s.seq.mrn); while (s.patients.some((x) => x.mrn === mrn));
          const p = { id: 'p' + uid(), mrn, name: name || `Unknown ${mrn.slice(-3)}`, dob, dobEst: !f.dob, sex: f.sex, phone: f.phone, contact: f.contact, weight: null, allergies: all, nka: !!f.nka, problems: [], codeStatus: 'Full code', iso: '', spo2Scale2: false, vitals: [], notes: [], orders: [], visits: [], handoff: null, enc: newEnc(f.complaint, f.mode) };
          s.patients.push(p);
          const i = inc && s.incidents.find((x) => x.id === inc.id);
          if (i) { i.pid = p.id; i.times.athospital = i.times.athospital || now(); i.times.toc = now(); i.log.push({ at: now(), by: MC.user().id, text: 'Handover taken by the ED.' }); }
          return p;
        }, { p: (p) => p.id });
        if (id) { MC.toast(`${id.name} registered`); A.triage({ id: id.id }); }
      },
    });
  };
  const newEnc = (complaint, mode) => ({ status: 'ed', arrived: now(), mode, complaint, esi: null, triaged: null, roomed: null, seen: null, dispoAt: null, dispo: null, provider: null, nurse: null });
  A['new-visit'] = ({ id }) => {
    if (!need('register')) return;
    dialog({ title: 'Start a new visit', submit: 'Start visit', body: h`${field('Reason for visit', 'complaint', { required: true })}${field('Arrived by', 'mode', { options: ['Walk-in', 'Ambulance', 'Police', 'Transfer'] })}`,
      onSubmit: (f) => { commit('New visit', P(id).name, f.complaint, () => { const p = P(id); p.visits.push(p.enc); p.enc = newEnc(f.complaint, f.mode); p.handoff = null; }, { p: id }); } });
  };

  /* ---------- triage: the form suggests an ESI level, the nurse decides ---------- */
  A.triage = ({ id }) => {
    if (!can('vitals')) return;
    const p = P(id);
    dialog({
      title: `Triage: ${p.name}`, submit: 'Save triage', wide: true,
      body: h`<div class="grid2">${field('Chief complaint', 'complaint', { required: true, value: p.enc.complaint })}${field('Weight', 'weight', { type: 'number', min: 0.3, max: 400, step: 'any', value: p.weight || '', hint: 'kg' })}</div>${vitalFields()}
        <div class="triage"><div class="stack">${check('Needs a life-saving intervention now', 'life')}${check('High risk, new confusion, or severe pain or distress', 'risk')}${field('Resources likely needed', 'res', { options: [['2', 'Two or more (labs, imaging, IV…)'], ['1', 'One'], ['0', 'None']] })}</div>
        <div><p class="lab">Suggested level</p><p class="sugg" id="esi-sugg"></p>${field('ESI level', 'esi', { required: true, options: [['', 'Choose'], ...Object.entries(MC.ESI).map(([k, v]) => [k, `${k}: ${v}`])] })}</div></div>`,
      onOpen: (d, data) => {
        const upd = () => {
          const f = data(), kid = MC.age(p.dob) < 8;
          const danger = !kid && (Number(f.hr) > 100 || Number(f.rr) > 20 || (f.spo2 !== '' && Number(f.spo2) < 92));
          const lv = f.life ? 1 : f.risk || (f.acvpu !== 'A') ? 2 : f.res === '2' ? 3 : f.res === '1' ? 4 : 5;
          MC.$('#esi-sugg', d).innerHTML = MC.out(h`${ui.esi(lv)} ${MC.ESI[lv]}${lv === 3 && danger && h`<small>Vitals are in the danger zone. Consider level 2.</small>`}${kid && h`<small>Under 8: use pediatric vital-sign limits.</small>`}`);
        };
        d.addEventListener('input', upd); upd();
      },
      onSubmit: (f, { fail }) => {
        const v = parseVitals(f), any = ['hr', 'rr', 'sbp', 'dbp', 'spo2', 'temp'].some((k) => f[k] !== '');
        if (any) { const e = vitalsProblem(v); if (e) return fail(e); } else if (Number(f.esi) > 2) return fail('Vitals can wait only for ESI 1 or 2. Enter a set.');
        commit('Triaged', p.name, 'ESI ' + f.esi, () => { const q = P(id); q.enc.esi = Number(f.esi); q.enc.triaged = q.enc.triaged || now(); q.enc.complaint = f.complaint; if (f.weight) q.weight = Number(f.weight); if (any) q.vitals.push(v); }, { p: id });
      },
    });
  };
  A.vitals = ({ id }) => {
    if (!need('vitals')) return;
    dialog({ title: `Vitals: ${P(id).name}`, submit: 'Save vitals', wide: true, body: vitalFields(), onSubmit: (f, { fail }) => {
      const v = parseVitals(f), e = vitalsProblem(v); if (e) return fail(e);
      commit('Vitals charted', P(id).name, `HR ${v.hr}, BP ${v.sbp}/${v.dbp}, RR ${v.rr}, SpO₂ ${v.spo2}%, ${v.temp} °C`, () => { P(id).vitals.push(v); }, { p: id });
      const n = MC.news(P(id), v); if (n && n.level !== 'low') MC.toast(`NEWS2 ${n.total}. ${MC.NEWS_ADVICE[n.level]}`, 'bad'); else MC.toast('Vitals saved');
    } });
  };
  A['news-ack'] = ({ id }) => {
    if (!need('ack')) return;
    const n = MC.news(P(id), MC.lastVitals(P(id)));
    dialog({ title: `Respond to NEWS2 ${n.total}`, submit: 'Record response', body: h`<p>${MC.NEWS_ADVICE[n.level]}</p>${field('What was done', 'text', { rows: 3, required: true, ph: 'Critical care team called, at bedside 14:20' })}`,
      onSubmit: (f) => { commit('Escalation recorded', P(id).name, f.text, () => { const p = P(id); p.enc.newsAck = MC.lastVitals(p).at; p.notes.push({ id: uid(), type: 'Escalation', at: now(), by: MC.user().id, text: `NEWS2 ${n.total}. ${f.text}`, addenda: [] }); }, { p: id }); } });
  };

  /* ---------- beds and care team ---------- */
  MC.moveBed = (s, pid, bedId) => {
    const b = s.beds.find((x) => x.id === bedId), p = P(pid), old = s.beds.find((x) => x.pid === pid);
    if (!b || b.status !== 'ready') throw new Error('that bed is no longer free');
    if (old) Object.assign(old, { pid: null, status: 'dirty', since: now() });
    Object.assign(b, { pid, status: 'occupied', since: now() });
    if (b.unit === 'ED') p.enc.roomed = p.enc.roomed || now();
    else if (p.enc.status === 'ed') { p.enc.status = 'inpatient'; p.enc.admitted = now(); if (!p.enc.dispo) { p.enc.dispo = 'Admit'; p.enc.dispoAt = now(); } }
  };
  A['assign-bed'] = ({ id, bed }) => {
    if (!need('bed')) return;
    const p = P(id), wantIn = p.enc.dispo === 'Admit' || p.enc.status === 'inpatient';
    const free = MC.S.beds.filter((b) => b.status === 'ready').sort((a, b) => (a.unit === 'ED') === (b.unit === 'ED') ? 0 : (a.unit === 'ED') === wantIn ? 1 : -1);
    if (!free.length) return MC.toast(MC.S.beds.length ? 'No clean bed is free. Mark a bed clean on the Beds page first.' : 'No beds are set up yet. An administrator adds them in Settings.', 'bad');
    dialog({ title: `Bed for ${p.name}`, submit: 'Move patient', body: h`${p.iso && h`<p class="callout">${p.iso} precautions. Choose a suitable room.</p>`}${field('Free, clean beds', 'bed', { options: free.map((b) => [b.id, `${b.id}  (${MC.UNIT_NAMES[b.unit]})`]), value: bed || free[0].id })}`,
      onSubmit: (f) => { commit('Bed assigned', p.name, f.bed, (s) => MC.moveBed(s, id, f.bed), { p: id }); } });
  };
  A.team = ({ id }) => {
    if (!need('bed')) return;
    const e = P(id).enc, opt = (r) => [['', 'Unassigned'], ...MC.S.users.filter((u) => u.active && (u.role === r || u.role === 'admin')).map((u) => [u.id, u.name])];
    dialog({ title: 'Care team', body: h`${field('Physician', 'provider', { options: opt('physician'), value: e.provider || '' })}${field('Nurse', 'nurse', { options: opt('nurse'), value: e.nurse || '' })}`,
      onSubmit: (f) => { commit('Care team changed', P(id).name, `${U(f.provider)}, ${U(f.nurse)}`, () => { P(id).enc.provider = f.provider || null; P(id).enc.nurse = f.nurse || null; }, { p: id }); } });
  };
  A.seen = ({ id }) => { if (need('sign')) commit('Provider at bedside', P(id).name, '', () => { const e = P(id).enc; e.seen = e.seen || now(); e.provider = e.provider || MC.user().id; }, { p: id }); };

  /* ---------- disposition ---------- */
  A.dispo = ({ id }) => {
    if (!need('dispo')) return;
    const p = P(id), open = p.orders.filter((o) => ['ordered', 'collected'].includes(o.status)), unread = p.orders.filter((o) => o.result && !o.ack);
    dialog({
      title: `Disposition: ${p.name}`, submit: 'Set disposition',
      body: h`${(open.length || unread.length) ? h`<div class="callout"><strong>Before they leave</strong><ul>${unread.map((o) => h`<li>${o.name}: result not reviewed</li>`)}${open.map((o) => h`<li>${o.name}: still pending</li>`)}</ul></div>` : ''}
        ${field('Outcome', 'dispo', { options: [...(p.enc.status === 'ed' ? ['Admit'] : []), 'Discharge home', 'Transfer to another facility', 'Left before being seen', 'Left against advice', 'Deceased'] })}${field('Details', 'note', { rows: 2, hint: 'Service, receiving facility or instructions' })}`,
      onSubmit: (f, { fail }) => {
        if (f.dispo !== 'Admit' && unread.some(MC.isCrit)) return fail('A critical result has not been reviewed. Review it before ending the visit.');
        commit(f.dispo === 'Admit' ? 'Disposition set' : 'Visit ended', p.name, [f.dispo, f.note].filter(Boolean).join('. '), (s) => {
          const q = P(id), e = q.enc; e.dispo = f.dispo; e.dispoAt = now(); e.dispoNote = f.note;
          if (f.dispo === 'Admit') return;
          e.status = 'discharged'; e.departed = now();
          const b = s.beds.find((x) => x.pid === id); if (b) Object.assign(b, { pid: null, status: 'dirty', since: now() });
          q.orders.forEach((o) => { if (o.status === 'active') o.status = 'stopped'; });
        }, { p: id });
      },
    });
  };

  A['edit-patient'] = ({ id }) => {
    if (!need('register') ) return;
    const p = P(id), doc = can('sign');
    dialog({ title: 'Edit patient details', wide: true, body: h`<div class="grid2">${field('Full name', 'name', { value: p.name, required: true })}${field('Date of birth', 'dob', { type: 'date', value: p.dob, required: true })}
      ${field('Sex', 'sex', { options: [['F', 'Female'], ['M', 'Male'], ['X', 'Other / unknown']], value: p.sex })}${field('Weight', 'weight', { type: 'number', min: 0.3, max: 400, step: 'any', value: p.weight || '', hint: 'kg' })}
      ${field('Phone', 'phone', { value: p.phone })}${field('Emergency contact', 'contact', { value: p.contact })}
      ${field('Allergies', 'allergies', { rows: 3, value: p.allergies.map((a) => a.name + (a.reaction ? ': ' + a.reaction : '')).join('\n'), hint: 'One per line, reaction after a colon' })}${field('Problems', 'problems', { rows: 3, value: p.problems.join('\n'), hint: 'One per line' })}
      ${doc ? field('Code status', 'code', { options: [...new Set(['Full code', 'DNR', 'DNR / DNI', 'Comfort care', p.codeStatus])], value: p.codeStatus }) : ''}${field('Isolation', 'iso', { options: [['', 'None'], ...new Set(['Contact', 'Droplet', 'Airborne', p.iso].filter(Boolean))], value: p.iso })}</div>
      ${check('No known allergies', 'nka', p.nka)}${check('Pregnant (turns NEWS2 off)', 'preg', p.pregnant)}${doc ? check('SpO₂ target 88 to 92% (NEWS2 scale 2, confirmed hypercapnic failure)', 'scale2', p.spo2Scale2) : ''}`,
      onSubmit: (f, { fail }) => {
        const all = parseAllergies(f.allergies); if (f.nka && all.length) return fail('Allergies are listed and “No known allergies” is ticked. Keep one.');
        if (f.dob > MC.isoDay(new Date())) return fail('Date of birth is in the future.');
        const next = { name: f.name.trim(), dob: f.dob, sex: f.sex, weight: f.weight ? Number(f.weight) : null, phone: f.phone, contact: f.contact, allergies: all, nka: !!f.nka, problems: f.problems.split('\n').map((x) => x.trim()).filter(Boolean), iso: f.iso, pregnant: !!f.preg };
        if (doc) { next.codeStatus = f.code; next.spo2Scale2 = !!f.scale2; }
        const diff = Object.keys(next).filter((k) => JSON.stringify(next[k]) !== JSON.stringify(p[k]) && (next[k] || p[k]));
        if (!diff.length) return;
        commit('Details changed', next.name, diff.map((k) => `${k}: ${typeof p[k] === 'object' ? JSON.stringify(p[k]) : p[k]} → ${typeof next[k] === 'object' ? JSON.stringify(next[k]) : next[k]}`).join('; '), () => { const q = P(id); Object.assign(q, next); if (f.dob !== p.dob) q.dobEst = false; }, { p: id });
      } });
  };

  /* ---------- notes: signed notes are never edited, only added to ---------- */
  A.note = ({ id, type }) => {
    if (!need('note')) return;
    const saved = MC.drafts[id], t0 = type || (saved && saved.type) || (P(id).enc.status === 'ed' ? 'ED provider note' : 'Progress note');
    let signed = false;
    dialog({ title: `Note: ${P(id).name}`, submit: 'Sign note', wide: true,
      body: h`${field('Type', 'type', { options: Object.keys(MC.NOTES), value: t0 })}${field('Note', 'text', { rows: 18, required: true, value: saved && saved.type === t0 ? saved.text : MC.fillNote(P(id), t0), hint: 'Latest vitals and results are filled in once. A draft is kept if you close this.' })}`,
      onOpen: (d) => {
        let base = MC.fillNote(P(id), t0); const s = MC.$('select', d), ta = MC.$('textarea', d);
        s.addEventListener('change', () => { const fresh = MC.fillNote(P(id), s.value); if (ta.value === base || !ta.value.trim()) ta.value = fresh; else ta.value += '\n\n' + fresh; base = ta.value; });
      },
      onClose: (f) => { if (signed) delete MC.drafts[id]; else MC.drafts[id] = f; },
      onSubmit: (f) => { const ok = commit('Note signed', P(id).name, f.type, () => { P(id).notes.push({ id: uid(), type: f.type, at: now(), by: MC.user().id, text: f.text.trim(), addenda: [] }); return true; }, { p: id }); if (!ok) return false; signed = true; } });
  };
  A.addendum = ({ id, nid }) => { if (need('note')) dialog({ title: 'Add an addendum', submit: 'Sign addendum', body: field('Addendum', 'text', { rows: 5, required: true, hint: 'The signed note stays as it was.' }), onSubmit: (f) => { commit('Addendum signed', P(id).name, '', () => { P(id).notes.find((n) => n.id === nid).addenda.push({ at: now(), by: MC.user().id, text: f.text }); }, { p: id }); } }); };

  /* ---------- list ---------- */
  MC.views.patients = () => {
    const q = (MC.tab.pq || '').toLowerCase().trim(), scope = MC.tab.pscope || 'in';
    const list = MC.S.patients.filter((p) => (scope === 'all' || (p.enc.status !== 'discharged') === (scope === 'in')) && (!q || p.name.toLowerCase().includes(q) || p.mrn.includes(q) || p.enc.complaint.toLowerCase().includes(q) || p.dob.includes(q))).sort((a, b) => a.name.split(' ').pop().localeCompare(b.name.split(' ').pop()));
    return h`${ui.head('Patients', `${MC.inHouse().length} in the hospital now`, ui.btn('register', 'Register a patient', {}, 'primary'))}
      <div class="bar"><input id="pq" class="search" type="search" placeholder="Name, MRN, birth date or complaint" value="${MC.tab.pq || ''}" data-input="pq" aria-label="Search patients">${ui.seg('pscope', scope, [['in', 'In hospital'], ['out', 'Discharged'], ['all', 'All']])}</div>
      ${list.length ? h`<div class="tablewrap"><table><thead><tr><th>Patient</th><th>MRN</th><th>Born</th><th>Complaint</th><th>Bed</th><th>NEWS2</th><th>Physician</th><th>Arrived</th></tr></thead><tbody>
        ${list.length > 200 && h`<tr><td colspan="8" class="muted">Showing 200 of ${list.length.toLocaleString()}. Search to narrow this down.</td></tr>`}${list.slice(0, 200).map((p) => h`<tr><td>${ui.link(p)} <span class="muted">${ui.who(p)}</span></td><td class="mono">${p.mrn}</td><td class="mono">${p.dob}</td><td>${p.enc.complaint}</td><td class="mono">${(MC.bedOf(p) || {}).id || (p.enc.status === 'discharged' ? p.enc.dispo : 'Waiting')}</td><td>${ui.newsBadge(p)}</td><td>${U(p.enc.provider)}</td><td class="mono">${MC.stamp(p.enc.arrived)}</td></tr>`)}</tbody></table></div>`
        : ui.empty('No patient matches', q ? 'Check the spelling, or search all patients instead.' : 'Register the first patient to start.', ui.btn('register', 'Register a patient'))}`;
  };

  /* ---------- chart ---------- */
  const TABS = [['summary', 'Summary'], ['vitals', 'Vitals'], ['orders', 'Orders and results'], ['meds', 'Medications'], ['notes', 'Notes'], ['timeline', 'Timeline']];
  const allergyText = (p) => p.allergies.length ? p.allergies.map((a) => a.name + (a.reaction ? ` (${a.reaction})` : '')).join(', ') : p.nka ? 'No known allergies' : 'Not recorded';
  const resultLine = (o) => h`${o.result.text && h`<span class="rtext">${o.result.text}</span>`}${o.result.values && h`<span class="vals">${o.result.values.map((v) => h`<span class="${v.flag ? (v.flag.length > 1 ? 'crit' : 'abn') : ''}">${v.name} <b class="mono">${v.val}</b>${v.flag && h` <em>${{ L: 'low', H: 'high', LL: 'critical low', HH: 'critical high', A: 'abnormal' }[v.flag]}</em>`}</span>`)}</span>`}${o.result.more && h`<span class="rtext muted small">${o.result.more}</span>`}`;
  MC.resultLine = resultLine;
  const orderRow = (p, o) => h`<tr class="${o.result && !o.ack ? 'unread' : ''}"><td><strong>${o.name}</strong>${o.cosign && h` ${ui.tag('Needs co-signature', 'warn')}`}${o.priority === 'STAT' && h` ${ui.tag('STAT', 'bad')}`}<div class="muted small">${MC.stamp(o.at)}, ${U(o.by)}</div></td>
    <td>${o.result ? resultLine(o) : h`<span class="muted">${{ ordered: 'Ordered', collected: 'Collected, in lab', done: 'Done', cancelled: 'Cancelled', active: 'Active' }[o.status] || o.status}</span>`}</td>
    <td class="r">${o.cosign && ui.btn('cosign', 'Co-sign', { id: p.id, oid: o.id }, 'sm')}${o.result && !o.ack && ui.btn('ack', 'Mark reviewed', { id: p.id, oid: o.id }, 'sm primary')}${o.type === 'lab' && o.status === 'ordered' && ui.btn('collect', 'Collected', { id: p.id, oid: o.id }, 'sm')}
      ${['ordered', 'collected'].includes(o.status) && (o.type === 'nurs' ? ui.btn('nurs-done', 'Done', { id: p.id, oid: o.id }, 'sm') : ui.btn('result', 'Enter result', { id: p.id, oid: o.id }, 'sm'))}${o.status === 'ordered' && ui.btn('cancel-order', 'Cancel', { id: p.id, oid: o.id }, 'sm ghost')}</td></tr>`;

  const X = MC.has, o2 = (v) => (v.o2 ? v.o2 + ' L' : v.o2 === 0 ? 'Air' : '–');
  const tabs = {
    summary: (p) => {
      const v = MC.lastVitals(p), n = MC.news(p, v), unread = p.orders.filter((o) => o.result && !o.ack), pend = p.orders.filter((o) => ['ordered', 'collected'].includes(o.status)), note = p.notes[p.notes.length - 1], e = p.enc;
      return h`<div class="cols2"><div class="stack">
        <section class="card"><h2>Latest vitals ${v && ui.since(v.at)}</h2>${v ? h`<div class="vgrid">${[['Heart rate', X(v.hr), 'hr'], ['Blood pressure', `${X(v.sbp)}/${X(v.dbp)}`, 'sbp'], ['Resp. rate', X(v.rr), 'rr'], ['SpO₂', X(v.spo2) + '%', 'spo2'], ['Oxygen', o2(v), 'o2'], ['Temperature', X(v.temp, 1) + '°', 'temp'], ['Alertness', v.acvpu || '–', 'acvpu'], ['Pain', v.pain ?? '–', '']].map(([k, x, key]) => h`<div class="${n && n.parts[key] ? 'v' + n.parts[key] : ''}"><span>${k}</span><b>${x}</b></div>`)}</div>${n && h`<p class="newsline">${ui.newsBadge(p)} <span><strong>NEWS2 ${n.total}.</strong> ${MC.NEWS_ADVICE[n.level]}</span></p>`}` : h`<p class="muted">No vitals yet.</p>`}</section>
        <section class="card"><h2>Results to review</h2>${unread.length ? h`<table class="plain"><tbody>${unread.map((o) => orderRow(p, o))}</tbody></table>` : h`<p class="muted">Nothing waiting.</p>`}</section>
        <section class="card"><h2>Latest note</h2>${note ? h`<p class="muted small">${note.type}, ${U(note.by)}, ${MC.stamp(note.at)}</p><pre class="note">${note.text}</pre>` : h`<p class="muted">No notes yet.</p>`}</section></div>
        <div class="stack"><section class="card"><h2>This visit</h2><dl class="facts"><dt>Reason</dt><dd>${e.complaint}</dd><dt>Arrived</dt><dd>${MC.stamp(e.arrived)}${e.mode !== 'Not recorded' && `, ${e.mode.toLowerCase()}`}</dd><dt>Physician</dt><dd>${U(e.provider)}</dd><dt>Nurse</dt><dd>${U(e.nurse)}</dd><dt>Disposition</dt><dd>${e.dispo || 'Not set'}${e.dispoNote && '. ' + e.dispoNote}</dd></dl>${visitStrip(p)}</section>
        <section class="card"><h2>Problems</h2>${p.problems.length ? h`<ul class="list">${p.problems.map((x) => h`<li>${x}</li>`)}</ul>` : h`<p class="muted">None recorded.</p>`}</section>
        <section class="card"><h2>Pending</h2>${pend.length ? h`<ul class="list">${pend.map((o) => h`<li>${o.name} <span class="muted">${o.status}, ${MC.dur(now() - o.at)}</span></li>`)}</ul>` : h`<p class="muted">Nothing pending.</p>`}</section>
        <section class="card"><h2>Active medications</h2>${MC.activeMeds(p).length ? h`<ul class="list">${MC.activeMeds(p).map((o) => h`<li>${o.name} <span class="muted">${o.dose} ${o.route} ${o.freq}</span></li>`)}</ul>` : h`<p class="muted">None.</p>`}</section>
        ${MC.S.cases.some((c) => c.pid === p.id) ? h`<section class="card"><h2>Surgery</h2><ul class="list">${MC.S.cases.filter((c) => c.pid === p.id).map((c) => h`<li>${MC.stamp(c.at)}: ${c.proc} <span class="muted">${c.surgeon}${c.phase === 'done' ? '' : ', planned or under way'}</span></li>`)}</ul></section>` : ''}
        ${p.visits.length ? h`<section class="card"><h2>Earlier visits</h2><ul class="list">${p.visits.map((x) => h`<li>${MC.stamp(x.arrived)}: ${x.complaint} <span class="muted">${x.dispo}</span></li>`)}</ul></section>` : ''}</div></div>`;
    },
    vitals: (p) => {
      if (!p.vitals.length) return ui.empty('No vitals yet', 'Chart a set to start the trend and the NEWS2 score.', ui.btn('vitals', 'Chart vitals', { id: p.id }, 'primary'));
      const s = (k, k2) => p.vitals.filter((v) => typeof v[k] === 'number' && (!k2 || typeof v[k2] === 'number')).map((v) => ({ t: v.at, v: v[k], v2: k2 && v[k2] })), adult = MC.age(p.dob) >= 16;
      return h`<p class="muted small">${adult ? 'The shaded band is the range that scores zero on NEWS2.' : 'Adult ranges and NEWS2 are not shown for a patient under 16.'}</p><div class="trends">${ui.trend('Heart rate', 'per min', s('hr'), { band: adult && [51, 90] })}${ui.trend('Blood pressure', 'mmHg', s('sbp', 'dbp'))}${ui.trend('Respiratory rate', 'per min', s('rr'), { band: adult && [12, 20] })}${ui.trend('SpO₂', '%', s('spo2'), { band: adult && (p.spo2Scale2 ? [88, 92] : [96, 100]), cap: 100.5, pad: 2 })}${ui.trend('Temperature', '°C', s('temp'), { band: adult && [36.1, 38], dec: 1, pad: 0.5 })}${adult ? ui.trend('NEWS2', 'points', p.vitals.map((v) => ({ t: v.at, n: MC.news(p, v) })).filter((x) => x.n).map((x) => ({ t: x.t, v: x.n.total })), { band: [0, 4], pad: 1 }) : ''}</div>
        <div class="tablewrap"><table class="num"><thead><tr><th>Time</th><th>NEWS2</th><th>HR</th><th>BP</th><th>RR</th><th>SpO₂</th><th>O₂</th><th>Temp °C</th><th>°F</th><th>ACVPU</th><th>Pain</th><th>By</th></tr></thead><tbody>${[...p.vitals].reverse().map((v) => { const n = MC.news(p, v), c = (k) => (n && n.parts[k] ? 'v' + n.parts[k] : ''); return h`<tr><td>${MC.stamp(v.at)}</td><td>${n ? h`<span class="news n-${n.level}">${n.total}</span>` : '–'}</td><td class="${c('hr')}">${X(v.hr)}</td><td class="${c('sbp')}">${X(v.sbp)}/${X(v.dbp)}</td><td class="${c('rr')}">${X(v.rr)}</td><td class="${c('spo2')}">${X(v.spo2)}</td><td class="${c('o2')}">${o2(v)}</td><td class="${c('temp')}">${X(v.temp, 1)}</td><td>${X(v.temp && v.temp * 1.8 + 32, 1)}</td><td class="${c('acvpu')}">${v.acvpu || '–'}</td><td>${v.pain ?? '–'}</td><td>${U(v.by)}</td></tr>`; })}</tbody></table></div>`;
    },
    orders: (p) => {
      const g = [['lab', 'Laboratory'], ['img', 'Imaging and ECG'], ['nurs', 'Nursing']].map(([t, l]) => [l, p.orders.filter((o) => o.type === t).sort((a, b) => b.at - a.at)]).filter((x) => x[1].length);
      return g.length ? g.map(([l, os]) => h`<section class="card"><h2>${l}</h2><table class="plain"><tbody>${os.map((o) => orderRow(p, o))}</tbody></table></section>`) : ui.empty('No orders yet', 'Order sets add a whole bundle at once.', ui.btn('order', 'Add orders', { id: p.id }, 'primary'));
    },
    meds: (p) => {
      const ms = p.orders.filter((o) => o.type === 'med').sort((a, b) => (a.status === 'active' ? 0 : 1) - (b.status === 'active' ? 0 : 1) || b.at - a.at);
      if (!ms.length) return ui.empty('No medications', 'Ordered medications and every dose given appear here.', ui.btn('order', 'Add orders', { id: p.id }, 'primary'));
      return h`<div class="tablewrap"><table><thead><tr><th>Medication</th><th>Dose</th><th>Next due</th><th>Doses</th><th></th></tr></thead><tbody>${ms.map((o) => { const due = MC.nextDue(o), late = due && now() - due > 30 * MIN; return h`<tr class="${o.status === 'history' ? '' : o.status !== 'active' ? 'off' : ''}"><td><strong>${o.name}</strong> ${o.high && ui.tag('High alert', 'warn')} ${o.cosign && ui.tag('Needs co-signature', 'warn')}${o.override && h`<div class="small muted">Allergy override: ${o.override}</div>`}</td><td>${o.dose} ${o.route} ${o.freq}</td><td>${o.status === 'history' ? 'History only. Re-order to give' : o.status !== 'active' ? 'Stopped' : MC.lastUnknown(o) ? h`<span class="crit">Last dose not known. Check before giving</span>` : due ? h`<span class="${late ? 'crit' : ''}">${MC.stamp(due)}${late && ' overdue'}</span>` : o.freq === 'PRN' ? 'As needed' : o.freq === 'continuous' ? 'Running' : o.freq in MC.FREQ ? 'Complete' : 'See frequency'}</td>
        <td class="small">${(o.admin || []).slice(-4).reverse().map((a) => h`<div>${MC.stamp(a.at)} ${a.action}, ${U(a.by)}${a.second && ' + ' + U(a.second)}${a.note && ': ' + a.note}</div>`)}</td><td class="r">${o.status === 'active' && h`${o.cosign && ui.btn('cosign', 'Co-sign', { id: p.id, oid: o.id }, 'sm')}${ui.btn('give', 'Chart dose', { id: p.id, oid: o.id }, 'sm primary')}${ui.btn('stop-med', 'Stop', { id: p.id, oid: o.id }, 'sm ghost')}`}</td></tr>`; })}</tbody></table></div>`;
    },
    notes: (p) => p.notes.length ? [...p.notes].reverse().map((n) => h`<article class="card"><h2>${n.type}</h2><p class="muted small">${n.imp ? 'Imported. Written by' : 'Signed by'} ${U(n.by)}, ${MC.stamp(n.at)}</p><pre class="note">${n.text}</pre>${n.addenda.map((a) => h`<div class="addendum"><p class="small muted">Addendum, ${U(a.by)}, ${MC.stamp(a.at)}</p><pre class="note">${a.text}</pre></div>`)}${ui.btn('addendum', 'Add addendum', { id: p.id, nid: n.id }, 'sm ghost')}</article>`) : ui.empty('No notes yet', 'Templates pull in the latest vitals and results.', ui.btn('note', 'Write a note', { id: p.id }, 'primary')),
    timeline: (p) => {
      const e = p.enc, ev = [e.arrived && { t: e.arrived, a: 'Arrived', d: e.complaint + (e.mode === 'Not recorded' ? '' : ', ' + e.mode.toLowerCase()) }].filter(Boolean), add = (t, a, d, by) => t && ev.push({ t, a, d, u: by && U(by) });
      add(e.triaged, 'Triaged', 'ESI ' + e.esi); add(e.seen, 'Seen by a physician', '', e.provider);
      p.vitals.forEach((v) => add(v.at, 'Vitals', MC.vitalsText(v), v.by)); p.notes.forEach((n) => add(n.at, n.type, n.imp ? 'imported' : 'signed', n.by));
      p.orders.forEach((o) => { add(o.at, 'Ordered', [o.name, o.dose].filter(Boolean).join(' '), o.by); if (o.result) add(o.result.at, 'Result', o.name, o.result.by); (o.admin || []).forEach((a) => add(a.at, `Dose ${a.action}`, `${o.name} ${o.dose}`, a.by)); });
      MC.S.audit.filter((x) => x.p === p.id && /^(Bed|Care|Disposition|Visit|New visit|Details|Escalation|Surgery|Code started|Medication stopped|Order cancelled|Handoff)/.test(x.a)).forEach((x) => ev.push({ t: x.t, a: x.a, d: x.d, u: x.u })); ev.sort((x, y) => x.t - y.t);
      return h`<ol class="tl">${ev.reverse().map((e) => h`<li><time class="mono">${MC.stamp(e.t)}</time><div><strong>${e.a}</strong> ${e.d}<span class="muted small"> ${e.u}</span></div></li>`)}</ol>`;
    },
  };

  /* Signature strip: where an ED visit's time went, drawn to one 8-hour scale so rows compare. */
  const visitStrip = (p) => {
    if (!p.enc.arrived || (p.enc.status === 'discharged' && !p.enc.departed)) return '';
    const e = p.enc, end = e.departed || e.admitted || now(), pts = [['Waiting for triage', e.arrived, e.triaged], ['Waiting for a bed', e.triaged, e.roomed], ['Waiting for a physician', e.roomed, e.seen], ['Work-up', e.seen, e.dispoAt], ['Waiting to leave', e.dispoAt, e.dispoAt ? end : null]];
    const segs = []; let t = e.arrived;
    pts.forEach(([l, , to], i) => { if (t >= end) return; const later = pts.slice(i).find((x) => x[2]); const z = Math.min(to || (later ? t : end), end); if (z > t) segs.push([l, z - t, i]); t = z; });
    const span = Math.max(8 * HOUR, end - e.arrived);
    return h`<div class="strip" role="img" aria-label="${segs.map(([l, ms]) => `${l} ${MC.dur(ms)}`).join(', ')}">${segs.map(([l, ms, i]) => h`<i class="s${i}" style="width:${(ms / span * 100).toFixed(2)}%" data-tip="${l}: ${MC.dur(ms)}"></i>`)}<b style="left:${(4 * HOUR / span * 100).toFixed(1)}%"></b></div>`;
  };
  MC.visitStrip = visitStrip;

  const seenAt = {};
  MC.views.patient = (id, tab = 'summary') => {
    const p = P(id); if (!p) return ui.empty('Patient not found', 'The record may belong to an earlier data set.', h`<a class="btn" href="#/patients">All patients</a>`);
    const b = MC.bedOf(p), out = p.enc.status === 'discharged';
    MC.after = () => { const k = id + (MC.user() || {}).id; if (!seenAt[k] || now() - seenAt[k] > 10 * MIN) { seenAt[k] = now(); commit('Chart opened', p.name, '', null, { p: id, quiet: true }); } };
    return h`<div class="banner"><div class="b-id"><h1>${p.name}</h1><p>${ui.who(p)} <span>Born <b class="mono">${p.dob}</b>${p.dobEst && ' (estimated)'}</span> <span>MRN <b class="mono">${p.mrn}</b></span> <span>${b ? h`Bed <b class="mono">${b.id}</b>` : out ? 'Discharged' : 'In the waiting room'}</span>${p.weight && h` <span>${p.weight} kg</span>`}</p></div>
      <div class="b-flags"><span class="flag ${p.allergies.length ? 'bad' : p.nka ? '' : 'warn'}"><small>Allergies</small>${allergyText(p)}</span><span class="flag ${p.codeStatus !== 'Full code' ? 'warn' : ''}"><small>Code status</small>${p.codeStatus}</span>${p.iso && h`<span class="flag warn"><small>Isolation</small>${p.iso}</span>`}<span class="flag"><small>NEWS2</small>${ui.newsBadge(p)}</span></div>
      <div class="actions">${out ? ui.btn('new-visit', 'Start new visit', { id }, 'primary') : h`${!p.enc.triaged && ui.btn('triage', 'Triage', { id }, 'primary')}${ui.btn('order', 'Add orders', { id }, 'primary')}${ui.btn('vitals', 'Chart vitals', { id })}${ui.btn('note', 'Write note', { id })}${ui.btn('assign-bed', b ? 'Move bed' : 'Assign bed', { id })}${ui.btn('dispo', 'Disposition', { id })}${ui.btn('team', 'Care team', { id })}`}${ui.btn('edit-patient', 'Edit details', { id }, 'ghost')}${ui.btn('print', 'Print', {}, 'ghost')}</div></div>
      <nav class="tabs" aria-label="Chart sections">${TABS.map(([k, l]) => { const n = k === 'orders' ? p.orders.filter((o) => o.result && !o.ack).length : 0; return h`<a href="#/patient/${id}/${k}"${raw(k === tab ? ' aria-current="page"' : '')}>${l}${n ? h` <span class="count">${n}</span>` : ''}</a>`; })}</nav>
      <div class="stack">${(tabs[tab] || tabs.summary)(p)}</div>`;
  };
})();
