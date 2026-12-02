/* ---------- Graph (Basic view) ---------- */
// One graph at a time on a <canvas>: no library, no markup built from log text, nothing stored or sent.
// It graphs the matches the tool already counted (repeats removed), in the order of the pasted log.
// Shipped as its own deferred bundle (dist/graph.js) so it never delays the page becoming usable: main.js only calls
// setGraphMatches() / clearGraph() when this file has loaded, and this file picks up an analysis that was already done.
const GRAPH_ROLL = 10, GRAPH_WIN_ROLL = 20, GRAPH_TOP = 10;
const gMin = m => (m.timeSec > 0 ? m.timeSec / 60 : null);
const GT = { line: 'Line (match by match)', avg: `Moving average (last ${GRAPH_ROLL})`, cum: 'Running total', hist: 'Histogram (classes)', box: 'Box plot (quartiles)',
  bars: 'Bars (number of matches)', pie: 'Pie (share of matches)', roll: `Last ${GRAPH_WIN_ROLL} matches`, since: 'Since the first match', two: 'Wins and defeats', lead: 'Lead (wins − defeats)', count: 'Wins and defeats (count)', rate: 'Win rate (%)' };
const GROUP_TYPES = ['count', 'rate'];
const GRAPH_VARS = {
  result:     { kind: 'result', label: 'Wins vs defeats', types: ['bars', 'pie'] },
  winrate:    { kind: 'winrate', label: 'Win rate over time', types: ['roll', 'since'] },
  running:    { kind: 'running', label: 'Wins and defeats, running total', types: ['two', 'lead'] },
  totalRP:    { kind: 'num', label: 'RP per match', unit: 'RP', get: m => m.totalRP, types: ['line', 'avg', 'cum', 'hist', 'box'] },
  netSL:      { kind: 'num', label: 'Net SL per match', unit: 'SL', get: m => m.netSL, types: ['line', 'avg', 'cum', 'hist', 'box'] },
  timeMin:    { kind: 'num', label: 'Time played (min)', unit: 'min', get: gMin, types: ['line', 'avg', 'cum', 'hist', 'box'] },
  slPerMin:   { kind: 'num', label: 'Net SL per minute played', unit: 'SL/min', get: m => (m.timeSec > 0 ? m.netSL / (m.timeSec / 60) : null), types: ['line', 'avg', 'hist', 'box'] },
  rpPerMin:   { kind: 'num', label: 'RP per minute played', unit: 'RP/min', get: m => (m.timeSec > 0 ? m.totalRP / (m.timeSec / 60) : null), types: ['line', 'avg', 'hist', 'box'] },
  byCategory: { kind: 'group', label: 'Battle type', key: m => m.category, types: GROUP_TYPES },
  byMode:     { kind: 'group', label: 'Game mode', key: m => m.mode, types: GROUP_TYPES },
  byMap:      { kind: 'group', label: 'Map', key: m => m.mission, types: GROUP_TYPES }
};
let graphMatches = [], graphTypesFor = null, graphDrawnW = 0;

const gFmt = v => (Math.abs(v) >= 100 || Number.isInteger(v) ? Math.round(v) : +v.toFixed(2)).toLocaleString();

// "Nice" axis: bounds that are whole multiples of a round step (1, 2, 2.5, 5 × 10ⁿ), so ticks read 0, 10 000, 20 000 and never -897, 9 103…
function gNice(lo, hi, ticks = 5) {
  if (!(hi > lo)) hi = lo + 1;
  const raw = (hi - lo) / ticks, p = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map(f => f * p).find(s => s >= raw - 1e-12);
  return { lo: Math.floor(lo / step + 1e-9) * step, hi: Math.ceil(hi / step - 1e-9) * step, step };
}

// n, min, max, mean, sample standard deviation and the quartiles (linear interpolation, the same as Excel's QUARTILE.INC).
function gStats(vals) {
  const n = vals.length; let sum = 0, mn = Infinity, mx = -Infinity;
  for (let i = 0; i < n; i++) { const v = vals[i]; sum += v; if (v < mn) mn = v; if (v > mx) mx = v; }
  const mean = sum / n; let ss = 0;
  for (let i = 0; i < n; i++) ss += (vals[i] - mean) * (vals[i] - mean);
  const s = vals.slice().sort((a, b) => a - b);
  const q = p => { const h = (n - 1) * p, i = Math.floor(h); return s[i] + (h - i) * ((i + 1 < n ? s[i + 1] : s[i]) - s[i]); };
  return { n, sum, mn, mx, mean, sd: n > 1 ? Math.sqrt(ss / (n - 1)) : 0, q1: q(0.25), med: q(0.5), q3: q(0.75), sorted: s };
}

