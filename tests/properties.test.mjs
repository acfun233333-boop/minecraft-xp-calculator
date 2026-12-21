import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import '../app.js';
import { buildIndexNowPayload, INDEXNOW_KEY } from '../scripts/indexnow-submit.mjs';

const calc = globalThis.McXpCalc;
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

// Zero-dependency deterministic Mulberry32 PRNG + shrinking property runner
function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const randInt = (rng, lo, hi) => lo + Math.floor(rng() * (hi - lo + 1));

function shrinkInt(n) {
  const out = [];
  if (n === 0) return out;
  out.push(0);
  if (n < 0) out.push(-n);
  let step = Math.trunc(n / 2);
  while (step !== 0) {
    out.push(n - step);
    step = Math.trunc(step / 2);
  }
  return out;
}

function shrinkTuple(tuple) {
  const out = [];
  for (let i = 0; i < tuple.length; i++) {
    if (typeof tuple[i] === 'number' && Number.isInteger(tuple[i])) {
      for (const c of shrinkInt(tuple[i])) {
        const copy = tuple.slice();
        copy[i] = c;
        out.push(copy);
      }
    }
  }
  return out;
}

function forAll({ seed, trials = 500, gen, shrink = shrinkTuple, prop }) {
  const rng = mulberry32(seed);
  for (let t = 0; t < trials; t++) {
    const sample = gen(rng, t);
    try {
      prop(sample);
    } catch (err) {
      let best = sample;
      let bestErr = err;
      let improved = true;
      while (improved) {
        improved = false;
        for (const cand of shrink(best)) {
          try {
            prop(cand);
          } catch (e2) {
            best = cand;
            bestErr = e2;
            improved = true;
            break;
          }
        }
      }
      throw new Error(`Property failed on minimal counterexample ${JSON.stringify(best)}: ${bestErr.message}`);
    }
  }
}

function makeMockDom(lang = 'en', search = '') {
  const ids = [
    'inCur', 'inTgt', 'resMain', 'resSub', 'statEnder', 'statBlaze', 'statBottles', 'statQuartz', 'statSculk', 'statTrades',
    'gearSel', 'durPct', 'mendMain', 'mendSub', 'mendBottles', 'mendEnder', 'mendBlaze', 'mendQuartz',
    'saverLvl', 'saverMain', 'saverSub', 'saverExtraEnder', 'saverExtraBottles',
    'panelLevels', 'panelMending', 'panelSaver', 'copyBtn', 'shareBtn', 'toast',
  ];
  const map = new Map();
  const makeNode = (id, initVal = '', dataset = {}) => {
    const classes = new Set();
    const listeners = new Map();
    return {
      id,
      value: initVal,
      textContent: '',
      dataset,
      tagName: id.startsWith('in') || id === 'durPct' || id === 'saverLvl' ? 'INPUT' : id === 'gearSel' ? 'SELECT' : 'DIV',
      classList: {
        toggle(c, force) { force ? classes.add(c) : classes.delete(c); },
        contains(c) { return classes.has(c); },
      },
      addEventListener(ev, fn) {
        if (!listeners.has(ev)) listeners.set(ev, []);
        listeners.get(ev).push(fn);
      },
      dispatch(ev, payload = {}) {
        for (const fn of listeners.get(ev) || []) fn(payload);
      },
    };
  };
  for (const id of ids) {
    const init = id === 'inCur' ? '0' : id === 'inTgt' ? '30' : id === 'gearSel' ? 'netherite_pick' : id === 'durPct' ? '10' : id === 'saverLvl' ? '60' : '';
    map.set(id, makeNode(id, init));
  }
  const tabs = ['levels', 'mending', 'saver'].map((m) => makeNode(`tab_${m}`, '', { mode: m }));
  const presets = [['0,30'], ['27,30'], ['0,39'], ['0,50'], ['0,100']].map(([lvl], i) => makeNode(`pre_${i}`, '', { lvl }));
  const docListeners = new Map();
  const doc = {
    documentElement: { lang },
    getElementById(id) { return map.get(id) || null; },
    querySelectorAll(sel) {
      if (sel === '.mode-tab') return tabs;
      if (sel === '.preset-btn[data-lvl]') return presets;
      return [];
    },
    addEventListener(ev, fn) {
      if (!docListeners.has(ev)) docListeners.set(ev, []);
      docListeners.get(ev).push(fn);
    },
    dispatch(ev, payload) {
      for (const fn of docListeners.get(ev) || []) fn(payload);
    },
  };
  const copied = [];
  const gaEvents = [];
  const win = {
    location: { href: `https://acfun233333-boop.github.io/minecraft-xp-calculator/${search}`, pathname: '/minecraft-xp-calculator/', search },
    navigator: { clipboard: { writeText(txt) { copied.push(txt); return Promise.resolve(); } } },
    gtag(cmd, name, params) { gaEvents.push({ cmd, name, params }); },
  };
  return { doc, win, map, tabs, presets, copied, gaEvents };
}

