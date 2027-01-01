/* Moving records in from another CAD: reading CSV files, matching columns, checking rows, adding records.
   Rule throughout: a row that can't be understood is refused with a reason. Nothing is guessed silently. */
(() => {
  'use strict';
  const { MIN, HOUR, DAY } = MC;

  /* ---------- reading the file ---------- */
  const decode = (buf) => {
    const u = new Uint8Array(buf);
    if (u[0] === 0x50 && u[1] === 0x4b) throw new Error('This is an Excel workbook. Open it, choose File, Save As, CSV, and save each sheet as its own file.');
    if (u[0] === 0xd0 && u[1] === 0xcf) throw new Error('This is an old Excel workbook. Open it and save each sheet as CSV.');
    if (u[0] === 0x25 && u[1] === 0x50 && u[2] === 0x44) throw new Error('This is a PDF. Export CSV from the old system instead.');
    if (u[0] === 0xff && u[1] === 0xfe) return new TextDecoder('utf-16le').decode(u);
    if (u[0] === 0xfe && u[1] === 0xff) return new TextDecoder('utf-16be').decode(u);
    try { return new TextDecoder('utf-8', { fatal: true }).decode(u); } catch (e) { return new TextDecoder('windows-1252').decode(u); }
  };
  const parse = (text) => {
    text = text.replace(/^\ufeff/, '');
    let d; const sep = text.match(/^sep=(.)\r?\n/i); if (sep) { d = sep[1]; text = text.slice(sep[0].length); }
    if (!d) {
      const n = { ',': 0, ';': 0, '\t': 0, '|': 0 }; let q = false, lines = 0;
      for (const c of text) { if (c === '"') q = !q; else if (!q) { if (c in n) n[c]++; else if (c === '\n' && ++lines > 10) break; } }
      d = Object.keys(n).reduce((a, b) => (n[b] > n[a] ? b : a));
    }
    const rows = []; let row = [], cell = '', q = false, was = false;
    const endCell = () => { row.push(was ? cell : cell.trim()); cell = ''; was = false; }, endRow = () => { endCell(); if (row.some((c) => c.trim())) rows.push(row); row = []; };
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
      else if (c === '"' && !cell.trim()) { q = true; was = true; cell = ''; }
      else if (c === d) endCell(); else if (c === '\n') endRow(); else if (c === '\r') { if (text[i + 1] !== '\n') endRow(); } else if (!was || c.trim()) cell += c;
    }
    if (q) throw new Error('A quotation mark opens and never closes, so the rows can’t be told apart. Export the file again.');
    endRow();
    // Undo the ' that spreadsheets-safe exports put before = + - @
    return { delim: d, rows: rows.map((r) => r.map((c) => c.replace(/^'(?=[=+\-@])/, ''))) };
  };

  /* ---------- what each kind of file can hold ---------- */
  const F = (key, label, alias = '', o = {}) => ({ key, label, w: 2, alias: [label, ...alias.split(',')].map(norm), ...o });
  const norm = (t) => String(t).toLowerCase().replace(/[^a-z0-9]/g, '');
  const T = 'time', id = (w = 0.5) => [
    F('mrn', 'MRN', 'patient id,medical record number,medical record no,mr number,mr no,hospital number,hospital no,chart number,patient number,patient no,pt id,pid,urn,record number,patient mrn,unit number', { w }),
    F('name', 'Patient name', 'name,patient,full name,pt name,patient full name', { w }), F('first', 'First name', 'given name,forename,patient first name,fname,firstname', { w }), F('last', 'Last name', 'surname,family name,patient last name,lname', { w }),
    F('dob', 'Date of birth', 'dob,born,birth date,birthdate,date birth,patient dob', { w, t: 'dob' }),
  ];
  const TYPES = {
    patients: { label: 'Patients and visits', extra: true, file: /patient|visit|encounter|admission|census|adt|demog/i, need: [['name', 'last']], hint: 'One row per patient or per visit. Someone counts as in the hospital now only if the row has a bed or a current status.', fields: [...id(1),
      F('age', 'Age', 'age years,patient age'), F('sex', 'Sex', 'gender,patient sex'), F('phone', 'Phone', 'telephone,mobile,phone number,home phone,cell'), F('contact', 'Emergency contact', 'next of kin,nok,contact'), F('weight', 'Weight', 'weight kg,weight lb,wt'),
      F('allergies', 'Allergies', 'allergy'), F('problems', 'Problems', 'dx,pmh,past medical history,problem list,diagnoses,diagnosis,conditions,medical history,history'), F('code', 'Code status', 'resus status,resuscitation status'), F('iso', 'Isolation', 'precautions,isolation status'),
      F('complaint', 'Reason for visit', 'chief complaint,cc,rfv,complaint,reason,presenting complaint,admit reason,admission reason'), F('mode', 'Arrived by', 'mode,arrival mode,mode of arrival,arrival method'), F('esi', 'ESI', 'acuity,triage level,esi level,triage category,triage acuity'),
      F('status', 'Status', 'visit status,encounter status,patient status,patient class'), F('bed', 'Bed', 'room,bed id,location,room bed,current bed,bed number'), F('ward', 'Ward', 'department,nursing unit,service,floor'),
      F('arrived', 'Arrived', 'arrival time,arrival,arrival date,admit date,admission date,admit time,admitted,visit date,encounter date,registration time,check in', { t: T }), F('triaged', 'Triaged', 'triage time', { t: T }), F('roomed', 'Roomed', 'bed time,roomed time,time to bed', { t: T }), F('seen', 'Seen', 'seen by provider,provider seen time', { t: T }),
      F('dispoAt', 'Disposition time', 'decision time,disposition date', { t: T }), F('departed', 'Departed', 'discharge date,discharged,discharge time,departure time,departure', { t: T }), F('dispo', 'Disposition', 'outcome,discharge disposition'),
      F('provider', 'Physician', 'provider,doctor,attending,attending physician,consultant'), F('nurse', 'Nurse', 'rn,assigned nurse')] },
    allergies: { label: 'Allergies', file: /allerg/i, need: [['what']], who: true, hint: 'One row per allergy.', fields: [...id(), F('what', 'Allergy', 'allergen,substance,allergies,agent,drug,allergy name', { w: 3 }), F('reaction', 'Reaction', 'reactions,manifestation'), F('state', 'Status', 'allergy status', { w: 0.5 })] },
    problems: { label: 'Problems and diagnoses', file: /problem|diagnos|condition/i, need: [['what']], who: true, hint: 'One row per problem.', fields: [...id(), F('what', 'Problem', 'dx,diagnosis,condition,problem name,diagnosis name,description,diagnosis description', { w: 3 }), F('icd', 'Code', 'icd,icd10,icd code,icd10 code,diagnosis code,snomed'), F('state', 'Status', 'problem status', { w: 0.5 })] },
    meds: { label: 'Medications', file: /med(ication)?s?\b|drug|prescri|pharm|\bmar\b/i, need: [['what']], who: true, hint: 'One row per medication. For people not in the hospital these are kept as history.', fields: [...id(), F('what', 'Medication', 'drug,medication name,drug name,med,med name', { w: 3 }), F('dose', 'Dose', 'dosage,strength,dose amount'), F('unit', 'Dose unit', 'dose units,units', { w: 1 }), F('route', 'Route', 'administration route,route of administration'), F('freq', 'Frequency', 'freq,schedule,sig,interval'), F('state', 'Status', 'order status,medication status', { w: 0.5 }), F('at', 'Started', 'start date,start,ordered,order date,start time,date', { t: T, w: 1 }), F('end', 'Stopped', 'stop date,end date,stop', { t: T, w: 1 }), F('last', 'Last given', 'last dose,last administered,last admin', { t: T }), F('by', 'Ordered by', 'prescriber,ordering provider,provider,physician', { w: 1 })] },
    vitals: { label: 'Vitals', file: /vital|obs(ervation)?s?\b/i, need: [['at'], ['hr', 'rr', 'bp', 'sbp', 'spo2', 'temp']], who: true, hint: 'One row per set. Temperatures can be °C or °F.', fields: [...id(), F('at', 'Time', 'date time,datetime,recorded,recorded at,taken,taken at,charted,timestamp,recorded time,time taken,observation time', { t: T, w: 1 }), F('date', 'Date', 'recorded date', { t: 'date', w: 0.5 }), F('hr', 'Heart rate', 'hr,pulse,pulse rate,bpm'), F('rr', 'Respiratory rate', 'rr,resp rate,resp,respirations,respiration rate'), F('bp', 'Blood pressure', 'bp,nibp'), F('sbp', 'Systolic BP', 'sbp,systolic,bp systolic,sys'), F('dbp', 'Diastolic BP', 'dbp,diastolic,bp diastolic,dia'), F('spo2', 'SpO2', 'o2 sat,oxygen saturation,sao2,sats,sat,pulse ox,spo2 percent'), F('o2', 'Oxygen L/min', 'oxygen,o2 flow,o2,o2 l min,oxygen flow,supplemental o2'), F('temp', 'Temperature', 'temp,temp c,temp f,temperature c,temperature f'), F('acvpu', 'Alertness', 'acvpu,avpu,consciousness,loc,level of consciousness'), F('pain', 'Pain', 'pain score,pain level'), F('by', 'Charted by', 'by,recorded by,nurse,taken by,user', { w: 0.5 })] },
    results: { label: 'Lab and imaging results', extra: true, file: /result|lab|imaging|radiol|patholog/i, need: [['what', 'panel'], ['value']], who: true, hint: 'One row per value. Rows with the same panel and time are kept together.', fields: [...id(), F('panel', 'Panel', 'order,order name,test group,battery,panel name,study,exam'), F('what', 'Test', 'test name,component,analyte,component name,result name,lab test,procedure', { w: 2 }), F('value', 'Result', 'value,result value,report,findings,impression,result text', { w: 3 }), F('unit', 'Units', 'unit,uom,result units'), F('range', 'Reference range', 'ref range,normal range,range,reference'), F('flag', 'Flag', 'abnormal flag,abnormal,result flag'), F('kind', 'Category', 'type,modality,result type', { w: 0.5 }), F('at', 'Result time', 'time,date,date time,resulted,result date,collected,collection date,collection time,resulted at,performed', { t: T, w: 1 }), F('by', 'Ordered by', 'ordering provider,provider,physician', { w: 0.5 })] },
    notes: { label: 'Clinical notes', extra: true, file: /note|document/i, need: [['text'], ['at']], who: true, hint: 'One row per note, marked as imported in the chart.', fields: [...id(), F('type', 'Note type', 'type,document type,category,title', { w: 1 }), F('at', 'Time', 'date,date time,datetime,note date,signed,signed at,created,note time,timestamp', { t: T, w: 1 }), F('by', 'Author', 'by,signed by,written by,provider,clinician,user', { w: 1.5 }), F('text', 'Note', 'text,note text,content,body,narrative,comments', { w: 3 })] },
    incidents: { label: 'Calls and incidents', extra: true, file: /incident|call|dispatch|\bcad\b|\bevents?\b|\bruns?\b/i, need: [['type'], ['received', 'dispatched', 'date', 'closed']], hint: 'One row per call. Calls count as closed unless the status says they are open.', fields: [
      F('num', 'Number', 'incident number,incident no,call number,event number,run number,case number,cad number,incident id,call id,event id,incident,call no,job number'), F('type', 'Problem', 'call type,incident type,nature,nature of call,event type,type,complaint,chief complaint,determinant', { w: 1.5 }), F('pri', 'Priority', 'call priority,pri,response priority,severity,code', { w: 1.5 }),
      F('where', 'Address', 'location,incident address,street,incident location,street address,call address,scene address'), F('city', 'City', 'town,municipality,suburb', { w: 1 }), F('lat', 'Latitude', 'lat,y'), F('lng', 'Longitude', 'lng,lon,long,x'), F('caller', 'Caller', 'caller name,reporting party,caller info,caller and phone'), F('phone', 'Caller phone', 'phone,callback,callback number,ani', { w: 1 }), F('patient', 'Patient', 'patient details,patient info,patient name', { w: 0.5 }), F('units', 'Units', 'unit,units assigned,assigned units,responding units,unit id,vehicle'), F('status', 'Status', 'call status,incident status,state', { w: 0.5 }), F('text', 'Notes', 'narrative,comments,remarks,details,description,call notes', { w: 1 }),
      F('date', 'Date', 'call date,incident date,event date', { t: 'date', w: 1 }), F('received', 'Received', 'call received,time received,received time,call time,time,created,date time,datetime,opened,call received time,incident time', { t: T }), F('dispatched', 'Dispatched', 'dispatch time,time dispatched,dispatch', { t: T }), F('enroute', 'En route', 'enroute time,time enroute,responding,time responding', { t: T }), F('onscene', 'On scene', 'arrived,arrived on scene,time on scene,on scene time,arrival time,at scene,time arrived', { t: T }), F('transport', 'Transport', 'transporting,transport time,depart scene,left scene,time transporting', { t: T }), F('athospital', 'At hospital', 'arrived hospital,time at hospital,at hospital time,arrive destination,at destination', { t: T }), F('toc', 'Handover', 'transfer of care,handover time', { t: T }), F('closed', 'Closed', 'cleared,time cleared,clear time,clear,closed time,time closed,completed', { t: T })] },
    units: { label: 'Ambulances', file: /unit|ambulance|vehicle|fleet|apparatus/i, need: [['id']], hint: 'One row per vehicle.', fields: [F('id', 'Call sign', 'unit,unit id,unit name,vehicle,callsign,unit number,radio name,ambulance,vehicle id,apparatus', { w: 3 }), F('type', 'Type', 'unit type,capability,level,vehicle type,service level'), F('lat', 'Base latitude', 'latitude,lat,station latitude'), F('lng', 'Base longitude', 'longitude,lng,lon,long,station longitude')] },
    beds: { label: 'Beds', file: /bed|room/i, need: [['id']], hint: 'One row per bed. New wards are made as needed.', fields: [F('id', 'Bed', 'bed id,bed number,bed name,room,room bed,room number', { w: 3 }), F('ward', 'Ward', 'unit,department,nursing unit,area,floor,ward name'), F('state', 'Status', 'bed status,state', { w: 1 })] },
    staff: { label: 'Staff accounts', file: /staff|user|employee|personnel|account/i, need: [['name', 'last'], ['role']], hint: 'Each person gets a new temporary password. Old passwords are never imported.', fields: [F('name', 'Name', 'full name,staff name,employee name,display name,employee,user', { w: 1 }), F('first', 'First name', 'given name,forename', { w: 1 }), F('last', 'Last name', 'surname,family name', { w: 1 }), F('username', 'Username', 'user name,login,user id,login id,userid,network id', { w: 3 }), F('role', 'Role', 'job title,title,position,user role,job,access level,discipline', { w: 3 }), F('state', 'Status', 'active,account status,employment status', { w: 0.5 })] },
    cases: { label: 'Surgery cases', file: /surg|\bor\b|theat|operat|case/i, need: [['proc'], ['at']], hint: 'One row per operation, past or planned.', fields: [...id(), F('proc', 'Procedure', 'operation,surgery,procedure name', { w: 3 }), F('room', 'Operating room', 'or,room,theatre,theater,or room,suite'), F('surgeon', 'Surgeon', 'primary surgeon,operating surgeon', { w: 3 }), F('at', 'Start', 'scheduled,scheduled time,start time,case date,surgery date,date,scheduled start,date time', { t: T, w: 1 }), F('len', 'Minutes', 'duration,length,duration minutes,estimated duration', { w: 1 }), F('state', 'Status', 'case status', { w: 0.5 })] },
    logs: { label: 'Logbook', extra: true, file: /log|journal|shift/i, need: [['text'], ['at']], hint: 'One row per entry.', fields: [F('num', 'Number', 'entry number,log number,log id', { w: 0.5 }), F('at', 'Time', 'date,date time,datetime,logged,entry time,entry date,log date,log time,timestamp,created', { t: T, w: 1 }), F('by', 'By', 'author,user,entered by,logged by,staff', { w: 1 }), F('cat', 'Category', 'type,entry type,log type', { w: 1.5 }), F('sev', 'Severity', 'priority,level', { w: 1 }), F('where', 'Where', 'location,area,place', { w: 1 }), F('text', 'Entry', 'text,note,description,narrative,details,comments,message,log entry', { w: 3 }), F('follow', 'Follow-up', 'follow up needed,followup', { w: 1.5 })] },
  };
  const ORDER = ['staff', 'beds', 'units', 'patients', 'allergies', 'problems', 'meds', 'vitals', 'results', 'notes', 'incidents', 'cases', 'logs'];

  /* ---------- matching columns ---------- */
  const PRIVATE = /passw|pwd|passcode|\bpin\b|ssn|social ?sec|national ?insurance|credit ?card|card ?number/i; // never kept unless someone chooses to
  const strip = (n) => n.replace(/^(patient|pt|incident|call|visit|encounter|event)(?=.{2})/, '');
  const automap = (type, heads) => {
    const t = TYPES[type], used = new Set(), map = heads.map(() => null);
    [(f, n) => f.alias[0] === n, (f, n) => f.alias.includes(n), (f, n) => f.alias.includes(strip(n))].forEach((hit) => heads.forEach((x, i) => {
      const n = norm(x); if (map[i] || !n || PRIVATE.test(x)) return; const f = t.fields.find((y) => !used.has(y.key) && hit(y, n)); if (f) { map[i] = f.key; used.add(f.key); }
    }));
    // "Arrival date" beside "Arrival time": both halves go to the same field
    const stem = (x) => norm(x).replace(/date|time/, ''); heads.forEach((x, i) => { if (map[i] || !/date|time/i.test(x) || PRIVATE.test(x)) return; const f = t.fields.find((y) => y.t === T && (y.alias.includes(norm(x)) || y.alias.includes(strip(norm(x))))); if (!f) return; const j = map.indexOf(f.key); if (j >= 0 && stem(heads[j]) === stem(x) && /date/i.test(x) !== /date/i.test(heads[j])) map[i] = f.key; });
    if (t.need.some((n) => n[0] === 'at') && !map.includes('at')) { const c = heads.map((x, i) => i).filter((i) => !map[i] && /date|time/i.test(heads[i]) && !PRIVATE.test(heads[i])); if (c.length === 1) map[c[0]] = 'at'; } // the only date in the file
    return map.map((m, i) => m || (t.extra && heads[i].trim() && !PRIVATE.test(heads[i]) ? '+' : ''));
  };
  const missing = (type, map) => TYPES[type].need.filter((g) => !g.some((k) => map.includes(k))).map((g) => g.map((k) => TYPES[type].fields.find((f) => f.key === k).label).join(' or ')).concat(TYPES[type].who && !map.includes('mrn') && !(map.includes('dob') && (map.includes('name') || map.includes('last'))) ? ['MRN, or name with date of birth'] : []);
  const score = (type, heads, name) => { const m = automap(type, heads); return TYPES[type].fields.reduce((a, f) => a + (m.includes(f.key) ? f.w : 0), 0) + (TYPES[type].file.test(name.replace(/[_-]/g, ' ')) ? 3 : 0) - (missing(type, m).length ? 4 : 0); };
  const guess = (heads, name) => ORDER.map((k) => [k, score(k, heads, name)]).sort((a, b) => b[1] - a[1])[0];

  /* ---------- dates ---------- */
  const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  const SLASH = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})(?=\s|T|,|$)/;
  const readTime = (t) => {
    const m = t.match(/^(\d{1,2}):(\d{2})(?::(\d{2})(?:[.,]\d+)?)?\s*([ap])?\.?m?\.?\s*(Z|[+-]\d{2}:?\d{2})?$/i) || t.match(/^(\d{2})(\d{2})()()()$/) || t.match(/^(\d{1,2})()()\s*([ap])\.?m\.?()$/i); if (!m) return null;
    let H = Number(m[1]); const M = Number(m[2] || 0), sec = Number(m[3] || 0); if (m[4]) { if (H < 1 || H > 12) return null; H = H % 12 + (/p/i.test(m[4]) ? 12 : 0); }
    if (H > 23 || M > 59 || sec > 59) return null;
    return { H, M, sec, off: !m[5] ? null : /z/i.test(m[5]) ? 0 : (m[5][0] === '-' ? -1 : 1) * (Number(m[5].slice(1, 3)) * 60 + Number(m[5].slice(-2))) };
  };
  /* -> { t, day: 'YYYY-MM-DD' } | { clock } for a time with no date | null when unreadable */
  const readDate = (raw, order, birth) => {
    let x = raw.trim().replace(/^(mon|tue|wed|thu|fri|sat|sun)[a-z]*\.?,?\s+/i, ''), y, mo, d, rest = '', m;
    const c = readTime(x); if (c && /:|m$/i.test(x)) return { clock: c };
    if ((m = x.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?=\s|T|$)/))) { [y, mo, d] = [m[1], m[2], m[3]]; rest = x.slice(m[0].length); }
    else if ((m = x.match(/^((?:18|19|20|21)\d{2})(\d{2})(\d{2})(\d{2})?(\d{2})?(\d{2})?(?:\.\d+)?([+-]\d{4})?$/)) && Number(m[2]) <= 12) { [y, mo, d] = [m[1], m[2], m[3]]; rest = m[4] ? `${m[4]}:${m[5] || '00'}:${m[6] || '00'}${m[7] || ''}` : ''; }
    else if ((m = x.match(SLASH))) { [mo, d] = order === 'dmy' ? [m[2], m[1]] : [m[1], m[2]]; y = m[3]; rest = x.slice(m[0].length); }
    else if ((m = x.match(/^(\d{1,2})[\s-]*([a-z]{3})[a-z]*\.?[\s,-]*(\d{4}|\d{2})(?=\s|T|,|$)/i)) && MON[m[2].toLowerCase()]) { [d, mo, y] = [m[1], MON[m[2].toLowerCase()], m[3]]; rest = x.slice(m[0].length); }
    else if ((m = x.match(/^([a-z]{3})[a-z]*\.?\s*(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})(?=\s|T|,|$)/i)) && MON[m[1].toLowerCase()]) { [mo, d, y] = [MON[m[1].toLowerCase()], m[2], m[3]]; rest = x.slice(m[0].length); }
    else if (/^\d{5}(\.\d+)?$/.test(x)) { const z = new Date(Math.round((Number(x) - 25569) * 86400) * 1000); [y, mo, d] = [z.getUTCFullYear(), z.getUTCMonth() + 1, z.getUTCDate()]; rest = `${z.getUTCHours()}:${String(z.getUTCMinutes()).padStart(2, '0')}`; } // spreadsheet day number
    else if (/^1\d{9}(\d{3})?$/.test(x)) { const t = Number(x) * (x.length === 10 ? 1000 : 1); return { t, day: MC.isoDay(new Date(t)) }; }
    else return null;
    [y, mo, d] = [y, mo, d].map(Number); const Y = new Date().getFullYear();
    if (y < 100) { y += 2000; if (y > Y + (birth ? 0 : 5)) y -= 100; }
    const chk = new Date(Date.UTC(y, mo - 1, d)); if (y < 1880 || chk.getUTCMonth() !== mo - 1 || chk.getUTCDate() !== d) return null;
    rest = rest.replace(/^[\sT,]+/, '').trim(); const k = rest ? readTime(rest) : { H: 0, M: 0, sec: 0, off: null }; if (!k) return null;
    const t = k.off === null ? new Date(y, mo - 1, d, k.H, k.M, k.sec).getTime() : Date.UTC(y, mo - 1, d, k.H, k.M - k.off, k.sec);
    return { t, y, mo, d, day: `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}` };
  };
  const localOrder = () => { const p = new Intl.DateTimeFormat().formatToParts(new Date()).map((x) => x.type); return p.indexOf('day') < p.indexOf('month') ? 'dmy' : 'mdy'; };
  /* 03/04/2024 can be read two ways. Look for a value that settles it; say so if none does. */
  const dateOrder = (f) => {
    const cols = f.map.map((k, i) => { const x = TYPES[f.type].fields.find((y) => y.key === k); return x && x.t ? i : -1; }).filter((i) => i >= 0); let a = 0, b = 0, eg = '';
    body(f).forEach((r) => cols.forEach((i) => { const m = (r[i] || '').trim().match(SLASH); if (!m) return; eg = eg || r[i].trim(); const x = Number(m[1]), y = Number(m[2]); if (x > 12 && y > 12) return; if (x > 12) a++; else if (y > 12) b++; else if (x !== y) eg = r[i].trim(); }));
    return { any: !!eg, eg, sure: (a > 0) !== (b > 0), mixed: a > 0 && b > 0, order: a > b ? 'dmy' : b > a ? 'mdy' : localOrder() };
  };

  /* ---------- a loaded file ---------- */
  const body = (f) => f.rows.slice(f.header ? f.top + 1 : 0);
  const prep = (f, keep) => {
    const w = Math.max(...f.rows.slice(0, 50).map((r) => r.length));
    f.heads = Array.from({ length: w }, (_, i) => (f.header && (f.rows[f.top][i] || '').trim()) || `Column ${i + 1}`);
    if (!keep) f.type = guess(f.heads, f.name)[0];
    f.map = automap(f.type, f.header ? f.heads : f.heads.map(() => '')); f.dates = dateOrder(f); f.order = f.dates.order; return f;
  };
  const load = (name, buf) => {
    if (buf.byteLength > 40e6) throw new Error('This file is over 40 MB. Split it, for example by year.');
    const { rows, delim } = parse(decode(buf)); if (!rows.length) throw new Error('This file is empty.');
    // Reports often start with a title; the header is the early row that matches most known columns.
    let top = 0, best = 0; rows.slice(0, 10).forEach((r, i) => { const n = Math.max(...ORDER.map((k) => automap(k, r).filter((m) => m && m !== '+').length)); if (n > best && n > 1) { best = n; top = i; } });
    return prep({ id: MC.uid(), name, rows, delim, top, header: true });
  };

  /* ---------- turning rows into records ---------- */
  const BLANK = /^(–|-+|n\/?a|null|nil|none|not recorded|\\n|\?+)$/i;
  const bad = (m) => { throw Object.assign(new Error(m), { row: true }); };
  const title = (n) => { n = n.replace(/\s+/g, ' ').trim(); const m = n.match(/^([^,]+),\s*(.+)$/); return m && !/^(jr|sr|ii|iii|iv|md|do|rn|phd|np|pa)\b\.?$/i.test(m[2]) ? `${m[2]} ${m[1]}` : n; };
  const FREQ = [[/^(stat|once|one time|x ?1|single)/i, 'once'], [/prn|as needed|as required/i, 'PRN'], [/contin|infusion/i, 'continuous'], [/^(bid|b\.i\.d|bd|twice)|q ?12 ?h|every 12|12 hourly/i, 'q12h'], [/^(tid|t\.i\.d|tds|three times)|q ?8 ?h|every 8|8 hourly/i, 'q8h'], [/^(qid|q\.i\.d|qds|four times)|q ?6 ?h|every 6|6 hourly/i, 'q6h'], [/q ?4 ?h|every 4|4 hourly/i, 'q4h'], [/^(qd|od|daily|once daily|every day|qhs|nightly|q ?24 ?h|one daily)/i, 'daily']];
  const freqOf = (t) => (/once (a day|daily)/i.test(t) ? 'daily' : (FREQ.find(([re]) => re.test(t)) || [0, t])[1]);
  const ROLE = [[/admin|supervisor|manager/i, 'admin'], [/dispatch|call ?taker|telecommunicat|controller/i, 'dispatcher'], [/crew|paramedic|\bemt|ambulance|medic\b|flight|driver/i, 'crew'], [/nurs|\brn\b|\blpn\b|midwi/i, 'nurse'], [/physician|doctor|\bmd\b|\bdo\b|resident|consultant|surgeon|registrar.*(med|surg)|practitioner|\bnp\b|\bpa\b/i, 'physician'], [/tech|lab|radiograph|imaging|phlebot/i, 'tech'], [/registr|clerk|reception|admission/i, 'registrar']];

  const run = (s, files, me, batch) => {
    const at = Date.now(), tag = { imp: batch }, rep = files.map(() => ({ add: 0, skip: 0, bad: [], warn: [] })), staff = [], probs = [];
    const lo = (x) => x.toLowerCase(), sets = new Map(), fresh = new Set(), encs = new Map(), wantBed = [];
    const once = (list, key, make) => { let k = sets.get(list); if (!k) { k = new Set(list.map(make)); sets.set(list, k); } if (k.has(key)) return false; k.add(key); return true; };
    const byMrn = new Map(), byShort = new Map(), byWho = new Map(), push = (m, k, v) => { if (m.has(k)) m.get(k).push(v); else m.set(k, [v]); };
    const index = (p) => { push(byMrn, lo(p.mrn), p); push(byShort, lo(p.mrn).replace(/^0+/, ''), p); push(byWho, lo(p.name) + '|' + p.dob, p); };
    s.patients.forEach(index);
    const user = (n) => { const u = n && s.users.filter((x) => !x.demo && (lo(x.name) === lo(n) || x.username === lo(n))); return u && u.length === 1 ? u[0].id : n ? 'ext:' + n : ''; }, author = (n) => 'ext:' + (n || 'Not recorded');
    const fromMrn = (m) => { const a = byMrn.get(lo(m)); if (a) return a[0]; const b = byShort.get(lo(m).replace(/^0+/, '')) || []; return b.length === 1 ? b[0] : null; }; // spreadsheets drop leading zeros
    const nextMrn = () => { let m; do m = String(++s.seq.mrn); while (byMrn.has(m)); return m; };
    const nameIn = (g) => title(g('name') || [g('first'), g('last')].filter(Boolean).join(' '));
    const ward = (n) => { const w = s.settings.wards.find((x) => lo(x.name) === lo(n) || lo(x.id) === lo(n)); if (w) return w.id; const nw = { id: 'w' + batch + s.settings.wards.length, name: n.slice(0, 40), ...tag }; s.settings.wards.push(nw); return nw.id; };
    const mkBed = (b, w) => { const nb = { id: b, unit: w ? ward(w) : (s.settings.wards.find((x) => b.startsWith(x.id.toUpperCase())) || { id: ward('Imported beds') }).id, status: 'ready', pid: null, since: at, ...tag }; s.beds.push(nb); return nb; };
    const bedId = (b) => { b = b.toUpperCase().replace(/\s+/g, '-'); if (b.length > 16) bad(`Bed name “${b}” is longer than 16 characters`); return b; };

    /* g(key) text, g.t(key) time, g.n(key) number, g.warn(text), g.extra() unmatched columns */
    const reader = (f, r, i, out) => {
      const heads = f.heads, g = (k) => { const v = f.cols[k] ? f.cols[k].map((c) => (r[c] || '').trim()).filter((x) => x && !BLANK.test(x)) : []; if (v.length === 2 && TYPES[f.type].fields.find((x) => x.key === k).t) { if (readTime(v[0]) && !readTime(v[1])) v.reverse(); v[0] = v[0].replace(/[T\s]+(12:00(:00)?\s*am|00?:00(:00)?(\.0+)?)$/i, ''); } return v.join(' '); };
      g.raw = (k) => (f.cols[k] ? (r[f.cols[k][0]] || '').trim() : ''); g.head = (k) => (f.cols[k] ? heads[f.cols[k][0]] : '');
      const field = (k) => TYPES[f.type].fields.find((x) => x.key === k).label;
      g.day = (k, birth) => { const v = g(k); if (!v) return null; const d = readDate(v, f.order, birth); if (!d || d.clock) bad(`${field(k)} “${v}” is not a date`); return d; };
      g.t = (k, after) => {
        const v = g(k); if (!v) return null; let d = readDate(v, f.order);
        if (!d && /^\d{3,4}$/.test(v)) { const c = readTime(v.padStart(4, '0')); if (c) d = { clock: c }; }
        if (!d) bad(`${field(k)} “${v}” is not a time that can be read`);
        if (d.clock) { const b = g.day('date') || (after && ((x) => ({ y: x.getFullYear(), mo: x.getMonth() + 1, d: x.getDate() }))(new Date(after))); if (!b) bad(`${field(k)} “${v}” has no date`); let t = new Date(b.y, b.mo - 1, b.d, d.clock.H, d.clock.M, d.clock.sec).getTime(); if (after && t < after - 12 * HOUR) t = new Date(b.y, b.mo - 1, b.d + 1, d.clock.H, d.clock.M, d.clock.sec).getTime(); return t; }
        if (d.t > at + DAY && f.type !== 'cases') bad(`${field(k)} “${v}” is in the future. Check the date order`);
        return d.t;
      };
      g.n = (k, min, max) => { let v = g(k); if (!v) return undefined; v = v.replace(/\s*(bpm|kgs?|lbs?|pounds|%|°\s*[cf]?|c|f|l(\/min)?|mmhg|min(ute)?s?)$/i, '').trim(); if (/,/.test(v)) v = f.delim !== ';' && /^\d{1,3}(,\d{3})+(\.\d+)?$/.test(v) ? v.replace(/,/g, '') : v.replace(',', '.'); const n = Number(v); if (v === '' || !Number.isFinite(n)) bad(`${field(k)} “${g(k)}” is not a number`); if (n < min || n > max) bad(`${field(k)} ${g(k)} is outside the possible range`); return n; };
      g.warn = (why) => out.warn.push({ row: i, why });
      g.extra = () => f.map.map((m, c) => (m === '+' && (r[c] || '').trim() ? `${heads[c]}: ${r[c].trim()}` : '')).filter(Boolean).join('\n');
      return g;
    };
    const find = (g) => {
      const m = g('mrn'), n = nameIn(g), d = g.day('dob', true);
      if (m) { const p = fromMrn(m); if (!p) bad(`No patient here has MRN ${m}. Import the patients file too`); if (d && !p.dobEst && p.dob !== d.day) bad(`MRN ${m} belongs to someone with a different date of birth`); return p; }
      if (!n || !d) bad('No MRN, and no name with date of birth, to match a patient');
      const a = byWho.get(lo(n) + '|' + d.day) || []; if (a.length !== 1) bad(a.length ? `More than one patient is called ${n} with that date of birth` : `No patient here matches ${n}, born ${d.day}`); return a[0];
    };
    const addAllergy = (p, name, reaction) => { if (p.allergies.some((a) => lo(a.name) === lo(name))) return false; p.allergies.push({ name, reaction, ...tag }); p.nka = false; return true; };
    const addProblem = (p, x) => { if (p.problems.some((y) => lo(y) === lo(x))) return false; p.problems.push(x); if (!fresh.has(p)) probs.push([p.id, x]); return true; };
    const split = (t) => (/[;|\n]/.test(t) ? t.split(/[;|\n]/) : t.split(/,(?![^(]*\))/)).map((x) => x.trim()).filter(Boolean);
    const NKA = /^(nkda?|nka|none|nil|no|none known|nil known|no known (drug )?allerg(y|ies))\.?$/i;
    const inHouse = (p) => { const e = (encs.get(p) || [p.enc]).find((x) => x && x.status !== 'discharged'); return !!e; };

    const row = {
      staff: (g, r, i) => {
        const name = nameIn(g); if (!name) bad('No name'); const role = g('role'); if (!role) bad('No role'); const R = Object.keys(MC.ROLES).find((k) => lo(role) === k || lo(role) === lo(MC.ROLES[k].label)) || (ROLE.find(([re]) => re.test(role)) || [])[1];
        if (!R) bad(`Role “${role}” isn’t one of: ${Object.values(MC.ROLES).map((x) => x.label.toLowerCase()).join(', ')}`);
        const ascii = (t) => t.replace(/đ/g, 'd').replace(/Đ/g, 'D').normalize('NFD').replace(/[^\x20-\x7e]/g, '').toLowerCase(); let u = MC.auth.cleanName(ascii(g('username')).split('@')[0].replace(/^.*\\/, '').replace(/\s+/g, '.'));
        if (!u) { const w = ascii(name).replace(/^(dr|mr|mrs|ms|prof)\.?\s+/, '').replace(/[^a-z .-]/g, '').split(/\s+/).filter(Boolean); const base = (w.length > 1 ? `${w[0]}.${w[w.length - 1]}` : w[0] || '').slice(0, 28); if (s.users.some((x) => x.name === name && !x.demo)) return false; u = base; for (let n = 2; s.users.some((x) => x.username === u); n++) u = base + n; }
        else if (s.users.some((x) => x.username === u)) return false;
        const e = MC.auth.nameProblem(u); if (e) bad(`Username “${u}”: ${e}`);
        const active = !/^(inactive|disabled|terminated|no|false|0|n|former|left)/i.test(g('state')), rec = { id: `u${batch}x${i}`, name, username: u, role: R, active, ...tag };
        s.users.push(rec); if (active) staff.push({ id: rec.id, name, username: u, role: R }); if (R === 'admin') g.warn(`${name} becomes an administrator`);
      },
      beds: (g) => { const b = bedId(g('id')); if (!b) bad('No bed name'); if (s.beds.some((x) => x.id === b)) return false; const nb = mkBed(b, g('ward')), st = g('state'); if (/dirty|clean(ing)?\b(?!ed)|housekeep/i.test(st) && !/^clean$/i.test(st)) nb.status = 'dirty'; else if (/clos|block|out of|maint/i.test(st)) nb.status = 'closed'; },
      units: (g) => {
        const u = g('id').toUpperCase().replace(/\s+/g, ''); if (!u) bad('No call sign'); if (!/^[A-Z0-9-]{1,12}$/.test(u)) bad(`Call sign “${u}” needs up to 12 letters, numbers and dashes`); if (s.units.some((x) => x.id === u)) return false;
        const t = g('type'), type = /heli|air|hems|rotor/i.test(t) ? 'Helicopter' : /super|command|chief/i.test(t) ? 'Supervisor' : /als|advanced|paramedic|micu|critical/i.test(t) ? 'ALS' : 'BLS'; if (type === 'BLS' && !/bls|basic|emt/i.test(t)) g.warn(`${u}: ${t ? `type “${t}” not recognised` : 'no type'}, set to BLS`);
        const la = g.n('lat', -90, 90), ln = g.n('lng', -180, 180); const post = la !== undefined && ln !== undefined ? { lat: la, lng: ln } : null; s.units.push({ id: u, type, post, status: 'available', since: at, inc: null, crew: null, from: post, to: post, eta: 0, ...tag });
      },
      patients: (g) => {
        const name = nameIn(g); if (!name) bad('No name'); const d = g.day('dob', true), m = g('mrn'), old = m ? byMrn.get(lo(m)) && byMrn.get(lo(m))[0] : d && (byWho.get(lo(name) + '|' + d.day) || [])[0];
        if (d && d.t > at) bad('Date of birth is in the future'); const age = g.n('age', 0, 125); if (!old && !d && age === undefined) bad('No date of birth or age');
        if (old && d && !old.dobEst && old.dob !== d.day) bad(`MRN ${m} already belongs to ${old.name}, born ${old.dob}`);
        const arrived = g.t('arrived'), later = (k) => g.t(k, arrived), st = g('status'), bed = g('bed') && bedId(g('bed')), dt = g('dispo'), departed = later('departed'), admit = /^admit/i.test(dt);
        const ended = /discharg|depart|clos|complet|left|\bama\b|lwbs|elope|decease|died|expired|transfer|inactive|cancel|finish|outpatient/i, cur = /active|current|admit|in.?patient|in.?house|wait|\bed\b|\ber\b|emergency|open|regist|arriv|progress|room|triage|board|observ|in hospital/i;
        let here = !departed && !!bed && (!dt || admit); if (st) { here = !departed && !ended.test(st) && cur.test(st); if (!ended.test(st) && !cur.test(st)) g.warn(`Status “${st}” not recognised, filed as a past visit`); }
        if (here && !arrived) bad('In the hospital now, but with no arrival time');
        const reason = g('complaint'), hasVisit = !!(arrived || departed || reason), esi = Number((g('esi').match(/[1-5]/) || [])[0]) || null;
        if (old && (!hasVisit || [...(encs.get(old) || []), old.enc, ...old.visits].some((e) => e && (arrived ? Math.abs(e.arrived - arrived) < MIN : e.complaint === reason)))) return false;
        let p = old;
        if (!p) {
          const sx = g('sex'), w = g.n('weight', 0.3, 900), lb = /lb|pound/i.test(g('weight') + g.head('weight')), cs = g('code'), iso = g('iso'), all = g.raw('allergies');
          p = { id: 'p' + batch + s.patients.length, mrn: m || nextMrn(), name: name.slice(0, 80), dob: d ? d.day : `${new Date().getFullYear() - Math.round(age)}-01-01`, dobEst: !d, sex: /^(f|w|2)/i.test(sx) ? 'F' : /^(m|1)/i.test(sx) ? 'M' : 'X', phone: g('phone'), contact: g('contact'), weight: w === undefined ? null : lb ? Math.round(w * 4.536) / 10 : w, allergies: [], nka: false, problems: [],
            codeStatus: !cs || /full|yes|^cpr/i.test(cs) ? 'Full code' : /comfort|palliat|hospice/i.test(cs) ? 'Comfort care' : /dni|intubat/i.test(cs) ? 'DNR / DNI' : /dnr|dnar|dnacpr|no cpr|do not/i.test(cs) ? 'DNR' : cs, iso: /air/i.test(iso) ? 'Airborne' : /drop/i.test(iso) ? 'Droplet' : /cont/i.test(iso) ? 'Contact' : iso.length > 1 && !/^no/i.test(iso) ? iso : '', spo2Scale2: false, vitals: [], notes: [], orders: [], visits: [], handoff: null, enc: null, ...tag };
          s.patients.push(p); index(p); fresh.add(p); encs.set(p, []);
          if (cs && p.codeStatus === cs) g.warn(`Code status “${cs}” kept as written`); if (!m) g.warn(`${name} had no MRN, given ${p.mrn}`);
          split(all).forEach((a) => { if (NKA.test(a)) { p.nka = !p.allergies.length; return; } if (BLANK.test(a) || /^unknown$/i.test(a)) return; const q = a.match(/^(.*?)\s*(?::\s*|\()(.*?)\)?$/); addAllergy(p, (q ? q[1] : a).trim(), q ? q[2].trim() : ''); });
        }
        split(g('problems')).forEach((x) => addProblem(p, x));
        const extra = g.extra(); if (extra) p.notes.push({ id: MC.uid(), type: 'Details from the old system', at: arrived || at, by: author(me.name), text: extra, addenda: [], ...tag });
        if (!hasVisit) return true;
        if (here && !fresh.has(p)) { g.warn(`${p.name} is already here, so this was added as an earlier visit`); here = false; }
        const edBed = bed && ((s.beds.find((b) => b.id === bed) || {}).unit === 'ED' || /^(ed|er|resus)\b/i.test(bed)), adm = /admit|in.?patient|observ/i.test(st) || admit, inp = here && (bed ? !edBed : adm), triaged = later('triaged') || (esi ? arrived : null);
        const e = { status: here ? (inp ? 'inpatient' : 'ed') : 'discharged', arrived, mode: /ambul|ems|\bair\b/i.test(g('mode')) ? 'Ambulance' : g('mode') || 'Not recorded', complaint: reason || 'Not recorded', esi, triaged, roomed: later('roomed') || (here && edBed ? arrived : null), seen: later('seen'), dispoAt: later('dispoAt') || (inp || (here && adm) ? arrived : null), dispo: inp || (here && adm) ? 'Admit' : /lwbs|left (without|before)/i.test(dt) ? 'Left before being seen' : dt || (here ? null : 'Not recorded'), provider: user(g('provider')) || null, nurse: user(g('nurse')) || null, ...tag };
        if (inp) e.admitted = arrived; if (departed) e.departed = departed;
        if (fresh.has(p)) encs.get(p).push(e); else { p.visits.push(e); p.visits.sort((a, b) => a.arrived - b.arrived); }
        if (here && bed) wantBed.push([p, bed, g('ward'), g, e]);
      },
      allergies: (g) => { const p = find(g), x = g.raw('what'); if (NKA.test(x)) { if (p.allergies.length || p.nka) return false; p.nka = true; return true; } if (!g('what')) bad('No allergy named'); if (/inactive|resolved|error|refuted/i.test(g('state'))) { g.warn(`${x} is marked ${g('state')}, not added`); return false; } return addAllergy(p, g('what'), g('reaction')); },
      problems: (g) => { const p = find(g), x = g('what'); if (!x) bad('No problem named'); return addProblem(p, x + (g('icd') ? ` (${g('icd')})` : '') + (/resolved|inactive|past/i.test(g('state')) ? ', resolved' : '')); },
      meds: (g) => {
        const p = find(g), n = g('what'); if (!n) bad('No medication named'); const std = MC.MEDS.find((m) => lo(m.name) === lo(n)), a = g.t('at'), end = g.t('end'), last = g.t('last'), dose = [g('dose'), g('unit')].filter(Boolean).join(' '), freq = freqOf(g('freq')), route = { oral: 'PO', po: 'PO', bymouth: 'PO', iv: 'IV', intravenous: 'IV', im: 'IM', intramuscular: 'IM', sc: 'SC', sq: 'SC', subq: 'SC', subcutaneous: 'SC', nebulized: 'NEB', inhaled: 'NEB', neb: 'NEB', pr: 'PR', rectal: 'PR', sl: 'SL', sublingual: 'SL' }[norm(g('route'))] || g('route');
        const name = std ? std.name : n; if (!once(p.orders, `${lo(name)}|${dose}|${a}`, (o) => `${lo(o.name)}|${o.dose || ''}|${o.at}`)) return false;
        const off = (end && end < at) || /stop|discont|inactive|complet|held|cancel|ended|expired/i.test(g('state')); if (!off && inHouse(p) && !last) g.warn(`${name} for ${p.name} has no last-given time. Check when the next dose is due`);
        p.orders.push({ id: MC.uid() + p.orders.length, type: 'med', name, dose, route, freq, high: !!(std && std.high), priority: 'Routine', status: off ? 'stopped' : inHouse(p) ? 'active' : 'history', at: a, by: author(g('by')), admin: last ? [{ at: last, by: 'ext:Old system', action: 'given', note: '' }] : [], ...tag });
      },
      vitals: (g) => {
        const p = find(g), v = { at: g.t('at') || (g.day('date') || {}).t }; if (!v.at) bad('No time');
        [['hr', 0, 350], ['rr', 0, 100], ['sbp', 0, 320], ['dbp', 0, 220], ['pain', 0, 10]].forEach(([k, a, b]) => { const x = g.n(k, a, b); if (x !== undefined) v[k] = x; });
        const bp = g('bp'); if (bp) { const m = bp.match(/^(\d{2,3})\s*[/\\]\s*(\d{2,3})/); if (!m || m[1] > 320 || m[2] > 220) bad(`Blood pressure “${bp}” can’t be read`); v.sbp = Number(m[1]); v.dbp = Number(m[2]); } if (v.dbp > v.sbp) bad('Diastolic BP is higher than systolic');
        let x = g.n('spo2', 0, 100); if (x !== undefined) { if (x <= 1) x = Math.round(x * 100); if (x < 20) bad(`SpO₂ ${g('spo2')} is outside the possible range`); v.spo2 = x; }
        if (/room|^ra$|^air/i.test(g('o2'))) v.o2 = 0; else { x = g.n('o2', 0, 80); if (x !== undefined) v.o2 = x; }
        x = g.n('temp', 20, 115); if (x !== undefined) { if (x > 45) x = Math.round((x - 32) / 1.8 * 10) / 10; if (x < 20 || x > 45) bad(`Temperature ${g('temp')} is outside the possible range`); v.temp = x; }
        const al = g('acvpu').toUpperCase(); if (al) { const L = /CONF|^C/.test(al) ? 'C' : /VOICE|VERBAL|^V/.test(al) ? 'V' : /PAIN|^P/.test(al) ? 'P' : /UNRES|^U/.test(al) ? 'U' : /^A/.test(al) ? 'A' : ''; if (L) v.acvpu = L; else g.warn(`Alertness “${g('acvpu')}” not recognised, left out`); }
        if (['hr', 'rr', 'sbp', 'spo2', 'temp'].every((k) => v[k] === undefined)) bad('No vital signs in this row');
        const key = (z) => [z.at, z.hr, z.sbp, z.spo2, z.temp].join('|'); if (!once(p.vitals, key(v), key)) return false;
        p.vitals.push({ ...v, by: author(g('by')), ...tag });
      },
      results: (g) => {
        const p = find(g), what = g('what') || g('panel'), panel = g('panel') || what, val = g('value'), t = g.t('at'); if (!what) bad('No test named'); if (!t) bad('No date'); if (!val) bad('No result in this row');
        const txt = g('kind') + ' ' + panel + ' ' + what, type = /x-?ray|radiog|\bct\b|\bmri?\b|ultraso|\bus\b|echo|\becg|\bekg|scan|angiogr|imaging|radiol/i.test(txt) ? 'img' : 'lab', fl = g('flag').toUpperCase(), rg = g('range');
        const same = p.orders.filter((o) => lo(o.name) === lo(panel) && o.result && Math.abs(o.result.at - t) < MIN), long = val.length > 40 || type === 'img', dup = same.some((o) => (long ? (o.result.text || '').includes(val) : (o.result.values || []).some((v) => lo(v.name) === lo(what)) || (o.result.text || '').startsWith(`${what}: ${val}`))); if (dup) return false;
        const num = /^[-+]?\d+([.,]\d+)?$/.test(val) ? Number(val.replace(',', '.')) : null, m = rg.match(/(-?[\d.]+)\s*(?:-|–|to)\s*(-?[\d.]+)/), lt = rg.match(/^[<≤]\s*=?\s*([\d.]+)/), gt = rg.match(/^[>≥]\s*=?\s*([\d.]+)/), lohi = m ? [Number(m[1]), Number(m[2])] : lt ? [-Infinity, Number(lt[1])] : gt ? [Number(gt[1]), Infinity] : null, dir = lohi && num !== null ? (num < lohi[0] ? 'L' : num > lohi[1] ? 'H' : '') : '';
        const flag = /^(HH|LL)$/.test(fl) ? fl : /CRIT|PANIC|^AA$|\*\*/.test(fl) ? (dir === 'L' || /LOW/.test(fl) ? 'LL' : 'HH') : /^(H|HIGH|ABOVE.*|\+)$/.test(fl) ? 'H' : /^(L|LOW|BELOW.*)$/.test(fl) ? 'L' : /^(A|ABN.*|Y|YES|TRUE|\*)$/.test(fl) ? dir || 'A' : /^(N|NORMAL|NO|FALSE)$/.test(fl) ? '' : dir;
        let o = same.find((y) => y.imp === batch); const extra = g.extra(), unit = g('unit');
        if (!o) { o = { id: MC.uid() + p.orders.length, type, name: panel, priority: 'Routine', status: 'resulted', at: t, by: author(g('by')), result: { at: t, by: 'ext:Old system' }, ...tag }; if (!inHouse(p) || at - t > DAY) o.ack = { by: 'ext:Old system', at: t }; p.orders.push(o); }
        if (long) o.result.text = [o.result.text, (lo(what) !== lo(panel) ? what + ': ' : '') + val].filter(Boolean).join('\n'); else (o.result.values = o.result.values || []).push({ name: what, unit, lo: lohi && Number.isFinite(lohi[0]) ? lohi[0] : null, hi: lohi && Number.isFinite(lohi[1]) ? lohi[1] : null, val: num === null ? val : num, flag });
        if (flag.length > 1 && long) o.result.critical = true; if (extra) o.result.more = [o.result.more, extra].filter(Boolean).join('\n');
      },
      notes: (g) => { const p = find(g), t = g.t('at'), text = g('text'); if (!text) bad('The note is empty'); if (!t) bad('No date'); const x = [text, g.extra()].filter(Boolean).join('\n\n'); if (!once(p.notes, t + x, (n) => n.at + n.text)) return false; p.notes.push({ id: MC.uid() + p.notes.length, type: g('type') || 'Note', at: t, by: author(g('by')), text: x, addenda: [], ...tag }); },
      incidents: (g) => {
        const KEYS = ['received', 'dispatched', 'enroute', 'onscene', 'transport', 'athospital', 'toc', 'closed'], times = {}; let prev = null;
        KEYS.forEach((k) => { const t = g.t(k, prev); if (t) { times[k] = t; prev = prev || t; } }); if (!prev) { const d = g.day('date'); if (!d) bad('No date or time'); times.received = d.t; } if (!times.received) { times.received = Math.min(...Object.values(times)); g.warn('No time received, so the first time in the row was used'); }
        const type = g('type'); if (!type) bad('No problem or call type'); const ref = g('num'), n0 = /^\d{1,12}$/.test(ref) ? Number(ref) : 0;
        if (s.incidents.some((i) => (ref ? i.ref === ref || (n0 && i.n === n0 && Math.abs(i.times.received - times.received) < MIN) : i.type === type && Math.abs(i.times.received - times.received) < MIN && i.where === g('where')))) return false;
        const pt = g('pri'), std = (MC.CALLS.find((c) => lo(c[0]) === lo(type)) || [0, 0])[1]; let pri = /^(e|echo|d|delta|crit.*|emerg.*|immediate|highest|hot)$/i.test(pt) ? 1 : /^(c|charlie|high|urgent)$/i.test(pt) ? 2 : /^(b|bravo|med.*|normal|routine)$/i.test(pt) ? 3 : /^(a|alpha|o|omega|low.*|cold|non.*)$/i.test(pt) ? 4 : Math.min(4, Number((pt.match(/^(?:p|pri|priority|code|level)?\s*-?\s*([1-9])$/i) || [])[1]) || 0);
        if (!pri) { pri = std || 3; g.warn(`${pt ? `Priority “${pt}” not recognised` : 'No priority'}, set to P${pri}`); }
        const la = g.n('lat', -90, 90), ln = g.n('lng', -180, 180), open = !times.closed && /open|active|pending|progress|assigned|waiting|dispatched|en ?route|scene|new/i.test(g('status')), ut = g('units'), us = (/[,;|/+]/.test(ut) ? ut.split(/[,;|/+]/) : /^([a-z]+-?\d+\s+)+[a-z]+-?\d+$/i.test(ut) ? ut.split(/\s+/) : [ut]).map((x) => x.toUpperCase().replace(/\s+/g, '')).filter(Boolean);
        let n = n0; if (!n || s.incidents.some((i) => i.n === n)) { do n = ++s.seq.inc; while (s.incidents.some((i) => i.n === n)); } else s.seq.inc = Math.max(s.seq.inc, n);
        const where = [g('where'), g('city')].filter(Boolean).join(', '), log = [{ at: times.received, by: 'ext:Old system', text: ['From the old system.', ref && ref !== String(n) && `Number there: ${ref}.`, g('text')].filter(Boolean).join(' ') }], ex = g.extra(); if (ex) log.push({ at: times.received, by: 'ext:Old system', text: ex.replace(/\n/g, '. ') }); if (!where) g.warn('No address');
        if (open) { Object.keys(times).forEach((k) => { if (k !== 'received') delete times[k]; }); if (us.length) g.warn(`Open call: ${us.join(', ')} must be assigned again here`); } else times.closed = times.closed || Math.max(...Object.values(times));
        s.incidents.push({ id: 'i' + batch + s.incidents.length, n, ref, type, pri, lat: la === undefined || ln === undefined ? null : la, lng: la === undefined || ln === undefined ? null : ln, where: where || 'Address not recorded', caller: [g('caller'), g('phone')].filter(Boolean).join(', '), patient: g('patient'), status: open ? 'open' : 'closed', times, units: [], hist: open ? [] : us, log, ...tag });
      },
      cases: (g) => {
        const proc = g('proc'), t = g.t('at'), name = nameIn(g), m = g('mrn'); if (!proc) bad('No procedure'); if (!t) bad('No start time'); const p = m || g('dob') ? find(g) : null; if (!p && !name) bad('No patient'); const who = p ? p.name : name; if (!once(s.cases, `${t}|${lo(proc)}|${lo(who)}`, (c) => `${c.at}|${lo(c.proc)}|${lo(c.patient)}`)) return false;
        const len = g.n('len', 1, 1440) || 60, st = g('state'), done = /done|complet|finish/i.test(st) || t + len * MIN < at; if (/cancel/i.test(st)) { g.warn(`${proc} for ${who} was cancelled, not added`); return false; }
        s.cases.push({ id: 'c' + batch + s.cases.length, room: g('room') || 'Room not recorded', proc, surgeon: g('surgeon') || 'Surgeon not recorded', patient: who, pid: p ? p.id : null, at: t, len, phase: done ? 'done' : 'scheduled', times: done ? { done: t + len * MIN } : {}, check: {}, ...tag });
      },
      logs: (g) => { const t = g.t('at'), text = [g('text'), g.extra()].filter(Boolean).join('\n'); if (!g('text')) bad('The entry is empty'); if (!t) bad('No date'); if (!once(s.logs, t + text, (l) => l.at + l.text)) return false; const sv = g('sev'), fu = g('follow'), done = /clos|done|complete/i.test(fu); s.logs.push({ id: 'l' + batch + s.logs.length, n: ++s.seq.log, cat: g('cat') || 'Other', sev: /high|crit|sever|major/i.test(sv) ? 'High' : /med|mod/i.test(sv) ? 'Medium' : 'Low', where: g('where'), text, at: t, by: author(g('by')), follow: !!fu && !/^(no|false|0|n)$/i.test(fu), done: done ? { by: '', at: t } : null, addenda: [], ...tag }); },
    };

    const settle = () => { // after all patient rows: pick each new patient's current visit, then fill beds
      encs.forEach((list, p) => {
        list.sort((a, b) => a.arrived - b.arrived); const here = list.filter((e) => e.status !== 'discharged'), cur = here[here.length - 1] || list[list.length - 1];
        here.slice(0, -1).forEach((e) => { e.status = 'discharged'; });
        p.enc = cur || { status: 'discharged', arrived: null, mode: 'Not recorded', complaint: 'No visit in the old system', esi: null, triaged: null, roomed: null, seen: null, dispoAt: null, dispo: 'Not in hospital', provider: null, nurse: null }; p.visits = list.filter((e) => e !== cur);
      });
      wantBed.forEach(([p, id, w, g, e]) => { if (p.enc !== e) return; const b = s.beds.find((x) => x.id === id) || mkBed(id, w); if (b.pid) { g.warn(`Bed ${id} is taken, so ${p.name} is waiting for a bed`); return; } if (w && b.imp !== batch && b.unit !== ward(w)) g.warn(`Bed ${id} is in another ward here`); Object.assign(b, { pid: p.id, status: 'occupied', since: e.roomed || e.arrived }); });
      encs.clear();
    };
    ORDER.forEach((type) => {
      files.forEach((f, k) => {
        if (f.type !== type) return; const R = rep[k], miss = missing(type, f.map); if (miss.length) { R.miss = miss; return; }
        f.cols = {}; f.map.forEach((m, i) => { if (m && m !== '+') (f.cols[m] = f.cols[m] || []).push(i); });
        body(f).forEach((r, i) => { const line = i + (f.header ? f.top + 2 : 1); try { if (row[type](reader(f, r, line, R), r, i) === false) R.skip++; else R.add++; } catch (e) { if (!e.row) throw e; R.bad.push({ row: line, why: e.message, data: r }); } });
      });
      if (type === 'patients') settle();
    });
    s.patients.forEach((p) => { if (p.vitals.some((v) => v.imp === batch)) p.vitals.sort((a, b) => a.at - b.at); if (p.notes.some((n) => n.imp === batch)) p.notes.sort((a, b) => a.at - b.at); if (p.orders.some((o) => o.imp === batch)) p.orders.sort((a, b) => a.at - b.at); });
    s.logs.sort((a, b) => a.at - b.at);
    const total = rep.reduce((n, r) => n + r.add, 0);
    if (total) (s.imports = s.imports || []).push({ id: batch, at, by: me.name, n: total, probs, files: files.map((f, i) => ({ name: f.name, type: f.type, add: rep[i].add })).filter((f) => f.add) });
    return { rep, staff, total };
  };

  /* Take one import out again. Records made by hand stay, except work charted on imported patients. */
  const drop = (s, batch, me) => {
    const b = (s.imports || []).find((x) => x.id === batch), mine = (x) => x.imp === batch, keep = (x) => !mine(x), gone = new Set(s.patients.filter(mine).map((p) => p.id)), inc = new Set(s.incidents.filter(mine).map((i) => i.id)), now = Date.now();
    s.beds.forEach((x) => { if (gone.has(x.pid)) Object.assign(x, { pid: null, status: 'ready', since: now }); });
    s.patients = s.patients.filter(keep); s.patients.forEach((p) => { ['vitals', 'notes', 'orders', 'visits', 'allergies'].forEach((k) => { p[k] = p[k].filter(keep); }); const x = b.probs.filter(([id]) => id === p.id).map((y) => y[1]); if (x.length) p.problems = p.problems.filter((y) => !x.includes(y)); });
    s.incidents = s.incidents.filter(keep); s.incidents.forEach((i) => { if (gone.has(i.pid)) delete i.pid; }); s.units.forEach((u) => { if (inc.has(u.inc)) Object.assign(u, { inc: null, status: 'available', since: now, from: u.post, to: u.post, eta: 0 }); });
    s.cases = s.cases.filter((c) => keep(c) && !gone.has(c.pid)); s.codes = s.codes.filter((c) => !gone.has(c.pid)); s.logs = s.logs.filter(keep);
    s.units = s.units.filter((u) => keep(u) || u.inc); s.beds = s.beds.filter((x) => keep(x) || x.pid); s.settings.wards = s.settings.wards.filter((w) => keep(w) || s.beds.some((x) => x.unit === w.id)); s.users = s.users.filter((u) => keep(u) || u.id === me);
    s.imports = s.imports.filter((x) => x.id !== batch);
  };
  MC.imp = { TYPES, ORDER, load, prep, automap, dateOrder, readDate, missing, run, drop, body };
})();
