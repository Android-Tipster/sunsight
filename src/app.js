// app.js — SunSight interactive instrument. Builds the sun-path chart, lets the
// user trace a horizon, solves solar access live, and gates Pro features.

import { horizonAt, analyzeYear } from './access.js';
import { dayArcs, hourLines, azimuthBand } from './sunchart.js';
import { validateKey } from './license.js';
import { buildReport } from './report.js';

// Update this to the live listing URL once the product is listed.
const BUY_URL = 'https://payhip.com/AIOperator';
const FREE_POINT_CAP = 8;
const SVGNS = 'http://www.w3.org/2000/svg';

const PLACES = [
  { name: 'Denver, CO', lat: 39.74, lon: -104.99, tz: -7 },
  { name: 'Phoenix, AZ', lat: 33.45, lon: -112.07, tz: -7 },
  { name: 'Seattle, WA', lat: 47.61, lon: -122.33, tz: -8 },
  { name: 'Austin, TX', lat: 30.27, lon: -97.74, tz: -6 },
  { name: 'Miami, FL', lat: 25.76, lon: -80.19, tz: -5 },
  { name: 'New York, NY', lat: 40.71, lon: -74.0, tz: -5 },
  { name: 'London, UK', lat: 51.51, lon: -0.13, tz: 0 },
  { name: 'Berlin, DE', lat: 52.52, lon: 13.4, tz: 1 },
  { name: 'Sydney, AU', lat: -33.87, lon: 151.21, tz: 10 },
  { name: 'Cape Town, ZA', lat: -33.92, lon: 18.42, tz: 2 },
];

const OBSTACLES = [
  { label: 'Tall tree (S)', pts: [{ az: 160, el: 0 }, { az: 175, el: 32 }, { az: 190, el: 0 }] },
  { label: 'House (SW)', pts: [{ az: 205, el: 0 }, { az: 215, el: 22 }, { az: 245, el: 22 }, { az: 255, el: 0 }] },
  { label: 'Hill ridge (SE)', pts: [{ az: 110, el: 0 }, { az: 135, el: 14 }, { az: 165, el: 12 }, { az: 190, el: 0 }] },
  { label: 'Fence (low, all S)', pts: [{ az: 90, el: 6 }, { az: 180, el: 8 }, { az: 270, el: 6 }] },
];

const EXAMPLE = [
  { az: 95, el: 8 }, { az: 120, el: 18 }, { az: 140, el: 30 }, { az: 158, el: 12 },
  { az: 185, el: 6 }, { az: 215, el: 24 }, { az: 245, el: 28 }, { az: 268, el: 10 },
];

const state = {
  lat: 39.74, lon: -104.99, tz: -7,
  tilt: 0, surfAz: 180,
  dailyWh: 1500, derate: 75,
  profile: [],
  pro: localStorage.getItem('sunsight_pro') === '1',
};

// chart geometry
const VB = { w: 720, h: 460 };
const M = { l: 44, r: 14, t: 16, b: 30 };
const PX = { x0: M.l, x1: VB.w - M.r, y0: M.t, y1: VB.h - M.b };
let band = { min: 45, max: 315 };

const $ = (id) => document.getElementById(id);
let chart, ringEl;

function azToX(az) { return PX.x0 + ((az - band.min) / (band.max - band.min)) * (PX.x1 - PX.x0); }
function elToY(el) { return PX.y1 - (el / 90) * (PX.y1 - PX.y0); }
function xToAz(x) { return band.min + ((x - PX.x0) / (PX.x1 - PX.x0)) * (band.max - band.min); }
function yToEl(y) { return Math.max(0, Math.min(90, ((PX.y1 - y) / (PX.y1 - PX.y0)) * 90)); }

function el(tag, attrs, parent) {
  const n = document.createElementNS(SVGNS, tag);
  for (const k in attrs) n.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(n);
  return n;
}

// ---- rendering -----------------------------------------------------------