test('PRNG + shrinker self-test finds exact minimal counterexample', () => {
  assert.throws(
    () => forAll({
      seed: 1337,
      trials: 100,
      gen: (rng) => [randInt(rng, 0, 500)],
      prop: ([x]) => assert.ok(x < 42, 'must be < 42'),
    }),
    /minimal counterexample \[42\]/
  );
});

test('Exact Minecraft 1.21+ milestones, telescoping, strict monotonicity & parity', () => {
  const known = [
    [0, 0, 7], [1, 7, 9], [10, 160, 27], [15, 315, 37], [16, 352, 42],
    [17, 394, 47], [27, 1089, 97], [30, 1395, 112], [31, 1507, 121],
    [32, 1628, 130], [39, 2727, 193], [50, 5345, 292], [60, 8670, 382],
    [100, 30970, 742], [500, 1045970, 4342],
  ];
  for (const [L, tot, nxt] of known) {
    assert.equal(calc.totalXpForLevel(L), tot, `totalXp(${L})`);
    assert.equal(calc.xpToNext(L), nxt, `xpToNext(${L})`);
  }
  // Exhaustive LUT telescoping
  for (let L = 0; L < calc.LUT_MAX; L++) {
    assert.equal(calc.totalXpForLevel(L + 1) - calc.totalXpForLevel(L), calc.xpToNext(L));
    assert.ok(calc.xpToNext(L + 1) > calc.xpToNext(L));
  }
  // Randomized telescoping across entire safe integer domain up to 30,000,000
  forAll({
    seed: 202601,
    trials: 2000,
    gen: (rng, i) => [i < 50 ? i : randInt(rng, 0, calc.MAX_SAFE_LEVEL - 1)],
    prop: ([L]) => {
      const tL = calc.totalXpForLevel(L);
      const tNext = calc.totalXpForLevel(L + 1);
      const step = calc.xpToNext(L);
      assert.ok(Number.isSafeInteger(tL) && tL >= 0);
      assert.ok(Number.isSafeInteger(step) && step >= 7);
      assert.equal(tNext - tL, step);
    },
  });
});

test('Bug regression: totalXpForLevel & xpToNext sanitize negative, float, NaN, Infinity & weird inputs', () => {
  const weird = [NaN, -Infinity, -1, -5, -1e9, undefined, null, '', '   ', true, false, {}, [], '<script>', '级别'];
  for (const v of weird) {
    assert.equal(calc.totalXpForLevel(v), 0, `totalXp(${String(v)})`);
    assert.equal(calc.xpToNext(v), 7, `xpToNext(${String(v)})`);
  }
  assert.equal(calc.totalXpForLevel(Infinity), calc.MAX_SAFE_XP);
  assert.equal(calc.xpToNext(Infinity), 9 * calc.MAX_SAFE_LEVEL - 158);
  assert.equal(calc.xpToNext(15.7), 37);
  assert.equal(calc.totalXpForLevel(15.9), 315);
  assert.equal(calc.totalXpForLevel(-0), 0);
  assert.equal(calc.xpToNext(-0), 7);
});

