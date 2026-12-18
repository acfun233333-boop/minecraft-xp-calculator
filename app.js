(() => {
  const $ = (id) => document.getElementById(id);

  // Official Minecraft Java & Bedrock 1.21+ Total XP at Level L
  function totalXpForLevel(L) {
    L = Math.max(0, Math.floor(Number(L) || 0));
    if (L <= 16) return L * L + 6 * L;
    if (L <= 31) return Math.round(2.5 * L * L - 40.5 * L + 360);
    return Math.round(4.5 * L * L - 162.5 * L + 2220);
  }
  function xpToNext(L) {
    if (L <= 15) return 2 * L + 7;
    if (L <= 30) return 5 * L - 38;
    return 9 * L - 158;
  }

  const GEAR = {
    netherite_pick: { name: 'Netherite Pickaxe / Sword / Axe', dur: 2031 },
    diamond_pick: { name: 'Diamond Pickaxe / Sword / Axe', dur: 1561 },
    elytra: { name: 'Elytra', dur: 432 },
    mace: { name: '1.21 Mace', dur: 500 },
    netherite_chest: { name: 'Netherite Chestplate', dur: 592 },
    netherite_legs: { name: 'Netherite Leggings', dur: 555 },
    netherite_boots: { name: 'Netherite Boots', dur: 481 },
    netherite_helm: { name: 'Netherite Helmet', dur: 407 },
    trident: { name: 'Trident', dur: 250 },
    bow: { name: 'Bow / Fishing Rod', dur: 384 },
  };

  let mode = 'levels';

  function updateLevels() {
    const cur = Math.max(0, Math.min(500, Math.floor(Number($('inCur')?.value) || 0)));
    const tgt = Math.max(0, Math.min(500, Math.floor(Number($('inTgt')?.value) || 30)));
    const curXp = totalXpForLevel(cur);
    const tgtXp = totalXpForLevel(tgt);
    const diff = Math.max(0, tgtXp - curXp);

    if ($('resMain')) $('resMain').textContent = `${diff.toLocaleString()} XP`;
    if ($('resSub')) $('resSub').textContent = `Level ${cur} (${curXp.toLocaleString()} XP) → Level ${tgt} (${tgtXp.toLocaleString()} XP) · Next lvl cost: ${xpToNext(cur)} XP`;
    if ($('statEnder')) $('statEnder').textContent = `${Math.ceil(diff / 5).toLocaleString()} kills`;
    if ($('statBlaze')) $('statBlaze').textContent = `${Math.ceil(diff / 10).toLocaleString()} kills`;
    if ($('statBottles')) $('statBottles').textContent = `${Math.ceil(diff / 7).toLocaleString()} (${Math.ceil(diff / 7 / 64)} st)`;
    if ($('statQuartz')) $('statQuartz').textContent = `${Math.ceil(diff / 3.5).toLocaleString()} ore`;
    if ($('statSculk')) $('statSculk').textContent = `${Math.ceil(diff / 5).toLocaleString()} blocks`;
    if ($('statTrades')) $('statTrades').textContent = `${Math.ceil(diff / 4.5).toLocaleString()} trades`;
  }

  function updateMending() {
    const g = GEAR[$('gearSel')?.value] || GEAR.netherite_pick;
    const pct = Math.max(0, Math.min(100, Number($('durPct')?.value) || 10));
    const missingDur = Math.round(g.dur * (1 - pct / 100));
    const xpNeeded = Math.ceil(missingDur / 2); // 1 XP = 2 durability
    if ($('mendMain')) $('mendMain').textContent = `${xpNeeded.toLocaleString()} XP`;
    if ($('mendSub')) $('mendSub').textContent = `${g.name}: ${missingDur.toLocaleString()} / ${g.dur.toLocaleString()} durability to restore (2 dur per XP)`;
    if ($('mendBottles')) $('mendBottles').textContent = `${Math.ceil(xpNeeded / 7)} bottles`;
    if ($('mendEnder')) $('mendEnder').textContent = `${Math.ceil(xpNeeded / 5)} Endermen`;
    if ($('mendBlaze')) $('mendBlaze').textContent = `${Math.ceil(xpNeeded / 10)} Blazes`;
    if ($('mendQuartz')) $('mendQuartz').textContent = `${Math.ceil(xpNeeded / 3.5)} Quartz`;
  }

  function updateSaver() {
    const L = Math.max(30, Math.min(200, Math.floor(Number($('saverLvl')?.value) || 60)));
    const costAtL = totalXpForLevel(L) - totalXpForLevel(L - 3);
    const costAt30 = totalXpForLevel(30) - totalXpForLevel(27); // 306 XP
    const waste = costAtL - costAt30;
    const ratio = (costAtL / costAt30).toFixed(2);
    if ($('saverMain')) $('saverMain').textContent = `${costAtL.toLocaleString()} XP vs ${costAt30} XP`;
    if ($('saverSub')) $('saverSub').textContent = `Enchanting 3 levels at Level ${L}→${L-3} wastes +${waste.toLocaleString()} XP (${ratio}× more grinding than Level 30→27!)`;
    if ($('saverExtraEnder')) $('saverExtraEnder').textContent = `+${Math.ceil(waste / 5)} extra Endermen`;
    if ($('saverExtraBottles')) $('saverExtraBottles').textContent = `+${Math.ceil(waste / 7)} extra Bottles`;
  }

  function setMode(m) {
    mode = m;
    document.querySelectorAll('.mode-tab').forEach((b) => b.classList.toggle('active', b.dataset.mode === m));
    ['panelLevels', 'panelMending', 'panelSaver'].forEach((id) => {
      $(id)?.classList.toggle('hidden',
        (id === 'panelLevels' && m !== 'levels') ||
        (id === 'panelMending' && m !== 'mending') ||
        (id === 'panelSaver' && m !== 'saver')
      );
    });
    if (m === 'levels') updateLevels();
    if (m === 'mending') updateMending();
    if (m === 'saver') updateSaver();
  }

  document.querySelectorAll('.mode-tab').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));
  ['inCur', 'inTgt'].forEach((id) => $(id)?.addEventListener('input', updateLevels));
  ['gearSel', 'durPct'].forEach((id) => $(id)?.addEventListener('input', updateMending));
  $('saverLvl')?.addEventListener('input', updateSaver);

  document.querySelectorAll('.preset-btn[data-lvl]').forEach((btn) => btn.addEventListener('click', () => {
    const [c, t] = btn.dataset.lvl.split(',');
    if ($('inCur')) $('inCur').value = c;
    if ($('inTgt')) $('inTgt').value = t;
    setMode('levels');
  }));

  const toast = (msg) => { const t = $('toast'); if (!t) return; t.textContent = msg; setTimeout(() => { if (t.textContent === msg) t.textContent = ''; }, 3000); };
  $('copyBtn')?.addEventListener('click', () => {
    navigator.clipboard?.writeText(`${$('resMain')?.textContent} (${$('resSub')?.textContent})`);
    toast('Copied exact Minecraft XP breakdown!');
  });
  $('shareBtn')?.addEventListener('click', () => {
    const u = new URL(location.href);
    u.searchParams.set('cur', $('inCur')?.value || '0');
    u.searchParams.set('tgt', $('inTgt')?.value || '30');
    navigator.clipboard?.writeText(u.toString());
    toast('Shareable XP calculator link copied!');
  });

  const qs = new URLSearchParams(location.search);
  if (qs.has('cur') && $('inCur')) $('inCur').value = qs.get('cur');
  if (qs.has('tgt') && $('inTgt')) $('inTgt').value = qs.get('tgt');
  if (qs.get('mode')) mode = qs.get('mode');
  setMode(mode);
})();
