/* End-to-end checks in a real browser. Needs Playwright. The two parts are independent, so run them together:
   PART=1 node tests/smoke.js & PART=2 node tests/smoke.js; wait
   Part 1: setup, accounts, a full call, backup, storage. Part 2: every page and the clinical workflows. */
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
const root = path.join(__dirname, '..'), shots = process.env.SHOTS;
const T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
// Served under a sub-path, as GitHub Pages does for project sites.
const srv = http.createServer((q, r) => { let f = decodeURIComponent(q.url.split('?')[0]).replace(/^\/medicalcad/, ''); if (f === '' || f === '/') f = '/index.html'; fs.readFile(path.join(root, f), (e, d) => { r.writeHead(e ? 404 : 200, { 'content-type': T[path.extname(f)] || 'text/plain' }); r.end(d); }); });
(async () => {
  await new Promise((r) => srv.listen(0, r));
  const url = `http://localhost:${srv.address().port}/medicalcad/`, b = await chromium.launch(), ctx = await b.newContext({ viewport: { width: 1440, height: 900 } }), p = await ctx.newPage(), errs = [];
  p.on('pageerror', (e) => errs.push(String(e))); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  const shot = async (n) => { if (shots) await p.screenshot({ path: path.join(shots, n + '.png') }); }, S = (f, a) => p.evaluate(f, a), go = async (h) => { await p.goto(url + '#/' + h); await p.waitForTimeout(120); };
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mN88P/BfwAJhAPk5v1oWQAAAABJRU5ErkJggg==', 'base64');
  await ctx.route('https://tile.openstreetmap.org/**', (r) => r.fulfill({ contentType: 'image/png', body: PNG }));
  await ctx.route('https://nominatim.openstreetmap.org/**', (r) => r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify([{ display_name: '<b>12 Test Road</b>, Bristol', lat: '51.4600', lon: '-2.6000' }]) }));
  const save = async () => { await p.click('dialog footer .btn:last-child'); }, closed = () => p.waitForSelector('dialog', { state: 'detached', timeout: 6000 });
  const login = async (u, w, q = p) => { await q.fill('[name=username]', u); await q.fill('[name=password]', w); await q.click('.gform .wide'); }, out = async () => { await p.click('.me'); await p.click('[data-x=sign-out]'); await p.waitForSelector('[data-form=login]'); };
  const as = async (u) => { await out(); await login(u, 'Staff-pass-2024'); await p.waitForSelector('.rail'); };
  const ok = (n) => console.log('ok  ' + n), err = () => p.textContent('.form-err:visible'), waitErr = () => p.waitForSelector('.form-err:visible', { timeout: 6000 });

  const part = {}; part[1] = async () => {
  // First run: nothing is there until someone creates it
  await p.goto(url); await shot('setup'); await p.fill('[name=facility]', 'St. Brennan Hospital'); await p.fill('[name=name]', 'Robin Vale'); await p.fill('[name=username]', 'Robin'); await p.fill('[name=password]', 'short'); await p.fill('[name=again]', 'short'); await p.click('.gform .wide'); assert((await err()).includes('at least 10'));
  await p.fill('[name=password]', 'Correct-horse-9'); await p.fill('[name=again]', 'Correct-horse-8'); await p.click('.gform .wide'); assert((await err()).includes('match')); await p.fill('[name=again]', 'Correct-horse-9'); await p.click('.gform .wide');
  await p.waitForSelector('.rcode'); const code = await S(() => MC.gate.rc); await shot('recovery'); await p.click('text=Continue'); assert(await p.isVisible('.rcode')); await p.check('[name=kept]'); await p.click('text=Continue'); await p.waitForSelector('.setup'); await shot('fresh');
  assert.deepEqual(await S(() => [MC.S.patients.length, MC.S.incidents.length, MC.S.beds.length, MC.S.units.length, MC.S.users.length]), [0, 0, 0, 0, 1]); ok('first run starts empty');
  for (const v of ['dispatch', 'ed', 'beds', 'patients', 'orders', 'surgery', 'code', 'handoff', 'logbook', 'reports', 'audit', 'settings']) { await go(v); assert(!(await p.textContent('main')).includes('could not be shown'), 'empty ' + v); await shot('empty-' + v); }

  // Configure through the interface
  await go('overview'); await p.click('text=Set location'); await p.fill('dialog [name=q]', '12 Test Road'); await p.click('dialog [data-find]'); await p.waitForSelector('dialog .mk-pin'); await shot('dlg-location'); await save(); await closed(); assert.equal(await S(() => MC.S.settings.hospital.lat), 51.46);
  await p.click('.setup >> text=Add beds'); await p.fill('dialog [name=n]', '3'); await save(); await closed(); await p.click('.setup >> text=Add ambulance'); await p.fill('dialog [name=id]', 'q7'); await save(); await closed();
  const add = async (n, u, role) => { await go('settings'); await p.click('text=Add a person'); await p.fill('dialog [name=name]', n); await p.fill('dialog [name=username]', u); await p.selectOption('dialog [name=role]', role); const t = await p.inputValue('dialog [name=pw]'); await shot('dlg-person'); await save(); await closed(); return t; };
  const staff = [['Casey Holt', 'casey', 'dispatcher'], ['Jo Marsh', 'jo', 'nurse'], ['Dr. Ana Ruiz', 'ana', 'physician'], ['Lee Park', 'lee', 'crew']]; for (const x of staff) x.push(await add(...x)); ok('beds, units, location and staff set up');
  await out(); await login('casey', 'wrong-password-1'); await waitErr(); assert((await err()).includes('don’t match')); await login('nobody', 'wrong-password-1'); await waitErr(); await shot('login'); assert(!(await p.$('.rail')));
  await login('casey', staff[0][3]); await p.waitForSelector('[data-form=change]'); await p.goto(url + '#/patients'); assert(!(await p.$('.rail'))); await p.fill('[name=password]', staff[0][3]); await p.fill('[name=again]', staff[0][3]); await p.click('.gform .wide'); await waitErr(); assert((await err()).includes('different'));
  for (const [i, x] of staff.entries()) { if (i) { await out(); await login(x[1], x[3]); await p.waitForSelector('[data-form=change]'); } await p.fill('[name=password]', 'Staff-pass-2024'); await p.fill('[name=again]', 'Staff-pass-2024'); await p.click('.gform .wide'); await p.waitForSelector('.rail'); } ok('wrong passwords fail; temporary passwords must be changed');
  assert(await p.isVisible('text=Sign on to a unit')); assert(!(await p.$('.rail a:has-text("Patients")'))); await go('patients'); assert((await p.textContent('main')).includes('isn’t part of your role')); ok('pages follow the role');
  const raw = await S(() => Object.entries(localStorage).map((x) => x.join('=')).join('\n')); for (const t of ['Test Road', 'Casey Holt', 'Staff-pass', 'Emergency', 'dispatcher']) assert(!raw.includes(t), t + ' is readable in storage'); ok('stored data is unreadable');
  assert(await S(() => { const v = JSON.parse(localStorage['medicalcad.v2.vault']); return Object.values(v.users).every((u) => u.iter >= 600000 && u.key && !u.password); }));
  await p.reload(); assert(await p.isVisible('.rail')); const fresh = await ctx.newPage(); await fresh.goto(url); assert(await fresh.isVisible('[data-form=login]')); await fresh.close(); ok('refresh stays signed in, a new tab asks');
  await out(); for (let i = 0; i < 5; i++) { await login('robin', 'guess-number-' + i); await p.waitForFunction(() => !document.querySelector('.gform .wide').disabled); } await login('robin', 'Correct-horse-9'); await waitErr(); assert((await err()).includes('Too many')); await S(() => { const f = JSON.parse(localStorage['medicalcad.v2.fail']); f.until = 0; localStorage['medicalcad.v2.fail'] = JSON.stringify(f); });
  await login('robin', 'Correct-horse-9'); await p.waitForSelector('.rail'); assert(await S(() => MC.S.audit.filter((e) => e.a === 'Failed sign-in').length >= 5)); ok('repeated guesses are slowed and logged');
  await out(); await p.click('text=Forgot password'); await p.fill('[name=code]', 'AAAA-AAAA-AAAA-AAAA-AAAA-AAAA'); await p.fill('[name=username]', 'robin'); await p.fill('[name=password]', 'Brand-new-pass-1'); await p.fill('[name=again]', 'Brand-new-pass-1'); await p.click('.gform .wide'); await waitErr(); await p.fill('[name=code]', code.toLowerCase()); await p.click('.gform .wide'); await p.waitForSelector('.rcode'); assert.notEqual(await S(() => MC.gate.rc), code); await p.check('[name=kept]'); await p.click('text=Continue'); await p.waitForSelector('.rail'); ok('recovery code resets an administrator');
  const RB = 'Brand-new-pass-1', robin = async () => { await out(); await login('robin', RB); await p.waitForSelector('.rail'); };

  // A real call, from phone to handover, across dispatcher, crew and nurse
  await as('casey'); await p.click('.page-head >> text=New call'); await p.selectOption('[name=type]', 'Stroke symptoms'); await p.fill('[name=where]', '9 Harbour Way'); await p.fill('[name=patient]', '71 F'); await p.click('dialog [data-find]'); await p.waitForSelector('dialog .mk-pin'); await shot('dlg-call'); await save(); await closed(); assert(await p.isVisible('#map .mk-i')); await shot('dispatch-real'); await p.click('.recs .btn');
  await as('lee'); await p.click('.pickunits button'); await p.waitForSelector('.crew'); await shot('crew'); assert((await p.textContent('.crew')).includes('9 Harbour Way')); for (const t of ['en route', 'on scene', 'transporting']) await p.click(`text=Mark ${t}`);
  await as('jo'); await go('ed'); assert((await p.textContent('.inbound')).includes('Stroke symptoms')); await p.click('text=Take handover'); await p.fill('[name=name]', 'Edith Crane'); await p.fill('[name=est]', '71'); await save(); await p.waitForSelector('dialog:has-text("Triage")'); await p.click('dialog [data-close]'); await closed(); assert(await S(() => !!MC.S.incidents[0].times.toc && MC.S.incidents[0].pid === MC.S.patients[0].id)); ok('call, crew, handover, registration');
  await p.click('.btn:has-text("Triage")'); await p.click('dialog [data-close]'); await closed();

  // Practice data in, every page, then out again without touching real records
  await robin(); await go('settings'); await p.click('text=Add practice data'); await save(); await closed(); assert(await S(() => MC.S.patients.length > 60 && MC.S.patients.some((x) => x.name === 'Edith Crane')));
  await robin(); await go('settings'); await p.click('text=Remove practice data'); await save(); await closed(); const left = await S(() => MC.S.patients.map((x) => x.name)); assert(left.includes('Edith Crane') && left.length === 1, left.join()); assert(await S(() => MC.S.beds.length === 3 && MC.S.units.length === 1 && !MC.S.users.some((u) => u.demo) && MC.S.incidents.every((i) => !i.demo))); for (const v of ['overview', 'dispatch', 'ed', 'beds', 'reports', 'logbook', 'code']) { await go(v); assert(!(await p.textContent('main')).includes('could not be shown'), v); } ok('practice data leaves real records alone');

  // Two tabs, backup, erase, restore, account off
  const p2 = await ctx.newPage(); await p2.goto(url); await login('jo', 'Staff-pass-2024', p2); await p2.waitForSelector('.rail'); await p2.goto(url + '#/logbook'); await p2.click('text=New entry'); await p2.fill('dialog textarea', 'From tab two'); await p2.click('dialog footer .btn:last-child'); await p.waitForTimeout(300); assert.equal(await S(() => MC.S.logs.at(-1).text), 'From tab two');
  await go('logbook'); await p.click('text=New entry'); await p.fill('dialog textarea', 'From tab one'); await save(); await closed(); assert(await S(() => MC.verifyAudit().ok && MC.S.logs.at(-2).text === 'From tab two')); ok('two tabs stay in sync');
  await go('settings'); await p.click('tr:has-text("Jo Marsh") >> text=Edit'); await p.check('[name=off]'); await save(); await closed(); await p2.waitForSelector('[data-form=login]'); await login('jo', 'Staff-pass-2024', p2); await p2.waitForSelector('.form-err:visible'); await p2.close(); ok('turning an account off signs it out at once');
  await p.click('tr:has-text("Robin Vale") >> text=Edit'); await p.selectOption('dialog [name=role]', 'nurse'); await save(); await waitErr(); assert((await err()).includes('at least one')); await p.click('dialog [data-close]'); await closed();
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('.btn:has-text("Download backup")')]); const f = await dl.path(); assert(!fs.readFileSync(f, 'utf8').includes('Edith')); await out(); await p.click('text=Restore or erase'); await p.click('text=Erase this browser'); await p.fill('dialog [name=x]', 'ERASE'); await save(); await p.waitForSelector('[data-form=setup]'); assert.equal(await S(() => localStorage['medicalcad.v2.data']), undefined);
  await p.click('text=Restore from a backup'); const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.click('text=Choose a backup file')]); await fc.setFiles(f); await p.waitForSelector('[data-form=login]'); await login('robin', RB); await p.waitForSelector('.rail'); assert(await S(() => MC.S.patients.some((x) => x.name === 'Edith Crane') && MC.verifyAudit().ok)); ok('encrypted backup, erase and restore');
  await S(() => { MC.S.settings.lock = 0.0001; }); await p.waitForSelector('[data-form=login]', { timeout: 9000 }); assert(await S(() => MC.S === null)); await login('robin', RB); await p.waitForSelector('.rail'); ok('signs out after inactivity');
  await S(() => { MC.S.audit[5].d = 'edited'; }); await go('audit'); await p.click('text=Check integrity'); assert((await p.textContent('.callout')).includes('Entry 6')); ok('tampering is detected');
  assert(await S(() => { const k = 'fill'; let s = 'x'.repeat(1e6); while (s.length > 10) { try { localStorage.setItem(k + s.length + Math.random(), s); } catch (e) { s = s.slice(s.length / 2); } } const n0 = MC.S.logs.length; MC.commit('x', Array.from({ length: 6000 }, () => Math.random().toString(36)).join(''), '', (st) => { st.logs.push({}); }); const same = MC.S.logs.length === n0; Object.keys(localStorage).filter((x) => x.startsWith(k)).forEach((x) => localStorage.removeItem(x)); return same && document.querySelector('#toast').textContent.includes('Not saved'); })); ok('full storage: change is rolled back and reported');
  await S(() => navigator.serviceWorker.ready.then(() => 1)); await p.waitForTimeout(500); await ctx.setOffline(true); await p.reload(); assert(await p.isVisible('.rail')); await ctx.setOffline(false); ok('works offline');
  };
  part[2] = async () => {
  // Same starting point as part 1, made directly through the app's own functions
  await p.goto(url); await S(async () => {
    const A = MC.auth, W = 'Staff-pass-2024'; await A.setup({ facility: 'St. Brennan Hospital', name: 'Robin Vale', username: 'robin', password: W });
    for (const [name, username, role] of [['Jo Marsh', 'jo', 'nurse'], ['Dr. Ana Ruiz', 'ana', 'physician'], ['Casey Holt', 'casey', 'dispatcher']]) await A.setAccount({ id: 'u' + username, name, username, role, active: true }, W, null, 'Account created');
    MC.commit('Practice data added', '', '', (st) => { st.settings.hospital = { lat: 51.46, lng: -2.6 }; MC.addPractice(st); });
  }); await go('overview'); assert(await p.isVisible('.rail'));
  for (const v of ['overview', 'dispatch', 'ed', 'beds', 'patients', 'orders', 'surgery', 'code', 'handoff', 'logbook', 'reports', 'audit', 'settings', ...['summary', 'vitals', 'orders', 'meds', 'notes', 'timeline'].map((t) => 'patient/p1/' + t)]) {
    await go(v); assert(!(await p.textContent('main')).includes('could not be shown'), v); await shot(v.replace(/\//g, '-'));
    const over = await S(() => document.documentElement.scrollWidth - innerWidth); assert(over <= 0, `${v} overflows by ${over}`);
  }
  ok('every page renders');

  // Register -> triage -> bed -> orders with an allergy stop -> dose -> result -> discharge
  await go('ed'); await p.click('.page-head >> text=Register a patient');
  await p.fill('[name=name]', '<img src=x onerror=alert(1)> Test'); await p.fill('[name=complaint]', 'Fever'); await p.fill('[name=dob]', '1970-02-03'); await p.fill('[name=allergies]', 'Penicillin: anaphylaxis'); await save();
  await p.waitForSelector('dialog:has-text("Triage")');
  for (const [k, v] of Object.entries({ hr: 112, rr: 22, sbp: 98, dbp: 60, spo2: 94, temp: 101.5 })) await p.fill(`dialog [name=${k}]`, String(v));
  await p.check('dialog [name=risk]'); assert((await p.textContent('#esi-sugg')).includes('Emergent')); await p.selectOption('dialog [name=esi]', '2'); await shot('dlg-triage'); await save(); await closed();
  const id = await S(() => MC.S.patients.at(-1).id); assert.equal(await S((i) => MC.lastVitals(MC.P(i)).temp, id), 38.6);
  assert.equal(await S((i) => MC.news(MC.P(i), MC.lastVitals(MC.P(i))).total, id), 8); // HR 2, RR 2, SBP 2, SpO2 1, temp 1
  ok('register, triage, °F conversion, NEWS2, markup is escaped');
  await go('patient/' + id); await p.click('.banner >> text=Assign bed'); await save(); await closed(); assert(await S((i) => !!MC.bedOf(MC.P(i)), id));
  await p.click('.banner >> text=Add orders'); await p.fill('#oq', 'pipera'); await p.click('#picks button'); await p.click('[data-set="Sepsis bundle"]'); await shot('dlg-orders'); await save();
  assert((await p.textContent('.form-err')).includes('allergy')); await p.click('[aria-label="Remove Piperacillin-tazobactam"]'); await save(); await closed();
  assert.equal(await S((i) => MC.P(i).orders.length, id), 7); ok('allergy stop, order set');
  await go(`patient/${id}/meds`); await p.click('main table .btn.primary'); await p.fill('dialog [name=mrn]', '0000'); await save(); assert((await p.textContent('.form-err')).includes('does not match'));
  await p.fill('dialog [name=mrn]', await S((i) => MC.P(i).mrn.slice(-4), id)); await save(); await closed(); ok('wristband check on doses');
  await go(`patient/${id}/orders`); await p.click('tr:has-text("Lactate") >> text=Enter result'); await p.fill('[name=r0]', '6.1'); await save(); await closed();
  await p.click('.banner >> text=Disposition'); await p.selectOption('[name=dispo]', 'Discharge home'); await save(); assert((await p.textContent('.form-err')).includes('critical')); await p.click('dialog [data-close]'); await closed();
  await p.click('tr:has-text("Lactate") >> text=Mark reviewed'); await p.click('.banner >> text=Disposition'); await p.selectOption('[name=dispo]', 'Discharge home'); await save(); await closed();
  assert.equal(await S((i) => MC.P(i).enc.status, id), 'discharged'); ok('critical result blocks discharge until reviewed');

  // Dispatch by typed command, through to closure
  await go('dispatch'); const cmd = async (c) => { await p.fill('#cmd', c); await p.press('#cmd', 'Enter'); };
  await cmd('n stroke / Alder Street 9'); const n = await S(() => MC.S.incidents.at(-1).n); assert((await p.textContent('.incd')).includes('Not on the map')); await cmd(`A M4 ${n}`); for (const c of ['EN', 'OS', 'TR', 'AH', 'AV']) await cmd(`${c} M4`);
  const inc = await S(() => MC.S.incidents.at(-1)); assert.equal(inc.status, 'closed'); assert(inc.times.toc && inc.times.closed); await cmd('A ZZ 1'); assert((await p.textContent('#toast')).includes('No unit')); ok('dispatch command line');
  const box = await (await p.$('#map')).boundingBox(); await p.mouse.click(box.x + box.width * 0.2, box.y + box.height * 0.9); await p.waitForSelector('dialog .mk-pin'); await p.keyboard.press('Escape'); await closed(); ok('map click opens a call');
  await S(() => { const c = MC.S.incidents.length; MC.sim = true; for (let i = 0; i < 40; i++) MC.simStep(); MC.sim = false; if (MC.S.incidents.length <= c) throw new Error('sim idle'); });
  await p.setViewportSize({ width: 390, height: 844 }); for (const v of ['overview', 'dispatch', 'ed', 'beds', 'patient/p1', 'patient/p1/vitals', 'orders', 'surgery', 'code', 'handoff', 'reports', 'settings', 'audit', 'logbook']) { await go(v); const o = await S(() => document.documentElement.scrollWidth - innerWidth); assert(o <= 0, `mobile ${v} overflows by ${o}`); await shot('m-' + v.replace(/\//g, '-')); } ok('phone layout');
  await p.setViewportSize({ width: 1440, height: 900 }); await S(() => { localStorage.setItem('medicalcad.theme', 'dark'); MC.applyTheme(); }); for (const v of ['overview', 'dispatch', 'ed']) { await go(v); await shot('dark-' + v); } await S(() => { localStorage.removeItem('medicalcad.theme'); MC.applyTheme(); });

  // High-alert dose needs the second person's own password
  await as('jo'); await S(() => { MC.commit('test order', '', '', () => MC.P('p2').orders.push({ id: 'hx', type: 'med', name: 'Heparin', dose: '5,000 units', route: 'SC', freq: 'q8h', high: true, status: 'active', at: Date.now(), by: 'u2', priority: 'STAT', admin: [] })); }); await go('patient/p2/meds'); await p.click('tr:has-text("Heparin") >> text=Chart dose'); await p.fill('[name=mrn]', await S(() => MC.P('p2').mrn.slice(-4))); await p.selectOption('[name=second]', { label: 'Dr. Ana Ruiz' }); await p.fill('[name=spw]', 'not-her-password'); await save(); await waitErr(); assert((await err()).includes('second checker’s password')); await p.fill('[name=spw]', 'Staff-pass-2024'); await save(); await closed(); assert(await S(() => MC.P('p2').orders.at(-1).admin.length === 1)); ok('second checker confirms with their password');
  await go('patient/p2'); await p.click('.banner >> text=Add orders'); await p.click('[data-set="Chest pain"]'); await save(); await closed(); assert(await S(() => MC.P('p2').orders.at(-1).cosign)); ok('nurse orders wait for co-signature');
  await p.click('.banner >> text=Write note'); await p.fill('dialog textarea', 'Draft text'); await p.keyboard.press('Escape'); await closed(); await p.click('.banner >> text=Write note'); assert.equal(await p.inputValue('dialog textarea'), 'Draft text'); await save(); await closed(); ok('note draft survives closing');
  await go('code'); await p.click('main .btn.danger'); await p.selectOption('[name=pid]', 'p2'); await save(); await closed(); await p.click('text=Epinephrine 1 mg'); await p.click('text=Shock 200 J'); await p.click('text=Last entry was an error'); await shot('code-live'); await p.click('text=End code'); await save(); await closed(); assert(await S(() => MC.P('p2').notes.at(-1).text.includes('Shock 200 J [recorded in error]'))); ok('code recorder files a note');
  await go('beds'); await S(() => { const src = document.querySelector('.chip'), to = document.querySelector('[data-drop]'), dt = new DataTransfer(); window._b = to.dataset.drop; src.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt })); to.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt })); }); assert(await S(() => !!MC.S.beds.find((x) => x.id === window._b).pid)); ok('drag to bed');
  };
  await part[process.env.PART || 1]();
  const real = errs.filter((e) => !/Failed to load resource|quota/i.test(e)); console.log(real.length ? 'console: ' + real.join('\n') : 'ok  no console errors');
  await b.close(); srv.close(); process.exit(real.length ? 1 : 0);
})().catch((e) => { console.error('FAILED', e); process.exit(1); });