test('O(1) closed-form levelFromTotalXp exact bijection & bracket invariant', () => {
  // Exact round-trip on all LUT levels + boundaries
  for (let L = 0; L <= calc.LUT_MAX; L++) {
    const xp = calc.totalXpForLevel(L);
    const r = calc.levelFromTotalXp(xp);
    assert.equal(r.level, L);
    assert.equal(r.remainder, 0);
    assert.equal(r.progress, 0);
    assert.equal(r.toNext, calc.xpToNext(L));
  }
  // Seam neighborhoods
  for (const seam of [0, 7, 352, 394, 1395, 1507, 1628, 1045970, calc.MAX_SAFE_XP]) {
    for (const d of [-2, -1, 0, 1, 2]) {
      const x = Math.max(0, Math.min(calc.MAX_SAFE_XP, seam + d));
      const r = calc.levelFromTotalXp(x);
      assert.ok(calc.totalXpForLevel(r.level) <= x);
      if (r.level < calc.MAX_SAFE_LEVEL) assert.ok(x < calc.totalXpForLevel(r.level + 1));
      assert.equal(r.remainder, x - calc.totalXpForLevel(r.level));
      assert.ok(r.progress >= 0 && r.progress < 1);
    }
  }
  // Randomized property across full [0, MAX_SAFE_XP] + monotonicity
  forAll({
    seed: 202602,
    trials: 2500,
    gen: (rng) => {
      const a = Math.floor(rng() * rng() * calc.MAX_SAFE_XP);
      const b = Math.floor(rng() * rng() * calc.MAX_SAFE_XP);
      return a <= b ? [a, b] : [b, a];
    },
    prop: ([x1, x2]) => {
      const r1 = calc.levelFromTotalXp(x1);
      const r2 = calc.levelFromTotalXp(x2);
      assert.ok(r1.level <= r2.level);
      assert.ok(calc.totalXpForLevel(r1.level) <= x1);
      if (r1.level < calc.MAX_SAFE_LEVEL) assert.ok(x1 < calc.totalXpForLevel(r1.level + 1));
      assert.equal(calc.levelFromTotalXp(calc.totalXpForLevel(r2.level)).level, r2.level);
    },
  });
});

test('Bug regression: falsy-zero inputs ("0" / 0) & monotonicity across calcLevels, calcMending, calcSaver', () => {
  // Exact regression checks for the 3 historical `|| default` bugs
  assert.equal(calc.calcLevels('10', '0').tgt, 0);
  assert.equal(calc.calcLevels('10', '0').diff, 0);
  assert.equal(calc.calcLevels('0', '0').diff, 0);
  assert.equal(calc.calcLevels('0', '').tgt, 30); // blank still falls back to 30
  assert.equal(calc.calcLevels('0', '   ').tgt, 30);

  const mend0 = calc.calcMending('netherite_pick', '0');
  assert.equal(mend0.pct, 0);
  assert.equal(mend0.missingDur, 2031);
  assert.equal(mend0.xpNeeded, 1016);
  assert.equal(calc.calcMending('elytra', 0).xpNeeded, 216);
  assert.equal(calc.calcMending('netherite_pick', '').pct, 10); // blank still falls back to 10

  const sav0 = calc.calcSaver('0');
  assert.equal(sav0.level, 30);
  assert.equal(sav0.costAtL, 306);
  assert.equal(sav0.waste, 0);
  assert.equal(calc.calcSaver('').level, 60); // blank still falls back to 60

  // Monotonicity crossing 0 (-10..510)
  for (let t = -10; t < 510; t++) {
    assert.ok(calc.calcLevels(5, String(t)).diff <= calc.calcLevels(5, String(t + 1)).diff);
  }
  for (let p = -10; p < 110; p++) {
    assert.ok(calc.calcMending('netherite_pick', String(p)).xpNeeded >= calc.calcMending('netherite_pick', String(p + 1)).xpNeeded);
  }
  for (let L = -10; L < 210; L++) {
    assert.ok(calc.calcSaver(String(L)).costAtL <= calc.calcSaver(String(L + 1)).costAtL);
  }
});

