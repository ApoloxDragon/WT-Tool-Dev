/* Graph suite: the GRAPH section on the Basic page (javascript/charts.js, shipped as dist/graph.js).
 * Every expected figure is worked out here from the raw log by the independent oracle (fixtures.oracle) and by statistics
 * written again in this file — not by the code under test — and then compared with what the page shows. */
const fs = require('fs'), path = require('path');
const { newPage, ROOT } = require('../harness');
const { oracle, exampleLog, readEx, syntheticLog, hostileBlock } = require('../fixtures');

/* ---- statistics, written independently (sample standard deviation; quartiles by linear interpolation, Excel QUARTILE.INC) ---- */
const mean = v => v.reduce((a, x) => a + x, 0) / v.length;
const sd = v => { if (v.length < 2) return 0; const m = mean(v); return Math.sqrt(v.reduce((a, x) => a + (x - m) * (x - m), 0) / (v.length - 1)); };
const quant = (v, p) => { const s = v.slice().sort((a, b) => a - b), h = (s.length - 1) * p, i = Math.floor(h); return s[i] + (h - i) * ((s[i + 1] !== undefined ? s[i + 1] : s[i]) - s[i]); };
const close = (a, b) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
const category = m => (/Tank Assault/i.test(m.mode) ? 'Tank Assault' : 'Random Battles'); // the default rule of the tool

// what the page should graph for each per-match variable
const PER_MATCH = {
  totalRP: m => m.rp,
  netSL: m => m.sl,
  timeMin: m => (m.timeSec > 0 ? m.timeSec / 60 : null),
  slPerMin: m => (m.timeSec > 0 ? m.sl / (m.timeSec / 60) : null),
  rpPerMin: m => (m.timeSec > 0 ? m.rp / (m.timeSec / 60) : null)
};
const noCumulative = ['slPerMin', 'rpPerMin'];

async function load(page, text) {
  await page.evaluate(v => { const e = document.getElementById('input'); e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); }, text);
  await page.click('#analyzeBtn');
  await page.waitForFunction(() => document.getElementById('results').style.display === 'block' && typeof drawGraph === 'function' && !/^Loading/.test(document.getElementById('graphNote').textContent));   // the graph bundle is fetched on the first Analyze
}
const pick = async (page, v, type) => {
  await page.selectOption('#graphVar', v);
  if (type) await page.selectOption('#graphType', type);
  return page.evaluate(() => ({ note: document.getElementById('graphNote').textContent, aria: document.getElementById('graphCanvas').getAttribute('aria-label') }));
};
// pixels of one CSS colour on the canvas (the graph paints with the page's own theme colours)
const paintedWith = (page, cssVar) => page.evaluate(v => {
  const cv = document.getElementById('graphCanvas'), c = document.createElement('canvas'); c.width = c.height = 1;
  const x = c.getContext('2d'); x.fillStyle = getComputedStyle(document.documentElement).getPropertyValue(v).trim(); x.fillRect(0, 0, 1, 1);
  const [r, g, b] = x.getImageData(0, 0, 1, 1).data, d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
  let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200 && Math.abs(d[i] - r) < 6 && Math.abs(d[i + 1] - g) < 6 && Math.abs(d[i + 2] - b) < 6) n++;
  return n;
}, cssVar);
const inked = page => page.evaluate(() => { const cv = document.getElementById('graphCanvas'), d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n++; return n; });