function renderChart() {
  chart.innerHTML = '';
  band = azimuthBand(state.lat);

  // background
  el('rect', { x: PX.x0, y: PX.y0, width: PX.x1 - PX.x0, height: PX.y1 - PX.y0, fill: '#0e1626', rx: 6 }, chart);

  // elevation gridlines + labels
  for (let e = 0; e <= 90; e += 15) {
    const y = elToY(e);
    el('line', { x1: PX.x0, y1: y, x2: PX.x1, y2: y, stroke: '#1d2840', 'stroke-width': 1 }, chart);
    const t = el('text', { x: PX.x0 - 6, y: y + 4, fill: '#6f80a3', 'font-size': 10, 'text-anchor': 'end' }, chart);
    t.textContent = e + '°';
  }
  // azimuth gridlines + compass labels
  const compass = [{ a: 0, l: 'N' }, { a: 45, l: 'NE' }, { a: 90, l: 'E' }, { a: 135, l: 'SE' }, { a: 180, l: 'S' }, { a: 225, l: 'SW' }, { a: 270, l: 'W' }, { a: 315, l: 'NW' }, { a: 360, l: 'N' }];
  for (const c of compass) {
    if (c.a < band.min - 1 || c.a > band.max + 1) continue;
    const x = azToX(c.a);
    el('line', { x1: x, y1: PX.y0, x2: x, y2: PX.y1, stroke: '#1d2840', 'stroke-width': 1 }, chart);
    const t = el('text', { x, y: PX.y1 + 16, fill: '#8597ba', 'font-size': 11, 'text-anchor': 'middle' }, chart);
    t.textContent = c.l;
  }

  // hour lines (faint)
  for (const hl of hourLines(state.lat)) {
    const d = polyline(hl.points);
    if (d) el('path', { d, fill: 'none', stroke: '#2b3a59', 'stroke-width': 1, 'stroke-dasharray': '2 3' }, chart);
    // hour number near the top of each line
    const top = hl.points.reduce((a, b) => (b.el > a.el ? b : a), hl.points[0]);
    if (top.az >= band.min && top.az <= band.max && top.el > 2) {
      const t = el('text', { x: azToX(top.az), y: elToY(top.el) - 3, fill: '#54648a', 'font-size': 9, 'text-anchor': 'middle' }, chart);
      t.textContent = labelHour(hl.hour);
    }
  }

  // day arcs (key arcs get a sky-blue underlay; segments coloured by blocked)
  for (const arc of dayArcs(state.lat, 1)) {
    if (arc.key) {
      const d = polyline(arc.points);
      if (d) el('path', { d, fill: 'none', stroke: 'rgba(42,125,225,.55)', 'stroke-width': 4.5, 'stroke-linecap': 'round' }, chart);
    }
    drawSegmentedArc(arc.points, arc.key ? 2 : 1.4);
    // label key arcs at their left end
    if (arc.key && arc.points.length) {
      const p = arc.points.find((q) => q.az >= band.min) || arc.points[0];
      const t = el('text', { x: azToX(p.az) + 4, y: elToY(p.el) - 4, fill: '#7fa8e0', 'font-size': 10 }, chart);
      t.textContent = arc.label;
    }
  }

  // horizon obstruction mass
  drawHorizon();

  // editable handles
  state.profile.forEach((p, i) => {
    if (p.az < band.min || p.az > band.max) return;
    const c = el('circle', {
      cx: azToX(p.az), cy: elToY(p.el), r: 6,
      fill: '#ffb02e', stroke: '#1a1206', 'stroke-width': 1.5,
      'data-idx': i, style: 'cursor:grab',
    }, chart);
    c.addEventListener('dblclick', (ev) => { ev.preventDefault(); removePoint(i); });
  });
}