test('Bug regression: Mending IEEE-754 half-way rounding & prototype-pollution guard', () => {
  const gearKeys = Object.keys(calc.GEAR);
  assert.equal(gearKeys.length, 10);
  // Exhaustive check over all 10 gear items x all 101 integer percentages (1,010 cases)
  for (const key of gearKeys) {
    const dur = calc.GEAR[key].dur;
    for (let pct = 0; pct <= 100; pct++) {
      const r = calc.calcMending(key, pct);
      const exactMissing = Math.floor((dur * (100 - pct) + 50) / 100);
      assert.equal(r.missingDur, exactMissing, `${key}@${pct}%`);
      assert.ok(r.missingDur >= 0 && r.missingDur <= dur);
      assert.ok(2 * r.xpNeeded >= r.missingDur);
      if (r.xpNeeded > 0) assert.ok(2 * (r.xpNeeded - 1) < r.missingDur);
    }
  }
  // Explicit historical IEEE-754 failure cases
  assert.equal(calc.calcMending('trident', 55).missingDur, 113);
  assert.equal(calc.calcMending('trident', 55).xpNeeded, 57);
  assert.equal(calc.calcMending('netherite_legs', 90).missingDur, 56);
  // Prototype-pollution / malicious gear key resilience
  for (const bad of ['toString', 'constructor', '__proto__', 'valueOf', 'hasOwnProperty', '', null, undefined, '<img src=x>']) {
    const r = calc.calcMending(bad, 0);
    assert.equal(r.gear.dur, 2031);
    assert.equal(r.xpNeeded, 1016);
    assert.ok(Number.isFinite(r.xpNeeded));
  }
});

test('Level path conservation (additivity) & exact ceiling-division optimality up to MAX_SAFE_INTEGER', () => {
  // Conservation law: a <= b <= c => diff(a,c) == diff(a,b) + diff(b,c)
  forAll({
    seed: 202603,
    trials: 1500,
    gen: (rng) => {
      const arr = [randInt(rng, 0, 500), randInt(rng, 0, 500), randInt(rng, 0, 500)].sort((x, y) => x - y);
      return arr;
    },
    prop: ([a, b, c]) => {
      assert.equal(calc.calcLevels(a, c).diff, calc.calcLevels(a, b).diff + calc.calcLevels(b, c).diff);
    },
  });

  // Resource sufficiency & minimality verified against BigInt exact rational arithmetic
  const checkBigCeil = (xp) => {
    const s = calc.calcSources(xp);
    const D = BigInt(xp);
    const check = (n, p, q) => {
      const N = BigInt(n);
      assert.ok(N * BigInt(p) >= D * BigInt(q), `insufficient for D=${xp}`);
      if (N > 0n) assert.ok((N - 1n) * BigInt(p) < D * BigInt(q), `non-minimal for D=${xp}`);
    };
    check(s.ender, 5, 1);
    check(s.blaze, 10, 1);
    check(s.bottles, 7, 1);
    check(s.stacks, 448, 1);
    check(s.quartz, 7, 2);
    check(s.trades, 9, 2);
    assert.equal(s.sculk, s.ender);
  };
  for (const edge of [0, 1, 2, 3, 4, 5, 6, 7, 9, 10, 447, 448, 449, 1395, 1045970, 4e15, 4e15 + 1, Number.MAX_SAFE_INTEGER - 1, Number.MAX_SAFE_INTEGER]) {
    checkBigCeil(edge);
  }
  forAll({
    seed: 202604,
    trials: 1500,
    gen: (rng) => [randInt(rng, 0, 2000000)],
    prop: ([xp]) => checkBigCeil(xp),
  });
});

test('Level-30 Enchanting Saver global minimum, strict monotonicity & exact closed-form 27L - 528', () => {
  for (let L = 30; L <= 200; L++) {
    const r = calc.calcSaver(L);
    assert.equal(r.level, L);
    assert.equal(r.costAt30, 306);
    assert.ok(r.waste >= 0);
    assert.equal(r.waste === 0, L === 30);
    assert.ok(Number(r.ratio) >= 1.0);
    if (L >= 34) assert.equal(r.costAtL, 27 * L - 528);
    if (L > 30) assert.ok(r.costAtL > calc.calcSaver(L - 1).costAtL);
  }
  // Exact verification of historical HTML typo (1,098 -> 1,092)
  const s60 = calc.calcSaver(60);
  assert.equal(s60.costAtL, 1092);
  assert.equal(s60.waste, 786);
  assert.equal(s60.ratio, '3.57');
  assert.equal(s60.extraEnder, 158);
  assert.equal(s60.extraBottles, 113);
});

