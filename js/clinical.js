/* Clinical reference data and rules. Illustrative: have a clinician review before any real use. */
(() => {
  'use strict';
  const { HOUR, MIN, age } = MC;

  /* ---------- NEWS2 (Royal College of Physicians, 2017) ---------- */
  const band = (v, steps) => { for (const [max, s] of steps) if (v <= max) return s; return 0; };
  const newsParts = (v, scale2) => {
    const onO2 = Number(v.o2) > 0;
    let sat;
    if (scale2) {
      if (v.spo2 <= 83) sat = 3; else if (v.spo2 <= 85) sat = 2; else if (v.spo2 <= 87) sat = 1;
      else if (v.spo2 <= 92 || !onO2) sat = 0; else if (v.spo2 <= 94) sat = 1; else if (v.spo2 <= 96) sat = 2; else sat = 3;
    } else sat = band(v.spo2, [[91, 3], [93, 2], [95, 1], [100, 0]]);
    return {
      rr: band(v.rr, [[8, 3], [11, 1], [20, 0], [24, 2], [Infinity, 3]]),
      spo2: sat, o2: onO2 ? 2 : 0,
      sbp: band(v.sbp, [[90, 3], [100, 2], [110, 1], [219, 0], [Infinity, 3]]),
      hr: band(v.hr, [[40, 3], [50, 1], [90, 0], [110, 1], [130, 2], [Infinity, 3]]),
      acvpu: v.acvpu === 'A' ? 0 : 3,
      temp: band(v.temp, [[35.0, 3], [36.0, 1], [38.0, 0], [39.0, 1], [Infinity, 2]]),
    };
  };
  /* Returns null where NEWS2 does not apply (under 16, pregnancy) or a parameter is missing. */
  const news = (p, v) => {
    if (!v || age(p.dob) < 16 || p.pregnant) return null;
    if (['rr', 'spo2', 'o2', 'sbp', 'hr', 'temp'].some((k) => typeof v[k] !== 'number') || !v.acvpu) return null;
    const parts = newsParts(v, p.spo2Scale2), total = Object.values(parts).reduce((a, b) => a + b, 0);
    const red = Object.values(parts).includes(3);
    const level = total >= 7 ? 'high' : total >= 5 ? 'medium' : red ? 'red' : 'low';
    return { total, parts, level, every: total >= 7 ? 30 * MIN : level !== 'low' ? HOUR : total > 0 ? 6 * HOUR : 12 * HOUR };
  };
  const NEWS_ADVICE = {
    high: 'Emergency assessment by a critical-care team. Monitor continuously.',
    medium: 'Urgent review by a clinician. Vitals at least hourly.',
    red: 'One parameter scores 3. Urgent ward-based review. Vitals at least hourly.',
    low: 'Routine monitoring.',
  };

  /* ---------- labs: [name, unit, low, high, critical low, critical high, decimals] ---------- */
  const LABS = {
    CBC: [['WBC', '10⁹/L', 4, 11, 1, 30, 1], ['Hemoglobin', 'g/dL', 12, 17, 7, 20, 1], ['Hematocrit', '%', 36, 50, 21, 60, 0], ['Platelets', '10⁹/L', 150, 400, 30, 1000, 0]],
    'Basic metabolic panel': [['Sodium', 'mmol/L', 135, 145, 120, 160, 0], ['Potassium', 'mmol/L', 3.5, 5.1, 2.8, 6.2, 1], ['Chloride', 'mmol/L', 98, 107, 80, 115, 0], ['Bicarbonate', 'mmol/L', 22, 29, 10, 40, 0], ['Urea nitrogen', 'mg/dL', 7, 20, null, 100, 0], ['Creatinine', 'mg/dL', 0.6, 1.3, null, 5, 2], ['Glucose', 'mg/dL', 70, 140, 50, 450, 0]],
    Troponin: [['Troponin, high-sens.', 'ng/L', 0, 14, null, 52, 0]],
    Lactate: [['Lactate', 'mmol/L', 0.5, 2, null, 4, 1]],
    Coagulation: [['INR', '', 0.8, 1.2, null, 5, 1], ['aPTT', 's', 25, 35, null, 100, 0]],
    'Liver panel': [['ALT', 'U/L', 7, 55, null, 1000, 0], ['AST', 'U/L', 8, 48, null, 1000, 0], ['Bilirubin, total', 'mg/dL', 0.1, 1.2, null, 15, 1], ['Alk. phosphatase', 'U/L', 40, 129, null, null, 0]],
    'Blood gas': [['pH', '', 7.35, 7.45, 7.2, 7.6, 2], ['pCO₂', 'mmHg', 35, 45, 20, 70, 0], ['pO₂', 'mmHg', 80, 100, 40, null, 0]],
    'D-dimer': [['D-dimer', 'ng/mL FEU', 0, 500, null, null, 0]],
    'Blood cultures ×2': null, Urinalysis: null, 'Type and screen': null,
  };
  const IMAGING = ['12-lead ECG', 'Chest X-ray', 'CT head without contrast', 'CT angiogram head and neck', 'CT abdomen and pelvis', 'CT pulmonary angiogram', 'X-ray, extremity', 'Ultrasound, abdomen', 'Echocardiogram', 'MRI brain'];
  const NURSING = ['Cardiac monitor', 'IV access', 'Two large-bore IVs', 'NPO', 'Strict intake and output', 'Fall precautions', 'Neuro checks hourly', 'Foley catheter', 'Wound care'];
  const flag = (def, v) => {
    const [, , lo, hi, clo, chi] = def;
    if (clo !== null && v <= clo) return 'LL'; if (chi !== null && v >= chi) return 'HH';
    return v < lo ? 'L' : v > hi ? 'H' : '';
  };
  const isCrit = (o) => !!o.result && (o.result.critical || (o.result.values || []).some((v) => v.flag === 'LL' || v.flag === 'HH'));
  const isAbn = (o) => !!o.result && (o.result.values || []).some((v) => v.flag);

  /* ---------- formulary: name, default dose, route, frequency, class tags, high-alert ---------- */
  const MEDS = [
    ['Acetaminophen', '650 mg', 'PO', 'q6h', ['acetaminophen']], ['Ibuprofen', '400 mg', 'PO', 'q8h', ['nsaid']], ['Ketorolac', '15 mg', 'IV', 'q6h', ['nsaid']],
    ['Aspirin', '324 mg', 'PO', 'once', ['nsaid', 'aspirin', 'antiplatelet']], ['Clopidogrel', '75 mg', 'PO', 'daily', ['antiplatelet']], ['Atorvastatin', '80 mg', 'PO', 'daily', ['statin']],
    ['Metoprolol', '25 mg', 'PO', 'q12h', ['betablocker']], ['Lisinopril', '10 mg', 'PO', 'daily', ['ace']], ['Furosemide', '40 mg', 'IV', 'q12h', ['loop']],
    ['Potassium chloride', '20 mEq', 'PO', 'daily', ['potassium']], ['Heparin', '5,000 units', 'SC', 'q8h', ['anticoagulant'], 1], ['Enoxaparin', '40 mg', 'SC', 'daily', ['anticoagulant'], 1],
    ['Warfarin', '5 mg', 'PO', 'daily', ['anticoagulant'], 1], ['Insulin lispro', '4 units', 'SC', 'q6h', ['insulin'], 1], ['Morphine', '4 mg', 'IV', 'PRN', ['opioid'], 1],
    ['Hydromorphone', '0.5 mg', 'IV', 'PRN', ['opioid'], 1], ['Fentanyl', '50 mcg', 'IV', 'PRN', ['opioid'], 1], ['Ondansetron', '4 mg', 'IV', 'PRN', ['antiemetic']],
    ['Pantoprazole', '40 mg', 'IV', 'daily', ['ppi']], ['Ceftriaxone', '2 g', 'IV', 'daily', ['cephalosporin']], ['Cefazolin', '2 g', 'IV', 'once', ['cephalosporin']],
    ['Piperacillin-tazobactam', '4.5 g', 'IV', 'q6h', ['penicillin']], ['Ampicillin-sulbactam', '3 g', 'IV', 'q6h', ['penicillin']], ['Amoxicillin', '500 mg', 'PO', 'q8h', ['penicillin']],
    ['Azithromycin', '500 mg', 'IV', 'daily', ['macrolide']], ['Vancomycin', '1 g', 'IV', 'q12h', ['vancomycin']], ['Trimethoprim-sulfamethoxazole', '160/800 mg', 'PO', 'q12h', ['sulfa']],
    ['Albuterol nebulizer', '2.5 mg', 'NEB', 'q4h', ['bronchodilator']], ['Ipratropium nebulizer', '0.5 mg', 'NEB', 'q6h', ['bronchodilator']], ['Methylprednisolone', '125 mg', 'IV', 'once', ['steroid']],
    ['Lactated Ringer’s', '1,000 mL', 'IV', 'once', ['fluid']], ['Normal saline', '1,000 mL', 'IV', 'once', ['fluid']], ['Norepinephrine', '0.05 mcg/kg/min', 'IV', 'continuous', ['vasopressor'], 1],
    ['Lorazepam', '2 mg', 'IV', 'PRN', ['benzodiazepine'], 1], ['Naloxone', '0.4 mg', 'IV', 'PRN', ['reversal']], ['Tranexamic acid', '1 g', 'IV', 'once', ['antifibrinolytic']],
  ].map(([name, dose, route, freq, tags, high]) => ({ name, dose, route, freq, tags, high: !!high }));
  const med = (name) => MEDS.find((m) => m.name === name);
  const ROUTES = ['PO', 'IV', 'IM', 'SC', 'NEB', 'PR', 'SL'];
  const FREQ = { once: null, q4h: 4, q6h: 6, q8h: 8, q12h: 12, daily: 24, PRN: null, continuous: null };

  /* Allergy text -> medication classes. An allergy outside this map is shown as "not checked". */
  const ALLERGY = [
    [/penicillin|amoxicillin|ampicillin|piperacillin/i, ['penicillin']], [/cephalosporin|ceftriaxone|cefazolin/i, ['cephalosporin']], [/sulfa|sulfamethoxazole/i, ['sulfa']],
    [/nsaid|ibuprofen|ketorolac|aspirin/i, ['nsaid']], [/morphine|opioid|codeine|hydromorphone/i, ['opioid']], [/vancomycin/i, ['vancomycin']],
    [/heparin|enoxaparin/i, ['anticoagulant']], [/azithromycin|macrolide|erythromycin/i, ['macrolide']], [/ace inhibitor|lisinopril/i, ['ace']],
  ];
  const PAIRS = [
    ['anticoagulant', 'nsaid', 'Higher bleeding risk'], ['anticoagulant', 'anticoagulant', 'Two anticoagulants together'], ['anticoagulant', 'antiplatelet', 'Higher bleeding risk'],
    ['ace', 'potassium', 'Can raise potassium'], ['opioid', 'benzodiazepine', 'Combined sedation and respiratory depression'], ['opioid', 'opioid', 'Two opioids together'],
    ['macrolide', 'antiemetic', 'Both can prolong QT'], ['loop', 'vancomycin', 'Added kidney and hearing risk'], ['ace', 'nsaid', 'Can reduce kidney function'],
  ];
  const activeMeds = (p) => p.orders.filter((o) => o.type === 'med' && o.status === 'active');
  /* stop = must be overridden with a reason; note = shown inline and never interrupts. */
  const checkMed = (p, m, tags) => {
    const stop = [], note = [], unchecked = [];
    p.allergies.forEach((a) => {
      const hits = ALLERGY.filter(([re]) => re.test(a.name)).flatMap(([, t]) => t);
      if (m.toLowerCase().includes(a.name.toLowerCase()) || hits.some((t) => tags.includes(t))) stop.push(`Allergy on file: ${a.name}${a.reaction ? ' (' + a.reaction + ')' : ''}`);
      else if (hits.includes('penicillin') && tags.includes('cephalosporin')) note.push(`Penicillin allergy on file${a.reaction ? ' (' + a.reaction + ')' : ''}. Cross-reaction is uncommon; check the history.`);
      else if (!hits.length) unchecked.push(a.name);
    });
    activeMeds(p).forEach((o) => {
      if (o.name === m) { note.push(`${m} is already active (${o.dose} ${o.route} ${o.freq}).`); return; }
      const t2 = (med(o.name) || { tags: [] }).tags;
      const hit = PAIRS.find(([a, b]) => (tags.includes(a) && t2.includes(b)) || (tags.includes(b) && t2.includes(a)));
      if (hit) note.push(`With ${o.name}: ${hit[2].toLowerCase()}.`);
    });
    if (!tags.length) note.push('Not in the built-in list, so interactions were not checked.');
    return { stop, note, unchecked };
  };

  const SETS = {
    'Sepsis bundle': { why: 'Lactate, cultures before antibiotics, fluids', items: [['lab', 'Lactate'], ['lab', 'Blood cultures ×2'], ['lab', 'CBC'], ['lab', 'Basic metabolic panel'], ['nurs', 'Two large-bore IVs'], ['med', 'Ceftriaxone'], ['med', 'Lactated Ringer’s']] },
    'Chest pain': { why: 'ECG first, serial troponin, aspirin', items: [['img', '12-lead ECG'], ['lab', 'Troponin'], ['lab', 'CBC'], ['lab', 'Basic metabolic panel'], ['img', 'Chest X-ray'], ['nurs', 'Cardiac monitor'], ['med', 'Aspirin']] },
    'Stroke alert': { why: 'Imaging and glucose without delay', items: [['img', 'CT head without contrast'], ['img', 'CT angiogram head and neck'], ['lab', 'Basic metabolic panel'], ['lab', 'Coagulation'], ['nurs', 'Neuro checks hourly'], ['nurs', 'NPO']] },
    'Major trauma': { why: 'Blood, imaging, antifibrinolytic', items: [['lab', 'Type and screen'], ['lab', 'CBC'], ['lab', 'Lactate'], ['lab', 'Coagulation'], ['img', 'Chest X-ray'], ['img', 'CT abdomen and pelvis'], ['nurs', 'Two large-bore IVs'], ['med', 'Tranexamic acid']] },
    'Abdominal pain': { why: 'Labs, imaging, symptom relief', items: [['lab', 'CBC'], ['lab', 'Basic metabolic panel'], ['lab', 'Liver panel'], ['lab', 'Urinalysis'], ['img', 'CT abdomen and pelvis'], ['med', 'Ondansetron'], ['nurs', 'NPO']] },
  };
  const NOTES = {
    'Progress note': 'SUBJECTIVE\n\n\nOBJECTIVE\n{vitals}\n{results}\n\nASSESSMENT\n\n\nPLAN\n',
    'ED provider note': 'CHIEF COMPLAINT\n{complaint}\n\nHISTORY\n\n\nEXAM\n{vitals}\n\nRESULTS REVIEWED\n{results}\n\nMEDICAL DECISION MAKING\n\n\nPLAN\n',
    'Nursing note': '{vitals}\n\nASSESSMENT\n\n\nINTERVENTIONS\n\n\nRESPONSE\n',
    'SBAR call': 'SITUATION\n\n\nBACKGROUND\n{complaint}. Problems: {problems}. Allergies: {allergies}.\n\nASSESSMENT\n{vitals}\n\nRECOMMENDATION\n',
    'Procedure note': 'PROCEDURE\n\n\nINDICATION\n\n\nCONSENT\n\n\nTECHNIQUE\n\n\nCOMPLICATIONS\n\n',
    'Discharge summary': 'REASON FOR VISIT\n{complaint}\n\nPROBLEMS\n{problems}\n\nCOURSE\n\n\nRESULTS\n{results}\n\nMEDICATIONS\n{meds}\n\nALLERGIES\n{allergies}\n\nVITALS AT DISCHARGE\n{vitals}\n\nFOLLOW-UP AND RETURN PRECAUTIONS\n',
    Consult: 'QUESTION ASKED\n\n\nFINDINGS\n{vitals}\n{results}\n\nRECOMMENDATIONS\n',
  };
  /* Imported sets can have gaps; those show as a dash. */
  const has = (x, d) => (typeof x === 'number' ? (d ? x.toFixed(d) : x) : '–'), vitalsText = (v) => `HR ${has(v.hr)}, BP ${has(v.sbp)}/${has(v.dbp)}, RR ${has(v.rr)}, SpO₂ ${has(v.spo2)}%, ${has(v.temp, 1)} °C`;
  const vitalsLine = (p) => {
    const v = MC.lastVitals(p); if (!v) return 'No vitals charted.';
    const n = news(p, v);
    return `Vitals ${MC.stamp(v.at)}: ${vitalsText(v)}, ${v.o2 ? 'on ' + v.o2 + ' L' : v.o2 === 0 ? 'on air' : 'oxygen not recorded'}${v.acvpu ? ', ' + v.acvpu : ''}${n ? ', NEWS2 ' + n.total : ''}`;
  };
  const fillNote = (p, type) => {
    const res = p.orders.filter((o) => o.result).slice(-6).map((o) => {
      const ab = (o.result.values || []).filter((v) => v.flag).map((v) => `${v.name} ${v.val} ${v.unit}`.trim());
      return `${o.name}: ${o.result.text || (ab.length ? ab.join(', ') : (o.result.values || []).every((v) => typeof v.lo === 'number' || typeof v.hi === 'number') ? 'within range' : o.result.values.map((v) => `${v.name} ${v.val} ${v.unit}`.trim()).join(', '))}`;
    }).join('\n') || 'No results yet.';
    const map = {
      vitals: vitalsLine(p), results: res, complaint: p.enc.complaint, problems: p.problems.join(', ') || 'none recorded',
      allergies: p.allergies.map((a) => a.name).join(', ') || (p.nka ? 'no known allergies' : 'not recorded'),
      meds: activeMeds(p).map((o) => `${o.name} ${o.dose} ${o.route} ${o.freq}`).join('\n') || 'none active',
    };
    return NOTES[type].replace(/\{(\w+)\}/g, (_, k) => map[k]);
  };

  /* Next scheduled dose, or null when nothing is due on a clock. */
  const nextDue = (o) => {
    if (o.type !== 'med' || o.status !== 'active' || o.freq === 'PRN' || o.freq === 'continuous' || !(o.freq in FREQ)) return null;
    const done = (o.admin || []).filter((a) => a.action !== 'late'), last = done[done.length - 1];
    if (!last) return o.imp ? null : o.at; // an imported order may have been given elsewhere: see lastUnknown
    return FREQ[o.freq] ? last.at + FREQ[o.freq] * HOUR : null;
  };

  const lastUnknown = (o) => !!o.imp && o.type === 'med' && o.status === 'active' && !!FREQ[o.freq] && !(o.admin || []).length;

  const CALLS = [
    ['Cardiac arrest', 1], ['Chest pain', 1], ['Stroke symptoms', 1], ['Breathing difficulty', 1], ['Major trauma', 1], ['Unconscious', 1], ['Road collision', 2], ['Seizure', 2], ['Overdose', 2],
    ['Severe bleeding', 1], ['Allergic reaction', 1], ['Obstetric', 2], ['Fall', 3], ['Abdominal pain', 3], ['Diabetic problem', 2], ['Behavioral health', 3], ['Sick person', 3], ['Hospital transfer', 4],
  ];
  const ESI = { 1: 'Immediate', 2: 'Emergent', 3: 'Urgent', 4: 'Less urgent', 5: 'Non-urgent' };

  Object.assign(MC, { news, NEWS_ADVICE, LABS, IMAGING, NURSING, flag, isCrit, isAbn, MEDS, med, ROUTES, FREQ, checkMed, activeMeds, SETS, NOTES, fillNote, has, vitalsText, vitalsLine, nextDue, lastUnknown, CALLS, ESI });
})();
