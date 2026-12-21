import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import '../app.js';

const calc = globalThis.McXpCalc;
assert.ok(calc, 'McXpCalc must be exported on globalThis');
const { fmtInt, levelFromTotalXp, TOTAL_XP_LUT, XP_TO_NEXT_LUT } = calc;

// Exact pre-upgrade baseline implementations from original app.js
function baselineTotalXp(L) {
  L = Math.max(0, Math.floor(Number(L) || 0));
  if (L <= 16) return L * L + 6 * L;
  if (L <= 31) return Math.round(2.5 * L * L - 40.5 * L + 360);
  return Math.round(4.5 * L * L - 162.5 * L + 2220);
}
function baselineXpToNext(L) {
  if (L <= 15) return 2 * L + 7;
  if (L <= 30) return 5 * L - 38;
  return 9 * L - 158;
}
function baselineLevelFromXp(xp) {
  xp = Math.max(0, Math.floor(Number(xp) || 0));
  let L = 0;
  while (baselineTotalXp(L + 1) <= xp) L++;
  return L;
}

function createMockEnv(lang = 'en') {
  const ids = [
    'inCur', 'inTgt', 'resMain', 'resSub', 'statEnder', 'statBlaze', 'statBottles', 'statQuartz', 'statSculk', 'statTrades',
    'gearSel', 'durPct', 'mendMain', 'mendSub', 'mendBottles', 'mendEnder', 'mendBlaze', 'mendQuartz',
    'saverLvl', 'saverMain', 'saverSub', 'saverExtraEnder', 'saverExtraBottles',
    'panelLevels', 'panelMending', 'panelSaver', 'copyBtn', 'shareBtn', 'toast',
  ];
  const map = new Map();
  for (const id of ids) {
    const classes = new Set();
    map.set(id, {
      id,
      value: id === 'inCur' ? '0' : id === 'inTgt' ? '30' : id === 'durPct' ? '10' : id === 'saverLvl' ? '60' : '',
      textContent: '',
      dataset: {},
      classList: {
        toggle(c, force) { force ? classes.add(c) : classes.delete(c); },
        contains(c) { return classes.has(c); },
      },
      addEventListener() {},
    });
  }
  const doc = {
    documentElement: { lang },
    getElementById(id) { return map.get(id) || null; },
    querySelectorAll() { return []; },
    addEventListener() {},
  };
  const win = { location: { href: 'https://example.com/minecraft-xp-calculator/', pathname: '/minecraft-xp-calculator/', search: '' } };
  return { doc, win, map };
}

function makeBaselineUpdateLevels(doc) {
  const $ = (id) => doc.getElementById(id);
  const IS_ZH = /^zh/i.test(doc.documentElement.lang || '');
  return function updateLevels() {
    const cur = Math.max(0, Math.min(500, Math.floor(Number($('inCur')?.value) || 0)));
    const tgt = Math.max(0, Math.min(500, Math.floor(Number($('inTgt')?.value) || 30)));
    const curXp = baselineTotalXp(cur);
    const tgtXp = baselineTotalXp(tgt);
    const diff = Math.max(0, tgtXp - curXp);
    if ($('resMain')) $('resMain').textContent = `${diff.toLocaleString('en-US')} XP`;
    if ($('resSub')) $('resSub').textContent = IS_ZH
      ? `${cur} 级 (${curXp.toLocaleString('en-US')} XP) → ${tgt} 级 (${tgtXp.toLocaleString('en-US')} XP) · 升下级需 ${baselineXpToNext(cur)} XP`
      : `Level ${cur} (${curXp.toLocaleString('en-US')} XP) → Level ${tgt} (${tgtXp.toLocaleString('en-US')} XP) · Next lvl cost: ${baselineXpToNext(cur)} XP`;
    if ($('statEnder')) $('statEnder').textContent = `${Math.ceil(diff / 5).toLocaleString('en-US')} kills`;
    if ($('statBlaze')) $('statBlaze').textContent = `${Math.ceil(diff / 10).toLocaleString('en-US')} kills`;
    if ($('statBottles')) $('statBottles').textContent = `${Math.ceil(diff / 7).toLocaleString('en-US')} (${Math.ceil(diff / 7 / 64)} st)`;
    if ($('statQuartz')) $('statQuartz').textContent = `${Math.ceil(diff / 3.5).toLocaleString('en-US')} ore`;
    if ($('statSculk')) $('statSculk').textContent = `${Math.ceil(diff / 5).toLocaleString('en-US')} blocks`;
    if ($('statTrades')) $('statTrades').textContent = `${Math.ceil(diff / 4.5).toLocaleString('en-US')} trades`;
  };
}

function bench(name, fnBase, fnOpt, verify) {
  fnBase(); fnOpt(); // JIT warmup
  const t0 = performance.now();
  const rBase = fnBase();
  const baseMs = performance.now() - t0;
  const t1 = performance.now();
  const rOpt = fnOpt();
  const optMs = performance.now() - t1;
  verify(rBase, rOpt);
  const ratio = baseMs / Math.max(optMs, 1e-6);
  console.log(`${name.padEnd(46)} | base=${baseMs.toFixed(2).padStart(7)} ms | opt=${optMs.toFixed(2).padStart(6)} ms | ${ratio.toFixed(1).padStart(6)}x`);
  return { name, baseMs, optMs, ratio };
}