function drawSegmentedArc(points, width) {
  let seg = [];
  let segBlocked = null;
  const flush = () => {
    if (seg.length >= 2) {
      const d = polyline(seg);
      el('path', { d, fill: 'none', stroke: segBlocked ? '#f87171' : '#ffd34d', 'stroke-width': width, 'stroke-linecap': 'round' }, chart);
    }
    seg = seg.length ? [seg[seg.length - 1]] : [];
  };
  for (const p of points) {
    const blocked = p.el < horizonAt(state.profile, p.az);
    if (segBlocked === null) segBlocked = blocked;
    if (blocked !== segBlocked) { flush(); segBlocked = blocked; }
    seg.push(p);
  }
  flush();
}

function drawHorizon() {
  const pts = [];
  const steps = 120;
  for (let i = 0; i <= steps; i++) {
    const az = band.min + (i / steps) * (band.max - band.min);
    pts.push({ x: azToX(az), y: elToY(horizonAt(state.profile, az)) });
  }
  let d = `M ${PX.x0} ${PX.y1} `;
  for (const p of pts) d += `L ${p.x.toFixed(1)} ${p.y.toFixed(1)} `;
  d += `L ${PX.x1} ${PX.y1} Z`;
  el('path', { d, fill: 'rgba(51,65,94,.82)', stroke: 'none' }, chart);
  // crisp horizon edge
  let edge = '';
  pts.forEach((p, i) => { edge += (i ? 'L' : 'M') + ` ${p.x.toFixed(1)} ${p.y.toFixed(1)} `; });
  el('path', { d: edge, fill: 'none', stroke: '#5a6c93', 'stroke-width': 1.5 }, chart);
}

function polyline(points) {
  let d = '';
  let started = false;
  for (const p of points) {
    if (p.az < band.min || p.az > band.max) { started = false; continue; }
    d += (started ? 'L' : 'M') + ` ${azToX(p.az).toFixed(1)} ${elToY(p.el).toFixed(1)} `;
    started = true;
  }
  return d.trim() ? d : null;
}

function labelHour(h) {
  if (h === 12) return '12';
  return h < 12 ? h + 'a' : (h - 12) + 'p';
}

// ---- solve + results -----------------------------------------------------

let rafPending = false;
function solveSoon() {
  if (rafPending) return;
  rafPending = true;
  requestAnimationFrame(() => { rafPending = false; solve(); });
}

function solve() {
  const opts = {
    latitude: state.lat, longitude: state.lon, tzHours: state.tz,
    tilt: state.tilt, surfAz: state.surfAz, profile: state.profile, stepMin: 5,
  };
  const r = analyzeYear(opts);
  renderResults(r);
  return r;
}

function renderResults(r) {
  $('accessBig').textContent = r.annualAccess.toFixed(1) + '%';
  $('pshClear').textContent = r.annualPshClear.toFixed(2) + ' PSH/day';
  $('pshActual').textContent = r.annualPshActual.toFixed(2) + ' PSH/day';
  $('bestMo').textContent = `${r.bestMonth.name} · ${r.bestMonth.pshActual.toFixed(2)}`;
  $('worstMo').textContent = `${r.worstMonth.name} · ${r.worstMonth.pshActual.toFixed(2)}`;
  drawRing(r.annualAccess);

  const bars = $('monthBars');
  bars.innerHTML = '';
  for (const mo of r.months) {
    const d = document.createElement('div');
    d.className = 'mb';
    d.style.height = Math.max(2, mo.accessPct) + '%';
    d.style.background = mo.accessPct > 80 ? 'var(--good)' : mo.accessPct > 55 ? 'var(--warn)' : 'var(--bad)';
    d.title = `${mo.name}: ${mo.accessPct.toFixed(0)}% access · ${mo.pshActual.toFixed(2)} PSH`;
    const s = document.createElement('span');
    s.textContent = mo.name[0];
    d.appendChild(s);
    bars.appendChild(d);
  }

  renderSizing(r);
  renderReport(r);
}

