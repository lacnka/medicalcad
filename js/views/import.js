/* The Import page: drop files, check what goes where, see what will happen, import, undo. */
(() => {
  'use strict';
  const { h, raw, ui, need, commit, imp } = MC, A = MC.actions, T = imp.TYPES;
  const st = () => (MC.tab.imp = MC.tab.imp || { files: [], done: null }), num = (n) => n.toLocaleString();
  const fileOf = (id) => st().files.find((f) => f.id === id);
  /* Dry run on a copy, so the page shows exactly what an import would do. */
  const check = () => { const x = st(); x.plan = x.files.length ? imp.run(JSON.parse(JSON.stringify(MC.S)), x.files, MC.user(), 'dry') : null; MC.render(); };
  const add = async (list) => {
    if (!need('settings')) return; const x = st(); x.done = null;
    for (const f of list) { try { const l = imp.load(f.name, await f.arrayBuffer()); if (MC.tab.imp !== x) return; x.files.push(l); } catch (e) { console.warn(e); MC.toast(`${f.name}: ${e.message}`, 'bad'); } }
    const sure = x.files.find((f) => f.dates.sure); if (sure) x.files.forEach((f) => { if (!f.dates.sure && !f.dates.mixed && !f.set) f.order = sure.dates.order; }); // one system writes dates one way
    check();
  };
  A['imp-pick'] = () => { const i = document.createElement('input'); i.type = 'file'; i.multiple = true; i.accept = '.csv,.tsv,.txt,text/csv'; i.onchange = () => add(i.files); i.click(); };
  A['imp-rm'] = ({ id }) => { const x = st(); x.files = x.files.filter((f) => f.id !== id); check(); };
  A['imp-tpl'] = ({ id }) => MC.download(`cairnmedicad-${id}.csv`, MC.csv([T[id].fields.map((f) => f.label)]), 'text/csv');
  A['imp-bad'] = ({ id }) => { const x = st(), src = x.files.length ? x.files : x.done.files, rep = x.files.length ? x.plan.rep : x.done.rep, i = src.findIndex((f) => f.id === id), f = src[i]; MC.download(f.name.replace(/\.\w+$/, '') + '-problems.csv', MC.csv([['Row', 'Why it can’t be imported', ...f.heads], ...rep[i].bad.map((b) => [b.row, b.why, ...b.data])]), 'text/csv'); };
  A['imp-pw'] = () => { const s = st().done.staff; MC.download('cairnmedicad-temporary-passwords.csv', MC.csv([['Name', 'Username', 'Role', 'Temporary password'], ...s.map((x) => [x.name, x.username, MC.ROLES[x.role].label, x.pw])]), 'text/csv'); st().done.saved = true; MC.render(); };
  A['imp-close'] = () => { const d = st().done, go = () => { MC.tab.imp = null; MC.render(); }; if (d.staff.length && !d.saved) MC.confirm('Leave without the passwords?', 'You haven’t downloaded the temporary passwords. They can’t be shown again, though you can reset anyone’s password in Settings.', 'Leave', go); else go(); };
  A['imp-go'] = () => {
    if (!need('settings')) return; const x = st(), n = x.plan.total, bad = x.plan.rep.reduce((a, r) => a + r.bad.length, 0), unsure = x.files.some((f) => f.dates.any && !f.dates.sure);
    MC.dialog({ title: `Import ${num(n)} records?`, submit: 'Import', body: h`<p>They are added to what is already here. You can undo the whole import afterwards.</p>${bad ? h`<p class="callout">${num(bad)} rows have problems and will be left out. Download them from this page to fix and import later.</p>` : ''}${unsure && h`<p class="callout">A file has dates that could be read two ways. Check the date order you chose.</p>`}${x.plan.staff.length ? h`<p>${x.plan.staff.length} new sign-ins will be created. That takes a moment.</p>` : ''}`,
      onSubmit: async (f, { fail, el }) => {
        const batch = 'i' + MC.uid(), me = MC.user(), dry = imp.run(JSON.parse(JSON.stringify(MC.S)), x.files, me, batch), list = dry.staff.map((s) => ({ ...s, pw: MC.auth.codeGen(3).toLowerCase() })), b = MC.$('footer .btn:last-child', el);
        const vault = list.length ? await MC.auth.addSlots(list, (i) => { b.textContent = `Account ${i} of ${list.length}`; }) : undefined; b.textContent = 'Import'; if (!MC.user()) return true;
        const r = commit('Records imported', (o) => `${num(o.total)} records`, (o) => x.files.map((q, i) => `${q.name}: ${o.rep[i].add} ${T[q.type].label.toLowerCase()}`).join('; '), (s) => {
          const o = imp.run(s, x.files, me, batch); if (JSON.stringify(o.staff) !== JSON.stringify(dry.staff)) throw new Error('accounts changed in another tab. Try again.'); return o;
        }, { vault, quiet: true });
        if (!r) return fail('Nothing was imported. If this browser’s storage is full, import fewer files, or split them and leave out the oldest years.');
        MC.tab.imp = { files: [], done: { rep: r.rep, files: x.files, staff: list, total: r.total, id: batch } }; MC.render();
      } });
  };
  A['imp-undo'] = ({ id }) => {
    if (!need('settings')) return; const b = MC.S.imports.find((i) => i.id === id), names = MC.S.users.filter((u) => u.imp === id && u.id !== MC.user().id).map((u) => u.username);
    MC.confirm('Undo this import?', `The ${num(b.n)} imported records are removed, along with anything since added to imported patients: vitals, notes, orders. Sign-ins it created stop working. Everything else stays.`, 'Undo import', () => { MC.tab.imp = null; commit('Import undone', `${num(b.n)} records`, b.files.map((f) => f.name).join(', '), (s) => imp.drop(s, id, MC.user().id), { vault: names.length ? MC.auth.dropSlots(names) : undefined }); });
  };

  const counts = (r) => h`<span class="cts"><b class="ok">${num(r.add)}</b> to add${r.skip ? h`, <b>${num(r.skip)}</b> already here` : ''}${r.bad.length ? h`, <b class="crit">${num(r.bad.length)}</b> with problems` : ''}</span>`;
  const issues = (list, id, kind) => {
    if (!list.length) return ''; const g = {}; list.forEach((x) => { const k = x.why.replace(/MRN \S+?(?=[. ]|$)|“[^”]*”/g, '*'); (g[k] = g[k] || Object.assign([], { eg: x.why })).push(x.row); }); const e = Object.entries(g).sort((a, b) => b[1].length - a[1].length);
    return h`<div class="iss ${kind}"><b>${kind === 'bad' ? 'Left out' : 'Imported, but check'}</b><ul>${e.slice(0, 6).map(([, rows]) => h`<li>${rows.eg} <span class="muted">${rows.length > 1 ? `rows ${rows.slice(0, 4).join(', ')}${rows.length > 4 ? ` and ${num(rows.length - 4)} more` : ''}` : `row ${rows[0]}`}</span></li>`)}</ul>${e.length > 6 && h`<p class="small muted">And ${num(e.length - 6)} other messages.</p>`}${kind === 'bad' && ui.btn('imp-bad', 'Download these rows', { id }, 'sm')}</div>`;
  };
  const card = (f, r) => {
    const t = T[f.type], eg = imp.body(f), miss = r.miss, ex = (i) => ((eg.find((x) => (x[i] || '').trim()) || [])[i] || '').slice(0, 60), left = f.map.filter((m) => !m).length;
    const day = f.dates.any && imp.readDate(f.dates.eg, f.order);
    return h`<section class="card impf"><div class="sh"><div><h2>${f.name}</h2><p class="small muted">${num(eg.length)} rows</p></div>${ui.btn('imp-rm', 'Remove', { id: f.id }, 'sm ghost')}</div>
      <div class="impset"><label class="field"><span class="lab">This file holds</span><select data-imp="type" data-id="${f.id}">${imp.ORDER.map((k) => h`<option value="${k}"${raw(k === f.type ? ' selected' : '')}>${T[k].label}</option>`)}</select></label>
      ${f.dates.any && h`<label class="field"><span class="lab">Dates are written</span><select data-imp="order" data-id="${f.id}">${[['dmy', 'Day / month / year'], ['mdy', 'Month / day / year']].map(([k, l]) => h`<option value="${k}"${raw(k === f.order ? ' selected' : '')}>${l}</option>`)}</select><small class="${f.dates.sure ? '' : 'crit'}">${day ? h`${f.dates.eg} is read as ${new Date(day.y, day.mo - 1, day.d).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}.` : `${f.dates.eg} can’t be read this way.`} ${f.dates.mixed ? 'The file mixes both orders.' : !f.dates.sure && 'Check this: the file doesn’t settle it.'}</small></label>`}
      <label class="check"><input type="checkbox" data-imp="header" data-id="${f.id}"${raw(f.header ? ' checked' : '')}><span>The file has column names</span></label></div>
      ${miss ? h`<p class="callout bad">Choose a column for: ${miss.join('; ')}.</p>` : h`<p class="impc">${counts(r)}</p>${issues(r.bad, f.id, 'bad')}${issues(r.warn, f.id, 'warn')}`}
      <details${raw(miss || f.open ? ' open' : '')} data-det="${f.id}"><summary>Columns: ${f.map.length - left} of ${f.map.length} used</summary><div class="tablewrap"><table><thead><tr><th>In your file</th><th>First value</th><th>Goes to</th></tr></thead><tbody>${f.heads.map((x, i) => h`<tr><td><strong>${x}</strong></td><td class="ex">${ex(i)}</td><td><select data-imp="col" data-id="${f.id}" data-i="${i}" aria-label="Where ${x} goes"><option value="">Leave out</option>${t.extra && h`<option value="+"${raw(f.map[i] === '+' ? ' selected' : '')}>Keep as extra details</option>`}${t.fields.map((y) => h`<option value="${y.key}"${raw(f.map[i] === y.key ? ' selected' : '')}>${y.label}</option>`)}</select></td></tr>`)}</tbody></table></div></details></section>`;
  };
  const drop = (big) => h`<div class="dropz ${big ? '' : 'mini'}">${big && h`<b>Drop your CSV files here</b><p class="muted">All of them at once is fine. They are read in this browser and never uploaded.</p>`}${ui.btn('imp-pick', big ? 'Choose files' : 'Add more files', {}, big ? 'primary' : '')}</div>`;
  const history = () => { const l = [...(MC.S.imports || [])].reverse(); return l.length > 0 && h`<section class="card"><h2>Past imports</h2><table class="plain"><tbody>${l.map((b) => h`<tr><td><strong>${num(b.n)} records</strong><div class="small muted">${b.files.map((f) => f.name).join(', ')}</div></td><td class="muted">${MC.stamp(b.at)}, ${b.by}</td><td class="r">${ui.btn('imp-undo', 'Undo', { id: b.id }, 'sm ghost')}</td></tr>`)}</tbody></table></section>`; };

  MC.views.import = () => {
    const x = st(), d = x.done;
    if (d) return h`${ui.head('Import finished', `${num(d.total)} records are in.`)}<div class="stack">
      ${d.staff.length > 0 && h`<section class="card warnc"><h2>Temporary passwords for ${d.staff.length} people</h2><p>Download this list now. It can’t be shown again. Give each person their own line, then delete the file. They choose a new password at first sign-in.</p><div class="actions">${ui.btn('imp-pw', d.saved ? 'Download again' : 'Download passwords', {}, 'primary')}</div></section>`}
      ${d.files.map((f, i) => h`<section class="card"><h2>${f.name}</h2><p>${num(d.rep[i].add)} added${d.rep[i].skip ? `, ${num(d.rep[i].skip)} already here` : ''}${d.rep[i].bad.length ? `, ${num(d.rep[i].bad.length)} left out` : ''}.</p>${issues(d.rep[i].bad, f.id, 'bad')}${issues(d.rep[i].warn, f.id, 'warn')}</section>`)}
      <div class="actions">${ui.btn('imp-close', 'Done', {}, 'primary')}${ui.btn('backup', 'Download a backup')}${ui.btn('imp-undo', 'Undo this import', { id: d.id }, 'ghost')}</div></div>`;
    if (x.files.length && x.plan) return h`${ui.head('Import from another CAD', 'Nothing is saved until you press Import.')}<div class="stack">${x.files.map((f, i) => card(f, x.plan.rep[i]))}${drop(false)}
      <div class="impbar"><span><b>${num(x.plan.total)}</b> records ready from ${x.files.length} ${x.files.length === 1 ? 'file' : 'files'}</span><button type="button" class="btn primary" data-act="imp-go"${raw(x.plan.total ? '' : ' disabled')}>Import</button></div></div>`;
    return h`${ui.head('Import from another CAD', 'Bring your old system’s records in as CSV files.')}<div class="stack">${drop(true)}
      <section class="card"><h2>What you can bring</h2><p class="muted impn">Export each of these from your old system. Column names don’t have to match: they are recognised where possible, and you can correct them before anything is saved. Templates are there if you’d rather fill one in.</p><div class="tablewrap"><table><tbody>${['patients', ...imp.ORDER.filter((k) => k !== 'patients')].map((k) => h`<tr><td><strong>${T[k].label}</strong><div class="small muted">${T[k].hint}</div></td><td class="r">${ui.btn('imp-tpl', 'Template', { id: k }, 'sm')}</td></tr>`)}</tbody></table></div></section>${history()}</div>`;
  };

  document.addEventListener('change', (e) => {
    const k = e.target.dataset && e.target.dataset.imp; if (!k) return; const f = fileOf(e.target.dataset.id), v = e.target.value; if (!f) return;
    if (k === 'type') { f.type = v; imp.prep(f, true); } else if (k === 'header') { f.header = e.target.checked; imp.prep(f, !f.header); } else if (k === 'order') { f.order = v; f.set = true; } else { f.map[e.target.dataset.i] = v; f.open = true; f.dates = imp.dateOrder(f); if (f.dates.sure) f.order = f.dates.order; }
    check();
  });
  document.addEventListener('toggle', (e) => { const f = e.target.dataset && e.target.dataset.det && MC.tab.imp && fileOf(e.target.dataset.det); if (f) f.open = e.target.open; }, true);
  const over = (e) => MC.user() && location.hash === '#/import' && e.dataTransfer && [...e.dataTransfer.types].includes('Files') && !document.querySelector('dialog[open]');
  document.addEventListener('dragover', (e) => { if (over(e)) { e.preventDefault(); const z = MC.$('.dropz'); if (z) z.classList.add('on'); } });
  document.addEventListener('dragleave', (e) => { if (!e.relatedTarget) { const z = MC.$('.dropz'); if (z) z.classList.remove('on'); } });
  document.addEventListener('drop', (e) => { if (over(e)) { e.preventDefault(); add([...e.dataTransfer.files]); } });
})();