console.log('Minecraft XP Calculator — Real Production Hot-Path Benchmarks');
console.log('='.repeat(88));

// 1. updateLevels unique varying inputs (0% dirty-flag hit)
const N1 = 50000;
const cur1 = Array.from({ length: N1 }, (_, i) => String(i % 450));
const tgt1 = Array.from({ length: N1 }, (_, i) => String(((i * 7 + 30) % 500) + 1));
const b1 = bench(
  '1. updateLevels DOM pipeline (50k unique)',
  () => {
    const { doc, map } = createMockEnv('en');
    const upd = makeBaselineUpdateLevels(doc);
    const inCur = map.get('inCur'), inTgt = map.get('inTgt');
    for (let i = 0; i < N1; i++) { inCur.value = cur1[i]; inTgt.value = tgt1[i]; upd(); }
    return [...map.values()].map((e) => e.textContent).join('|');
  },
  () => {
    const { doc, win, map } = createMockEnv('en');
    const ctrl = calc.initApp(doc, win);
    const inCur = map.get('inCur'), inTgt = map.get('inTgt');
    for (let i = 0; i < N1; i++) { inCur.value = cur1[i]; inTgt.value = tgt1[i]; ctrl.updateLevels(); }
    return [...map.values()].map((e) => e.textContent).join('|');
  },
  (a, b) => assert.equal(a, b, 'updateLevels DOM output mismatch')
);

// 2. updateLevels realistic clamped / repeated interactive stream (dirty-flag memoization)
const N2 = 50000;
const cur2 = Array.from({ length: N2 }, (_, i) => String((i >> 3) % 50));
const tgt2 = Array.from({ length: N2 }, (_, i) => i % 2 === 0 ? '500' : '999');
const b2 = bench(
  '2. updateLevels interactive stream (dirty-flag)',
  () => {
    const { doc, map } = createMockEnv('en');
    const upd = makeBaselineUpdateLevels(doc);
    const inCur = map.get('inCur'), inTgt = map.get('inTgt');
    for (let i = 0; i < N2; i++) { inCur.value = cur2[i]; inTgt.value = tgt2[i]; upd(); }
    return [...map.values()].map((e) => e.textContent).join('|');
  },
  () => {
    const { doc, win, map } = createMockEnv('en');
    const ctrl = calc.initApp(doc, win);
    const inCur = map.get('inCur'), inTgt = map.get('inTgt');
    for (let i = 0; i < N2; i++) { inCur.value = cur2[i]; inTgt.value = tgt2[i]; ctrl.updateLevels(); }
    return [...map.values()].map((e) => e.textContent).join('|');
  },
  (a, b) => assert.equal(a, b, 'dirty-flag DOM output mismatch')
);

// 3. Number formatting: fmtInt vs toLocaleString('en-US')
const N3 = 200000;
const nums = Array.from({ length: N3 }, (_, i) => (i * 53) % 1045971);
const b3 = bench(
  '3. fmtInt vs toLocaleString (200k ints)',
  () => { let acc = 0; for (let i = 0; i < N3; i++) acc += nums[i].toLocaleString('en-US').length; return acc; },
  () => { let acc = 0; for (let i = 0; i < N3; i++) acc += fmtInt(nums[i]).length; return acc; },
  (a, b) => assert.equal(a, b, 'fmtInt output length mismatch')
);

// 4. O(1) closed-form levelFromTotalXp vs naive O(L) linear accumulation (levels 0..5000)
const N4 = 10000;
const xps = Array.from({ length: N4 }, (_, i) => (i * 11173) % 111689720); // up to ~level 5000
const b4 = bench(
  '4. levelFromTotalXp O(1) vs O(L) scan (10k)',
  () => { let s = 0; for (let i = 0; i < N4; i++) s += baselineLevelFromXp(xps[i]); return s; },
  () => { let s = 0; for (let i = 0; i < N4; i++) s += levelFromTotalXp(xps[i]).level; return s; },
  (a, b) => assert.equal(a, b, 'levelFromTotalXp sum mismatch')
);

// 5. TypedArray LUT totalXp+xpToNext vs baseline Math.round (2M queries)
const N5 = 2000000;
const b5 = bench(
  '5. Int32Array LUT vs Math.round formula (2M)',
  () => { let s = 0; for (let i = 0; i < N5; i++) { const L = i % 501; s += baselineTotalXp(L) + baselineXpToNext(L); } return s; },
  () => { let s = 0; for (let i = 0; i < N5; i++) { const L = i % 501; s += TOTAL_XP_LUT[L] + XP_TO_NEXT_LUT[L]; } return s; },
  (a, b) => assert.equal(a, b, 'LUT sum mismatch')
);

console.log('='.repeat(88));
const results = [b1, b2, b3, b4, b5];
const geom = Math.exp(results.reduce((a, r) => a + Math.log(r.ratio), 0) / results.length);
console.log(`Geometric mean speedup across 5 hot paths: ${geom.toFixed(1)}x (max: ${Math.max(...results.map((r) => r.ratio)).toFixed(1)}x)`);