function drawRing(pct) {
  ringEl.innerHTML = '';
  const cx = 46, cy = 46, rad = 38, C = 2 * Math.PI * rad;
  el('circle', { cx, cy, r: rad, fill: 'none', stroke: '#22304c', 'stroke-width': 9 }, ringEl);
  const col = pct > 80 ? '#36d399' : pct > 55 ? '#f5a524' : '#f87171';
  el('circle', {
    cx, cy, r: rad, fill: 'none', stroke: col, 'stroke-width': 9, 'stroke-linecap': 'round',
    'stroke-dasharray': `${(pct / 100) * C} ${C}`, transform: `rotate(-90 ${cx} ${cy})`,
  }, ringEl);
}

function renderSizing(r) {
  const out = $('sizingOut');
  if (!state.pro) {
    out.className = 'lockmsg';
    out.textContent = 'Unlock Pro to size the array against your shaded, worst-month sun hours.';
    return;
  }
  const derate = state.derate / 100;
  const wAnnual = state.dailyWh / (r.annualPshActual * derate);
  const wWorst = state.dailyWh / (Math.max(0.01, r.worstMonth.pshActual) * derate);
  const wClear = state.dailyWh / (r.annualPshClear * derate);
  out.className = '';
  out.innerHTML =
    `<div class="stat"><span>Array (year-round, worst month)</span><b>${Math.ceil(wWorst)} W</b></div>` +
    `<div class="stat"><span>Array (annual average)</span><b>${Math.ceil(wAnnual)} W</b></div>` +
    `<div class="stat"><span>If site were unshaded</span><b>${Math.ceil(wClear)} W</b></div>` +
    `<div class="stat"><span>Shading penalty</span><b>+${Math.ceil(wAnnual - wClear)} W</b></div>` +
    `<div class="note">Year-round off-grid loads should be sized to the worst usable month (${r.worstMonth.name}). The annual figure under-sizes for winter.</div>`;
}

let lastResult = null;
function renderReport(r) {
  lastResult = r;
  const area = $('reportArea');
  if (!state.pro) {
    area.innerHTML = '<div class="lockmsg">Unlock Pro to export a full month-by-month assessment (.txt) you can drop into a build log or hand a client, plus save/reopen sites.</div>';
    return;
  }
  area.innerHTML =
    '<button class="act primary" id="dlReport">Download report (.txt)</button>' +
    '<div class="row"><button class="act" id="saveSite">Save site</button>' +
    '<button class="act" id="loadSite">Open site</button></div>' +
    '<input id="siteFile" type="file" accept=".sunsite,.json" style="display:none">';
  $('dlReport').onclick = downloadReport;
  $('saveSite').onclick = saveSite;
  $('loadSite').onclick = () => $('siteFile').click();
  $('siteFile').onchange = loadSite;
}

function reportContext() {
  return {
    locationName: $('preset').value || `${state.lat.toFixed(3)}, ${state.lon.toFixed(3)}`,
    latitude: state.lat, longitude: state.lon, tilt: state.tilt, surfAz: state.surfAz,
    dailyWh: state.dailyWh, derate: state.derate / 100, profile: state.profile,
  };
}

function downloadReport() {
  const text = buildReport(lastResult || solve(), reportContext());
  downloadBlob(text, 'sunsight-report.txt', 'text/plain');
}

function saveSite() {
  const data = JSON.stringify({ v: 1, lat: state.lat, lon: state.lon, tz: state.tz, tilt: state.tilt, surfAz: state.surfAz, dailyWh: state.dailyWh, derate: state.derate, profile: state.profile }, null, 2);
  downloadBlob(data, 'site.sunsite', 'application/json');
}

function loadSite(ev) {
  const f = ev.target.files[0];
  if (!f) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const d = JSON.parse(reader.result);
      Object.assign(state, { lat: d.lat, lon: d.lon, tz: d.tz, tilt: d.tilt, surfAz: d.surfAz, dailyWh: d.dailyWh, derate: d.derate, profile: d.profile || [] });
      syncInputs();
      renderChart(); solve(); updatePtCount();
    } catch (e) { alert('Could not read that site file.'); }
  };
  reader.readAsText(f);
}

function downloadBlob(content, name, type) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---- horizon editing -----------------------------------------------------

let drag = { idx: -1, moved: false, downX: 0, downY: 0, addAt: null };

