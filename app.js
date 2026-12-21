(() => {
  'use strict';

  const LUT_MAX = 500;
  const MAX_LEVEL = 500;
  const MAX_SAFE_LEVEL = 30000000;
  const SAVER_MIN = 30;
  const SAVER_MAX = 200;
  const COST_AT_30 = 306;
  const VALID_MODES = Object.freeze(['levels', 'mending', 'saver']);

  // Official Minecraft Java & Bedrock 1.21+ XP lookup tables (exact integer prefix sum)
  const TOTAL_XP_LUT = new Int32Array(LUT_MAX + 1);
  const XP_TO_NEXT_LUT = new Int32Array(LUT_MAX + 1);
  for (let L = 0; L <= LUT_MAX; L++) {
    const step = L <= 15 ? 2 * L + 7 : L <= 30 ? 5 * L - 38 : 9 * L - 158;
    XP_TO_NEXT_LUT[L] = step;
    if (L < LUT_MAX) TOTAL_XP_LUT[L + 1] = TOTAL_XP_LUT[L] + step;
  }
  const MAX_SAFE_XP = (MAX_SAFE_LEVEL * (9 * MAX_SAFE_LEVEL - 325) + 4440) / 2;

  const PAD3 = Array.from({ length: 1000 }, (_, i) => (i < 10 ? '00' : i < 100 ? '0' : '') + i);
  function fmtInt(n) {
    if (!Number.isFinite(n)) return '0';
    const neg = n < 0;
    let x = Math.trunc(neg ? -n : n);
    let out;
    if (x < 1000) out = '' + x;
    else if (x < 1000000) out = ((x / 1000) | 0) + ',' + PAD3[x % 1000];
    else if (x < 1000000000) {
      const hi = (x / 1000000) | 0;
      const rem = x - hi * 1000000;
      out = hi + ',' + PAD3[(rem / 1000) | 0] + ',' + PAD3[rem % 1000];
    } else {
      out = '';
      while (x >= 1000) {
        out = ',' + PAD3[x % 1000] + out;
        x = Math.floor(x / 1000);
      }
      out = x + out;
    }
    return neg ? '-' + out : out;
  }
  const TOTAL_FMT_LUT = Array.from(TOTAL_XP_LUT, fmtInt);

  const GEAR = Object.freeze(Object.assign(Object.create(null), {
    netherite_pick: { name: 'Netherite Pickaxe / Sword / Axe', zh: '下界合金镐 / 剑 / 斧', dur: 2031 },
    diamond_pick: { name: 'Diamond Pickaxe / Sword / Axe', zh: '钻石镐 / 剑 / 斧', dur: 1561 },
    elytra: { name: 'Elytra', zh: '鞘翅 Elytra', dur: 432 },
    mace: { name: '1.21 Mace', zh: '1.21 重锤 Mace', dur: 500 },
    netherite_chest: { name: 'Netherite Chestplate', zh: '下界合金胸甲', dur: 592 },
    netherite_legs: { name: 'Netherite Leggings', zh: '下界合金护腿', dur: 555 },
    netherite_boots: { name: 'Netherite Boots', zh: '下界合金靴子', dur: 481 },
    netherite_helm: { name: 'Netherite Helmet', zh: '下界合金头盔', dur: 407 },
    trident: { name: 'Trident', zh: '三叉戟', dur: 250 },
    bow: { name: 'Bow / Fishing Rod', zh: '弓 / 钓鱼竿', dur: 384 },
  }));

  function parseNumber(raw) {
    if (typeof raw === 'number') return raw;
    if (typeof raw !== 'string' || raw === '') return NaN;
    if (raw.charCodeAt(0) <= 32 && raw.trim() === '') return NaN;
    return Number(raw);
  }
  function clampInt(raw, min, max, fallback) {
    const n = Math.floor(parseNumber(raw));
    return Number.isNaN(n) ? fallback : n < min ? min : n > max ? max : n;
  }
  function clampNum(raw, min, max, fallback) {
    const n = parseNumber(raw);
    return Number.isNaN(n) ? fallback : n < min ? min : n > max ? max : n;
  }
  function normalizeMode(m) {
    return m === 'mending' || m === 'saver' ? m : 'levels';
  }
  function ceilDiv(n, d) {
    return n <= 0 ? 0 : Math.floor((n - 1) / d) + 1;
  }
  function ceilDivHalf(n, p) {
    if (n <= 0) return 0;
    return n <= 4e15 ? Math.floor((n * 2 - 1) / p) + 1 : Math.floor(n / p) * 2 + ceilDiv((n % p) * 2, p);
  }

  function totalXpForLevel(L) {
    if ((L | 0) === L && (L >>> 0) <= LUT_MAX) return TOTAL_XP_LUT[L];
    const n = clampInt(L, 0, MAX_SAFE_LEVEL, 0);
    return n <= LUT_MAX ? TOTAL_XP_LUT[n] : (n * (9 * n - 325) + 4440) / 2;
  }
  function xpToNext(L) {
    if ((L | 0) === L && (L >>> 0) <= LUT_MAX) return XP_TO_NEXT_LUT[L];
    const n = clampInt(L, 0, MAX_SAFE_LEVEL, 0);
    return n <= LUT_MAX ? XP_TO_NEXT_LUT[n] : 9 * n - 158;
  }
  function levelFromTotalXp(xp) {
    const x = clampInt(xp, 0, MAX_SAFE_XP, 0);
    let L = x < 352
      ? Math.floor(Math.sqrt(x + 9) - 3)
      : x < 1507
        ? Math.floor((81 + Math.sqrt(40 * x - 7839)) / 10)
        : Math.floor((325 + Math.sqrt(72 * x - 54215)) / 18);
    if (L < 0) L = 0;
    else if (L > MAX_SAFE_LEVEL) L = MAX_SAFE_LEVEL;
    while (L < MAX_SAFE_LEVEL && totalXpForLevel(L + 1) <= x) L++;
    while (L > 0 && totalXpForLevel(L) > x) L--;
    const remainder = x - totalXpForLevel(L);
    const toNext = xpToNext(L);
    return { level: L, remainder, toNext, progress: remainder / toNext };
  }

  function calcSources(xp) {
    const d = Number.isFinite(xp) && xp > 0 ? Math.min(Number.MAX_SAFE_INTEGER, Math.floor(xp)) : 0;
    const ender = ceilDiv(d, 5);
    const bottles = ceilDiv(d, 7);
    return {
      ender,
      blaze: ceilDiv(d, 10),
      bottles,
      stacks: ceilDiv(bottles, 64),
      quartz: ceilDivHalf(d, 7),
      sculk: ender,
      trades: ceilDivHalf(d, 9),
    };
  }
  function calcLevels(rawCur, rawTgt) {
    const cur = clampInt(rawCur, 0, MAX_LEVEL, 0);
    const tgt = clampInt(rawTgt, 0, MAX_LEVEL, 30);
    const curXp = TOTAL_XP_LUT[cur];
    const tgtXp = TOTAL_XP_LUT[tgt];
    const diff = tgtXp > curXp ? tgtXp - curXp : 0;
    return { cur, tgt, curXp, tgtXp, diff, nextCost: XP_TO_NEXT_LUT[cur], ...calcSources(diff) };
  }
  function calcMending(gearKey, rawPct) {
    const gear = (typeof gearKey === 'string' && GEAR[gearKey]) || GEAR.netherite_pick;
    const pct = clampNum(rawPct, 0, 100, 10);
    const missingDur = Math.round((gear.dur * (100 - pct)) / 100);
    const xpNeeded = (missingDur + 1) >> 1;
    return { gear, pct, missingDur, xpNeeded, ...calcSources(xpNeeded) };
  }
  function calcSaver(rawLevel) {
    const level = clampInt(rawLevel, SAVER_MIN, SAVER_MAX, 60);
    const costAtL = TOTAL_XP_LUT[level] - TOTAL_XP_LUT[level - 3];
    const waste = costAtL - COST_AT_30;
    return {
      level,
      costAtL,
      costAt30: COST_AT_30,
      waste,
      ratio: (costAtL / COST_AT_30).toFixed(2),
      extraEnder: ceilDiv(waste, 5),
      extraBottles: ceilDiv(waste, 7),
    };
  }

  function bindMatrixGa(doc, win) {
    if (!doc || !win || win.__matrixGaBound) return;
    win.__matrixGaBound = true;
    const siteSlug = ((win.location && win.location.pathname) || '').split('/').filter(Boolean)[0] || 'root';
    let lastToolTs = 0;
    const send = (name, params) => {
      try { if (typeof win.gtag === 'function') win.gtag('event', name, Object.assign({ site_slug: siteSlug }, params)); } catch {}
    };
    const sendTool = (label) => {
      const now = Date.now();
      if (now - lastToolTs > 4000) { lastToolTs = now; send('tool_use', { action_label: label.slice(0, 60) }); }
    };
    doc.addEventListener('click', (e) => {
      const a = e.target?.closest?.('a[href]');
      if (a) {
        const href = a.getAttribute('href') || '';
        if (a.hasAttribute('data-matrix-link') || (href.includes('acfun233333-boop.github.io/') && !href.includes('/' + siteSlug + '/'))) {
          const m = href.match(/github\.io\/([^/?#]+)/);
          send('matrix_cross_click', { target_site: m ? m[1] : href, link_text: (a.textContent || '').trim().slice(0, 60) });
        }
        return;
      }
      const btn = e.target?.closest?.('button, [role="button"]');
      if (!btn) return;
      const raw = (btn.id || btn.textContent || '').trim();
      if (/download|share|copy|png|export|certificate|challenge|导出|下载|分享|复制|证书/.test(((btn.id || '') + ' ' + (btn.textContent || '')).toLowerCase())) {
        send('share_or_download', { action_label: raw.slice(0, 60) });
      } else {
        sendTool(raw);
      }
    }, { passive: true });
    doc.addEventListener('change', (e) => {
      const el = e.target;
      if (el && /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName)) sendTool(el.id || el.name || el.tagName);
    }, { passive: true });
  }

  function initApp(doc, win) {
    bindMatrixGa(doc, win);
    if (!doc || !doc.getElementById('panelLevels')) return null;

    const isZh = /^zh/i.test(doc.documentElement?.lang || '');
    const ids = [
      'inCur', 'inTgt', 'resMain', 'resSub', 'statEnder', 'statBlaze', 'statBottles', 'statQuartz', 'statSculk', 'statTrades',
      'gearSel', 'durPct', 'mendMain', 'mendSub', 'mendBottles', 'mendEnder', 'mendBlaze', 'mendQuartz',
      'saverLvl', 'saverMain', 'saverSub', 'saverExtraEnder', 'saverExtraBottles',
      'panelLevels', 'panelMending', 'panelSaver', 'copyBtn', 'shareBtn', 'toast',
    ];
    const el = Object.create(null);
    for (let i = 0; i < ids.length; i++) el[ids[i]] = doc.getElementById(ids[i]);
    const setTxt = (node, txt) => { if (node) node.textContent = txt; };
    const tabs = [...doc.querySelectorAll('.mode-tab')];
    const panels = { levels: el.panelLevels, mending: el.panelMending, saver: el.panelSaver };

    let mode = 'levels';
    let lastLvlKey = -1;
    let lastMendKey = '';
    let lastSaverKey = -1;

    function updateLevels() {
      const cur = clampInt(el.inCur?.value, 0, MAX_LEVEL, 0);
      const tgt = clampInt(el.inTgt?.value, 0, MAX_LEVEL, 30);
      const key = (cur << 10) | tgt;
      if (key === lastLvlKey) return;
      lastLvlKey = key;
      const curXp = TOTAL_XP_LUT[cur], tgtXp = TOTAL_XP_LUT[tgt];
      const diff = tgtXp > curXp ? tgtXp - curXp : 0;
      const ender = ((diff + 4) / 5) | 0, blaze = ((diff + 9) / 10) | 0, bottles = ((diff + 6) / 7) | 0;
      const stacks = (bottles + 63) >> 6, quartz = ((diff * 2 + 6) / 7) | 0, trades = ((diff * 2 + 8) / 9) | 0;
      const fEnder = fmtInt(ender);
      setTxt(el.resMain, fmtInt(diff) + ' XP');
      setTxt(el.resSub, isZh
        ? `${cur} 级 (${TOTAL_FMT_LUT[cur]} XP) → ${tgt} 级 (${TOTAL_FMT_LUT[tgt]} XP) · 升下级需 ${XP_TO_NEXT_LUT[cur]} XP`
        : `Level ${cur} (${TOTAL_FMT_LUT[cur]} XP) → Level ${tgt} (${TOTAL_FMT_LUT[tgt]} XP) · Next lvl cost: ${XP_TO_NEXT_LUT[cur]} XP`);
      setTxt(el.statEnder, fEnder + (isZh ? ' 只' : ' kills'));
      setTxt(el.statBlaze, fmtInt(blaze) + (isZh ? ' 只' : ' kills'));
      setTxt(el.statBottles, fmtInt(bottles) + (isZh ? ` 瓶 (${stacks} 组)` : ` (${stacks} st)`));
      setTxt(el.statQuartz, fmtInt(quartz) + (isZh ? ' 矿' : ' ore'));
      setTxt(el.statSculk, fEnder + (isZh ? ' 块' : ' blocks'));
      setTxt(el.statTrades, fmtInt(trades) + (isZh ? ' 次' : ' trades'));
    }

    function updateMending() {
      const keyName = el.gearSel?.value;
      const pct = clampNum(el.durPct?.value, 0, 100, 10);
      const gKey = (typeof keyName === 'string' && GEAR[keyName]) ? keyName : 'netherite_pick';
      const stateKey = gKey + ':' + pct;
      if (stateKey === lastMendKey) return;
      lastMendKey = stateKey;
      const r = calcMending(gKey, pct);
      setTxt(el.mendMain, fmtInt(r.xpNeeded) + ' XP');
      setTxt(el.mendSub, isZh
        ? `${r.gear.zh}：需恢复 ${fmtInt(r.missingDur)} / ${fmtInt(r.gear.dur)} 耐久（1 XP = 2 耐久）`
        : `${r.gear.name}: ${fmtInt(r.missingDur)} / ${fmtInt(r.gear.dur)} durability to restore (2 dur per XP)`);
      setTxt(el.mendBottles, r.bottles + (isZh ? ' 瓶' : ' bottles'));
      setTxt(el.mendEnder, r.ender + (isZh ? ' 只末影人' : ' Endermen'));
      setTxt(el.mendBlaze, r.blaze + (isZh ? ' 只烈焰人' : ' Blazes'));
      setTxt(el.mendQuartz, r.quartz + (isZh ? ' 下界石英' : ' Quartz'));
    }

    function updateSaver() {
      const L = clampInt(el.saverLvl?.value, SAVER_MIN, SAVER_MAX, 60);
      if (L === lastSaverKey) return;
      lastSaverKey = L;
      const r = calcSaver(L);
      setTxt(el.saverMain, `${fmtInt(r.costAtL)} XP vs ${r.costAt30} XP`);
      setTxt(el.saverSub, isZh
        ? `在 ${r.level}→${r.level - 3} 级附魔比 30→27 级白白多浪费 +${fmtInt(r.waste)} XP（多刷 ${r.ratio} 倍怪！）`
        : `Enchanting 3 levels at Level ${r.level}→${r.level - 3} wastes +${fmtInt(r.waste)} XP (${r.ratio}× more grinding than Level 30→27!)`);
      setTxt(el.saverExtraEnder, isZh ? `多刷 +${r.extraEnder} 只末影人` : `+${r.extraEnder} extra Endermen`);
      setTxt(el.saverExtraBottles, isZh ? `多耗 +${r.extraBottles} 瓶经验瓶` : `+${r.extraBottles} extra Bottles`);
    }

    const updaters = { levels: updateLevels, mending: updateMending, saver: updateSaver };
    function setMode(m) {
      mode = normalizeMode(m);
      for (let i = 0; i < tabs.length; i++) tabs[i].classList.toggle('active', tabs[i].dataset.mode === mode);
      for (let i = 0; i < VALID_MODES.length; i++) {
        const k = VALID_MODES[i];
        panels[k]?.classList.toggle('hidden', k !== mode);
      }
      updaters[mode]();
    }

    tabs.forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));
    el.inCur?.addEventListener('input', updateLevels);
    el.inTgt?.addEventListener('input', updateLevels);
    el.gearSel?.addEventListener('input', updateMending);
    el.durPct?.addEventListener('input', updateMending);
    el.saverLvl?.addEventListener('input', updateSaver);

    doc.querySelectorAll('.preset-btn[data-lvl]').forEach((btn) => btn.addEventListener('click', () => {
      const [c, t] = btn.dataset.lvl.split(',');
      if (el.inCur) el.inCur.value = c;
      if (el.inTgt) el.inTgt.value = t;
      setMode('levels');
    }));

    let toastTimer = null;
    const toast = (msg) => {
      if (!el.toast) return;
      el.toast.textContent = msg;
      if (toastTimer) clearTimeout(toastTimer);
      toastTimer = setTimeout(() => { el.toast.textContent = ''; toastTimer = null; }, 3000);
      toastTimer?.unref?.();
    };
    const copyText = (text, msg) => {
      const p = win.navigator?.clipboard?.writeText?.(text);
      if (p && typeof p.catch === 'function') p.catch(() => {});
      toast(msg);
    };
    el.copyBtn?.addEventListener('click', () => {
      copyText(`${el.resMain?.textContent} (${el.resSub?.textContent})`, isZh ? '已复制精确经验值统计！' : 'Copied exact Minecraft XP breakdown!');
    });
    el.shareBtn?.addEventListener('click', () => {
      const u = new URL(win.location.href);
      u.searchParams.set('cur', String(clampInt(el.inCur?.value, 0, MAX_LEVEL, 0)));
      u.searchParams.set('tgt', String(clampInt(el.inTgt?.value, 0, MAX_LEVEL, 30)));
      copyText(u.toString(), isZh ? '已复制可分享的经验计算链接！' : 'Shareable XP calculator link copied!');
    });

    const qs = new URLSearchParams(win.location?.search || '');
    if (qs.has('cur') && el.inCur) el.inCur.value = qs.get('cur');
    if (qs.has('tgt') && el.inTgt) el.inTgt.value = qs.get('tgt');
    setMode(qs.get('mode'));
    return { setMode, updateLevels, updateMending, updateSaver, getMode: () => mode };
  }

  const api = {
    LUT_MAX, MAX_LEVEL, MAX_SAFE_LEVEL, MAX_SAFE_XP, SAVER_MIN, SAVER_MAX, COST_AT_30, VALID_MODES,
    TOTAL_XP_LUT, XP_TO_NEXT_LUT, GEAR,
    fmtInt, parseNumber, clampInt, clampNum, normalizeMode, ceilDiv,
    totalXpForLevel, xpToNext, levelFromTotalXp, calcSources, calcLevels, calcMending, calcSaver,
    bindMatrixGa, initApp,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof globalThis !== 'undefined') globalThis.McXpCalc = api;
  if (typeof document !== 'undefined' && typeof window !== 'undefined') initApp(document, window);
})();
