/* Street map (Leaflet + OpenStreetMap) and address search. */
(() => {
  'use strict';
  const { h, esc } = MC, $ = MC.$;
  const TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', CREDIT = '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors';
  const base = (el, o = {}) => { const m = L.map(el, { zoomControl: true, attributionControl: true, zoomAnimation: false, fadeAnimation: false, markerZoomAnimation: false, inertia: false, ...o }); m.attributionControl.setPrefix(''); L.tileLayer(TILES, { maxZoom: 19, attribution: CREDIT }).addTo(m); const H = MC.S.settings.hospital; if (H) m.setView([H.lat, H.lng], 13); else m.setView([25, 0], 2); return m; };
  const icon = (html, cls) => L.divIcon({ html, className: 'mk ' + cls, iconSize: [0, 0] });
  const hosp = () => icon('<span class="mk-h" aria-hidden="true">H</span>', '');

  /* ---------- the live dispatch map: one instance, moved into each new page render ---------- */
  let box, map, marks = {}, homed = '';
  const put = (key, at, html, cls, tip, click) => {
    let m = marks[key];
    if (!m) { m = marks[key] = L.marker([at.lat, at.lng], { icon: icon(html, cls), keyboard: !!click, interactive: !!click, zIndexOffset: key[0] === 'i' ? 500 : key[0] === 'u' ? 1000 : 0 }).addTo(map); m.sig = html + cls; if (click) m.on('click', () => click()); if (tip) m.bindTooltip(esc(tip), { direction: 'top', offset: [0, -14] }); }
    if (m.sig !== html + cls) { m.setIcon(icon(html, cls)); m.sig = html + cls; if (tip) m.setTooltipContent(esc(tip)); }
    const l = m.getLatLng(); if (l.lat !== at.lat || l.lng !== at.lng) m.setLatLng([at.lat, at.lng]);
    m.seen = true;
  };
  const update = (sel) => {
    if (!map || !MC.S) return; const S = MC.S, H = S.settings.hospital; Object.values(marks).forEach((m) => { m.seen = false; });
    if (H) put('h', H, '<span class="mk-h">H</span>', '', S.settings.facility);
    MC.cad.open().forEach((i) => { if (i.lat !== undefined && i.lat !== null) put('i' + i.id, i, `<span class="mk-i p${i.pri}${i.units.length ? '' : ' wait'}${i.id === sel ? ' on' : ''}"><b>${i.pri}</b></span>`, '', `#${i.n} ${i.type}, ${i.where}`, () => MC.actions['pick-inc']({ id: i.id })); });
    const used = {}; S.units.forEach((u) => { const p = MC.cad.pos(u); if (!p) return; const k = p.lat.toFixed(3) + p.lng.toFixed(3), n = (used[k] = (used[k] || 0) + 1) - 1; put('u' + u.id, p, `<span class="mk-u ${esc(u.status)}" style="margin-top:${n * 20}px">${esc(u.id)}</span>`, '', ''); });
    Object.keys(marks).forEach((k) => { if (!marks[k].seen) { marks[k].remove(); delete marks[k]; } });
  };
  const fit = () => { const at = Object.values(marks).map((m) => m.getLatLng()); if (at.length > 1) map.fitBounds(L.latLngBounds(at), { padding: [45, 45], maxZoom: 14, animate: false }); else if (at.length) map.setView(at[0], 13, { animate: false }); };
  MC.actions['map-fit'] = () => { if (map) fit(); };
  MC.mountMap = () => {
    const slot = $('#map'); if (!slot || !window.L) return;
    if (!box) {
      box = document.createElement('div'); box.className = 'mapbox'; slot.append(box); map = base(box);
      map.on('click', (e) => MC.actions['map-click']({ lat: e.latlng.lat, lng: e.latlng.lng }));
    } else slot.append(box);
    map.invalidateSize({ animate: false });
    const H = MC.S.settings.hospital, k = JSON.stringify(H); update(MC.tab.sel); if (homed !== k) { fit(); homed = k; }
  };
  MC.tickMap = () => { if (box && box.isConnected) update(MC.tab.sel); };
  MC.mapGo = (at) => { if (map && at && at.lat !== undefined && at.lat !== null && !map.getBounds().pad(-0.1).contains([at.lat, at.lng])) map.panTo([at.lat, at.lng], { animate: false }); };
  MC.dropMap = () => { if (map) { map.remove(); map = null; box = null; marks = {}; homed = ''; } };

  /* ---------- address search: runs only when someone presses the button ---------- */
  let last = 0;
  const search = async (q) => {
    const wait = last + 1100 - Date.now(); if (wait > 0) await new Promise((r) => setTimeout(r, wait)); last = Date.now();
    const H = MC.S.settings.hospital, near = H ? `&viewbox=${H.lng - 0.6},${H.lat + 0.4},${H.lng + 0.6},${H.lat - 0.4}` : '';
    const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&q=${encodeURIComponent(q)}${near}`); if (!r.ok) throw new Error('search ' + r.status);
    return (await r.json()).map((x) => ({ name: String(x.display_name), lat: Number(x.lat), lng: Number(x.lon) })).filter((x) => isFinite(x.lat) && isFinite(x.lng));
  };
  /* A small map with search, for dialogs. query() supplies the text to look up. */
  const LOC = h`<div class="loc"><div class="actions"><button type="button" class="btn sm" data-find>Find address on map</button><button type="button" class="btn sm ghost" data-here>Use this device’s location</button></div><div class="picks" data-hits></div><div class="minimap"></div><p class="small muted" data-at></p></div>`;
  const locator = (d, { at, query, onPick }) => {
    const hits = $('[data-hits]', d), lbl = $('[data-at]', d), m = base($('.minimap', d)); let live = true, cur = at || null, pin = null, found = [];
    const H = MC.S.settings.hospital; if (H) L.marker([H.lat, H.lng], { icon: hosp(), interactive: false }).addTo(m);
    const say = () => { lbl.textContent = cur ? `Location set: ${cur.lat.toFixed(5)}, ${cur.lng.toFixed(5)}` : 'Click the map to set the location. Find sends the typed address to OpenStreetMap.'; };
    const set = (p, zoom, name) => { if (!live) return; cur = { lat: p.lat, lng: p.lng }; if (pin) pin.remove(); pin = L.marker([p.lat, p.lng], { icon: icon('<span class="mk-pin"></span>', '') }).addTo(m); if (zoom) m.setView([p.lat, p.lng], Math.max(16, m.getZoom())); say(); if (name && onPick) onPick(name); };
    m.on('click', (e) => set(e.latlng)); if (cur) set(cur, true); say(); setTimeout(() => { if (live) m.invalidateSize(); }, 60);
    $('[data-find]', d).addEventListener('click', async (e) => {
      const q = query().trim(); if (!q) { lbl.textContent = 'Type an address first.'; return; }
      e.target.disabled = true; hits.innerHTML = '<p class="muted small">Searching…</p>';
      try { found = await search(q); hits.innerHTML = MC.out(found.length ? found.map((x, i) => h`<button type="button" data-hit="${i}"><span>${x.name}</span></button>`) : h`<p class="muted small">No match. Add the town, or click the map.</p>`); if (found.length === 1) { set(found[0], true); hits.innerHTML = ''; } } catch (x) { hits.innerHTML = '<p class="crit small">Address search can’t be reached. Click the map instead.</p>'; }
      e.target.disabled = false;
    });
    hits.addEventListener('click', (e) => { const b = e.target.closest('[data-hit]'); if (b) { const x = found[b.dataset.hit]; set(x, true, x.name); hits.innerHTML = ''; } });
    $('[data-here]', d).addEventListener('click', () => { if (!navigator.geolocation) { lbl.textContent = 'This device has no location service.'; return; } navigator.geolocation.getCurrentPosition((p) => set({ lat: p.coords.latitude, lng: p.coords.longitude }, true), () => { lbl.textContent = 'Location was not shared. Click the map instead.'; }, { timeout: 10000 }); });
    d.addEventListener('close', () => { live = false; m.remove(); });
    return { get: () => cur };
  };
  const placeDialog = (title, at, text, onSave) => { let loc; MC.dialog({ title, wide: true, submit: 'Save location', body: h`${MC.field('Address or place', 'q', { value: text || '' })}${LOC}`, onOpen: (d) => { const q = $('[name=q]', d); loc = locator(d, { at, query: () => q.value, onPick: (n) => { q.value = n; } }); q.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('[data-find]', d).click(); } }); }, onSubmit: (f, { fail }) => { if (!loc.get()) return fail('Pick a location first.'); onSave(loc.get(), f.q.trim()); } }); };
  Object.assign(MC, { LOC, locator, placeDialog });
})();
