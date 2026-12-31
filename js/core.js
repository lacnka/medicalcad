/* MedicalCAD core: templating, state store, hash-chained audit log, shared helpers. */
(() => {
  'use strict';
  const MC = (window.MC = { views: {}, actions: {}, changes: {}, tab: {} });
  const KEY = 'medicalcad.state.v1';
  const USER_KEY = 'medicalcad.user';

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
  const date = (t) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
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

  const revOf = () => localStorage.getItem(KEY + '.rev');
  const save = () => {
    const rev = uid();
    localStorage.setItem(KEY, JSON.stringify(S));
    localStorage.setItem(KEY + '.rev', rev);
    savedRev = rev;
  };
  const pull = () => {
    if (revOf() === savedRev && S) return false;
    const txt = localStorage.getItem(KEY);
    if (!txt) return false;
    S = JSON.parse(txt); savedRev = revOf();
    return true;
  };

  /* The only way data changes: apply fn, append an audit entry, persist, repaint.
     Other tabs' changes are pulled in first, so fn must look records up by id. */
  const commit = (action, target, detail, fn, opts = {}) => {
    try { pull(); } catch (e) { /* keep the in-memory copy */ }
    const before = JSON.stringify(S);
    try {
      const r = fn ? fn(S) : undefined;
      appendAudit(S, opts.as || MC.user() || { name: 'System', role: 'system' }, action,
        typeof target === 'function' ? target(r) : target, typeof detail === 'function' ? detail(r) : detail, typeof opts.p === 'function' ? opts.p(r) : opts.p);
      save();
      if (!opts.quiet) MC.render();
      return r;
    } catch (e) {
      S = JSON.parse(before);
      console.error(e);
      MC.toast(/quota/i.test(e.name + e.message)
        ? 'Not saved: this browser’s storage is full. Archive the audit log in Settings, then try again.'
        : 'Not saved: ' + e.message, 'bad');
      MC.render();
      return undefined;
    }
  };

  const load = () => {
    try {
      const txt = localStorage.getItem(KEY);
      if (txt) { S = JSON.parse(txt); savedRev = revOf(); return; }
    } catch (e) {
      // Never overwrite data that could not be read: set it aside first.
      const bad = localStorage.getItem(KEY);
      if (bad) localStorage.setItem(KEY + '.unreadable', bad);
    }
    S = MC.seed(true);
    save();
  };
  const replaceState = (next) => { S = next; save(); };
  window.addEventListener('storage', (e) => { if (e.key === KEY + '.rev' && pull()) MC.render(); });

  /* ---------- who is working (per tab, so two tabs can be two people) ---------- */
  const ROLES = {
    admin: { label: 'Operations lead', can: ['*'] },
    physician: { label: 'Physician', can: ['order', 'sign', 'note', 'vitals', 'med', 'result', 'dispo', 'bed', 'register', 'code', 'or', 'log', 'ack'] },
    nurse: { label: 'Nurse', can: ['order', 'note', 'vitals', 'med', 'bed', 'register', 'code', 'or', 'log', 'ack', 'collect'] },
    dispatcher: { label: 'Dispatcher', can: ['dispatch', 'log'] },
    tech: { label: 'Lab / imaging tech', can: ['result', 'collect', 'log'] },
    registrar: { label: 'Registrar', can: ['register', 'bed', 'log'] },
  };
  const CAP = {
    order: 'enter orders', sign: 'sign orders', note: 'write notes', vitals: 'chart vitals', med: 'give medications', result: 'enter results', dispo: 'set a disposition',
    bed: 'manage beds', register: 'register patients', code: 'run the code recorder', or: 'update the OR board', log: 'write in the logbook', ack: 'acknowledge results',
    collect: 'collect specimens', dispatch: 'dispatch units', settings: 'change settings',
  };
  MC.user = () => { const id = sessionStorage.getItem(USER_KEY); return S && S.users.find((u) => u.id === id) || null; };
  MC.setUser = (id) => { if (id) sessionStorage.setItem(USER_KEY, id); else sessionStorage.removeItem(USER_KEY); };
  const can = (cap) => { const u = MC.user(); if (!u) return false; const c = (ROLES[u.role] || { can: [] }).can; return c.includes('*') || c.includes(cap); };
  const need = (cap) => {
    if (can(cap)) return true;
    const who = Object.values(ROLES).filter((r) => r.can.includes(cap) || r.can.includes('*')).map((r) => r.label.toLowerCase());
    MC.toast(`Your role can’t ${CAP[cap]}. Switch to: ${who.join(', ')}.`, 'bad');
    return false;
  };

  /* ---------- lookups ---------- */
  const P = (id) => S.patients.find((p) => p.id === id);
  const U = (id) => { const u = S.users.find((x) => x.id === id); return u ? u.name : '–'; };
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
    commit, load, replaceState, ROLES, can, need, P, U, inHouse, bedOf, lastVitals, shortName, download, csv, KEY,
  });
  Object.defineProperty(MC, 'S', { get: () => S });
})();