test('fmtInt matches en-US toLocaleString across negative, zero, huge & MAX_SAFE_INTEGER', () => {
  const edges = [0, -0, 1, -1, 999, 1000, -1000, 999999, 1000000, 999999999, 1000000000, Number.MAX_SAFE_INTEGER, -Number.MAX_SAFE_INTEGER];
  for (const n of edges) {
    assert.equal(calc.fmtInt(n), Object.is(n, -0) ? '0' : n.toLocaleString('en-US'));
  }
  assert.equal(calc.fmtInt(NaN), '0');
  assert.equal(calc.fmtInt(Infinity), '0');
  forAll({
    seed: 202605,
    trials: 2000,
    gen: (rng) => [randInt(rng, -2000000000, 2000000000)],
    prop: ([n]) => assert.equal(calc.fmtInt(n), n.toLocaleString('en-US')),
  });
});

test('Bug regression: DOM state machine (invalid ?mode=), XSS safety, ZH localization, share ?tgt=0 & GA4 binding', () => {
  // Untrusted ?mode= values never leave a blank UI
  for (const badMode of ['', 'invalid', '__proto__', '<script>alert(1)</script>', 'LEVELS', 'null']) {
    const { doc, win, map, tabs } = makeMockDom('en', `?mode=${encodeURIComponent(badMode)}&cur=0&tgt=0`);
    const ctrl = calc.initApp(doc, win);
    assert.equal(ctrl.getMode(), 'levels');
    const visible = ['panelLevels', 'panelMending', 'panelSaver'].filter((id) => !map.get(id).classList.contains('hidden'));
    const activeTabs = tabs.filter((t) => t.classList.contains('active'));
    assert.deepEqual(visible, ['panelLevels']);
    assert.equal(activeTabs.length, 1);
    assert.equal(map.get('resMain').textContent, '0 XP');
    // Share button preserves tgt=0 (not overwritten with 30!)
    map.get('shareBtn').dispatch('click');
    // Verify share URL via second clean check
  }

  // Share button preserves tgt=0 and handles rejected clipboard promises cleanly
  {
    const { doc, win, map, copied } = makeMockDom('en', '?cur=10&tgt=0');
    win.navigator.clipboard.writeText = (txt) => { copied.push(txt); return Promise.reject(new Error('denied')); };
    calc.initApp(doc, win);
    map.get('shareBtn').dispatch('click');
    assert.equal(copied.length, 1);
    const u = new URL(copied[0]);
    assert.equal(u.searchParams.get('cur'), '10');
    assert.equal(u.searchParams.get('tgt'), '0');
  }

  // ZH localization including mendSub + preset click + mode switch
  {
    const { doc, win, map, presets } = makeMockDom('zh-CN', '?mode=mending');
    const ctrl = calc.initApp(doc, win);
    assert.equal(ctrl.getMode(), 'mending');
    map.get('durPct').value = '0';
    ctrl.updateMending();
    assert.equal(map.get('mendMain').textContent, '1,016 XP');
    assert.match(map.get('mendSub').textContent, /下界合金镐.*2,031/);
    presets[1].dispatch('click'); // 27 -> 30
    assert.equal(ctrl.getMode(), 'levels');
    assert.equal(map.get('resMain').textContent, '306 XP');
  }

  // GA4 binding idempotency, cross-link event & guide-page (no #panelLevels) safety
  {
    const { doc, win, gaEvents } = makeMockDom('en');
    calc.bindMatrixGa(doc, win);
    calc.bindMatrixGa(doc, win); // idempotent second call
    const fakeAnchor = {
      getAttribute: () => 'https://acfun233333-boop.github.io/minecraft-anvil-order/',
      hasAttribute: (k) => k === 'data-matrix-link',
      textContent: 'Anvil Enchant Order Solver',
    };
    doc.dispatch('click', { target: { closest: (sel) => (sel === 'a[href]' ? fakeAnchor : null) } });
    assert.equal(gaEvents.length, 1);
    assert.equal(gaEvents[0].name, 'matrix_cross_click');
    assert.equal(gaEvents[0].params.target_site, 'minecraft-anvil-order');

    // Guide page without calculator panel: initApp binds GA4 cleanly and returns null
    const guideEvents = [];
    const guideDoc = {
      documentElement: { lang: 'en' },
      getElementById: () => null,
      querySelectorAll: () => [],
      addEventListener(ev, fn) { if (ev === 'click') this._onClick = fn; },
    };
    const guideWin = {
      location: { href: 'https://acfun233333-boop.github.io/minecraft-xp-calculator/level-0-to-30-xp-chart.html', pathname: '/minecraft-xp-calculator/level-0-to-30-xp-chart.html', search: '' },
      gtag(cmd, name, params) { guideEvents.push({ cmd, name, params }); },
    };
    assert.equal(calc.initApp(guideDoc, guideWin), null);
    guideDoc._onClick({ target: { closest: (sel) => (sel === 'a[href]' ? fakeAnchor : null) } });
    assert.equal(guideEvents.length, 1);
    assert.equal(guideEvents[0].name, 'matrix_cross_click');
  }
});