function svgPoint(ev) {
  const rect = chart.getBoundingClientRect();
  const x = ((ev.clientX - rect.left) / rect.width) * VB.w;
  const y = ((ev.clientY - rect.top) / rect.height) * VB.h;
  return { x, y };
}

function onPointerDown(ev) {
  const idx = ev.target && ev.target.getAttribute ? ev.target.getAttribute('data-idx') : null;
  const p = svgPoint(ev);
  drag.downX = p.x; drag.downY = p.y; drag.moved = false;
  if (idx !== null && idx !== undefined) {
    drag.idx = parseInt(idx, 10);
    drag.addAt = null;
    chart.setPointerCapture(ev.pointerId);
  } else {
    drag.idx = -1;
    // only allow add inside the plot area
    drag.addAt = (p.x >= PX.x0 && p.x <= PX.x1 && p.y >= PX.y0 && p.y <= PX.y1) ? p : null;
  }
}

function onPointerMove(ev) {
  if (drag.idx < 0) return;
  const p = svgPoint(ev);
  if (Math.abs(p.x - drag.downX) > 2 || Math.abs(p.y - drag.downY) > 2) drag.moved = true;
  const az = Math.max(band.min, Math.min(band.max, xToAz(p.x)));
  const e = yToEl(p.y);
  state.profile[drag.idx] = { az, el: e };
  renderChart(); solveSoon();
}

function onPointerUp(ev) {
  if (drag.idx >= 0) {
    drag.idx = -1;
    solve();
    return;
  }
  if (drag.addAt && !drag.moved) {
    addPoint(xToAz(drag.addAt.x), yToEl(drag.addAt.y));
  }
  drag.addAt = null;
}

function addPoint(az, e) {
  if (!state.pro && state.profile.length >= FREE_POINT_CAP) {
    flashCap();
    openModal();
    return;
  }
  state.profile.push({ az, el: e });
  renderChart(); solve(); updatePtCount();
}

function removePoint(i) {
  state.profile.splice(i, 1);
  renderChart(); solve(); updatePtCount();
}

function updatePtCount() {
  const cap = state.pro ? '∞' : FREE_POINT_CAP;
  $('ptCount').textContent = `${state.profile.length} horizon point${state.profile.length === 1 ? '' : 's'} (limit ${cap}). Click the chart to add, drag to move, double-click to remove.`;
}

function flashCap() {
  const n = $('ptCount');
  n.style.color = 'var(--bad)';
  n.textContent = `Free version caps the horizon at ${FREE_POINT_CAP} points. Unlock Pro for unlimited detail.`;
  setTimeout(() => { n.style.color = ''; updatePtCount(); }, 2200);
}

// ---- inputs / wiring -----------------------------------------------------

function syncInputs() {
  $('lat').value = state.lat;
  $('lon').value = state.lon;
  $('tz').value = state.tz;
  $('tilt').value = state.tilt; $('tiltO').textContent = state.tilt + '°';
  $('surfAz').value = state.surfAz;
  $('dailyWh').value = state.dailyWh;
  $('derate').value = state.derate; $('derateO').textContent = state.derate + '%';
}

