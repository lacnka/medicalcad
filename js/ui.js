/* Shared interface pieces: dialogs, forms, toasts, badges, charts. */
(() => {
  'use strict';
  const { h, raw } = MC;
  const $ = (q, el = document) => el.querySelector(q);

  const I = {
    truck: 'M2 6h12v11H2zM14 10h4l4 4v3h-8M7 19a2 2 0 100-4 2 2 0 000 4zM17 19a2 2 0 100-4 2 2 0 000 4zM5 10h6M8 8v4', home: 'M3 11l9-7 9 7v9h-6v-6H9v6H3z', radio: 'M12 13a1 1 0 100-2 1 1 0 000 2zM8 16a6 6 0 010-8M16 8a6 6 0 010 8M5 19a10 10 0 010-14M19 5a10 10 0 010 14', board: 'M3 5h18v14H3zM3 10h18M9 10v9',
    bed: 'M3 6v13M3 15h18v4M21 15v-2a3 3 0 00-3-3h-7v5M7 12a1.5 1.5 0 100-3 1.5 1.5 0 000 3', people: 'M9 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM2.5 20a6.5 6.5 0 0113 0M16 4.500a3.500 3.500 0 010 6.500M18 14a6 6 0 013.500 6',
    download: 'M12 4v11m-5-5l5 5 5-5M4 20h16', flask: 'M9 3h6M10 3v6l-5 9a2 2 0 002 3h10a2 2 0 002-3l-5-9V3M7.500 15h9', knife: 'M4 20l9-9M13 11l3 3c4-3 5-7 4-10-3 0-6 3-7 7z', pulse: 'M2 12h5l2-6 4 13 3-9 1.500 2H22',
    swap: 'M4 8h14l-4-4M20 16H6l4 4', book: 'M5 4h13v16H6.500A1.500 1.500 0 015 18.500zM9 8h5M9 12h5', chart: 'M4 4v16h16M8 16v-4M12 16V8M16 16v-6', shield: 'M12 3l8 3v6c0 5-3.500 8-8 9-4.500-1-8-4-8-9V6zM9 12l2 2 4-4',
    gear: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 9a2 2 0 100-4 2 2 0 000 4zM8 19a2 2 0 100-4 2 2 0 000 4z', search: 'M11 18a7 7 0 100-14 7 7 0 000 14zM16 16l5 5', x: 'M6 6l12 12M18 6L6 18', menu: 'M4 7h16M4 12h16M4 17h16',
  };
  /* The mark: a cairn, stones stacked by many hands to show the way. */
  const mark = raw('<svg class="mark" viewBox="0 0 64 64" aria-hidden="true"><rect x="7" y="42" width="50" height="15" rx="7.500"/><rect x="14" y="25" width="37" height="14" rx="7"/><rect x="22" y="9" width="21" height="13" rx="6.500"/></svg>');
  const icon = (n) => raw(`<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="${I[n]}"/></svg>`);

  let toastTimer;
  const toast = (msg, kind = 'ok') => {
    toast.at = Date.now();
    const t = $('#toast'); t.textContent = msg; t.className = 'show ' + kind;
    // A modal dialog sits in the top layer; a popover toast is promoted above it.
    if (t.showPopover) { try { t.hidePopover(); } catch (e) { /* not open */ } t.showPopover(); }
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.className = ''; if (t.hidePopover) try { t.hidePopover(); } catch (e) { /* closed */ } }, kind === 'bad' ? 7000 : 3200);
  };

  const hush = () => { const t = $('#toast'); if (Date.now() - toast.at > 600) { t.className = ''; if (t.hidePopover) try { t.hidePopover(); } catch (e) { /* closed */ } } };

  /* dialog({ title, body, submit, onSubmit(data, form) }). Returning false keeps it open. */
  const dialog = ({ title, body, submit = 'Save', onSubmit, wide, danger, onOpen, onClose }) => {
    const d = document.createElement('dialog');
    d.className = wide ? 'dlg wide' : 'dlg'; d.setAttribute('aria-label', title);
    d.innerHTML = MC.out(h`<form method="dialog" novalidate><header><h2>${title}</h2><button type="button" class="iconbtn" data-close aria-label="Close">${icon('x')}</button></header>
      <div class="dlg-body">${body}<p class="form-err" role="alert" hidden></p></div>
      <footer><button type="button" class="btn ghost" data-close>${onSubmit ? 'Cancel' : 'Close'}</button>${onSubmit && h`<button class="btn ${danger ? 'danger' : 'primary'}">${submit}</button>`}</footer></form>`);
    document.body.append(d);
    const form = $('form', d), err = $('.form-err', d);
    const data = () => { const o = {}; new FormData(form).forEach((v, k) => { o[k] = k in o ? [].concat(o[k], v) : v; }); return o; };
    const fail = (m) => { err.textContent = m; err.hidden = false; return false; };
    form.addEventListener('submit', async (e) => {
      e.preventDefault(); if (!onSubmit) return d.close();
      err.hidden = true;
      const bad = [...form.elements].find((x) => x.willValidate && !x.checkValidity());
      if (bad) { bad.focus(); return fail(`${(bad.closest('.field')?.querySelector('.lab')?.textContent || 'This field').trim()}: ${bad.validationMessage}`); }
      const go = $('footer .btn:last-child', d); go.disabled = true;
      try { if ((await onSubmit(data(), { form, fail, el: d })) !== false) d.close(); } catch (x) { console.error(x); fail(x.message); }
      go.disabled = false;
    });
    d.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) d.close(); });
    d.addEventListener('close', () => { if (onClose) onClose(data()); d.remove(); });
    d.showModal();
    const f = $('[autofocus]', d) || $('.dlg-body input, .dlg-body select, .dlg-body textarea', d); if (f) f.focus();
    if (onOpen) onOpen(d, data);
    return d;
  };
  const confirm = (title, text, submit, fn, danger = true) => dialog({ title, body: h`<p>${text}</p>`, submit, danger, onSubmit: () => { fn(); } });

  const field = (label, name, o = {}) => {
    const a = `${o.required ? ' required' : ''}${o.autofocus ? ' autofocus' : ''}`;
    let c;
    if (o.options) c = h`<select name="${name}"${raw(a)}>${o.options.map((x) => { const [v, t] = Array.isArray(x) ? x : [x, x]; return h`<option value="${v}"${raw(String(v) === String(o.value ?? '') ? ' selected' : '')}>${t}</option>`; })}</select>`;
    else if (o.rows) c = h`<textarea name="${name}" rows="${o.rows}"${raw(a)} placeholder="${o.ph || ''}">${o.value ?? ''}</textarea>`;
    else c = h`<input name="${name}" type="${o.type || 'text'}" value="${o.value ?? ''}" placeholder="${o.ph || ''}"${raw(a)}${raw(['min', 'max', 'step', 'maxlength', 'inputmode', 'list'].filter((k) => o[k] !== undefined).map((k) => ` ${k}="${MC.esc(o[k])}"`).join(''))} autocomplete="${o.ac || 'off'}">`;
    return h`<label class="field ${o.cls || ''}"><span class="lab">${label}</span>${c}${o.hint && h`<small>${o.hint}</small>`}</label>`;
  };
  const check = (label, name, on) => h`<label class="check"><input type="checkbox" name="${name}" value="1"${raw(on ? ' checked' : '')}><span>${label}</span></label>`;

  /* ---------- badges ---------- */
  const esi = (n) => n ? h`<span class="esi e${n}" title="ESI ${n}: ${MC.ESI[n]}">${n}</span>` : h`<span class="esi e0" title="Not triaged">?</span>`;
  const pri = (n) => h`<span class="esi e${n}" title="Priority ${n}">P${n}</span>`;
  const newsBadge = (p) => {
    const n = MC.news(p, MC.lastVitals(p));
    return n ? h`<span class="news n-${n.level}" title="NEWS2 ${n.total}. ${MC.NEWS_ADVICE[n.level]}">${n.total}</span>` : h`<span class="muted" title="NEWS2 needs a full set of vitals, and does not apply under 16 or in pregnancy">–</span>`;
  };
  const tag = (t, kind = '') => h`<span class="tag ${kind}">${t}</span>`;
  const since = (t, cls = '', warn = 0, bad = 0) => h`<time class="since ${cls}" data-since="${t}" data-warn="${warn}" data-bad="${bad}" title="${MC.full(t)}">${MC.dur(Date.now() - t)}</time>`;
  const who = (p) => h`${MC.age(p.dob)} ${p.sex}`;
  const link = (p) => h`<a class="pt" href="#/patient/${p.id}">${MC.shortName(p.name)}</a>`;
  const empty = (title, text, action) => h`<div class="empty"><strong>${title}</strong><p>${text}</p>${action}</div>`;
  const btn = (act, label, attrs = {}, cls = '') => h`<button type="button" class="btn ${cls}" data-act="${act}"${raw(Object.entries(attrs).map(([k, v]) => ` data-${k}="${MC.esc(v)}"`).join(''))}>${label}</button>`;
  const head = (title, sub, actions) => h`<header class="page-head"><div><h1>${title}</h1>${sub && h`<p>${sub}</p>`}</div><div class="actions">${actions}</div></header>`;
  const seg = (name, val, opts) => h`<div class="seg" role="group">${opts.map(([v, t]) => h`<button type="button" data-act="set-tab" data-k="${name}" data-v="${v}" aria-pressed="${String(v === val)}">${t}</button>`)}</div>`;

  /* ---------- charts ---------- */
  const hbars = (rows, { max, unit = '' } = {}) => {
    const m = max || Math.max(1, ...rows.map((r) => r.v));
    return h`<div class="hbars">${rows.map((r) => h`<div class="hb" tabindex="0" data-tip="${r.tip || `${r.k}: ${r.v}${unit}`}"><span class="hb-k">${r.k}</span><span class="hb-t"><i style="width:${(Math.min(1, r.v / m) * 100).toFixed(1)}%"></i></span><span class="hb-v">${r.show ?? r.v + unit}</span></div>`)}</div>`;
  };
  const cols = (rows, { every = 3 } = {}) => {
    const top = Math.max(1, ...rows.map((r) => r.v)), step = top > 20 ? 10 : top > 8 ? 5 : top > 4 ? 2 : 1, m = Math.ceil(top / step) * step;
    const ticks = []; for (let t = m; t >= 0; t -= step) ticks.push(t);
    return h`<div class="cols"><div class="cols-y">${ticks.map((t) => h`<span>${t}</span>`)}</div><div class="cols-p">${ticks.map((t) => h`<hr style="bottom:${(t / m) * 100}%">`)}
      ${rows.map((r, i) => h`<div class="col" tabindex="0" data-tip="${r.tip || `${r.k}: ${r.v}`}"><i style="height:${(r.v / m) * 100}%"></i>${i % every === 0 && h`<span>${r.k}</span>`}</div>`)}</div></div>`;
  };
  /* One vital sign over time; the shaded band is the NEWS2 zero-point range. */
  const trend = (title, unit, pts, o = {}) => {
    if (!pts.length) return '';
    const W = 320, H = 118, L = 34, R = 34, T = 10, B = 20, vals = pts.flatMap((p) => [p.v, p.v2].filter((x) => x !== undefined));
    let lo = Math.min(...vals), hi = Math.max(...vals); const padv = Math.max((hi - lo) * 0.25, o.pad || 4); lo -= padv; hi += padv; if (o.cap) hi = Math.min(hi, o.cap);
    const t0 = pts[0].t, t1 = pts[pts.length - 1].t, X = (t) => (t1 === t0 ? (L + W - R) / 2 : L + ((t - t0) / (t1 - t0)) * (W - L - R)), Y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
    const line = (k) => pts.map((p, i) => (i ? 'L' : 'M') + X(p.t).toFixed(1) + ' ' + Y(p[k]).toFixed(1)).join('');
    const last = pts[pts.length - 1], f = (v) => (o.dec ? v.toFixed(o.dec) : v), ticks = [lo + (hi - lo) * 0.12, lo + (hi - lo) * 0.88];
    const band = o.band && [Math.max(T, Y(Math.min(hi, o.band[1]))), Math.min(H - B, Y(Math.max(lo, o.band[0])))];
    return h`<figure class="trend"><figcaption>${title} <span>${unit}</span></figcaption><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${title}: latest ${f(last.v)}${last.v2 !== undefined ? '/' + last.v2 : ''} ${unit}. Every value is in the table.">
      ${band && band[1] > band[0] && h`<rect class="band" x="${L}" y="${band[0]}" width="${W - L - R}" height="${band[1] - band[0]}"/>`}
      ${ticks.map((v) => h`<line class="grid" x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}"/><text class="ax" x="${L - 5}" y="${Y(v) + 3}" text-anchor="end">${v.toFixed(o.dec || 0)}</text>`)}
      <text class="ax" x="${L}" y="${H - 5}">${MC.stamp(t0)}</text>${t1 !== t0 && h`<text class="ax" x="${W - R}" y="${H - 5}" text-anchor="end">${MC.stamp(t1)}</text>`}
      <path class="ln" d="${line('v')}"/>${last.v2 !== undefined && h`<path class="ln two" d="${line('v2')}"/>`}
      ${[last.v, last.v2].filter((v) => v !== undefined).map((v) => h`<circle class="dot" cx="${X(t1)}" cy="${Y(v)}" r="4"/><text class="val" x="${X(t1) + 7}" y="${Y(v) + 4}">${f(v)}</text>`)}
      ${pts.map((p, i) => { const a = i ? (X(pts[i - 1].t) + X(p.t)) / 2 : L - 8, b = i < pts.length - 1 ? (X(p.t) + X(pts[i + 1].t)) / 2 : W - R + 8; return h`<g class="hit" data-tip="${MC.stamp(p.t)}: ${f(p.v)}${p.v2 !== undefined ? '/' + p.v2 : ''} ${unit}"><rect x="${a}" y="0" width="${Math.max(1, b - a)}" height="${H - B}"/><line x1="${X(p.t)}" x2="${X(p.t)}" y1="${T}" y2="${H - B}"/><circle cx="${X(p.t)}" cy="${Y(p.v)}" r="4"/></g>`; })}
    </svg></figure>`;
  };

  Object.assign(MC, { $, mark, icon, toast, hush, dialog, confirm, field, check, ui: { esi, pri, newsBadge, tag, since, who, link, empty, btn, head, seg, hbars, cols, trend } });
})();