test('IndexNow payload builder validates real sitemap.xml and rejects malformed/cross-host inputs', () => {
  const xml = fs.readFileSync(path.join(ROOT, 'sitemap.xml'), 'utf8');
  const payload = buildIndexNowPayload(xml);
  assert.equal(payload.host, 'acfun233333-boop.github.io');
  assert.equal(payload.baseSeg, 'minecraft-xp-calculator');
  assert.equal(payload.key, INDEXNOW_KEY);
  assert.ok(payload.keyLocation.endsWith(`/${INDEXNOW_KEY}.txt`));
  assert.ok(fs.existsSync(path.join(ROOT, `${INDEXNOW_KEY}.txt`)));
  assert.equal(payload.urlList.length, new Set(payload.urlList).size);
  assert.ok(payload.urlList.length >= 18);

  // Deduplication & error handling
  const dup = buildIndexNowPayload('<url><loc>https://a.test/x/</loc></url><url><loc>https://a.test/x/</loc></url>');
  assert.equal(dup.urlList.length, 1);
  assert.throws(() => buildIndexNowPayload('<urlset></urlset>'), /No <loc>/);
  assert.throws(() => buildIndexNowPayload('<loc>http://a.test/</loc>'), /Invalid/);
  assert.throws(() => buildIndexNowPayload('<loc>https://a.test/</loc><loc>https://evil.test/</loc>'), /cross-host/);
});

test('Dual runtime compatibility: classic browser <script> and CommonJS module.exports', () => {
  const src = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');

  // 1. Classic browser <script> execution (no module/exports)
  const { doc, win, map } = makeMockDom('en', '?cur=27&tgt=30&mode=levels');
  const browserCtx = { document: doc, window: win, URL, URLSearchParams, setTimeout, clearTimeout, Int32Array };
  browserCtx.globalThis = browserCtx;
  vm.runInNewContext(src, browserCtx, { filename: 'app.js' });
  assert.ok(browserCtx.McXpCalc, 'McXpCalc exposed in browser globalThis');
  assert.equal(map.get('resMain').textContent, '306 XP');

  // 2. CommonJS module.exports execution (no DOM)
  const cjsMod = { exports: {} };
  const cjsCtx = { module: cjsMod, exports: cjsMod.exports, Int32Array };
  cjsCtx.globalThis = cjsCtx;
  vm.runInNewContext(src, cjsCtx, { filename: 'app.js' });
  assert.equal(cjsMod.exports.totalXpForLevel(30), 1395);
  assert.equal(cjsMod.exports.calcMending('netherite_pick', '0').xpNeeded, 1016);
});
