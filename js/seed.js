/* The empty starting state, and optional practice data for training. Practice patients are fictional. */
(() => {
  'use strict';
  const { MIN, HOUR, DAY, uid } = MC;
  const BEDS = [['RESUS', 'Resuscitation', 'ED', 2], ['ED', 'Emergency', 'ED', 12], ['ICU', 'Intensive care', 'ICU', 8], ['TELE', 'Telemetry', 'TELE', 10], ['MED', 'Medical ward', 'MED', 14], ['SURG', 'Surgical ward', 'SURG', 10]];

  /* Map is 120 x 72, squares are 10 x 12 (A1 to L6). */
  const UNITS = [['M1', 'ALS', 22, 18], ['M2', 'ALS', 62, 38], ['M3', 'ALS', 98, 18], ['M4', 'ALS', 86, 58], ['M5', 'ALS', 38, 50], ['B6', 'BLS', 62, 38], ['B7', 'BLS', 14, 58], ['B8', 'BLS', 106, 42], ['S9', 'Supervisor', 50, 30], ['AIR1', 'Helicopter', 66, 34]];

  const WARDS = [['ED', 'Emergency'], ['ICU', 'Intensive care'], ['TELE', 'Telemetry'], ['MED', 'Medical ward'], ['SURG', 'Surgical ward']].map(([id, name]) => ({ id, name }));
  const blank = (facility) => ({
    v: 2, demo: false,
    settings: { facility, hospital: null, lock: 15, wards: WARDS.map((w) => ({ ...w })) },
    users: [],
    patients: [], incidents: [], cases: [], logs: [], codes: [], audit: [],
    beds: [], units: [],
    seq: { mrn: 700100, inc: 1000, log: 0 },
  });

  const seed = (hospital, seq) => {
    const s = blank('Practice');
    s.seq.inc = seq.inc; s.seq.log = seq.log; // carry on the numbering, so practice never reuses a real number
    const now = Date.now(), ago = (m) => now - m * MIN;
    s.beds = BEDS.flatMap(([pre, , unit, n]) => Array.from({ length: n }, (_, i) => ({ id: `${pre}-${String(i + 1).padStart(2, '0')}`, unit, status: 'ready', pid: null, since: now })));
    s.units = UNITS.map(([id, type, x, y]) => ({ id, type, post: { x, y }, status: 'available', since: now, inc: null, from: { x, y }, to: { x, y }, eta: 0 }));
    let r = 20260;
    const rnd = () => ((r = (r * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    const ri = (a, b) => Math.round(a + rnd() * (b - a));
    s.users = [
      ['u1', 'Morgan Ellery', 'admin'], ['u2', 'Dr. Priya Raman', 'physician'], ['u3', 'Dr. Tomás Okafor', 'physician'], ['u4', 'Jo Lindqvist', 'nurse'], ['u5', 'Sam Adeyemi', 'nurse'],
      ['u6', 'Casey Brandt', 'dispatcher'], ['u7', 'Noor Haddad', 'tech'], ['u8', 'Alex Whitlow', 'registrar'],
    ].map(([id, name, role]) => ({ id, name, role: role === 'admin' ? 'nurse' : role, active: false }));
    const log = () => {}; // practice history is not written into the real audit log
    const bed = (id) => s.beds.find((b) => b.id === id);

    const profile = {
      ok: { hr: 78, rr: 16, spo2: 98, o2: 0, sbp: 126, dbp: 76, temp: 36.8, d: 0 },
      septic: { hr: 118, rr: 24, spo2: 93, o2: 2, sbp: 98, dbp: 56, temp: 38.9, d: 1 },
      resp: { hr: 104, rr: 23, spo2: 92, o2: 3, sbp: 138, dbp: 82, temp: 37.4, d: 0.4 },
      better: { hr: 88, rr: 18, spo2: 96, o2: 0, sbp: 116, dbp: 70, temp: 37.3, d: -0.8 },
      cardiac: { hr: 96, rr: 19, spo2: 96, o2: 0, sbp: 148, dbp: 90, temp: 36.7, d: 0.2 },
      slow: { hr: 48, rr: 14, spo2: 97, o2: 0, sbp: 108, dbp: 64, temp: 36.4, d: 0 },
    };
    const low = (t) => (/^[A-Z][a-z]/.test(t) ? t[0].toLowerCase() + t.slice(1) : t);
    const vit = (pf, t, k) => {
      const b = profile[pf], w = b.d * k; // k = steps before the latest reading
      return { at: t, by: 'u4', hr: Math.round(b.hr - w * 4 + ri(-3, 3)), rr: Math.max(10, Math.round(b.rr - w + ri(-1, 1))), spo2: Math.min(100, Math.round(b.spo2 + w * 0.6 + ri(0, 1))), o2: k * b.d > 1.5 ? 0 : b.o2, sbp: Math.round(b.sbp + w * 5 + ri(-4, 4)), dbp: Math.round(b.dbp + w * 3 + ri(-3, 3)), temp: Math.round((b.temp - w * 0.2 + ri(-1, 1) / 10) * 10) / 10, acvpu: 'A', pain: ri(0, 6) };
    };

    // name, age, sex, complaint, esi, profile, bed, minutes since arrival, allergies, problems, extras
    const T = [
      ['Wendell Achterberg', 71, 'M', 'Fever and confusion', 2, 'septic', 'RESUS-01', 96, [['Penicillin', 'hives']], ['Type 2 diabetes', 'Chronic kidney disease'], { set: 'sepsis' }],
      ['Imogen Tallis', 58, 'F', 'Crushing chest pain', 2, 'cardiac', 'ED-01', 74, [], ['Hypertension'], { set: 'chest', nka: 1 }],
      ['Dashiell Moreau', 34, 'M', 'Right lower abdominal pain', 3, 'better', 'ED-03', 168, [], [], { set: 'abdo', nka: 1, dispo: 'Admit' }],
      ['Oona Farquhar', 82, 'F', 'Fall, hip pain', 3, 'ok', 'ED-04', 214, [['Sulfa', 'rash']], ['Atrial fibrillation', 'Osteoporosis'], { warfarin: 1, dispo: 'Admit' }],
      ['Bastian Nkemelu', 46, 'M', 'Shortness of breath', 2, 'resp', 'ED-05', 121, [], ['Asthma'], { neb: 1, nka: 1 }],
      ['Leocadia Brzezinski', 27, 'F', 'Migraine', 4, 'ok', 'ED-07', 88, [['Ibuprofen', 'swelling']], ['Migraine'], {}],
      ['Rufus Pemberthy', 63, 'M', 'Dizziness, slow pulse', 3, 'slow', 'ED-08', 52, [], ['Hypertension'], { nka: 1 }],
      ['Saoirse Vantongeren', 9, 'F', 'Wrist injury', 4, 'ok', 'ED-10', 61, [['Latex', 'contact rash']], [], {}],
      ['Calloway Finch', 39, 'M', 'Hand laceration', 4, 'ok', null, 43, [], [], { nka: 1 }],
      ['Marguerite Osei', 66, 'F', 'Productive cough, fever', 3, 'resp', null, 27, [['Azithromycin', 'nausea']], ['COPD'], {}],
      ['Thaddeus Quill', 22, 'M', 'Ankle sprain', 5, 'ok', null, 18, [], [], { nka: 1 }],
      ['Philippa Drummond', 74, 'F', 'New facial droop', 2, 'cardiac', null, 5, [], ['Hypertension', 'High cholesterol'], { nka: 1 }],
      ['Gideon Marchetti', 69, 'M', 'Septic shock, pneumonia', 1, 'septic', 'ICU-01', 2200, [], ['COPD'], { icu: 1, nka: 1, iso: 'Droplet' }],
      ['Yevgenia Stroud', 55, 'F', 'Post-arrest care', 1, 'better', 'ICU-02', 3900, [], ['Coronary artery disease'], { icu: 1, nka: 1 }],
      ['Lucius Abernathy', 77, 'M', 'Respiratory failure', 1, 'resp', 'ICU-04', 5100, [['Vancomycin', 'flushing']], ['Heart failure', 'COPD'], { icu: 1, scale2: 1, dnr: 1 }],
      ['Constance Ibarra', 61, 'F', 'Non-ST elevation MI', 2, 'better', 'TELE-01', 1700, [], ['Hypertension'], { nka: 1 }],
      ['Ezekiel Thornbury', 70, 'M', 'Heart failure exacerbation', 2, 'better', 'TELE-02', 2900, [['Lisinopril', 'cough']], ['Heart failure'], {}],
      ['Beatrix Holloway', 48, 'F', 'New atrial fibrillation', 3, 'cardiac', 'TELE-05', 1300, [], [], { nka: 1 }],
      ['Ambrose Kittredge', 84, 'M', 'Syncope', 3, 'slow', 'TELE-06', 1100, [], ['Dementia'], { nka: 1, dnr: 1 }],
      ['Delphine Mbeki', 52, 'F', 'Cellulitis', 3, 'better', 'MED-01', 2600, [['Penicillin', 'anaphylaxis']], ['Obesity'], { iso: 'Contact' }],
      ['Horatio Lindgren', 79, 'M', 'Pneumonia', 3, 'better', 'MED-02', 3400, [], ['Type 2 diabetes'], { nka: 1 }],
      ['Rosalind Achebe', 44, 'F', 'Pyelonephritis', 3, 'better', 'MED-04', 1500, [], [], { nka: 1 }],
      ['Winston Delacroix', 67, 'M', 'Upper GI bleed', 2, 'ok', 'MED-05', 1900, [['Aspirin', 'bleeding ulcer']], ['Peptic ulcer'], {}],
      ['Marisol Eastgate', 59, 'F', 'Diabetic ketoacidosis', 2, 'better', 'MED-07', 1450, [], ['Type 1 diabetes'], { nka: 1 }],
      ['Phineas Okonkwo', 73, 'M', 'COPD exacerbation', 3, 'resp', 'MED-08', 2050, [], ['COPD'], { nka: 1, scale2: 1 }],
      ['Cordelia Vance', 36, 'F', 'After appendectomy', 3, 'ok', 'SURG-01', 1600, [['Codeine', 'vomiting']], [], {}],
      ['Barnaby Szymanski', 64, 'M', 'After hip replacement', 3, 'ok', 'SURG-02', 2300, [], ['Osteoarthritis'], { nka: 1 }],
      ['Henrietta Lowe', 50, 'F', 'After gallbladder surgery', 3, 'ok', 'SURG-04', 1200, [], [], { nka: 1 }],
      ['Octavian Reyes', 41, 'M', 'Bowel obstruction', 3, 'better', 'SURG-05', 2800, [], [], { nka: 1 }],
    ];
    const res = (name, over, t) => ({ at: t, by: 'u7', values: MC.LABS[name].map((d) => {
      const v = over[d[0]] !== undefined ? over[d[0]] : d[2] + (d[3] - d[2]) * (0.3 + rnd() * 0.4), val = Number(v.toFixed(d[6]));
      return { name: d[0], unit: d[1], lo: d[2], hi: d[3], val, flag: MC.flag(d, val) };
    }) });

    T.forEach(([name, yrs, sex, complaint, esi, pf, bedId, mins, all, problems, x], i) => {
      const id = 'p' + (i + 1), ed = mins < 1000, at = ago(mins), b = bedId && bed(bedId), dob = new Date(now - (yrs * 365.25 + ri(20, 300)) * DAY);
      const doc = i % 2 ? 'u3' : 'u2', rn = i % 2 ? 'u5' : 'u4';
      const p = {
        id, mrn: String(700001 + i * 3), name, dob: MC.isoDay(dob), sex, phone: '555-01' + String(10 + i), contact: '', weight: yrs < 12 ? 31 : ri(58, 96),
        allergies: all.map(([n, reaction]) => ({ name: n, reaction })), nka: !!x.nka, problems, codeStatus: x.dnr ? 'DNR / DNI' : 'Full code', iso: x.iso || '', spo2Scale2: !!x.scale2,
        vitals: [], notes: [], orders: [], visits: [], handoff: null,
        enc: { status: ed ? 'ed' : 'inpatient', arrived: at, mode: esi <= 2 ? 'Ambulance' : 'Walk-in', complaint, esi: mins < 6 ? null : esi, triaged: mins < 6 ? null : at + ri(3, 9) * MIN, roomed: null, seen: null, dispoAt: null, dispo: null, provider: b ? doc : null, nurse: b ? rn : null },
      };
      const e = p.enc;
      if (b) {
        b.pid = id; b.status = 'occupied'; e.roomed = at + ri(10, 24) * MIN; b.since = e.roomed;
        if (mins > 55) e.seen = e.roomed + ri(6, 22) * MIN;
        if (!ed) { e.dispo = 'Admit'; e.dispoAt = at + 180 * MIN; e.admitted = at + 260 * MIN; }
        if (x.dispo) { e.dispo = x.dispo; e.dispoAt = ago(38); }
      }
      if (mins >= 6) {
        const step = ed ? 30 : 240, n = ed ? Math.max(1, Math.min(6, Math.floor(mins / 30))) : 8, lastAt = ed ? ri(4, 22) : pf === 'ok' || pf === 'better' ? ri(20, 200) : ri(8, 24);
        for (let k = n - 1; k >= 0; k--) p.vitals.push(vit(pf, Math.max(at + 4 * MIN, ago(lastAt + k * step)), k));
        if (id === 'p13') p.vitals[p.vitals.length - 1].acvpu = 'V';
        if (!ed && x.icu) e.newsAck = p.vitals[p.vitals.length - 1].at;
      }
      const order = (type, nm, status, m, extra) => {
        const o = { id: uid() + p.orders.length, type, name: nm, priority: esi <= 2 ? 'STAT' : 'Routine', status, at: Math.max(at, ago(m)), by: e.provider || doc, ...extra };
        if (type === 'med') { const d = MC.med(nm); Object.assign(o, { dose: d.dose, route: d.route, freq: d.freq, high: d.high, admin: extra && extra.admin || [] }, extra); }
        if (o.result && !(extra && extra.open)) o.ack = { by: doc, at: o.result.at + 6 * MIN };
        delete o.open; p.orders.push(o);
        log(o.at, o.by, 'Order entered', name, nm, id);
        if (o.result) log(o.result.at, 'u7', 'Result filed', name, nm, id);
      };
      const given = (...m) => m.map((q) => ({ at: ago(q), by: rn, action: 'given', note: '' }));
      if (x.set === 'sepsis') {
        order('lab', 'Lactate', 'resulted', 70, { result: res('Lactate', { Lactate: 4.6 }, ago(9)), open: 1 });
        order('lab', 'CBC', 'resulted', 70, { result: res('CBC', { WBC: 19.4, Platelets: 132 }, ago(24)), open: 1 });
        order('lab', 'Blood cultures ×2', 'collected', 70); order('lab', 'Basic metabolic panel', 'resulted', 70, { result: res('Basic metabolic panel', { Creatinine: 2.4, 'Urea nitrogen': 41, Bicarbonate: 17, Glucose: 246 }, ago(20)), open: 1 });
        order('med', 'Lactated Ringer’s', 'active', 60, { admin: given(52) });
      } else if (x.set === 'chest') {
        order('img', '12-lead ECG', 'resulted', 66, { result: { at: ago(60), by: 'u7', text: 'Sinus rhythm 94. ST depression V4 to V6. No ST elevation.' } });
        order('lab', 'Troponin', 'resulted', 62, { result: res('Troponin', { 'Troponin, high-sens.': 88 }, ago(14)), open: 1 });
        order('lab', 'Basic metabolic panel', 'collected', 62); order('med', 'Aspirin', 'active', 58, { admin: given(54) });
      } else if (x.set === 'abdo') {
        order('lab', 'CBC', 'resulted', 140, { result: res('CBC', { WBC: 15.2 }, ago(104)) });
        order('img', 'CT abdomen and pelvis', 'resulted', 130, { result: { at: ago(58), by: 'u7', text: 'Dilated appendix, 11 mm, with fat stranding. No perforation or abscess.' } });
        order('med', 'Morphine', 'active', 120, { admin: given(112) }); order('med', 'Ondansetron', 'active', 120);
      } else if (ed && b) {
        order(i % 2 ? 'img' : 'lab', i % 2 ? 'X-ray, extremity' : 'CBC', i % 3 ? 'ordered' : 'collected', 35);
        if (x.neb) { order('med', 'Albuterol nebulizer', 'active', 95, { admin: given(90) }); order('img', 'Chest X-ray', 'resulted', 90, { result: { at: ago(41), by: 'u7', text: 'Hyperinflated lungs. No consolidation or pneumothorax.' }, open: 1 }); }
        if (x.warfarin) { order('med', 'Warfarin', 'active', 200, { admin: given(180) }); order('lab', 'Coagulation', 'resulted', 190, { result: res('Coagulation', { INR: 2.6 }, ago(130)) }); }
      } else if (!ed) {
        order('lab', 'Basic metabolic panel', 'resulted', 500, { result: res('Basic metabolic panel', i % 4 === 0 ? { Potassium: 3.2 } : {}, ago(430)) });
        order('lab', 'CBC', 'ordered', 40, { priority: 'Routine' });
        order('med', 'Pantoprazole', 'active', mins - 300, { admin: given(ri(300, 900)) }); order('med', 'Acetaminophen', 'active', 900, { admin: given(400 + i, i === 15 ? 392 : ri(60, 250)) });
        if (pf === 'septic') { order('med', 'Norepinephrine', 'active', 1900, { admin: given(1890) }); order('med', 'Piperacillin-tazobactam', 'active', 1800, { admin: given(1100, 740, 380) }); }
        if (x.neb || pf === 'resp') order('med', 'Ipratropium nebulizer', 'active', 1000, { admin: given(ri(100, 300)) });
        p.handoff = { severity: x.icu ? 'Unstable' : pf === 'better' || pf === 'ok' ? 'Stable' : 'Watcher', summary: `${yrs}-year-old with ${low(complaint)}. ${pf === 'better' ? 'Improving on treatment.' : pf === 'ok' ? 'Recovering as expected.' : 'Needs close watch.'}`, actions: 'Follow up morning CBC', contingency: pf === 'ok' ? 'If fever or new pain, call the team.' : 'If NEWS2 rises by 2 or more, call rapid response.', at: ago(ri(120, 400)), by: doc, ack: null };
      }
      if (e.seen) p.notes.push({ id: uid() + i, type: ed ? 'ED provider note' : 'Progress note', at: ed ? e.seen + 10 * MIN : ago(ri(200, 600)), by: doc, addenda: [], text: `${yrs}-year-old with ${low(complaint)}.${problems.length ? ' History of ' + problems.map(low).join(', ') + '.' : ''}\n\nAssessment and plan: work-up under way, treat symptoms, reassess with results.` });
      s.patients.push(p);
      log(at, 'u8', 'Patient registered', name, complaint, id);
      if (e.triaged) log(e.triaged, rn, 'Triaged', name, 'ESI ' + esi, id);
      if (b) log(e.roomed, rn, 'Bed assigned', name, bedId, id);
      if (x.dispo) log(e.dispoAt, doc, 'Disposition set', name, x.dispo, id);
    });

    // Past 24 h of discharged ED visits, so the reports have something to say
    const first = ['Ada', 'Bruno', 'Celia', 'Dorian', 'Esme', 'Felix', 'Greta', 'Hugo', 'Iris', 'Jonah', 'Kira', 'Leopold', 'Maeve', 'Nico', 'Odette', 'Pascal', 'Quincy', 'Romy', 'Silas', 'Tamsin'];
    const last = ['Abbotsford', 'Birchall', 'Crane', 'Dunmore', 'Everhart', 'Fairweather', 'Greaves', 'Hargrove', 'Inglewood', 'Jessop'];
    const why = ['Sore throat', 'Back pain', 'Chest pain', 'Laceration', 'Vomiting', 'Rash', 'Headache', 'Cough', 'Palpitations', 'Knee injury'];
    for (let i = 0; i < 46; i++) {
      const m = Math.round(250 + Math.pow(rnd(), 0.9) * 1150), at = ago(m), esi = [2, 3, 3, 3, 3, 4, 4, 4, 5][ri(0, 8)], room = at + ri(8, 55) * MIN, seen = room + ri(4, 35) * MIN, off = Math.min(seen + ri(35, 190) * MIN, ago(4));
      const id = 'h' + i, name = first[i % 20] + ' ' + last[(i * 7) % 10];
      s.patients.push({ id, mrn: String(690000 + i * 7), name, dob: `${ri(1945, 2006)}-0${ri(1, 9)}-${ri(10, 28)}`, sex: i % 2 ? 'F' : 'M', phone: '', contact: '', weight: null, allergies: [], nka: true, problems: [], codeStatus: 'Full code', iso: '', spo2Scale2: false, vitals: [vit('ok', at + 6 * MIN, 0)], notes: [], orders: [], visits: [], handoff: null,
        enc: { status: 'discharged', arrived: at, mode: i % 4 ? 'Walk-in' : 'Ambulance', complaint: why[i % 10], esi, triaged: at + ri(3, 12) * MIN, roomed: room, seen, dispoAt: off - 15 * MIN, dispo: 'Discharge home', departed: off, provider: i % 2 ? 'u2' : 'u3', nurse: 'u4' } });
      log(off, 'u4', 'Discharged', name, 'Home', id);
    }
    s.seq.mrn = 700100;
    [['ED-02', 'dirty', 22], ['MED-03', 'dirty', 74], ['ICU-03', 'dirty', 35], ['SURG-03', 'closed', 900]].forEach(([id, st, m]) => Object.assign(bed(id), { status: st, since: ago(m) }));

    s.beds.forEach((b) => { if (b.status === 'ready') b.since = ago(ri(30, 900)); });
    s.units.forEach((u) => { u.since = ago(ri(12, 140)); });

    // Dispatch
    const inc = (type, pri, x, y, where, m, times, o = {}) => {
      const n = ++s.seq.inc, i = { id: 'i' + n, n, type, pri, x, y, where, caller: o.caller || '', patient: o.patient || '', status: o.closed ? 'closed' : 'open', times: { received: ago(m) }, units: o.units || [], hist: [], log: [{ at: ago(m), by: 'u6', text: o.text || 'Call received.' }], dest: null };
      Object.entries(times).forEach(([k, v]) => { i.times[k] = ago(v); });
      s.incidents.push(i); log(ago(m), 'u6', 'Incident opened', '#' + n, `P${pri} ${type}, ${where}`);
      return i;
    };
    for (let k = 0; k < 16; k++) {
      const m = 90 + k * 78 + ri(0, 40), c = MC.CALLS[ri(0, 17)], r1 = ri(1, 2), r2 = r1 + ri(1, 2), r3 = r2 + ri(3, 9), r4 = r3 + ri(10, 22), r5 = r4 + ri(5, 12);
      const i = inc(c[0], c[1], ri(8, 112), ri(8, 64), ['Alder Street', 'Quayside', 'Mill Lane', 'Station Road', 'Foundry Way'][k % 5] + ' ' + ri(2, 180), m, { dispatched: m - r1, enroute: m - r2, onscene: m - r3, transport: m - r4, athospital: m - r5, toc: m - r5 - ri(8, 26), closed: m - r5 - 30 }, { closed: 1 });
      i.hist = [UNITS[k % 6][0]];
    }
    const go = (uidx, st, m, i, from, to, eta) => { Object.assign(s.units[uidx], { status: st, since: ago(m), inc: i ? i.id : null, from, to, eta }); if (i) i.units.push(s.units[uidx].id); };
    const H = { x: 62, y: 38 };
    const a = inc('Breathing difficulty', 1, 30, 26, 'Alder Street 44', 34, { dispatched: 33, enroute: 32, onscene: 25, transport: 6 }, { patient: '68 F, known COPD', text: 'Speaking in single words. Home oxygen in use.' });
    go(0, 'transport', 6, a, { x: 30, y: 26 }, H, 13);
    const b2 = inc('Road collision', 2, 92, 30, 'Ring Road at Foundry Way', 17, { dispatched: 16, enroute: 15, onscene: 8 }, { patient: '2 patients', text: 'Two cars, moderate damage. One person still in the vehicle.' });
    go(2, 'onscene', 8, b2, { x: 92, y: 30 }, { x: 92, y: 30 }, 0);
    const c2 = inc('Diabetic problem', 2, 18, 44, 'Mill Lane 9', 6, { dispatched: 5, enroute: 4 }, { patient: '51 M', text: 'Drowsy, sweating. Caller is his daughter.' });
    go(6, 'enroute', 4, c2, { x: 14, y: 58 }, { x: 18, y: 44 }, 9);
    inc('Fall', 3, 78, 62, 'Quayside 120', 9, {}, { patient: '79 M', text: 'On the floor 30 minutes. Alert, hip pain.' });
    inc('Chest pain', 1, 44, 14, 'Station Road 3', 1, {}, { patient: '57 M', text: 'Pain for 20 minutes, pale and sweating.' });
    Object.assign(s.units[7], { status: 'oos', since: ago(41) });

    // Surgery: room, procedure, patient, surgeon, start offset (min), length, phase
    [['OR 1', 'Laparoscopic cholecystectomy', 'Theodora Winslow', -95, 90, 'closing'], ['OR 1', 'Appendectomy', 'Dashiell Moreau', 45, 60, 'preop', 'p3'], ['OR 2', 'Total knee replacement', 'Cyrus Halloran', -40, 120, 'incision'], ['OR 2', 'Hip fracture fixation', 'Oona Farquhar', 130, 110, 'scheduled', 'p4'], ['OR 3', 'Hernia repair', 'Lavinia Croft', -10, 70, 'inroom'], ['OR 3', 'Thyroidectomy', 'Emeric Sauvage', 90, 140, 'scheduled']]
      .forEach(([room, proc, patient, off, len, phase, pid], i) => s.cases.push({ id: 'c' + i, room, proc, patient, pid: pid || null, surgeon: i % 2 ? 'Dr. H. Castellane' : 'Dr. W. Abara', at: now + off * MIN, len, phase, times: {}, check: { signin: ['inroom', 'incision', 'closing'].includes(phase), timeout: ['incision', 'closing'].includes(phase), signout: false } }));

    [['Shift note', 'Low', 'Day team arrived. Two nurses short in ED, float nurse requested.', 210, false], ['Equipment', 'Medium', 'Infusion pump 14 alarms with no fault shown. Tagged and pulled from use.', 150, true], ['Safety event', 'High', 'Near miss: wrong-dose heparin syringe caught at the second check. No harm.', 96, true], ['Controlled drugs', 'Low', 'ICU cabinet count correct at shift change. Two people counted.', 200, false], ['Security', 'Medium', 'Visitor asked to leave the waiting room after shouting. Left calmly.', 64, false], ['Facilities', 'Medium', 'SURG-03 closed: wall oxygen outlet is leaking. Engineering called.', 900, true]].sort((x, y) => y[3] - x[3])
      .forEach(([cat, sev, text, m, follow], i) => { s.logs.push({ id: 'l' + i, n: ++s.seq.log, cat, sev, text, where: '', at: ago(m), by: ['u1', 'u5', 'u4'][i % 3], follow, done: null, addenda: [] }); log(ago(m), ['u1', 'u5', 'u4'][i % 3], 'Logbook entry', '#' + s.seq.log, cat); });
    s.logs.sort((x, y) => x.at - y.at);
    // The generator works on a small grid; place that around the real hospital.
    const geo = (o) => { if (o && o.x !== undefined) { const { x, y } = o; delete o.x; delete o.y; o.lat = hospital.lat - (y - 38) * 0.0016; o.lng = hospital.lng + (x - 62) * 0.0016 / Math.cos(hospital.lat * Math.PI / 180); } };
    s.incidents.forEach(geo); s.units.forEach((u) => { [u.post, u.from, u.to].forEach(geo); });
    return s;
  };

  /* Practice records carry demo: true, sit beside the real setup, and can all be removed again. */
  const addPractice = (s) => {
    const d = seed(s.settings.hospital, s.seq), mark = (a) => a.map((x) => ({ ...x, demo: true }));
    ['patients', 'incidents', 'cases', 'logs'].forEach((k) => { s[k] = [...mark(d[k]), ...s[k]]; });
    s.users.push(...mark(d.users));
    d.beds.forEach((b) => { if (!s.settings.wards.some((w) => w.id === b.unit)) s.settings.wards.push({ id: b.unit, name: WARDS.find((w) => w.id === b.unit).name, demo: true }); });
    ['beds', 'units'].forEach((k) => d[k].forEach((x) => { const own = s[k].find((y) => y.id === x.id); if (own) Object.assign(own, { ...x, unit: own.unit, type: own.type, post: own.post }); else s[k].push({ ...x, demo: true }); }));
    s.seq.inc = Math.max(s.seq.inc, d.seq.inc); s.seq.log = Math.max(s.seq.log, d.seq.log); s.seq.mrn = Math.max(s.seq.mrn, d.seq.mrn); s.demo = true;
  };
  const dropPractice = (s) => {
    const gone = new Set(s.patients.filter((p) => p.demo).map((p) => p.id)), incs = new Set(s.incidents.filter((i) => i.demo).map((i) => i.id)), now = Date.now();
    // A real patient in a practice bed keeps their record and goes back to waiting for a bed.
    ['patients', 'incidents', 'cases', 'logs', 'beds', 'units', 'users'].forEach((k) => { s[k] = s[k].filter((x) => !x.demo); });
    s.codes = s.codes.filter((c) => !gone.has(c.pid)); s.cases = s.cases.filter((c) => !gone.has(c.pid));
    s.beds.forEach((b) => { if (gone.has(b.pid)) Object.assign(b, { pid: null, status: 'ready', since: now }); });
    s.units.forEach((u) => { if (incs.has(u.inc)) Object.assign(u, { inc: null, status: 'available', since: now, from: null, to: null, eta: 0 }); });
    s.incidents.forEach((i) => { i.units = i.units.filter((id) => s.units.some((u) => u.id === id)); });
    s.settings.wards = s.settings.wards.filter((w) => !w.demo || s.beds.some((b) => b.unit === w.id)); s.demo = false;
  };
  Object.assign(MC, { blank, addPractice, dropPractice });
  Object.defineProperty(MC, 'UNIT_NAMES', { get: () => Object.fromEntries(MC.S.settings.wards.map((w) => [w.id, w.name])) });
})();