// Histogram classes: k = ceil(1 + 3.322·log10 n) (Sturges); width c = A ÷ k is NOT rounded; the last class runs up to the maximum.
function graphClasses(values) {
  const n = values.length; let mn = Infinity, mx = -Infinity;
  for (let i = 0; i < n; i++) { if (values[i] < mn) mn = values[i]; if (values[i] > mx) mx = values[i]; }
  const A = mx - mn, k = A === 0 ? 1 : Math.max(2, Math.ceil(1 + 3.322 * Math.log10(n))), c = A / k, fi = new Array(k).fill(0);
  for (let i = 0; i < n; i++) fi[A === 0 ? 0 : Math.min(k - 1, Math.floor((values[i] - mn) / c))]++;
  return { n, mn, mx, A, k, c, fi };
}

// Mean of every window of w consecutive values (prefix sums, so it is fast for any n).
function gRoll(vals, w) {
  const out = [], pre = [0];
  for (let i = 0; i < vals.length; i++) pre.push(pre[i] + vals[i]);
  for (let i = w; i <= vals.length; i++) out.push((pre[i] - pre[i - w]) / w);
  return out;
}

// Groups for the bar views: [{ name, w, l, n }], most played first (ties alphabetical).
function graphGroups(matches, key) {
  const by = new Map();
  matches.forEach(m => {
    const k = String(key(m) || '—'), g = by.get(k) || { name: k, w: 0, l: 0, n: 0 };
    if (m.result === 'Victory') g.w++; else g.l++;
    g.n++; by.set(k, g);
  });
  return [...by.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
}

// Which points to draw for a line: all of them, or — when there are more than two per pixel — the lowest and highest of each pixel column, so a spike is never lost.
function gPoints(vals, cols) {
  const n = vals.length;
  if (n <= cols * 2) return vals.map((v, i) => [i, v]);
  const out = [];
  for (let b = 0; b < cols; b++) {
    const a = Math.floor(b * n / cols), z = Math.floor((b + 1) * n / cols);
    let lo = a, hi = a;
    for (let i = a + 1; i < z; i++) { if (vals[i] < vals[lo]) lo = i; if (vals[i] > vals[hi]) hi = i; }
    if (lo === hi) out.push([lo, vals[lo]]); else (lo < hi ? [lo, hi] : [hi, lo]).forEach(i => out.push([i, vals[i]]));
  }
  return out;
}

// The "Graph type" box follows the variable. Every choice has at least two views, so the box is never greyed out.
function graphSyncTypes(varKey, spec) {
  const typeSel = document.getElementById('graphType');
  if (graphTypesFor !== varKey) {
    const keep = typeSel.value, list = spec.types.map(t => [t, GT[t]]);
    typeSel.textContent = '';
    list.forEach(([v, text]) => { const o = document.createElement('option'); o.value = v; o.textContent = text; typeSel.appendChild(o); });
    if (list.some(([v]) => v === keep)) typeSel.value = keep;
    graphTypesFor = varKey;
  }
  typeSel.disabled = false;
  return typeSel.value;
}

function drawGraph() {
  const cv = document.getElementById('graphCanvas'), note = document.getElementById('graphNote');
  const varKey = document.getElementById('graphVar').value, spec = GRAPH_VARS[varKey] || GRAPH_VARS.result;
  const type = graphSyncTypes(varKey, spec);
  const W = Math.round(cv.clientWidth);
  if (!W) return;                                   // the section is hidden: the resize observer draws it when it appears
  graphDrawnW = W;
  const narrow = W < 520, dpr = window.devicePixelRatio || 1, fs = narrow ? 12 : 13;
  const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim() || '#888';
  const text = css('--text'), dim = css('--dim'), line = css('--border'), accent = css('--accent'), win = css('--win'), loss = css('--loss');
  const n0 = graphMatches.length, rows = spec.kind === 'group' ? graphGroups(graphMatches, spec.key).slice(0, GRAPH_TOP) : [];
  const rowH = spec.kind === 'group' && type === 'rate' ? (narrow ? 42 : 38) : (narrow ? 50 : 44), T = 14, B = narrow ? 64 : 48;
  const H = spec.kind === 'group' && n0 ? T + rows.length * rowH + 40 : Math.round(W * (narrow ? 0.8 : 0.44));
  cv.width = W * dpr; cv.height = H * dpr; cv.style.height = H + 'px';
  const g = cv.getContext('2d'); g.scale(dpr, dpr);
  const fam = getComputedStyle(document.body).fontFamily || 'sans-serif';
  g.font = fs + 'px ' + fam; g.lineWidth = 1; g.clearRect(0, 0, W, H);
  note.textContent = ''; cv.setAttribute('aria-label', 'Graph');
  if (!n0) return;

  let L = 62; const R = 16, ph = H - T - B;
  let pw = W - L - R;
  const put = (s, x, y, al, color) => { g.fillStyle = color || text; g.textAlign = al || 'center'; g.fillText(s, x, y); };
  // a tick label is centred under its tick, but is pulled in (right- or left-aligned) when centring would push it off the canvas edge
  const tick = (s, x, y) => { const hw = g.measureText(String(s)).width / 2; put(s, Math.min(Math.max(x, hw + 1), W - hw - 1), y); };
  // an axis title that does not fit on one line wraps onto two (it sits under the tick labels)
  const axisTitle = s => {
    const lines = []; let cur = '';
    s.split(' ').forEach(wd => { const t = cur ? cur + ' ' + wd : wd; if (cur && g.measureText(t).width > W - 24) { lines.push(cur); cur = wd; } else cur = t; });
    lines.push(cur);
    lines.slice(-2).forEach((ln, i, a) => put(ln, W / 2, H - 6 - (a.length - 1 - i) * (fs + 3), 'center', dim));
  };
  const Y = (v, lo, hi) => T + ph - (v - lo) / (hi - lo) * ph;
  // vertical value axis with grid lines; the left margin grows to fit the widest label
  const frameY = (sc, xLabel, fmt = gFmt) => {
    const labels = []; for (let v = sc.lo; v <= sc.hi + sc.step * 1e-6; v += sc.step) labels.push([v, fmt(v)]);
    L = Math.max(44, Math.ceil(Math.max(...labels.map(l => g.measureText(l[1]).width))) + 16); pw = W - L - R;
    g.strokeStyle = line;
    labels.forEach(([v, s]) => { const y = Y(v, sc.lo, sc.hi); g.beginPath(); g.moveTo(L, y); g.lineTo(L + pw, y); g.stroke(); put(s, L - 6, y + 4, 'right'); });
    if (sc.lo < 0 && sc.hi > 0) { g.globalAlpha = 0.55; g.strokeStyle = text; const y0 = Y(0, sc.lo, sc.hi); g.beginPath(); g.moveTo(L, y0); g.lineTo(L + pw, y0); g.stroke(); g.globalAlpha = 1; }   // the zero line, when values go below it
    g.strokeStyle = text; g.beginPath(); g.moveTo(L, T); g.lineTo(L, T + ph); g.lineTo(L + pw, T + ph); g.stroke();
    axisTitle(xLabel);
  };
  const bar = (x, w, v, sc, color, label) => {
    const h = (v - Math.max(sc.lo, 0)) / (sc.hi - sc.lo) * ph, y0 = Y(Math.max(sc.lo, 0), sc.lo, sc.hi);
    g.fillStyle = color; g.fillRect(x, y0 - h, w, h);
    if (label !== '' && label != null) put(label, x + w / 2, y0 - h - 4);
  };
  const xAt = (i, n) => L + (n === 1 ? 0.5 : i / (n - 1)) * pw;
  const xTicks = n => { const k = Math.min(n, 6, Math.max(2, Math.floor(pw / 64))); for (let t = 0; t < k; t++) { const i = Math.round(t * (n - 1) / Math.max(1, k - 1)); tick(i + 1, xAt(i, n), T + ph + 16); } };
  // a polyline through [index, value] points; dots when there are few matches
  const path = (vals, sc, n, offset, color, width) => {
    const p = gPoints(vals, Math.floor(pw));
    g.strokeStyle = color; g.lineWidth = width || 2; g.beginPath();
    p.forEach(([i, v], k) => { const x = xAt(i + offset, n), y = Y(v, sc.lo, sc.hi); k ? g.lineTo(x, y) : g.moveTo(x, y); });
    g.stroke(); g.lineWidth = 1;
    if (vals.length <= 80) { g.fillStyle = color; p.forEach(([i, v]) => { g.beginPath(); g.arc(xAt(i + offset, n), Y(v, sc.lo, sc.hi), vals.length === 1 ? 4 : 2.5, 0, 7); g.fill(); }); }
  };
  const label = s => { note.textContent = s; cv.setAttribute('aria-label', s); };
  const pctOf = (a, b) => (b ? (a / b * 100).toFixed(1) + '%' : '—');

  if (spec.kind === 'result') {
    const w = graphMatches.filter(m => m.result === 'Victory').length, l = n0 - w;
    if (type === 'pie') {
      const legendH = narrow ? 46 : 0, free = H - T - 12 - legendH, r = Math.max(30, Math.min(free / 2, narrow ? W / 2 - 24 : W * 0.22)), cx = narrow ? W / 2 : W * 0.34, cy = T + free / 2;
      let a0 = -Math.PI / 2;
      [[w, win], [l, loss]].forEach(([v, color]) => {
        if (!v) return;
        const a1 = a0 + v / n0 * Math.PI * 2;
        g.fillStyle = color; g.beginPath(); g.moveTo(cx, cy); g.arc(cx, cy, r, a0, a1); g.closePath(); g.fill(); g.strokeStyle = css('--bg'); g.stroke();
        if (v / n0 >= 0.06) { const am = (a0 + a1) / 2; put(pctOf(v, n0), cx + Math.cos(am) * r * 0.62, cy + Math.sin(am) * r * 0.62 + 4, 'center', css('--bg')); }
        a0 = a1;
      });
      [[win, 'Victory', w], [loss, 'Defeat', l]].forEach(([color, name, v], i) => {
        const lx = narrow ? W / 2 - 80 : cx + r + 40, ly = narrow ? cy + r + 22 + i * 18 : cy - 12 + i * 26;
        g.fillStyle = color; g.fillRect(lx, ly - 10, 12, 12); put(`${name} ${v.toLocaleString()} (${pctOf(v, n0)})`, lx + 20, ly, 'left');
      });
    } else {
      const sc = gNice(0, Math.max(w, l, 1));
      frameY(sc, 'Result (number of matches)');
      bar(L + pw * 0.15, pw * 0.3, w, sc, win, w); bar(L + pw * 0.55, pw * 0.3, l, sc, loss, l);
      put('Victory', L + pw * 0.3, T + ph + 18); put('Defeat', L + pw * 0.7, T + ph + 18);
    }
    label(`n = ${n0.toLocaleString()} matches · victories ${w.toLocaleString()} (${pctOf(w, n0)}) · defeats ${l.toLocaleString()}`); return;
  }
  if (spec.kind === 'winrate') {
    const won = graphMatches.map(m => (m.result === 'Victory' ? 100 : 0)), all = won.reduce((a, v) => a + v, 0) / n0, since = type === 'since', w = since ? 0 : Math.min(GRAPH_WIN_ROLL, n0), sc = { lo: 0, hi: 100, step: 25 };
    let r; if (since) { r = []; let s = 0; won.forEach((v, i) => { s += v; r.push(s / (i + 1)); }); } else r = gRoll(won, w);
    frameY(sc, since ? 'Match number (win rate from the first match up to it)' : `Match number (win rate of the last ${w} matches up to it)`, v => v + '%');
    g.strokeStyle = dim; g.setLineDash([5, 4]); g.beginPath(); g.moveTo(L, Y(all, 0, 100)); g.lineTo(L + pw, Y(all, 0, 100)); g.stroke(); g.setLineDash([]);
    path(r, sc, n0, since ? 0 : w - 1, accent); xTicks(n0);
    if (since) { label(`n = ${n0.toLocaleString()} matches · win rate since the first match ends at ${r[r.length - 1].toFixed(1)}% (dashed line: overall) · it swings widely over the first matches`); return; }
    const st = gStats(r);
    label(`n = ${n0.toLocaleString()} matches · overall ${all.toFixed(1)}% (dashed line) · rolling window ${w} · lowest ${st.mn.toFixed(0)}% · highest ${st.mx.toFixed(0)}%` + (n0 < GRAPH_WIN_ROLL ? ' · fewer matches than the window' : '')); return;
  }
  if (spec.kind === 'running') {
    let w = 0, l = 0; const wv = [], lv = [];
    graphMatches.forEach(m => { if (m.result === 'Victory') w++; else l++; wv.push(w); lv.push(l); });
    const sign = v => (v >= 0 ? '+' : '') + v;
    if (type === 'lead') {
      const lead = wv.map((v, i) => v - lv[i]); let lo = 0, hi = 0, atHi = 0, atLo = 0;
      lead.forEach((v, i) => { if (v > hi) { hi = v; atHi = i; } if (v < lo) { lo = v; atLo = i; } });
      const sc = gNice(lo, hi);
      frameY(sc, 'Match number (victories minus defeats so far)'); path(lead, sc, n0, 0, accent); xTicks(n0);
      label(`n = ${n0.toLocaleString()} matches · final lead ${sign(w - l)} · biggest lead ${hi > 0 ? '+' + hi + ' at match ' + (atHi + 1) : 'none'} · biggest deficit ${lo < 0 ? lo + ' at match ' + (atLo + 1) : 'none'}`); return;
    }
    const sc = gNice(0, Math.max(w, l, 1));
    frameY(sc, 'Match number (order in the log)');
    path(lv, sc, n0, 0, loss); path(wv, sc, n0, 0, win); xTicks(n0);
    put('Victories ' + w.toLocaleString(), L + 8, T + 12, 'left', win); put('Defeats ' + l.toLocaleString(), L + 8, T + 28, 'left', loss);
    label(`n = ${n0.toLocaleString()} matches · victories ${w.toLocaleString()} · defeats ${l.toLocaleString()} · lead ${sign(w - l)}`); return;
  }
  if (spec.kind === 'group') {
    const all = graphGroups(graphMatches, spec.key), x0 = 10, shown = rows.reduce((a, r) => a + r.n, 0);
    const head = `${rows.length} of ${all.length} ${spec.label.toLowerCase()}${all.length === 1 ? '' : 's'} shown (most played first) · ${shown.toLocaleString()} of ${n0.toLocaleString()} matches · `;
    const fit = (name, room) => { while (name.length > 3 && g.measureText(name).width > room) name = name.slice(0, -2) + '…'; return name; };
    if (type === 'rate') {
      const overall = graphMatches.filter(m => m.result === 'Victory').length / n0 * 100, bw = W - x0 - 130, bh = narrow ? 12 : 11, gx = pc => x0 + pc / 100 * bw, gy = T + rows.length * rowH;
      g.strokeStyle = line;
      [0, 25, 50, 75, 100].forEach(pc => { g.beginPath(); g.moveTo(gx(pc), T); g.lineTo(gx(pc), gy); g.stroke(); put(pc + '%', Math.min(Math.max(gx(pc), 14), W - 14), gy + 14, 'center', dim); });
      rows.forEach((r, i) => {
        const y = T + i * rowH, pc = r.w / r.n * 100;
        put(fit(r.name, W - x0 - 20), x0, y + 12, 'left');
        g.fillStyle = win; g.fillRect(x0, y + 18, Math.max(pc ? 2 : 0, pc / 100 * bw), bh);
        put(`${pc.toFixed(1)}% (${r.w} of ${r.n})`, x0 + pc / 100 * bw + 6, y + 18 + bh - 1, 'left');
      });
      g.strokeStyle = text; g.setLineDash([5, 4]); g.beginPath(); g.moveTo(gx(overall), T); g.lineTo(gx(overall), gy); g.stroke(); g.setLineDash([]);
      put(`overall ${overall.toFixed(1)}% (dashed line)`, W / 2, gy + 32, 'center', dim);
      label(head + 'win rate per group, overall ' + overall.toFixed(1) + '% · ' + rows.map(r => `${r.name}: ${pctOf(r.w, r.n)} won (${r.w} of ${r.n})`).join('; ')); return;
    }
    const mx = Math.max(...rows.map(r => Math.max(r.w, r.l)), 1), bw = W - x0 - 56, bh = narrow ? 10 : 9;
    rows.forEach((r, i) => {
      const y = T + i * rowH;
      put(fit(r.name, W - x0 - 90), x0, y + 12, 'left'); put(pctOf(r.w, r.n) + ' won', W - 8, y + 12, 'right', dim);
      [[r.w, win], [r.l, loss]].forEach(([v, color], k) => {
        const yy = y + 18 + k * (bh + 3), w = Math.max(v ? 2 : 0, v / mx * bw);
        g.fillStyle = color; g.fillRect(x0, yy, w, bh); put(String(v), x0 + w + 5, yy + bh - 1, 'left');
      });
    });
    const ly = T + rows.length * rowH + 14;
    g.fillStyle = win; g.fillRect(x0, ly - 9, 12, 12); put('Victory', x0 + 18, ly + 1, 'left'); g.fillStyle = loss; g.fillRect(x0 + 90, ly - 9, 12, 12); put('Defeat', x0 + 108, ly + 1, 'left');
    label(head + rows.map(r => `${r.name}: ${r.w} won, ${r.l} lost`).join('; ')); return;
  }

  // numeric, one value per match
  const vals = []; graphMatches.forEach(m => { const v = spec.get(m); if (v !== null && isFinite(v)) vals.push(v); });
  if (!vals.length) { label('This log has no values for that choice.'); return; }
  const st = gStats(vals), n = vals.length;
  const head = `n = ${n.toLocaleString()}${n < n0 ? ' of ' + n0.toLocaleString() + ' matches (the rest have no value)' : ''} · min ${gFmt(st.mn)} · max ${gFmt(st.mx)} · mean ${gFmt(st.mean)} · median ${gFmt(st.med)} · std dev ${gFmt(st.sd)} ${spec.unit}`;
  const title = spec.label;
  if (type === 'hist') {
    const c = graphClasses(vals), sc = gNice(0, Math.max(...c.fi));
    frameY(sc, `${title}, in ${c.k} classes`);
    const bw = pw / c.k, every = Math.ceil(c.k / Math.max(2, Math.floor(pw / 70)));   // a class boundary label needs about 70 px
    c.fi.forEach((f, i) => {
      bar(L + i * bw + 1, bw - 2, f, sc, accent, f || '');
      if (i % every === 0) tick(gFmt(c.mn + i * c.c), L + i * bw, T + ph + 16);
    });
    if (c.k % every === 0) tick(gFmt(c.mx), L + pw, T + ph + 16);
    label(`${head} · ${c.k} classes of width ${gFmt(c.c)} (A ÷ k, not rounded)`);
  } else if (type === 'box') {
    // whiskers reach the furthest value within 1.5 × IQR of the box; anything beyond is an outlier dot
    const iqr = st.q3 - st.q1, fl = st.q1 - 1.5 * iqr, fh = st.q3 + 1.5 * iqr, sorted = st.sorted;
    const wl = sorted.find(v => v >= fl), wh = sorted.slice().reverse().find(v => v <= fh), outl = sorted.filter(v => v < fl || v > fh);
    const sc = gNice(st.mn, st.mx), X = v => L + (v - sc.lo) / (sc.hi - sc.lo) * pw, cy = T + ph / 2, bh = Math.min(70, ph * 0.5);
    L = Math.ceil(Math.max(g.measureText(gFmt(sc.lo)).width, g.measureText(gFmt(sc.hi)).width) / 2) + 8; pw = W - 2 * L;   // room for the end labels, which are centred on the axis ends
    g.strokeStyle = line;
    const ticks = []; for (let v = sc.lo; v <= sc.hi + sc.step * 1e-6; v += sc.step) ticks.push(v);
    const lw = Math.max(...ticks.map(v => g.measureText(gFmt(v)).width)) + 14, every = Math.ceil(ticks.length / Math.max(2, Math.floor(pw / lw)));   // label every 2nd, 3rd… tick when they would touch
    ticks.forEach((v, i) => { g.beginPath(); g.moveTo(X(v), T); g.lineTo(X(v), T + ph); g.stroke(); if (i % every === 0) put(gFmt(v), X(v), T + ph + 16); });
    g.strokeStyle = text; g.beginPath(); g.moveTo(L, T + ph); g.lineTo(L + pw, T + ph); g.stroke();
    g.fillStyle = accent; g.globalAlpha = 0.35; g.fillRect(X(st.q1), cy - bh / 2, X(st.q3) - X(st.q1), bh); g.globalAlpha = 1;
    g.strokeStyle = accent; g.lineWidth = 2; g.strokeRect(X(st.q1), cy - bh / 2, X(st.q3) - X(st.q1), bh);
    g.beginPath(); g.moveTo(X(st.med), cy - bh / 2); g.lineTo(X(st.med), cy + bh / 2); g.moveTo(X(wl), cy); g.lineTo(X(st.q1), cy); g.moveTo(X(st.q3), cy); g.lineTo(X(wh), cy);
    g.moveTo(X(wl), cy - bh / 4); g.lineTo(X(wl), cy + bh / 4); g.moveTo(X(wh), cy - bh / 4); g.lineTo(X(wh), cy + bh / 4); g.stroke(); g.lineWidth = 1;
    g.fillStyle = text; g.beginPath(); g.moveTo(X(st.mean), cy - 6); g.lineTo(X(st.mean) + 6, cy); g.lineTo(X(st.mean), cy + 6); g.lineTo(X(st.mean) - 6, cy); g.fill();
    g.strokeStyle = accent; outl.slice(0, 400).forEach(v => { g.beginPath(); g.arc(X(v), cy, 3, 0, 7); g.stroke(); });
    axisTitle(`${title}: box = Q1 to Q3, line = median, ◆ = mean`);
    label(`${head} · Q1 ${gFmt(st.q1)} · Q3 ${gFmt(st.q3)} · IQR ${gFmt(iqr)} · ${outl.length.toLocaleString()} outlier${outl.length === 1 ? '' : 's'} (beyond 1.5 × IQR)`);
  } else if (type === 'cum') {
    const run = []; let s = 0, lo = 0, hi = 0; vals.forEach(v => { s += v; run.push(s); if (s < lo) lo = s; if (s > hi) hi = s; });   // loops, not Math.min(...big array), which throws on very large logs
    const sc = gNice(lo, hi);
    frameY(sc, 'Match number (order in the log)'); path(run, sc, n, 0, accent); xTicks(n);
    label(`${head} · running total ${gFmt(s)} ${spec.unit} over ${n.toLocaleString()} matches`);
  } else if (type === 'avg') {
    const w = Math.min(GRAPH_ROLL, n), r = gRoll(vals, w), sc = gNice(Math.min(st.mn, 0), st.mx);
    frameY(sc, `Match number (average of the last ${w} matches up to it)`);
    g.globalAlpha = 0.3; path(vals, sc, n, 0, dim, 1); g.globalAlpha = 1;
    path(r, sc, n, w - 1, accent); xTicks(n);
    label(`${head} · moving average over ${w} matches, last value ${gFmt(r[r.length - 1])} ${spec.unit} (faint line: each match)`);
  } else {
    const sc = gNice(Math.min(0, st.mn), Math.max(0, st.mx));
    frameY(sc, 'Match number (order in the log)'); path(vals, sc, n, 0, accent); xTicks(n);
    label(head);
  }
  cv.setAttribute('aria-label', `${spec.label}, ${GT[type] || ''}. ${note.textContent}`);
}
function setGraphMatches(matches) { graphMatches = matches; drawGraph(); }
function clearGraph() { graphMatches = []; drawGraph(); }
(function () {
  const v = document.getElementById('graphVar'), t = document.getElementById('graphType'), out = document.querySelector('.graph-out');
  if (!v || !t || !out) return;
  v.addEventListener('change', drawGraph); t.addEventListener('change', drawGraph);
  // redraw when the width changes for ANY reason (rotating the phone, the colour panel opening, a text-size change) or the colours change
  let timer = null; const later = () => { clearTimeout(timer); timer = setTimeout(drawGraph, 80); };
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => { if (Math.round(document.getElementById('graphCanvas').clientWidth) !== graphDrawnW) later(); }).observe(out);
  else window.addEventListener('resize', later);
  new MutationObserver(later).observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'class', 'data-theme'] });
  if (typeof lastMatches !== 'undefined' && lastMatches && lastMatches.matches) graphMatches = lastMatches.matches;  // an analysis done before this bundle loaded
  drawGraph();
})();
