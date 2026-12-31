/* CairnMEDICAD core: templating, state store, hash-chained audit log, shared helpers. */
(() => {
  'use strict';
  const MC = (window.MC = { views: {}, actions: {}, changes: {}, tab: {} });
  // The storage keys keep the site's first name, so hospitals already set up still open.
  const KEY = 'medicalcad.v2', SESSION = 'medicalcad.session';

  /* ---------- safe templating: every interpolated value is escaped ---------- */
  const raw = (s) => ({ __raw: String(s) });
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const out = (v) => {
    if (v === null || v === undefined || v === false || v === true) return '';
    if (Array.isArray(v)) return v.map(out).join('');
    if (typeof v === 'object' && '__raw' in v) return v.__raw;
    return esc(v);
  };
  const h = (strs, ...vals) => raw(strs.reduce((a, s, i) => a + s + (i < vals.length ? out(vals[i]) : ''), ''));

  /* ---------- time ---------- */
  const MIN = 60000, HOUR = 3600000, DAY = 86400000;
  const pad = (n) => String(n).padStart(2, '0');
  const time = (t) => { if (!t) return '–'; const d = new Date(t); return pad(d.getHours()) + ':' + pad(d.getMinutes()); };
  const clock = (t) => { const d = new Date(t); return time(t) + ':' + pad(d.getSeconds()); };
  const date = (t) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(new Date(t).getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) });
  const stamp = (t) => { if (!t) return '–'; return new Date(t).toDateString() === new Date().toDateString() ? time(t) : date(t) + ' ' + time(t); };
  const full = (t) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) + ' ' + clock(t);
  const dur = (ms) => {
    const m = Math.max(0, Math.floor(ms / MIN));
    if (m < 60) return m + 'm';
    if (m < 2880) return Math.floor(m / 60) + 'h ' + pad(m % 60) + 'm';
    return Math.floor(m / 1440) + 'd ' + Math.floor((m % 1440) / 60) + 'h';
  };
  const mmss = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return pad(Math.floor(s / 60)) + ':' + pad(s % 60); };
  const age = (dob) => {
    const [y, m, d] = dob.split('-').map(Number), n = new Date();
    return n.getFullYear() - y - (n.getMonth() + 1 < m || (n.getMonth() + 1 === m && n.getDate() < d) ? 1 : 0);
  };
  const isoDay = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

  /* ---------- SHA-256 (synchronous, so that a change and its log entry save together) ---------- */
  const K = [], H0 = [];
  (() => {
    const frac = (x) => ((x - Math.floor(x)) * 4294967296) | 0;
    for (let n = 2; K.length < 64; n++) {
      let prime = true;
      for (let i = 2; i * i <= n; i++) if (n % i === 0) { prime = false; break; }
      if (prime) { if (H0.length < 8) H0.push(frac(Math.sqrt(n))); K.push(frac(Math.cbrt(n))); }
    }
  })();
  const sha256 = (str) => {
    const b = new TextEncoder().encode(str), len = b.length, size = ((len + 9 + 63) >> 6) << 6;
    const m = new Uint8Array(size), dv = new DataView(m.buffer), H = H0.slice(), w = new Int32Array(64);
    m.set(b); m[len] = 0x80;
    dv.setUint32(size - 8, Math.floor(len / 536870912)); dv.setUint32(size - 4, (len << 3) >>> 0);
    const rr = (x, n) => (x >>> n) | (x << (32 - n));
    for (let o = 0; o < size; o += 64) {
      for (let i = 0; i < 16; i++) w[i] = dv.getInt32(o + i * 4);
      for (let i = 16; i < 64; i++) {
        const a = w[i - 15], c = w[i - 2];
        w[i] = (w[i - 16] + (rr(a, 7) ^ rr(a, 18) ^ (a >>> 3)) + w[i - 7] + (rr(c, 17) ^ rr(c, 19) ^ (c >>> 10))) | 0;
      }
      let [a, B, c, d, e, f, g, q] = H;
      for (let i = 0; i < 64; i++) {
        const t1 = (q + (rr(e, 6) ^ rr(e, 11) ^ rr(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
        const t2 = ((rr(a, 2) ^ rr(a, 13) ^ rr(a, 22)) + ((a & B) ^ (a & c) ^ (B & c))) | 0;
        q = g; g = f; f = e; e = (d + t1) | 0; d = c; c = B; B = a; a = (t1 + t2) | 0;
      }
      [a, B, c, d, e, f, g, q].forEach((v, i) => { H[i] = (H[i] + v) | 0; });
    }
    return H.map((v) => (v >>> 0).toString(16).padStart(8, '0')).join('');
  };

  /* ---------- store ---------- */
  let S = null, savedRev = null;
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const entryHash = (e) => sha256(JSON.stringify([e.n, e.t, e.u, e.r, e.a, e.o, e.d, e.p, e.prev]));
  const appendAudit = (s, who, a, o, d, p, t) => {
    const last = s.audit[s.audit.length - 1];
    const e = { n: last ? last.n + 1 : 1, t: t || Date.now(), u: who.name, r: who.role, a, o: o || '', d: d || '', p: p || '', prev: last ? last.h : 'genesis' };
    e.h = entryHash(e);
    s.audit.push(e);
  };
  const verifyAudit = () => {
    let prev = null;
    for (const e of S.audit) {
      if ((prev && (e.prev !== prev.h || e.n !== prev.n + 1)) || entryHash(e) !== e.h) return { ok: false, at: e.n };
      prev = e;
    }
    return { ok: true, count: S.audit.length };
  };

  /* ---------- encrypted storage ----------
     The whole state is compressed, then sealed with XChaCha20-Poly1305 under a random data key.
     The data key itself is stored only wrapped: once per account under that person's password,
     and once under the recovery code. Without one of those, the stored data cannot be read. */
  let KEYB = null; // the data key, in memory while someone is signed in
  let session = null;
  const te = new TextEncoder(), td = new TextDecoder();
  const b64 = (u) => { let r = ''; for (let i = 0; i < u.length; i += 8192) r += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(r); };
  const unb64 = (t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
  const rand = (n) => crypto.getRandomValues(new Uint8Array(n));
  const sealBytes = (k, bytes) => { const n = rand(24), c = MCV.xchacha20poly1305(k, n).encrypt(bytes), r = new Uint8Array(24 + c.length); r.set(n); r.set(c, 24); return b64(r); };
  const openBytes = (k, txt) => { const u = unb64(txt); return MCV.xchacha20poly1305(k, u.subarray(0, 24)).decrypt(u.subarray(24)); };
  const pack = (state, k = KEYB) => sealBytes(k, MCV.deflateSync(te.encode(JSON.stringify(state)), { level: 1 }));
  const unpack = (txt, k = KEYB) => JSON.parse(td.decode(MCV.inflateSync(openBytes(k, txt))));

  const ls = (k) => localStorage.getItem(KEY + k);
  const vault = () => { try { return JSON.parse(ls('.vault') || 'null'); } catch (e) { return null; } };
  /* Several keys are written together: if one does not fit, all go back to what they were. */
  const writeAll = (o) => {
    const old = Object.keys(o).map((k) => [k, ls(k)]);
    try { Object.entries(o).forEach(([k, v]) => localStorage.setItem(KEY + k, v)); } catch (e) {
      old.forEach(([k]) => localStorage.removeItem(KEY + k)); old.forEach(([k, v]) => { if (v !== null) localStorage.setItem(KEY + k, v); });
      throw e;
    }
  };
  const save = (newVault) => {
    const rev = uid(), o = { '.data': pack(S), '.rev': rev };
    if (newVault) o['.vault'] = JSON.stringify(newVault);
    writeAll(o); savedRev = rev;
  };
  const pull = () => {
    if (!KEYB || (ls('.rev') === savedRev && S)) return false;
    const txt = ls('.data'); if (!txt) return false;
    S = unpack(txt); savedRev = ls('.rev');
    return true;
  };

  /* The only way data changes: apply fn, append an audit entry, persist, repaint.
     Other tabs' changes are pulled in first, so fn must look records up by id. */
  const commit = (action, target, detail, fn, opts = {}) => {
    try { pull(); } catch (e) { /* keep the in-memory copy */ }
    if (!S) return undefined;
    const before = JSON.stringify(S);
    try {
      const r = fn ? fn(S) : undefined;
      appendAudit(S, opts.as || MC.user() || { name: 'System', role: 'system' }, action,
        typeof target === 'function' ? target(r) : target, typeof detail === 'function' ? detail(r) : detail, typeof opts.p === 'function' ? opts.p(r) : opts.p);
      save(opts.vault);
      if (!opts.quiet) MC.render();
      return r;
    } catch (e) {
      S = JSON.parse(before); savedRev = ls('.rev');
      console.error(e);
      MC.toast(/quota/i.test(e.name + e.message)
        ? 'Not saved: this browser’s storage is full. Archive the audit log in Settings, then try again.'
        : 'Not saved: ' + e.message, 'bad');
      MC.render();
      return undefined;
    }
  };

  const forget = () => { KEYB = null; session = null; S = null; savedRev = null; MC.tab = {}; MC.drafts = {}; MC.sim = false; sessionStorage.removeItem(SESSION); };
  /* A refresh keeps this tab signed in; closing the tab ends the session. */
  const resume = () => {
    try {
      const x = JSON.parse(sessionStorage.getItem(SESSION) || 'null'); if (!x || !vault()) return;
      KEYB = unb64(x.k); session = { id: x.id }; if (!pull() || !MC.user()) forget();
    } catch (e) { forget(); }
  };
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY + '.rev' && e.key !== KEY + '.vault' && e.key !== null) return;
    if (!KEYB) return MC.render();
    try { if (!ls('.data')) throw new Error('erased'); if (pull() && MC.user()) return MC.render(); } catch (x) { /* another tab replaced or erased the data */ forget(); }
    if (S && !MC.user()) forget();
    if (!S) { document.querySelectorAll('dialog').forEach((d) => d.close()); MC.render(); }
  });

  /* ---------- accounts ---------- */
  const ITER = 600000, SLOW = 'PBKDF2';
  const derive = async (pw, salt, iter) => {
    if (!crypto.subtle) throw new Error('Accounts need a secure page. Open the https address.');
    const k = await crypto.subtle.importKey('raw', te.encode(pw.normalize('NFKC')), SLOW, false, ['deriveBits']);
    return new Uint8Array(await crypto.subtle.deriveBits({ name: SLOW, salt, iterations: iter, hash: 'SHA-256' }, k, 256));
  };
  const slot = async (pw, extra, k = KEYB) => { const salt = rand(16); return { ...extra, salt: b64(salt), iter: ITER, key: sealBytes(await derive(pw, salt, ITER), k) }; };
  const openSlot = async (pw, sl) => { const k = await derive(pw, unb64(sl.salt), sl.iter); try { return openBytes(k, sl.key); } catch (e) { return null; } };
  const cleanName = (t) => t.trim().toLowerCase();
  const nameProblem = (n) => (/^[a-z0-9][a-z0-9._-]{1,31}$/.test(n) ? '' : 'Usernames are 2 to 32 letters, numbers, dots, dashes or underscores.');
  const WEAK = /^(password|passw0rd|qwerty|letmein|welcome|hospital|medicalcad|cairn|12345|admin|abc123)/i;
  const passProblem = (pw, name) => (pw.length < 10 ? 'Use at least 10 characters.' : WEAK.test(pw) || /^(.)\1+$/.test(pw) ? 'That password is too easy to guess.' : name && name.length > 3 && pw.toLowerCase().includes(name) ? 'Leave your username out of the password.' : '');
  const codeGen = (groups) => { const A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789', r = []; while (r.length < groups * 4) { const x = rand(1)[0]; if (x < 248) r.push(A[x % 31]); } return r.join('').match(/.{4}/g).join('-'); };
  const cleanCode = (t) => t.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const begin = (k, id) => { KEYB = k; session = { id }; S = null; savedRev = null; pull(); sessionStorage.setItem(SESSION, JSON.stringify({ id, k: b64(k) })); };

  const auth = {
    vault, nameProblem, passProblem, cleanName, codeGen,
    /* First run. Returns the recovery code, which is shown once and never stored. */
    setup: async ({ facility, name, username, password }) => {
      if (vault()) throw new Error('This browser already has a hospital set up.');
      const k = rand(32), id = 'u' + uid(), rc = codeGen(6), st = MC.blank(facility);
      st.users.push({ id, name, username, role: 'admin', active: true });
      const v = { v: 2, org: facility, users: { [username]: await slot(password, { id }, k) }, recovery: await slot(cleanCode(rc), {}, k) };
      appendAudit(st, { name, role: 'admin' }, 'Hospital created', facility, 'First administrator: ' + username);
      if (vault()) throw new Error('This browser already has a hospital set up.');
      writeAll({ '.data': pack(st, k), '.rev': uid(), '.vault': JSON.stringify(v) });
      begin(k, id); return rc;
    },
    signIn: async (username, password) => {
      const f = JSON.parse(ls('.fail') || '{"n":0,"until":0,"list":[]}'), v = vault(), wait = f.until - Date.now();
      if (wait > 0) throw new Error(`Too many attempts. Try again in ${Math.ceil(wait / 1000)} seconds.`);
      const sl = v.users[username], k = sl ? await openSlot(password, sl) : (await derive(password, rand(16), ITER), null); // same time either way
      if (!k) {
        f.n++; f.list = [...f.list, { t: Date.now(), u: username.slice(0, 32) }].slice(-20);
        if (f.n >= 5) f.until = Date.now() + Math.min(900, 30 * 2 ** (f.n - 5)) * 1000;
        try { localStorage.setItem(KEY + '.fail', JSON.stringify(f)); } catch (e) { /* storage full */ }
        throw new Error('That username and password don’t match an account.');
      }
      begin(k, sl.id);
      if (!MC.user()) { forget(); throw new Error('This account has been turned off.'); }
      f.list.forEach((x) => appendAudit(S, { name: 'Sign-in screen', role: 'system' }, 'Failed sign-in', x.u, '', '', x.t));
      localStorage.removeItem(KEY + '.fail');
      commit('Signed in', MC.user().name, MC.ROLES[MC.user().role].label, null, { quiet: true });
    },
    signOut: (why) => { if (MC.user()) commit(why || 'Signed out', MC.user().name, '', null, { quiet: true }); document.querySelectorAll('dialog').forEach((d) => d.close()); forget(); MC.render(); },
    /* The recovery code opens the data and sets a new password for one administrator. */
    recover: async (code, username, password) => {
      const v = vault(), k = await openSlot(cleanCode(code), v.recovery); if (!k) throw new Error('That recovery code is not right.');
      const st = unpack(ls('.data'), k), u = st.users.find((x) => x.username === username && x.role === 'admin' && x.active);
      if (!u) throw new Error('No active administrator has that username.');
      const rc = codeGen(6); v.users[username] = await slot(password, { id: u.id }, k); v.recovery = await slot(cleanCode(rc), {}, k);
      writeAll({ '.vault': JSON.stringify(v), '.rev': uid() }); localStorage.removeItem(KEY + '.fail'); begin(k, u.id);
      commit('Password reset with recovery code', username, '', null, { quiet: true }); return rc;
    },
    /* Adds, renames or re-keys an account and saves it in the same step as its log entry. */
    setAccount: async (rec, password, oldName, action) => {
      const made = password ? await slot(password, { id: rec.id, ...(rec.temp ? { temp: true } : {}) }) : null, v = vault(), prev = v.users[oldName || rec.username];
      if (oldName && oldName !== rec.username) delete v.users[oldName];
      if (rec.active === false) delete v.users[rec.username]; else if (made || prev) v.users[rec.username] = made || prev;
      const { temp, ...clean } = rec;
      return commit(action, rec.name, `${rec.username}, ${MC.ROLES[rec.role].label}`, (s) => { const u = s.users.find((x) => x.id === rec.id); if (u) Object.assign(u, clean); else s.users.push(clean); return true; }, { vault: v });
    },
    /* Accounts from an import, all saved together with the records. */
    addSlots: async (list, step) => { const v = vault(); for (let i = 0; i < list.length; i++) { step(i + 1); v.users[list[i].username] = await slot(list[i].pw, { id: list[i].id, temp: true }); } return v; },
    dropSlots: (names) => { const v = vault(); names.forEach((n) => delete v.users[n]); return v; },
    checkPassword: async (password) => { const sl = vault().users[MC.user().username]; return !!sl && !!(await openSlot(password, sl)); },
    /* A second person confirms with their own password, on this screen. */
    vouch: async (id, password) => { const u = S.users.find((x) => x.id === id && x.active), sl = u && vault().users[u.username]; return !!sl && !!(await openSlot(password, sl)); },
    newRecovery: async () => { const rc = codeGen(6), r = await slot(cleanCode(rc), {}); return commit('Recovery code replaced', '', '', () => true, { vault: { ...vault(), recovery: r } }) && rc; },
    mustChange: () => { const u = MC.user(), v = vault(); return !!(u && v && v.users[u.username] && v.users[u.username].temp); },
    rename: (facility) => ({ ...vault(), org: facility }),
    backup: () => JSON.stringify({ medicalcad: 2, org: vault().org, saved: Date.now(), vault: vault(), data: ls('.data') }),
    /* A backup stays locked: it opens with the accounts that were in it. */
    restore: (d) => {
      if (!d || d.medicalcad !== 2 || typeof d.data !== 'string' || !d.vault || !d.vault.users || !d.vault.recovery || !Object.keys(d.vault.users).length) throw new Error('That file is not a CairnMEDICAD backup.');
      writeAll({ '.data': d.data, '.vault': JSON.stringify(d.vault), '.rev': uid() }); localStorage.removeItem(KEY + '.fail'); forget();
    },
    erase: () => { ['.data', '.vault', '.rev', '.fail'].forEach((k) => localStorage.removeItem(KEY + k)); forget(); },
  };

  /* ---------- roles ---------- */
  const CLIN = ['overview', 'ed', 'beds', 'patients', 'orders', 'surgery', 'code', 'handoff', 'dispatch', 'logbook', 'reports', 'settings'];
  const ROLES = {
    admin: { label: 'Administrator', can: ['*'], pages: [...CLIN, 'audit', 'import'] },
    physician: { label: 'Physician', can: ['order', 'sign', 'note', 'vitals', 'med', 'result', 'dispo', 'bed', 'register', 'code', 'or', 'log', 'ack'], pages: CLIN },
    nurse: { label: 'Nurse', can: ['order', 'note', 'vitals', 'med', 'bed', 'register', 'code', 'or', 'log', 'ack', 'collect'], pages: CLIN },
    dispatcher: { label: 'Dispatcher', can: ['dispatch', 'log'], pages: ['dispatch', 'overview', 'logbook', 'settings'] },
    crew: { label: 'Ambulance crew', can: ['crew', 'log'], pages: ['unit', 'logbook', 'settings'] },
    tech: { label: 'Lab / imaging tech', can: ['result', 'collect', 'log'], pages: ['orders', 'overview', 'patients', 'logbook', 'settings'] },
    registrar: { label: 'Registrar', can: ['register', 'bed', 'log'], pages: ['overview', 'ed', 'beds', 'patients', 'logbook', 'settings'] },
  };
  const sees = (page) => { const u = MC.user(); return !!u && ROLES[u.role].pages.includes(page); };
  const CAP = {
    order: 'enter orders', sign: 'sign orders', note: 'write notes', vitals: 'chart vitals', med: 'give medications', result: 'enter results', dispo: 'set a disposition',
    bed: 'manage beds', register: 'register patients', code: 'run the code recorder', or: 'update the OR board', log: 'write in the logbook', ack: 'acknowledge results',
    collect: 'collect specimens', dispatch: 'dispatch units', crew: 'sign on to a unit', settings: 'change settings',
  };
  MC.user = () => (S && session && S.users.find((u) => u.id === session.id && u.active)) || null;
  MC.drafts = {};
  const can = (cap) => { const u = MC.user(); if (!u) return false; const c = (ROLES[u.role] || { can: [] }).can; return c.includes('*') || c.includes(cap); };
  const need = (cap) => {
    if (can(cap)) return true;
    if (!MC.user()) return false;
    const who = Object.values(ROLES).filter((r) => r.can.includes(cap) || r.can.includes('*')).map((r) => r.label.toLowerCase());
    MC.toast(`Your role can’t ${CAP[cap]}. Ask: ${who.join(', ')}.`, 'bad');
    return false;
  };

  /* ---------- lookups ---------- */
  const P = (id) => S.patients.find((p) => p.id === id);
  const U = (id) => { if (id && id.startsWith('ext:')) return id.slice(4); const u = S.users.find((x) => x.id === id); return u ? u.name : '–'; };
  const inHouse = () => S.patients.filter((p) => p.enc && p.enc.status !== 'discharged');
  const bedOf = (p) => S.beds.find((b) => b.pid === p.id);
  const lastVitals = (p) => p.vitals[p.vitals.length - 1];
  const shortName = (n) => { const a = n.split(' '); return a.length > 1 ? a[a.length - 1] + ', ' + a[0] : n; };

  /* ---------- files ---------- */
  const download = (name, text, type) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: type || 'application/json' }));
    a.download = name; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };
  const csv = (rows) => '\ufeff' + rows.map((r) => r.map((c) => {
    let s = String(c === null || c === undefined ? '' : c);
    if (/^[=+\-@\t\r]/.test(s) && isNaN(Number(s))) s = "'" + s; // stop spreadsheets running cell text as formulas
    return '"' + s.replace(/"/g, '""') + '"';
  }).join(',')).join('\r\n');

  Object.assign(MC, {
    h, raw, out, esc, MIN, HOUR, DAY, time, clock, date, stamp, full, dur, mmss, age, isoDay, median, uid, sha256, entryHash, appendAudit, verifyAudit,
    commit, resume, auth, ROLES, can, sees, need, P, U, inHouse, bedOf, lastVitals, shortName, download, csv, KEY, stored: () => ['.data', '.vault', '.rev'].reduce((n, k) => n + (ls(k) || '').length, 0),
  });
  Object.defineProperty(MC, 'S', { get: () => S });
})();