exports.run = async ({ browser, base, t }) => {
  const large = oracle(readEx('matches-large.txt') || exampleLog());

  /* ---------- loading: the graph is not part of a first visit ---------- */
  t.scope('graph › loading');
  const pre = await newPage(browser), reqs = []; pre.on('request', r => reqs.push(r.url()));
  await pre.goto(base + 'wt-log-analyzer.html'); await pre.waitForFunction(() => window.__wtReady === true); await pre.waitForTimeout(700);
  t.check('a first visit does not fetch the graph bundle', !reqs.some(u => /graph\.js/.test(u)), reqs.filter(u => /graph\.js/.test(u)).join(', '));
  t.check('...the page only names it: a text/plain script tag (never fetched) that carries its hash', await pre.evaluate(() => { const e = document.getElementById('graphSrc'); return !!e && e.type === 'text/plain' && /^dist\/graph\.js\?v=[0-9a-f]{8}$/.test(e.getAttribute('src')); }));
  t.check('...the core bundle does not contain the graph', !fs.readFileSync(path.join(ROOT, 'dist/app-basic.js'), 'utf8').includes('function drawGraph'));
  t.check('...and the service worker caches it, so the graph works offline', /"dist\/graph\.js\?v=[0-9a-f]{8}"/.test(fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8')));
  t.check('before Analyze the GRAPH section is hidden (it sits inside the results)', !(await pre.isVisible('#graphSection')));
  t.check('the "what to graph" box offers 11 choices in three groups', (await pre.$$eval('#graphVar option', o => o.length)) === 11 && (await pre.$$eval('#graphVar optgroup', o => o.length)) === 3);
  t.check('the "graph type" box is not greyed out from the start', !(await pre.$eval('#graphType', e => e.disabled)));
  await load(pre, exampleLog());
  t.check('the first Analyze fetches the graph bundle (once)', reqs.filter(u => /dist\/graph\.js/.test(u)).length === 1, reqs.filter(u => /graph\.js/.test(u)).join(', '));
  t.check('...and draws the analysis straight away', (await pre.isVisible('#graphSection')) && (await inked(pre)) > 500);
  await load(pre, exampleLog());
  t.check('a second Analyze does not fetch it again', reqs.filter(u => /dist\/graph\.js/.test(u)).length === 1);
  t.check('no uncaught errors while it loads', pre.errs.length === 0, pre.errs.join(' | '));
  const fail = await newPage(browser); await fail.route(/dist\/graph\.js/, r => r.abort());
  await fail.goto(base + 'wt-log-analyzer.html'); await fail.waitForFunction(() => window.__wtReady === true);
  await fail.evaluate(v => { document.getElementById('input').value = v; }, exampleLog()); await fail.click('#analyzeBtn');
  await fail.waitForFunction(() => /could not be loaded/.test(document.getElementById('graphNote').textContent));
  t.check('if the graph bundle cannot be fetched, the page says so and the results still show', (await fail.isVisible('#overallStats')) && /Analyze again/.test(await fail.$eval('#graphNote', e => e.textContent)));
  await fail.unroute(/dist\/graph\.js/); await fail.click('#analyzeBtn');
  await fail.waitForFunction(() => typeof drawGraph === 'function' && !/^Loading|could not/.test(document.getElementById('graphNote').textContent));
  t.check('...and clicking Analyze again loads it', (await inked(fail)) > 500);

  /* ---------- the pure helpers ---------- */
  t.scope('graph › helpers');
  const page = await newPage(browser);
  await page.goto(base + 'wt-log-analyzer.html');
  await page.waitForFunction(() => window.__wtReady === true);
  await load(page, exampleLog());                  // fetches the graph bundle, which has the helpers
  const h = await page.evaluate(() => {
    const spike = new Array(100000).fill(5); spike[54321] = 999; spike[77777] = -400;
    const pts = gPoints(spike, 800);
    const sr = [];
    for (const [lo, hi] of [[-897, 88628], [0, 1], [3, 3], [-5, -1], [0, 1e9], [0.001, 0.009], [-20000, 100000], [12, 13]]) { const s = gNice(lo, hi); sr.push({ lo, hi, s, ticks: Math.round((s.hi - s.lo) / s.step) }); }
    return { st: gStats([1, 2, 3, 4]), sd: gStats([2, 4, 4, 4, 5, 5, 7, 9]).sd, one: gStats([7]), roll: gRoll([1, 2, 3, 4, 5], 3), pts: { n: pts.length, hasMax: pts.some(p => p[0] === 54321 && p[1] === 999), hasMin: pts.some(p => p[0] === 77777 && p[1] === -400) },
      small: gPoints([1, 2, 3], 800), nice: sr, groups: graphGroups([{ result: 'Victory', k: 'b' }, { result: 'Defeat', k: 'a' }, { result: 'Defeat', k: 'b' }, { result: 'Victory', k: 'a' }, { result: 'Victory', k: 'c' }], m => m.k), fmt: [gFmt(1234.5678), gFmt(12), gFmt(-897), gFmt(0.456)], fmtWant: [(1235).toLocaleString(), '12', (-897).toLocaleString(), '0.46'] };
  });
  t.check('gStats: quartiles use linear interpolation (1,2,3,4 → Q1 1.75, median 2.5, Q3 3.25)', close(h.st.q1, 1.75) && close(h.st.med, 2.5) && close(h.st.q3, 3.25), JSON.stringify(h.st));
  t.check('gStats: sample standard deviation (2,4,4,4,5,5,7,9 → 2.13809…)', Math.abs(h.sd - 2.138089935) < 1e-8, h.sd);
  t.check('gStats: one value has no spread and every quartile is that value', h.one.sd === 0 && h.one.q1 === 7 && h.one.med === 7 && h.one.q3 === 7);
  t.check('gRoll: mean of every window of w values', JSON.stringify(h.roll) === JSON.stringify([2, 3, 4]), JSON.stringify(h.roll));
  t.check('gPoints: a spike and a dip survive the thinning of a 100,000-match line', h.pts.hasMax && h.pts.hasMin, JSON.stringify(h.pts));
  t.check('gPoints: ...and the thinned line has about two points per pixel column, not 100,000', h.pts.n <= 2 * 800 + 2 && h.pts.n >= 800, h.pts.n);
  t.check('gPoints: a short series is drawn whole', h.small.length === 3);
  t.check('gNice: axis bounds are whole multiples of a round step, cover the data, and give at most 8 ticks', h.nice.every(x => x.s.lo <= x.lo + 1e-12 && x.s.hi >= x.hi - 1e-12 && Math.abs(x.s.lo / x.s.step - Math.round(x.s.lo / x.s.step)) < 1e-6 && Math.abs(x.s.hi / x.s.step - Math.round(x.s.hi / x.s.step)) < 1e-6 && x.ticks >= 1 && x.ticks <= 8), JSON.stringify(h.nice.filter(x => !(x.ticks >= 1 && x.ticks <= 8))));
  t.check('gNice: net SL from -897 to 88,628 reads -20,000 … 100,000 (not -897, 9,103…)', h.nice[0].s.lo === -20000 && h.nice[0].s.hi === 100000 && h.nice[0].s.step === 20000, JSON.stringify(h.nice[0].s));
  t.check('graphGroups: most played first, ties alphabetical, wins and defeats counted per group', JSON.stringify(h.groups.map(g => [g.name, g.w, g.l])) === JSON.stringify([['a', 1, 1], ['b', 1, 1], ['c', 1, 0]]), JSON.stringify(h.groups));
  t.check('gFmt: big values rounded to whole numbers with separators, small values to 2 decimals, minus sign kept', JSON.stringify(h.fmt) === JSON.stringify(h.fmtWant), JSON.stringify(h.fmt) + ' vs ' + JSON.stringify(h.fmtWant));

  /* ---------- one big log, every choice ---------- */
  t.scope('graph › figures match the log');
  await load(page, large.text);
  const uniq = large.unique, n = uniq.length;
  t.check('the GRAPH section shows after Analyze', await page.isVisible('#graphSection'));
  t.check('the canvas is drawn (not blank)', (await inked(page)) > 500);
  const wins = uniq.filter(m => m.result === 'Victory').length;
  let r = await pick(page, 'result');
  t.check('wins vs defeats: counts equal the log, repeats not counted', r.note.includes(`n = ${n.toLocaleString()} matches`) && r.note.includes(`victories ${wins.toLocaleString()} (${(wins / n * 100).toFixed(1)}%)`) && r.note.includes(`defeats ${(n - wins).toLocaleString()}`), r.note);
  t.check('the pasted log has repeats, and the graph does not count them', large.dupes > 0 ? n < large.all.length && !r.note.includes(`n = ${large.all.length.toLocaleString()}`) : true, `${large.all.length} pasted, ${n} unique`);
  t.check('wins vs defeats: two views (bars, pie) and the type box is enabled', JSON.stringify(await page.$$eval('#graphType option', o => o.map(x => x.value))) === JSON.stringify(['bars', 'pie']) && !(await page.$eval('#graphType', e => e.disabled)));
  for (const ty of ['bars', 'pie']) {
    r = await pick(page, 'result', ty);
    t.check(`wins vs defeats / ${ty}: same counts, drawn in the victory and defeat colours`, r.note.includes(`victories ${wins.toLocaleString()} (${(wins / n * 100).toFixed(1)}%)`) && (await paintedWith(page, '--win')) > 200 && (await paintedWith(page, '--loss')) > 200, r.note);
  }
  r = await pick(page, 'result', 'pie');
  const share = await page.evaluate(() => { const cv = document.getElementById('graphCanvas'), c = document.createElement('canvas'); c.width = c.height = 1; const x = c.getContext('2d'); const col = v => { x.fillStyle = getComputedStyle(document.documentElement).getPropertyValue(v).trim(); x.fillRect(0, 0, 1, 1); return [...x.getImageData(0, 0, 1, 1).data]; }; const W = col('--win'), L = col('--loss'), d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data; let a = 0, b = 0; for (let i = 0; i < d.length; i += 4) { if (d[i + 3] < 250) continue; if (Math.abs(d[i] - W[0]) < 6 && Math.abs(d[i + 1] - W[1]) < 6 && Math.abs(d[i + 2] - W[2]) < 6) a++; else if (Math.abs(d[i] - L[0]) < 6 && Math.abs(d[i + 1] - L[1]) < 6 && Math.abs(d[i + 2] - L[2]) < 6) b++; } return a / (a + b); });
  t.check('wins vs defeats / pie: the victory slice covers about the real share of the disc (the legend squares are a small extra)', Math.abs(share - wins / n) < 0.03, `${share.toFixed(3)} vs ${(wins / n).toFixed(3)}`);
  const wr = n >= 20 ? await pick(page, 'winrate', 'roll') : { note: '' };
  if (n >= 20) t.check('win rate over time: the overall rate is the log\'s own, and the window is 20', wr.note.includes(`overall ${(wins / n * 100).toFixed(1)}%`) && wr.note.includes('rolling window 20'), wr.note);
  if (n >= 20) {
    t.check('win rate over time: two views (last 20 matches, since the first match)', JSON.stringify(await page.$$eval('#graphType option', o => o.map(x => x.value))) === JSON.stringify(['roll', 'since']));
    r = await pick(page, 'winrate', 'since');
    t.check('win rate since the first match: ends at the log\'s overall win rate', r.note.includes(`ends at ${(wins / n * 100).toFixed(1)}%`) && r.note.includes('dashed line: overall') && (await inked(page)) > 500, r.note);
  }
  const seq = uniq.map(m => (m.result === 'Victory' ? 1 : -1)); let lead = 0, hi = 0, lo = 0, atHi = 0, atLo = 0;
  seq.forEach((v, i) => { lead += v; if (lead > hi) { hi = lead; atHi = i; } if (lead < lo) { lo = lead; atLo = i; } });
  r = await pick(page, 'running', 'two');
  t.check('running wins and defeats: two views (two lines, the lead)', JSON.stringify(await page.$$eval('#graphType option', o => o.map(x => x.value))) === JSON.stringify(['two', 'lead']));
  r = await pick(page, 'running', 'lead');
  t.check('running lead: the final lead, the biggest lead and the biggest deficit (and where) equal the log, worked out independently',
    r.note.includes(`final lead ${wins - (n - wins) >= 0 ? '+' : ''}${wins - (n - wins)}`) && r.note.includes(`biggest lead ${hi > 0 ? `+${hi} at match ${atHi + 1}` : 'none'}`) && r.note.includes(`biggest deficit ${lo < 0 ? `${lo} at match ${atLo + 1}` : 'none'}`), r.note);
  r = await pick(page, 'running', 'two');
  t.check('running wins and defeats: the final counts and the lead equal the log', r.note.includes(`victories ${wins.toLocaleString()}`) && r.note.includes(`defeats ${(n - wins).toLocaleString()}`) && r.note.includes(`lead ${wins - (n - wins) >= 0 ? '+' : ''}${wins - (n - wins)}`), r.note);

  for (const [key, fn] of Object.entries(PER_MATCH)) {
    const vals = uniq.map(fn).filter(v => v !== null && isFinite(v)), exp = { n: vals.length, mn: Math.min(...vals), mx: Math.max(...vals), mean: mean(vals), sd: sd(vals), q1: quant(vals, 0.25), med: quant(vals, 0.5), q3: quant(vals, 0.75) };
    const want = await page.evaluate(e => `n = ${e.n.toLocaleString()}` + (e.n < e.all ? ` of ${e.all.toLocaleString()} matches (the rest have no value)` : '') + ` · min ${gFmt(e.mn)} · max ${gFmt(e.mx)} · mean ${gFmt(e.mean)} · median ${gFmt(e.med)} · std dev ${gFmt(e.sd)}`, { ...exp, all: n });
    const types = await (async () => { await page.selectOption('#graphVar', key); return page.$$eval('#graphType option', o => o.map(x => x.value)); })();
    t.check(`${key}: five views (four for a per-minute rate, which has no running total)`, JSON.stringify(types) === JSON.stringify(noCumulative.includes(key) ? ['line', 'avg', 'hist', 'box'] : ['line', 'avg', 'cum', 'hist', 'box']), types.join(','));
    t.check(`${key}: the type box is enabled for a numeric choice`, !(await page.$eval('#graphType', e => e.disabled)));
    for (const type of types) {
      r = await pick(page, key, type);
      t.check(`${key} / ${type}: n, min, max, mean, median and std dev equal the independent figures`, r.note.startsWith(want), `got: ${r.note.slice(0, 200)}\nwant: ${want}`);
      t.check(`${key} / ${type}: something is drawn`, (await inked(page)) > 300);
    }
    r = await pick(page, key, 'box');
    t.check(`${key} / box: Q1, Q3 and the IQR equal the independent figures`, await page.evaluate(e => ` · Q1 ${gFmt(e.q1)} · Q3 ${gFmt(e.q3)} · IQR ${gFmt(e.q3 - e.q1)}`, exp).then(s => r.note.includes(s)), r.note);
    const iqr = exp.q3 - exp.q1, outliers = vals.filter(v => v < exp.q1 - 1.5 * iqr || v > exp.q3 + 1.5 * iqr).length;
    t.check(`${key} / box: the outlier count equals the 1.5 × IQR rule`, r.note.includes(`${outliers.toLocaleString()} outlier`), r.note.slice(-60));
    if (!noCumulative.includes(key)) {
      r = await pick(page, key, 'cum');
      const total = vals.reduce((a, x) => a + x, 0);
      t.check(`${key} / cum: the running total ends at the sum of the log`, await page.evaluate(s => ` · running total ${gFmt(s)} `, total).then(s => r.note.includes(s)), r.note.slice(-80));
    }
    r = await pick(page, key, 'hist');
    const k = Math.max(2, Math.ceil(1 + 3.322 * Math.log10(vals.length))), A = exp.mx - exp.mn;
    t.check(`${key} / hist: ${k} classes by Sturges, width A ÷ k`, A === 0 || (r.note.includes(`${k} classes of width ${await page.evaluate(w => gFmt(w), A / k)}`)), r.note.slice(-70));
  }

  t.scope('graph › histogram classes');
  const fi = await page.evaluate(vals => { const c = graphClasses(vals); return { fi: c.fi, k: c.k, c: c.c, mn: c.mn, mx: c.mx }; }, uniq.map(m => m.sl));
  const sl = uniq.map(m => m.sl), mn = Math.min(...sl), mx = Math.max(...sl), k = Math.max(2, Math.ceil(1 + 3.322 * Math.log10(sl.length))), c = (mx - mn) / k;
  const byHand = new Array(k).fill(0); sl.forEach(v => byHand[Math.min(k - 1, Math.floor((v - mn) / c))]++);
  t.check('class frequencies equal an independent count', JSON.stringify(fi.fi) === JSON.stringify(byHand), JSON.stringify(fi.fi) + ' vs ' + JSON.stringify(byHand));
  t.check('the frequencies add up to n (no value lost, none counted twice)', fi.fi.reduce((a, x) => a + x, 0) === sl.length);
  t.check('the largest value falls in the last class (the last class runs up to the maximum)', fi.fi[fi.k - 1] >= 1 && fi.mx === mx);
  t.check('a log where every value is equal gives one class holding them all', await page.evaluate(() => { const c = graphClasses([5, 5, 5]); return c.k === 1 && c.fi[0] === 3 && c.c === 0; }));

  t.scope('graph › groups');
  const groupOf = f => { const by = new Map(); uniq.forEach(m => { const key = f(m), g = by.get(key) || { name: key || '—', w: 0, l: 0, n: 0 }; if (m.result === 'Victory') g.w++; else g.l++; g.n++; by.set(key, g); }); return [...by.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)); };
  for (const [key, f, top] of [['byCategory', category, 10], ['byMode', m => m.mode, 10], ['byMap', m => m.mission, 10]]) {
    r = await pick(page, key, 'count');
    const all = groupOf(f), shown = all.slice(0, top);
    t.check(`${key}: one bar pair per group, ${top} at most, with the log's own wins and defeats`, shown.every(g => r.aria.includes(`${g.name}: ${g.w} won, ${g.l} lost`)), r.aria.slice(0, 160));
    t.check(`${key}: says how many groups exist and how many are shown`, r.note.startsWith(`${shown.length} of ${all.length} `), r.note.slice(0, 60));
    t.check(`${key}: drawn with the victory and defeat colours`, (await paintedWith(page, '--win')) > 50 && (await paintedWith(page, '--loss')) > 50);
    t.check(`${key}: two views (counts, win rate)`, JSON.stringify(await page.$$eval('#graphType option', o => o.map(x => x.value))) === JSON.stringify(['count', 'rate']));
    r = await pick(page, key, 'rate');
    const overall = (wins / n * 100).toFixed(1);
    t.check(`${key} / rate: each group's win rate and its wins of matches equal the log`, shown.every(g => r.aria.includes(`${g.name}: ${(g.w / g.n * 100).toFixed(1)}% won (${g.w} of ${g.n})`)) && r.note.includes(`win rate per group, overall ${overall}%`), r.aria.slice(0, 200));
    t.check(`${key} / rate: drawn (win-colour bars) and the dashed overall line is labelled`, (await paintedWith(page, '--win')) > 50 && (await inked(page)) > 500);
  }
  t.check('a group chart grows with the number of groups (the canvas height follows)', await (async () => { await pick(page, 'byMap', 'count'); const a = await page.$eval('#graphCanvas', e => e.clientHeight); await pick(page, 'byCategory', 'count'); const b = await page.$eval('#graphCanvas', e => e.clientHeight); return a > b; })());

  /* ---------- the type box follows the variable ---------- */
  t.scope('graph › controls');
  await pick(page, 'netSL', 'box');
  await page.selectOption('#graphVar', 'rpPerMin');
  t.check('switching to a variable that has the chosen view keeps it', (await page.$eval('#graphType', e => e.value)) === 'box');
  await pick(page, 'totalRP', 'cum');
  await page.selectOption('#graphVar', 'slPerMin');
  t.check('...and falls back to the line when the new variable does not have it (no running total for a rate)', (await page.$eval('#graphType', e => e.value)) === 'line');
  const never = [];
  for (const v of await page.$$eval('#graphVar option', o => o.map(x => x.value))) { await page.selectOption('#graphVar', v); const st = await page.$eval('#graphType', e => ({ d: e.disabled, n: e.options.length })); if (st.d || st.n < 2) never.push(v + ':' + JSON.stringify(st)); }
  t.check('every one of the choices has two or more views and the graph type box is never greyed out', never.length === 0, never.join(', '));
  await pick(page, 'netSL', 'line');
  t.check('the canvas has a text alternative that carries the numbers', /n = \d/.test(await page.$eval('#graphCanvas', e => e.getAttribute('aria-label'))) && (await page.$eval('#graphCanvas', e => e.getAttribute('role'))) === 'img');

  /* ---------- redraws ---------- */
  t.scope('graph › nothing is cut off');
  const edgeInk = () => page.evaluate(() => { const cv = document.getElementById('graphCanvas'), g = cv.getContext('2d'), w = cv.width, h = cv.height, l = g.getImageData(0, 0, 1, h).data, r = g.getImageData(w - 1, 0, 1, h).data; let n = 0; for (let i = 3; i < l.length; i += 4) { if (l[i]) n++; if (r[i]) n++; } return n; });
  const cut = [];
  for (const v of await page.$$eval('#graphVar option', o => o.map(x => x.value))) {
    await page.selectOption('#graphVar', v);
    for (const ty of await page.$$eval('#graphType option', o => o.map(x => x.value))) { await pick(page, v, ty); if ((await edgeInk()) > 0) cut.push(v + '/' + ty); }
  }
  t.check('at the normal width no label or bar touches the left or right edge of the canvas (nothing is cut off), for every choice and view', cut.length === 0, cut.join(', '));

  t.scope('graph › redraw');
  await pick(page, 'netSL', 'hist');
  const w1 = await page.$eval('#graphCanvas', e => e.clientWidth);
  await page.setViewportSize({ width: 600, height: 900 });
  await page.waitForFunction(w => document.getElementById('graphCanvas').clientWidth !== w, w1);
  await page.waitForTimeout(400);
  const sized = await page.$eval('#graphCanvas', e => ({ w: e.clientWidth, px: e.width, dpr: window.devicePixelRatio }));
  t.check('narrowing the window redraws the graph at the new width (no stretched, blurry bitmap)', Math.abs(sized.px - sized.w * sized.dpr) <= 1, JSON.stringify(sized));
  await page.setViewportSize({ width: 1200, height: 900 });
  await page.waitForTimeout(400);
  await page.evaluate(() => document.documentElement.style.setProperty('--accent', '#ff0000'));
  await page.waitForTimeout(400);
  t.check('changing the theme colours repaints the graph in them', (await paintedWith(page, '--accent')) > 100);
  await page.evaluate(() => document.documentElement.style.removeProperty('--accent'));

  /* ---------- awkward data ---------- */
  t.scope('graph › awkward data');
  const one = await newPage(browser); await one.goto(base + 'wt-log-analyzer.html'); await one.waitForFunction(() => window.__wtReady === true);
  await load(one, syntheticLog(1));
  r = await pick(one, 'netSL', 'line');
  t.check('one match: the line view shows n = 1 and draws a visible dot', r.note.startsWith('n = 1 ') && (await paintedWith(one, '--accent')) > 8, r.note.slice(0, 40));
  for (const type of ['avg', 'cum', 'hist', 'box']) { r = await pick(one, 'netSL', type); t.check(`one match: ${type} draws without error`, r.note.startsWith('n = 1 ') && (await inked(one)) > 100); }
  for (const [v, types] of Object.entries({ result: ['bars', 'pie'], winrate: ['roll', 'since'], running: ['two', 'lead'], byCategory: ['count', 'rate'], byMode: ['count', 'rate'], byMap: ['count', 'rate'] })) for (const ty of types) { r = await pick(one, v, ty); t.check(`one match: ${v} / ${ty} draws without error`, /1 match|n = 1|of 1 /.test(r.note) && (await inked(one)) > 100, r.note.slice(0, 60)); }
  t.check('one match: no uncaught errors', one.errs.length === 0, one.errs.join(' | '));
  // time missing on every match: the per-minute and time views say so instead of drawing nothing
  await one.evaluate(() => setGraphMatches([{ result: 'Victory', category: 'Random Battles', mode: 'Domination', mission: 'X', netSL: 100, totalRP: 50, timeSec: 0 }]));
  r = await pick(one, 'timeMin');
  t.check('no time recorded: the graph says there are no values rather than drawing an empty chart', /no values/.test(r.note), r.note);
  await one.evaluate(() => setGraphMatches([{ result: 'Victory', category: 'Random Battles', mode: 'Domination', mission: 'X', netSL: -500, totalRP: 50, timeSec: 600 }, { result: 'Defeat', category: 'Random Battles', mode: 'Domination', mission: 'Y', netSL: 3000, totalRP: 90, timeSec: 0 }]));
  r = await pick(one, 'timeMin', 'line');
  t.check('a match with no time is left out of the time views, and the note says so', r.note.startsWith('n = 1 of 2 matches (the rest have no value)'), r.note.slice(0, 70));
  await one.evaluate(() => clearGraph());
  t.check('clearing empties the graph and its note', (await inked(one)) === 0 && (await one.$eval('#graphNote', e => e.textContent)) === '');

  // very large logs: no stack overflow (Math.min(...array) would throw), and drawing stays quick
  const bigT = await one.evaluate(() => {
    const ms = [], out = {};
    for (let i = 0; i < 300000; i++) ms.push({ result: i % 3 ? 'Victory' : 'Defeat', category: i % 5 ? 'Random Battles' : 'Tank Assault', mode: 'Domination', mission: 'Map ' + (i % 40), netSL: (i * 7919) % 90000 - 500, totalRP: (i * 31) % 15000, timeSec: 120 + (i * 13) % 1500 });
    const sel = document.getElementById('graphVar'), typ = document.getElementById('graphType');
    try { setGraphMatches(ms); } catch (e) { out.setGraphMatches = 'ERR ' + e.message; }
    for (const v of ['result', 'winrate', 'running', 'byMap', 'netSL']) {
      sel.value = v; sel.dispatchEvent(new Event('change'));
      for (const ty of [...typ.options].map(o => o.value)) { typ.value = ty; const t0 = performance.now(); try { drawGraph(); out[v + '/' + ty] = Math.round(performance.now() - t0); } catch (e) { out[v + '/' + ty] = 'ERR ' + e.message; } }
    }
    return out;
  });
  for (const [k, v] of Object.entries(bigT)) { t.metric(`graph: draw 300,000 matches — ${k} (ms)`, typeof v === 'number' ? v : -1); t.check(`300,000 matches: ${k} draws without an error, in under 3 s`, typeof v === 'number' && v < 3000, String(v)); }

  /* ---------- hostile text ---------- */
  t.scope('graph › hostile text');
  const bad = await newPage(browser); await bad.goto(base + 'wt-log-analyzer.html'); await bad.waitForFunction(() => window.__wtReady === true);
  await load(bad, syntheticLog(4) + '\n' + hostileBlock({ mission: '<img src=x onerror="window.__pwn=1"> & "quoted"', mode: '<b>Domination</b>' }));
  for (const v of ['byMap', 'byMode', 'byCategory']) for (const ty of ['count', 'rate']) await pick(bad, v, ty);
  const safe = await bad.evaluate(() => ({ pwn: window.__pwn === undefined, imgs: document.querySelectorAll('#graphSection img, #graphSection b').length, kids: document.getElementById('graphNote').children.length }));
  t.check('log text never becomes markup in the graph section (names are drawn on the canvas and set with textContent)', safe.pwn && safe.imgs === 0 && safe.kids === 0, JSON.stringify(safe));
  t.check('hostile names raise no errors', bad.errs.length === 0, bad.errs.join(' | '));

  /* ---------- phone ---------- */
  t.scope('graph › phone');
  const ph = await newPage(browser, { viewport: { width: 390, height: 800 } }); await ph.goto(base + 'wt-log-analyzer.html'); await ph.waitForFunction(() => window.__wtReady === true);
  await load(ph, large.text);
  const vars = await ph.$$eval('#graphVar option', o => o.map(x => x.value)), over = [];
  for (const v of vars) {
    const types = await (async () => { await ph.selectOption('#graphVar', v); return ph.$$eval('#graphType option', o => o.map(x => x.value)); })();
    for (const ty of types) { await pick(ph, v, ty); const x = await ph.evaluate(() => ({ s: document.documentElement.scrollWidth - innerWidth, c: document.getElementById('graphCanvas').clientWidth, p: document.querySelector('.graph-out').clientWidth })); if (x.s > 0 || x.c > x.p) over.push(`${v}/${ty}`); }
  }
  t.check(`on a phone, no graph (${vars.length} choices, every view) makes the page wider than the screen`, over.length === 0, over.join(', '));
  t.check('on a phone the two boxes are stacked and the section fits', await ph.evaluate(() => { const a = document.getElementById('graphVar').getBoundingClientRect(), b = document.getElementById('graphType').getBoundingClientRect(); return b.top >= a.bottom - 1 && a.width > 200; }));
  const tooWide = await ph.evaluate(() => {
    const bad = [], sel = document.getElementById('graphVar'), typ = document.getElementById('graphType');
    const fits = (box, tag) => { const probe = document.createElement('span'), cs = getComputedStyle(box); probe.style.cssText = `position:absolute;visibility:hidden;white-space:nowrap;font:${cs.font}`; document.body.appendChild(probe); const room = box.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - 28; [...box.options].forEach(o => { probe.textContent = o.textContent; if (probe.offsetWidth > room) bad.push(`${tag}: ${o.textContent}`); }); probe.remove(); };
    fits(sel, 'what');
    [...sel.options].forEach(o => { sel.value = o.value; sel.dispatchEvent(new Event('change')); fits(typ, 'type/' + o.value); });
    return bad;
  });
  t.check('on a phone no option text is cut off in the two boxes (every label fits its box, for every choice)', tooWide.length === 0, tooWide.join(' | '));

  /* ---------- printing ---------- */
  t.scope('graph › print');
  await page.emulateMedia({ media: 'print' });
  t.check('when printing, the two selection boxes are hidden and the graph stays', !(await page.isVisible('.graph-controls')) && (await page.isVisible('#graphCanvas')));
  await page.emulateMedia({ media: 'screen' });

  for (const [name, p] of [['main page', page], ['phone page', ph]]) t.check(`${name}: no uncaught errors in the whole suite`, p.errs.length === 0, p.errs.join(' | '));
};