function wire() {
  // presets
  const sel = $('preset');
  sel.innerHTML = '<option value="">Custom location</option>' + PLACES.map((p) => `<option>${p.name}</option>`).join('');
  sel.onchange = () => {
    const p = PLACES.find((q) => q.name === sel.value);
    if (p) { state.lat = p.lat; state.lon = p.lon; state.tz = p.tz; syncInputs(); renderChart(); solve(); }
  };

  $('lat').oninput = () => { state.lat = clampNum($('lat').value, -66, 66, state.lat); renderChart(); solveSoon(); };
  $('lon').oninput = () => { state.lon = clampNum($('lon').value, -180, 180, state.lon); solveSoon(); };
  $('tz').oninput = () => { state.tz = clampNum($('tz').value, -12, 14, state.tz); solveSoon(); };
  $('tilt').oninput = () => { state.tilt = +$('tilt').value; $('tiltO').textContent = state.tilt + '°'; solveSoon(); };
  $('surfAz').onchange = () => { state.surfAz = +$('surfAz').value; solve(); };
  $('dailyWh').oninput = () => { state.dailyWh = Math.max(0, +$('dailyWh').value || 0); if (state.pro) solveSoon(); };
  $('derate').oninput = () => { state.derate = +$('derate').value; $('derateO').textContent = state.derate + '%'; if (state.pro) solveSoon(); };

  $('geoBtn').onclick = () => {
    if (!navigator.geolocation) return alert('Geolocation not available in this browser.');
    navigator.geolocation.getCurrentPosition((pos) => {
      state.lat = +pos.coords.latitude.toFixed(3);
      state.lon = +pos.coords.longitude.toFixed(3);
      state.tz = -new Date().getTimezoneOffset() / 60;
      $('preset').value = '';
      syncInputs(); renderChart(); solve();
    }, () => alert('Could not get your location.'));
  };

  // obstacle presets
  const op = $('obstaclePresets');
  op.innerHTML = '';
  OBSTACLES.forEach((o) => {
    const b = document.createElement('span');
    b.className = 'chip'; b.textContent = o.label;
    b.onclick = () => addObstacle(o.pts);
    op.appendChild(b);
  });
  $('clearBtn').onclick = () => { state.profile = []; renderChart(); solve(); updatePtCount(); };
  $('exampleBtn').onclick = () => { state.profile = EXAMPLE.map((p) => ({ ...p })); if (!state.pro) state.profile = state.profile.slice(0, FREE_POINT_CAP); renderChart(); solve(); updatePtCount(); };

  // chart pointer events
  chart.addEventListener('pointerdown', onPointerDown);
  chart.addEventListener('pointermove', onPointerMove);
  chart.addEventListener('pointerup', onPointerUp);

  // modal / pro
  $('proBadge').onclick = openModal;
  $('modalX').onclick = closeModal;
  $('modal').addEventListener('click', (e) => { if (e.target.id === 'modal') closeModal(); });
  $('unlockBtn').onclick = tryUnlock;
  $('buyLink').href = BUY_URL;
  $('buyFooter').innerHTML = `<a href="${BUY_URL}" target="_blank" rel="noopener">Get SunSight Pro · $19</a>`;
  $('keyInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') tryUnlock(); });

  applyProUI();
}

function addObstacle(pts) {
  const room = state.pro ? Infinity : FREE_POINT_CAP - state.profile.length;
  if (room <= 0) { flashCap(); openModal(); return; }
  const add = state.pro ? pts : pts.slice(0, room);
  state.profile.push(...add.map((p) => ({ ...p })));
  renderChart(); solve(); updatePtCount();
}

function clampNum(v, lo, hi, fallback) {
  const n = parseFloat(v);
  if (isNaN(n)) return fallback;
  return Math.max(lo, Math.min(hi, n));
}

function openModal() { $('modal').classList.add('show'); $('keyInput').focus(); }
function closeModal() { $('modal').classList.remove('show'); }

function tryUnlock() {
  const k = $('keyInput').value.trim();
  if (validateKey(k)) {
    state.pro = true;
    localStorage.setItem('sunsight_pro', '1');
    $('keyErr').textContent = '';
    closeModal(); applyProUI(); solve();
  } else {
    $('keyErr').textContent = 'That key is not valid. Check for typos, or grab a key below.';
  }
}

function applyProUI() {
  const badge = $('proBadge');
  if (state.pro) {
    badge.textContent = '★ Pro unlocked';
    badge.classList.add('pro');
    $('sizeLock').style.display = 'none';
    $('reportLock').style.display = 'none';
  } else {
    badge.textContent = 'Free version · Unlock Pro';
    badge.classList.remove('pro');
  }
  updatePtCount();
}

function init() {
  chart = $('chart');
  ringEl = $('ring');
  syncInputs();
  wire();
  renderChart();
  solve();
  updatePtCount();
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else init();
