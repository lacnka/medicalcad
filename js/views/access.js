/* Sign-in, first-run setup, recovery and forced password change. */
(() => {
  'use strict';
  const { h, field, auth, icon } = MC, A = MC.actions, $ = MC.$;
  MC.gate = { view: null, rc: null }; // rc: a recovery code waiting to be written down
  const pw = (label, name, ac, hint) => h`<div class="pwf">${field(label, name, { type: 'password', required: true, ac, hint })}<button type="button" class="linkish small" data-act="peek">Show</button></div>`;
  const form = (id, title, sub, body, submit, foot) => h`<form class="gform" data-form="${id}" novalidate><h1>${title}</h1><p class="muted">${sub}</p>${body}<p class="form-err" role="alert" hidden></p><button class="btn primary wide">${submit}</button>${foot && h`<div class="gfoot">${foot}</div>`}</form>`;
  const link = (v, t) => h`<button type="button" class="linkish" data-act="gate" data-v="${v}">${t}</button>`;
  const views = {
    setup: () => form('setup', 'Set up your hospital', 'This creates the first administrator. You add everyone else afterwards.', h`${field('Hospital name', 'facility', { required: true, maxlength: 60, autofocus: true })}${field('Your full name', 'name', { required: true, maxlength: 60, ac: 'name' })}${field('Username', 'username', { required: true, maxlength: 32, ac: 'username' })}${pw('Password', 'password', 'new-password', 'At least 10 characters')}${pw('Password again', 'again', 'new-password')}`, 'Create hospital', h`${link('restore', 'Restore from a backup instead')}`),
    login: (v) => form('login', 'Sign in', v.org, h`${field('Username', 'username', { required: true, ac: 'username', autofocus: true })}${pw('Password', 'password', 'current-password')}`, 'Sign in', h`${link('recover', 'Forgot password')}${link('restore', 'Restore or erase')}`),
    recover: () => form('recover', 'Use the recovery code', 'For administrators. Other staff: ask an administrator to reset your password.', h`${field('Recovery code', 'code', { required: true, ph: 'XXXX-XXXX-XXXX-XXXX-XXXX-XXXX', autofocus: true })}${field('Your username', 'username', { required: true, ac: 'username' })}${pw('New password', 'password', 'new-password', 'At least 10 characters')}${pw('New password again', 'again', 'new-password')}`, 'Set new password', link(null, 'Back to sign in')),
    change: () => form('change', 'Choose your own password', 'You signed in with a temporary one. Pick a password only you know.', h`${pw('New password', 'password', 'new-password', 'At least 10 characters')}${pw('New password again', 'again', 'new-password')}`, 'Save and continue', h`<button type="button" class="linkish" data-act="sign-out">Sign out</button>`),
    restore: (v) => h`<div class="gform"><h1>${v ? 'Restore or erase' : 'Restore a backup'}</h1><p class="muted">A backup opens with the usernames and passwords it was saved with.${v ? ' Restoring replaces everything now stored in this browser.' : ''}</p><button type="button" class="btn primary wide" data-act="restore-file">Choose a backup file</button>${v && h`<button type="button" class="btn danger wide" data-act="erase-all">Erase this browser’s data</button>`}<div class="gfoot">${link(null, 'Back')}</div></div>`,
    code: () => h`<div class="gform"><h1>Save your recovery code</h1><p class="muted">If every administrator forgets their password, this code is the only way back in. It won’t be shown again.</p><p class="rcode mono">${MC.gate.rc.slice(0, 14)}-<br>${MC.gate.rc.slice(15)}</p><div class="actions"><button type="button" class="btn" data-act="rc-copy">Copy</button><button type="button" class="btn" data-act="rc-file">Download</button></div>${MC.check('I’ve stored it somewhere safe, away from this device', 'kept')}<button type="button" class="btn primary wide" data-act="rc-done">Continue</button></div>`,
  };
  MC.needsGate = () => !MC.user() || !!MC.gate.rc || auth.mustChange();
  MC.viewGate = () => {
    const v = auth.vault(), u = MC.user(), k = MC.gate.rc && u ? 'code' : u ? 'change' : MC.gate.view || (v ? 'login' : 'setup');
    return h`<main class="gate"><section class="gside"><p class="brand">${MC.mark}CairnMEDICAD</p><div><h2>One board for the whole hospital.</h2><ul><li>${icon('truck')}<span>Calls and ambulances, from first ring to handover</span></li><li>${icon('board')}<span>Emergency department, beds, charts and orders</span></li><li>${icon('shield')}<span>Every action logged under the person who did it</span></li></ul></div><svg class="ecg" viewBox="0 0 400 60" aria-hidden="true"><path d="M0 34h92l8-10 9 10h22l7 8 13-38 14 52 9-22h30l10-12 12 12h48l8-10 9 10h22l7 8 13-38 14 52 9-22h64"/></svg></section><section class="gmain">${views[k](v)}<p class="small muted gnote">Records are encrypted and kept in this browser only. Not a certified medical device.</p></section></main>`;
  };
  const same = (f) => (f.password !== f.again ? 'The two passwords don’t match.' : '');
  const submit = {
    setup: async (f) => { const n = auth.cleanName(f.username), e = auth.nameProblem(n) || auth.passProblem(f.password, n) || same(f); if (e) throw new Error(e); MC.gate.rc = await auth.setup({ facility: f.facility.trim(), name: f.name.trim(), username: n, password: f.password }); if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); },
    login: async (f) => { await auth.signIn(auth.cleanName(f.username), f.password); },
    recover: async (f) => { const n = auth.cleanName(f.username), e = auth.passProblem(f.password, n) || same(f); if (e) throw new Error(e); MC.gate.rc = await auth.recover(f.code, n, f.password); },
    change: async (f) => { const u = MC.user(), e = auth.passProblem(f.password, u.username) || same(f); if (e) throw new Error(e); if (await auth.checkPassword(f.password)) throw new Error('Choose a password different from the temporary one.'); if (!(await auth.setAccount({ ...u }, f.password, null, 'Password changed'))) throw new Error('The password was not saved.'); },
  };
  MC.gateSubmit = async (el) => {
    const err = $('.form-err', el), b = $('button.wide', el), label = b.textContent; if (b.disabled) return;
    const fail = (m) => { err.textContent = m; err.hidden = false; };
    err.hidden = true; const bad = [...el.elements].find((x) => x.willValidate && !x.checkValidity()); if (bad) { bad.focus(); return fail(`${$('.lab', bad.closest('.field')).textContent}: ${bad.validationMessage}`); }
    b.disabled = true; b.textContent = 'One moment…';
    try { await submit[el.dataset.form](Object.fromEntries(new FormData(el))); MC.gate.view = null; const u = MC.user(), p = u && MC.ROLES[u.role].pages; if (u && !p.includes((location.hash.slice(2) || '-').split('/')[0].replace('patient', 'patients').replace('patientss', 'patients'))) location.hash = '#/' + p[0]; MC.render(); } catch (x) { fail(x.message); b.disabled = false; b.textContent = label; const p = $('[name=password]', el); if (el.dataset.form === 'login' && p) { p.value = ''; p.focus(); } }
  };
  const pickBackup = (done) => { const i = document.createElement('input'); i.type = 'file'; i.accept = '.json,application/json'; i.onchange = async () => { try { let d; try { d = JSON.parse(await i.files[0].text()); } catch (e) { throw new Error('That file is not a CairnMEDICAD backup.'); } done(d); } catch (e) { MC.toast(e.message, 'bad'); } }; i.click(); };
  Object.assign(A, {
    gate: ({ v }) => { MC.gate.view = v || null; MC.render(); },
    peek: (d, el) => { const i = $('input', el.parentNode), on = i.type === 'password'; i.type = on ? 'text' : 'password'; el.textContent = on ? 'Hide' : 'Show'; },
    'sign-out': () => auth.signOut(),
    'rc-copy': async () => { try { await navigator.clipboard.writeText(MC.gate.rc); MC.toast('Copied'); } catch (e) { MC.toast('Copying is blocked here. Write the code down or download it.', 'bad'); } },
    'rc-file': () => MC.download('cairnmedicad-recovery-code.txt', `CairnMEDICAD recovery code for ${MC.S.settings.facility}\n\n${MC.gate.rc}\n\nKeep this away from the device. Anyone with this code and the stored data can read every record.\n`, 'text/plain'),
    'rc-done': () => { if (!$('[name=kept]').checked) return MC.toast('Tick the box once the code is stored.', 'bad'); MC.gate.rc = null; MC.render(); },
    'restore-file': () => pickBackup((d) => { const go = () => { auth.restore(d); MC.gate.view = null; location.hash = ''; MC.render(); MC.toast('Backup restored. Sign in with an account from it.'); }; if (auth.vault()) MC.confirm('Replace everything here?', `The backup is from ${d.org || 'an unnamed hospital'}, saved ${d.saved ? MC.full(d.saved) : 'at an unknown time'}. It replaces all data now in this browser.`, 'Replace data', go); else go(); }),
    'erase-all': () => MC.dialog({ title: 'Erase everything?', danger: true, submit: 'Erase', body: h`<p>This permanently removes every patient, call, log and account from this browser. Only a backup file can bring them back.</p>${field('Type ERASE to confirm', 'x', { required: true })}`, onSubmit: (f, { fail }) => { if (f.x !== 'ERASE') return fail('Type ERASE in capitals.'); auth.erase(); MC.gate.view = null; location.hash = ''; MC.render(); } }),
  });

  /* Lock after a quiet spell. A running code keeps the screen open. */
  let seen = Date.now(); ['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach((e) => document.addEventListener(e, () => { seen = Date.now(); }, { passive: true, capture: true }));
  setInterval(() => { if (!MC.user()) return; const m = MC.S.settings.lock; if (m && Date.now() - seen > m * MC.MIN && !MC.S.codes.some((c) => !c.ended)) { auth.signOut('Signed out after inactivity'); MC.toast('Signed out after a quiet spell. Note drafts are not kept.'); } }, 5000);
})();
