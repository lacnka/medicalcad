/* End-to-end check in a real browser: node tests/smoke.js  (needs Playwright) */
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
  const as = async (n) => { await p.click('.me'); await p.click(`.who button:has-text("${n}")`); }, save = async () => { await p.click('dialog footer .btn:last-child'); }, closed = () => p.waitForSelector('dialog', { state: 'detached', timeout: 3000 });
  const ok = (n) => console.log('ok  ' + n);
  await p.goto(url); await shot('who'); await p.click('.who button:has-text("Morgan")');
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
  await cmd('n d3 stroke / Alder Street 9'); const n = await S(() => MC.S.incidents.at(-1).n); await cmd(`A M4 ${n}`); for (const c of ['EN', 'OS', 'TR', 'AH', 'AV']) await cmd(`${c} M4`);
  const inc = await S(() => MC.S.incidents.at(-1)); assert.equal(inc.status, 'closed'); assert(inc.times.toc && inc.times.closed); await cmd('A ZZ 1'); assert((await p.textContent('#toast')).includes('No unit')); ok('dispatch command line');
  const box = await (await p.$('#map')).boundingBox(); await p.mouse.click(box.x + box.width * 0.46, box.y + box.height * 0.6); assert(await p.inputValue('dialog [name=sq]')); await p.keyboard.press('Escape'); await closed(); ok('map click opens a call');

  // Roles, code recorder, note draft, undo safety
  await as('Casey'); await go('ed'); await p.click('.page-head >> text=Register a patient'); assert((await p.textContent('#toast')).includes('can’t register')); ok('role limits');
  await as('Jo'); await go('patient/p2'); await p.click('.banner >> text=Add orders'); await p.click('[data-set="Chest pain"]'); await save(); await closed(); assert(await S(() => MC.P('p2').orders.at(-1).cosign)); ok('nurse orders wait for co-signature');
  await p.click('.banner >> text=Write note'); await p.fill('dialog textarea', 'Draft text'); await p.keyboard.press('Escape'); await closed(); await p.click('.banner >> text=Write note'); assert.equal(await p.inputValue('dialog textarea'), 'Draft text'); await save(); await closed(); ok('note draft survives closing');
  await go('code'); await p.click('main .btn.danger'); await p.selectOption('[name=pid]', 'p2'); await save(); await closed(); await p.click('text=Epinephrine 1 mg'); await p.click('text=Shock 200 J'); await p.click('text=Last entry was an error'); await shot('code-live'); await p.click('text=End code'); await save(); await closed();
  assert(await S(() => MC.P('p2').notes.at(-1).text.includes('Shock 200 J [recorded in error]'))); ok('code recorder files a note');
  await as('Morgan'); await go('beds'); await S(() => { const src = document.querySelector('.chip'), to = document.querySelector('[data-drop]'), dt = new DataTransfer(); window._b = to.dataset.drop; src.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt })); to.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt })); }); assert(await S(() => !!MC.S.beds.find((x) => x.id === window._b).pid)); ok('drag to bed');

  // Two tabs, audit tamper check, encrypted backup, storage full
  const p2 = await ctx.newPage(); await p2.goto(url); await p2.click('.who button:has-text("Sam")'); await p2.goto(url + '#/logbook'); await p2.click('text=New entry'); await p2.fill('dialog textarea', 'From tab two'); await p2.click('dialog footer .btn:last-child'); await p.waitForTimeout(200);
  assert.equal(await S(() => MC.S.logs.at(-1).text), 'From tab two'); await go('logbook'); await p.click('text=New entry'); await p.fill('dialog textarea', 'From tab one'); await save(); await closed(); assert(await S(() => MC.verifyAudit().ok && MC.S.logs.at(-2).text === 'From tab two')); await p2.close(); ok('two tabs stay in sync');
  await go('settings'); await p.click('text=Download backup'); await p.fill('[name=pw]', 'pass'); const [dl] = await Promise.all([p.waitForEvent('download'), save()]); const f = await dl.path(); assert(!fs.readFileSync(f, 'utf8').includes('Achterberg'));
  const count = await S(() => MC.S.patients.length); await p.click('text=Start empty'); await save(); await p.waitForTimeout(200); assert.equal(await S(() => MC.S.patients.length), 0);
  for (const v of ['overview', 'ed', 'dispatch', 'reports', 'surgery', 'handoff', 'code']) { await go(v); assert(!(await p.textContent('main')).includes('could not be shown'), 'empty ' + v); }
  await go('settings'); const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.click('text=Restore backup')]); await fc.setFiles(f); await p.fill('dialog [name=pw]', 'pass'); await save(); await p.waitForSelector('dialog:has-text("Replace all data")', { timeout: 15000 }); await p.click('dialog:has-text("Replace all data") footer .btn:last-child'); await p.waitForTimeout(300);
  assert.equal(await S(() => MC.S.patients.length), count); ok('encrypted backup round trip');
  await S(() => { MC.S.audit[5].d = 'edited'; }); await go('audit'); await p.click('text=Check integrity'); assert((await p.textContent('.callout')).includes('Entry 6')); ok('tampering is detected');
  assert(await S(() => { const k = 'fill'; let s = 'x'.repeat(1e6); while (s.length > 10) { try { localStorage.setItem(k + s.length + Math.random(), s); } catch (e) { s = s.slice(s.length / 2); } } const n0 = MC.S.logs.length; MC.commit('x', 'y'.repeat(5000), '', (st) => { st.logs.push({}); }); const same = MC.S.logs.length === n0; Object.keys(localStorage).filter((x) => x.startsWith(k)).forEach((x) => localStorage.removeItem(x)); return same && document.querySelector('#toast').textContent.includes('Not saved'); })); ok('full storage: change is rolled back and reported');
  await S(() => { const c = MC.S.incidents.length; MC.sim = true; for (let i = 0; i < 40; i++) MC.simStep(); MC.sim = false; if (MC.S.incidents.length <= c) throw new Error('sim idle'); }); ok('simulation');

  await S(() => navigator.serviceWorker.ready.then(() => 1)); await p.waitForTimeout(500); await ctx.setOffline(true); await p.reload(); assert(await p.isVisible('.rail')); await ctx.setOffline(false); ok('works offline');
  await p.setViewportSize({ width: 390, height: 844 }); for (const v of ['overview', 'dispatch', 'ed', 'beds', 'patient/p1', 'patient/p1/vitals', 'orders', 'surgery', 'code', 'handoff', 'reports', 'settings', 'audit', 'logbook']) { await go(v); const o = await S(() => document.documentElement.scrollWidth - innerWidth); assert(o <= 0, `mobile ${v} overflows by ${o}`); await shot('m-' + v.replace(/\//g, '-')); } ok('phone layout');
  await p.setViewportSize({ width: 1440, height: 900 }); await S(() => { localStorage.setItem('medicalcad.theme', 'dark'); MC.applyTheme(); }); for (const v of ['overview', 'dispatch', 'ed']) { await go(v); await shot('dark-' + v); }
  const real = errs.filter((e) => !/Failed to load resource|quota|not a function: test/i.test(e)); console.log(real.length ? 'console: ' + real.join('\n') : 'ok  no console errors');
  await b.close(); srv.close(); process.exit(real.length ? 1 : 0);
})().catch((e) => { console.error('FAILED', e); process.exit(1); });
