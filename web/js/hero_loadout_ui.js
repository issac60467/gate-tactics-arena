/**
 * Gate Tactics Arena — Hero 5-Slot Equipment + Skillbook & 21 Core Keystones UI Module
 * Extracted from app.js (Batch D modularization).
 */
import { EQUIP_SLOTS, formatEquipSummary, getEquipReqNakedSum } from './forge_engine.js';
import {
  STAT_KEYS,
  buildDefaultGambits,
  formatSkillTooltip,
  getAvailableWeaponSkills,
  isSkillUsableWithWeapon,
  refreshHeroStats,
} from './formulas.js';
import {
  MILESTONE_THRESHOLDS,
  UNIVERSAL_422_MODULES,
  checkKeystoneRequirement,
  getAllSkillModules,
  getHeroNakedSum,
  getMaxSkillWeight,
  getSurfacedKeystones,
  getUnlockedKeystoneSlots,
} from './skills_talents.js';

export function scoreEquipForHero(eq, h, naked, nakedSum) {
  if (!eq) return -Infinity;
  if (getEquipReqNakedSum(eq) > nakedSum) return -Infinity;
  const curWpType = h.equipment?.weapon?.weaponType || h.appearance?.weaponType || null;
  if (eq.slot === 'weapon' && curWpType && eq.weaponType && eq.weaponType !== curWpType) {
    return -Infinity;
  }
  const ranked = STAT_KEYS.slice().sort((a, b) => (naked[b] || 0) - (naked[a] || 0));
  const top1 = ranked[0], top2 = ranked[1];
  const isMag = top1 === 'MAG' || top1 === 'CHA';
  const isTank = top1 === 'CON' || h.behaviorMode === 'hold_line';

  let sc = (eq.tier || 0) * 140;
  if (eq.quality === 'masterwork') sc += 26;
  else if (eq.quality === 'fine') sc += 12;

  const scoreBase = bs => {
    if (!bs || !bs.key) return 0;
    const v = bs.val || 0;
    if (bs.key === top1) return v * 3.0;
    if (bs.key === top2) return v * 2.0;
    return v * 0.8;
  };
  sc += scoreBase(eq.baseStat) + scoreBase(eq.secondaryBaseStat);

  if (eq.slot === 'armor' && eq.armorClass) {
    if (isTank && eq.armorClass === 'plate') sc += 28;
    else if (isMag && eq.armorClass === 'robe') sc += 28;
    else if (!isMag && !isTank && eq.armorClass === 'leather') sc += 24;
    else if (top1 === 'STR' && eq.armorClass === 'plate') sc += 14;
  }

  for (const ds of (eq.derivedStats || [])) {
    if (!ds || !ds.key) continue;
    const v = ds.val || 0;
    if (ds.key === 'mag_atk_pct' || ds.key === 'heal_shield_pct') sc += isMag ? v * 4.5 : v * 0.5;
    else if (ds.key === 'phys_atk_pct' || ds.key === 'crit_rate') sc += !isMag ? v * 4.0 : v * 0.5;
    else if (ds.key === 'phys_def_pct' || ds.key === 'block_rate') sc += isTank ? v * 4.5 : v * 1.5;
    else sc += v * 1.8;
  }

  if (eq.specialAffix) {
    const reqStat = eq.specialAffix.reqStat;
    const reqVal = eq.specialAffix.reqVal || 60;
    if (reqStat && (naked[reqStat] || 0) < reqVal) {
      return -Infinity;
    }
    sc += 22;
  }
  return sc;
}

export function initHeroLoadoutUI(deps) {
  const {
    getGuildRoster,
    getGuildVault,
    saveGameProgress,
    renderRosterModal,
    renderTown,
    bindSkillTooltips,
  } = deps;

  let equipModalHeroId = null;
  let buildModalHeroId = null;
  let buildSkillCat = 'all';
  let buildSkillSort = 'default';
  let buildSkillQuery = '';

  function autoEquipHero(h) {
    if (!h) return 0;
    const guildVault = getGuildVault();
    if (!h.equipment) h.equipment = { weapon: null, armor: null, helmet: null, boots: null, accessory: null };
    const naked = {};
    let nakedSum = 0;
    for (const k of STAT_KEYS) {
      naked[k] = (h.baseStats?.[k] || 0) + (h.evStats?.[k] || 0);
      nakedSum += naked[k];
    }
    let swapped = 0;
    let weaponChanged = false;
    for (const sl of EQUIP_SLOTS) {
      const cur = h.equipment[sl.id];
      const curScore = cur ? scoreEquipForHero(cur, h, naked, nakedSum) : -1;
      let bestIdx = -1;
      let bestScore = curScore;
      for (let i = 0; i < guildVault.inventory.length; i++) {
        const cand = guildVault.inventory[i];
        if (!cand || cand.slot !== sl.id) continue;
        const sc = scoreEquipForHero(cand, h, naked, nakedSum);
        if (sc > bestScore + 1) {
          bestScore = sc;
          bestIdx = i;
        }
      }
      if (bestIdx >= 0) {
        const [picked] = guildVault.inventory.splice(bestIdx, 1);
        if (cur) guildVault.inventory.unshift(cur);
        h.equipment[sl.id] = picked;
        if (sl.id === 'weapon') weaponChanged = true;
        swapped++;
      }
    }
    if (swapped > 0) refreshHeroStats(h, weaponChanged);
    return swapped;
  }

  function openEquipModal(heroId) {
    equipModalHeroId = heroId;
    renderEquipModal();
    document.getElementById('equipModal')?.classList.add('open');
  }

  function renderEquipModal() {
    const guildRoster = getGuildRoster() || [];
    const guildVault = getGuildVault();
    const h = guildRoster.find(x => x.id === equipModalHeroId);
    if (!h) return;
    if (!h.equipment) h.equipment = { weapon: null, armor: null, helmet: null, boots: null, accessory: null };

    const naked = {};
    let nakedSum = 0;
    for (const k of STAT_KEYS) {
      naked[k] = (h.baseStats[k] || 0) + (h.evStats?.[k] || 0);
      nakedSum += naked[k];
    }

    document.getElementById('equipModalTitle').textContent = `🛡️ ${h.name}・5 部位裝備配置（裸體總和 ${nakedSum}）`;
    const skTags = h.skills.map(s => `<span class="skill-tag" data-skill-tip="${formatSkillTooltip(s).replace(/"/g, '&quot;')}">${s.name}</span>`).join(' ');

    const slotsHtml = EQUIP_SLOTS.map(sl => {
      const cur = h.equipment[sl.id];
      const compatInv = guildVault.inventory.filter(eq => eq.slot === sl.id);
      const selectHtml = compatInv.length > 0
        ? `<select class="pixel-select eq-pick-sel" data-slot="${sl.id}" style="background:#f8f2e4;color:#2b2118;border-color:#9c7d54;font-size:12px;">
             <option value="">-- 從倉庫換裝 (${compatInv.length}件) --</option>
             ${compatInv.map(eq => {
               const req = getEquipReqNakedSum(eq);
               const locked = req > nakedSum;
               return `<option value="${eq.id}" ${locked ? 'disabled' : ''}>${locked ? `🔒[裸體${nakedSum}/${req}] ` : ''}${eq.name} [${formatEquipSummary(eq, naked)}]</option>`;
             }).join('')}
           </select>`
        : `<span style="font-size:11px; color:#7a654a;">倉庫無此部位裝備</span>`;

      return `
        <div class="equip-slot-row">
          <div style="flex:1; min-width:220px;">
            <b>${sl.label}</b>：${cur ? `<span style="color:#5c3a16;font-weight:bold;">${cur.name}</span>` : '<span style="color:#7a654a;">未裝備</span>'}
            <div style="font-size:11px; color:#5a452e; margin-top:2px;">${cur ? formatEquipSummary(cur, naked) : '—'}</div>
          </div>
          <div style="display:flex; gap:6px; align-items:center;">
            ${selectHtml}
            ${cur ? `<button class="pixel-btn sm btn-unequip-slot" data-slot="${sl.id}">卸下</button>` : ''}
          </div>
        </div>
      `;
    }).join('');

    const bodyEl = document.getElementById('equipBody');
    bodyEl.innerHTML = `
      <div class="equip-hero-top">
        <img src="${h.sprite}" alt="${h.name}" />
        <div style="flex:1; font-size:12px; line-height:1.6;">
          <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap;">
            <span><b style="font-size:15px;">${h.name}</b> ｜ HP ${h.derived.max_hp} ｜ 物攻 ${h.derived.phys_atk} / 魔攻 ${h.derived.mag_atk} ｜ 物防 ${h.derived.phys_def} / 魔防 ${h.derived.mag_def} ｜ 速度 ${h.derived.ctb_speed}</span>
            <button id="btnSingleAutoEquip" class="pixel-btn gold sm" title="維持原武器類型，從倉庫挑選最適合主屬性與承載門檻的最高階裝備">⚡ 一鍵穿裝</button>
          </div>
          <div style="margin-top:4px; display:flex; flex-wrap:wrap; gap:4px; align-items:center;">當前武器對應技能：${skTags}</div>
        </div>
      </div>
      <div class="equip-slots-list">${slotsHtml}</div>
    `;

    bodyEl.querySelector('#btnSingleAutoEquip')?.addEventListener('click', () => {
      const n = autoEquipHero(h);
      if (n > 0) {
        saveGameProgress();
        renderEquipModal();
        renderRosterModal();
        renderTown();
      } else {
        window.alert(`目前倉庫沒有比 ${h.name} 身上更合適或更高階的合規裝備。`);
      }
    });

    bodyEl.querySelectorAll('.eq-pick-sel').forEach(sel => {
      sel.addEventListener('change', () => {
        const slot = sel.dataset.slot;
        const eqId = sel.value;
        if (!eqId) return;
        const idx = guildVault.inventory.findIndex(x => x.id === eqId);
        if (idx === -1) return;
        const reqSum = getEquipReqNakedSum(guildVault.inventory[idx]);
        if (reqSum > nakedSum) {
          window.alert(`🔒 ${h.name} 裸體總和（${nakedSum}）未達此裝備穿戴需求（需 ≥ ${reqSum}）！`);
          sel.value = '';
          return;
        }
        const [picked] = guildVault.inventory.splice(idx, 1);
        if (h.equipment[slot]) guildVault.inventory.unshift(h.equipment[slot]);
        h.equipment[slot] = picked;
        refreshHeroStats(h, slot === 'weapon');
        saveGameProgress();
        renderEquipModal();
        renderRosterModal();
        renderTown();
      });
    });

    bodyEl.querySelectorAll('.btn-unequip-slot').forEach(btn => {
      btn.addEventListener('click', () => {
        const slot = btn.dataset.slot;
        if (!h.equipment[slot]) return;
        guildVault.inventory.unshift(h.equipment[slot]);
        h.equipment[slot] = null;
        refreshHeroStats(h, slot === 'weapon');
        saveGameProgress();
        renderEquipModal();
        renderRosterModal();
        renderTown();
      });
    });

    bindSkillTooltips(bodyEl);
  }

  function openBuildModal(heroId) {
    buildModalHeroId = heroId;
    renderBuildModal();
    document.getElementById('buildModal')?.classList.add('open');
  }

  function renderBuildModal() {
    const guildRoster = getGuildRoster() || [];
    const h = guildRoster.find(x => x.id === buildModalHeroId);
    if (!h) return;
    if (!Array.isArray(h.keystones)) h.keystones = [];

    const naked = {};
    for (const k of STAT_KEYS) naked[k] = (h.baseStats[k] || 0) + (h.evStats?.[k] || 0);
    const nakedSum = getHeroNakedSum(h);
    const maxKs = getUnlockedKeystoneSlots(h);
    const surfacedKs = getSurfacedKeystones(h);
    const wt = h.equipment?.weapon?.weaponType || h.appearance?.weaponType || 'greatsword';
    const availSkills = getAvailableWeaponSkills(naked, wt, h.inherited_skill_id || null);
    const availIds = new Set(availSkills.map(s => s.id));
    const dormantEquipped = (h.skills || []).filter(s => !availIds.has(s.id));
    const allModalSkills = [...dormantEquipped, ...availSkills];
    const maxWeight = getMaxSkillWeight(h);
    const calcBranchCost = (sk) => {
      const chosen = (h.skillBranches && h.skillBranches[sk.id]) || [];
      return chosen.reduce((acc, bid) => {
        const bObj = (sk.branches || []).find(b => b.id === bid) || UNIVERSAL_422_MODULES.find(b => b.id === bid);
        return acc + (bObj ? (bObj.cost || 1) : 0);
      }, 0);
    };
    const usedWeight = (h.skills || []).reduce((s, sk) => s + (sk.weight || 4) + calcBranchCost(sk), 0);

    document.getElementById('buildModalTitle').textContent = `📚 ${h.name}・技能書與核心天賦盤`;

    const milestonesHtml = MILESTONE_THRESHOLDS.map((t, i) =>
      `<span style="padding:2px 7px;border-radius:3px;background:${nakedSum >= t ? '#4f8c4a' : '#b59d78'};color:#fff;font-size:11px;">槽位 ${i + 1}（裸體 ${t}）${nakedSum >= t ? '✅' : '🔒'}</span>`
    ).join(' ');

    const ksHtml = surfacedKs.map(ks => {
      const active = h.keystones.includes(ks.id);
      const req = checkKeystoneRequirement(h, ks);
      const disabled = (!active && (h.keystones.length >= maxKs || !req.met)) ? 'disabled' : '';
      return `
        <div class="equip-slot-row" style="${active ? 'border-color:#4f8c4a;background:#e4ebd9;' : (!req.met ? 'opacity:0.65;' : '')}">
          <div style="flex:1;">
            <b>✨ ${ks.name}</b> <span style="font-size:11px;color:${req.met ? '#2d6a2e' : '#8a4b08'};">【${req.met ? '✅' : '🔒'} ${req.text}】</span>
            <div style="font-size:11px;color:#4a3a26;margin-top:2px;">${ks.desc}</div>
          </div>
          <button class="pixel-btn sm ${active ? '' : 'gold'} btn-ks-toggle" data-ksid="${ks.id}" ${disabled}>
            ${active ? '已裝備（點此卸下）' : req.met ? '裝備核心天賦' : '未達門檻'}
          </button>
        </div>
      `;
    }).join('');

    const equippedSkillIds = new Set((h.skills || []).map(s => s.id));
    if (!h.skillBranches) h.skillBranches = {};
    const renderSkillItemsHtml = () => {
      const q = (buildSkillQuery || '').trim().toLowerCase();
      const filtered = allModalSkills.filter(sk => {
        const active = equippedSkillIds.has(sk.id);
        if (buildSkillCat === 'equipped' && !active) return false;
        if (buildSkillCat === 'attack_skill' && sk.kind !== 'attack_skill') return false;
        if (buildSkillCat === 'offensive_spell' && sk.kind !== 'offensive_spell') return false;
        if (buildSkillCat === 'utility' && sk.kind !== 'utility_spell' && sk.kind !== 'utility_skill') return false;
        if (q) {
          const hay = `${sk.name || ''} ${sk.route || ''} ${sk.category || ''} ${sk.shortDesc || ''} ${sk.desc || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
      const sorted = [...filtered].sort((a, b) => {
        const ea = equippedSkillIds.has(a.id) ? 0 : 1;
        const eb = equippedSkillIds.has(b.id) ? 0 : 1;
        if (ea !== eb) return ea - eb;
        if (buildSkillSort === 'weight_desc') return (b.weight || 4) - (a.weight || 4);
        if (buildSkillSort === 'weight_asc') return (a.weight || 4) - (b.weight || 4);
        if (buildSkillSort === 'ap_asc') return (a.ap || 1) - (b.ap || 1);
        if (buildSkillSort === 'mult_desc') return (b.mult || 0) - (a.mult || 0);
        return 0;
      });
      if (sorted.length === 0) {
        return '<div style="padding:12px;text-align:center;color:#7a654a;font-size:12px;">沒有符合篩選條件的招式</div>';
      }
      return sorted.map(sk => {
        const active = equippedSkillIds.has(sk.id);
        const w = sk.weight || 4;
        const overWeight = !active && (usedWeight + w > maxWeight || h.skills.length >= 5);
        const tip = formatSkillTooltip(sk).replace(/"/g, '&quot;');
        const chosenBrs = h.skillBranches[sk.id] || [];
        const mergedMods = getAllSkillModules(sk);
        const modById = new Map(mergedMods.map(m => [m.id, m]));
        const slot0Id = active ? (chosenBrs[0] || '') : '';
        const slot1Id = active ? (chosenBrs[1] || '') : '';
        const buildModSlotOpts = (curVal, otherVal) => {
          const otherMod = otherVal ? modById.get(otherVal) : null;
          const curMod = curVal ? modById.get(curVal) : null;
          const otherIsMorph = otherMod?.kind === '質變';
          const otherCost = otherMod ? (otherMod.cost || 1) : 0;
          const curCost = curMod ? (curMod.cost || 1) : 0;
          const renderOpt = (br) => {
            const isUni = !!br.universal;
            const tagPrefix = isUni ? `[${br.category || '通用'}｜${br.cost}點]` : `[${br.kind}｜${br.cost}點]`;
            const isDup = otherVal && br.id === otherVal;
            const isMorphBlocked = br.kind === '質變' && otherIsMorph && br.id !== curVal;
            const skillPtsBlocked = (otherCost + (br.cost || 1)) > 3;
            const totalWtBlocked = (usedWeight - curCost + (br.cost || 1)) > maxWeight;
            const disabled = isDup || isMorphBlocked || skillPtsBlocked || totalWtBlocked;
            const reason = isDup ? ' (另槽已裝)' : isMorphBlocked ? ' (質變限1)' : totalWtBlocked ? ' (配重不足)' : '';
            return `<option value="${br.id}" ${br.id === curVal ? 'selected' : ''} ${disabled ? 'disabled' : ''}>${tagPrefix} ${br.name}${reason}</option>`;
          };
          const morphMods = mergedMods.filter(m => m.kind === '質變');
          const enhMods = mergedMods.filter(m => m.kind !== '質變');
          return `<option value="" ${!curVal ? 'selected' : ''}>-- 無（不裝） --</option>`
            + (morphMods.length ? `<optgroup label="🟣 質變（2點｜限 1）">${morphMods.map(renderOpt).join('')}</optgroup>` : '')
            + (enhMods.length ? `<optgroup label="🟢 強化（1點）">${enhMods.map(renderOpt).join('')}</optgroup>` : '');
        };
        const activeModSummary = active && chosenBrs.length > 0
          ? `<div style="width:100%;font-size:10.5px;color:#4a3a26;margin-top:3px;display:flex;flex-direction:column;gap:2px;">
              ${chosenBrs.map((id, i) => {
                const m = modById.get(id);
                if (!m) return '';
                const badgeCol = m.kind === '質變' ? '#6d28d9' : (m.universal ? '#1d4e89' : '#2e6b34');
                return `<div><b style="color:${badgeCol};">槽${i + 1}【${m.name}】</b>：${m.desc}</div>`;
              }).join('')}
            </div>`
          : '';
        const branchHtml = mergedMods.length > 0
          ? `<div style="width:100%; margin-top:5px; padding-top:5px; border-top:1px dashed #b59d78; display:flex; flex-wrap:wrap; gap:6px; align-items:center;">
              <span style="font-size:11px; color:#6b5539; font-weight:bold;">${active ? `模組（${chosenBrs.length}/2，質變限1）：` : '模組（裝配招式後可選 2 槽）：'}</span>
              <select class="pixel-select sel-br-slot" data-skid="${sk.id}" data-slot="0" style="flex:1;min-width:170px;max-width:260px;font-size:11px;padding:2px 5px;background:#faf4e6;color:#2b2118;border-color:#9c7d54;" ${active ? '' : 'disabled'}>
                ${buildModSlotOpts(slot0Id, slot1Id)}
              </select>
              <select class="pixel-select sel-br-slot" data-skid="${sk.id}" data-slot="1" style="flex:1;min-width:170px;max-width:260px;font-size:11px;padding:2px 5px;background:#faf4e6;color:#2b2118;border-color:#9c7d54;" ${active ? '' : 'disabled'}>
                ${buildModSlotOpts(slot1Id, slot0Id)}
              </select>
              ${activeModSummary}
            </div>`
          : '';
        const isDormant = active && !isSkillUsableWithWeapon(sk, wt);
        const wpRuleTag = sk.weaponRuleLabel
          ? `<span style="background:${isDormant ? '#a82323' : '#e7dcc6'};color:${isDormant ? '#fff' : '#5c3a16'};border:1px solid ${isDormant ? '#751515' : '#bfa67e'};font-size:10px;padding:1px 5px;border-radius:3px;margin-right:4px;font-weight:bold;">${sk.weaponRuleLabel}</span>`
          : '<span style="background:#e7dcc6;color:#5c3a16;border:1px solid #bfa67e;font-size:10px;padding:1px 5px;border-radius:3px;margin-right:4px;">不限武器</span>';
        const eqBadge = isDormant
          ? '<span style="background:#a82323;color:#fff;font-size:10px;padding:1px 5px;border-radius:3px;margin-right:4px;">⚠️武器不符・休眠</span>'
          : (active ? '<span style="background:#2e6b34;color:#fff;font-size:10px;padding:1px 5px;border-radius:3px;margin-right:4px;">✓已裝配</span>' : '');
        const isInheritedSk = Boolean(h.inherited_skill_id && h.inherited_skill_id === sk.id);
        const inheritBadge = isInheritedSk
          ? '<span style="background:#5b21b6;color:#fde68a;font-size:10px;padding:1px 5px;border-radius:3px;margin-right:4px;font-weight:bold;">🌟親授絕學</span>'
          : '';
        return `
          <div class="equip-slot-row" style="${isDormant ? 'border-color:#c93838;background:#fce8e8;' : (active ? 'border-color:#4f8c4a;background:#e4ebd9;' : '')}">
            <div style="flex:1;" data-skill-tip="${tip}">
              ${eqBadge}${inheritBadge}${wpRuleTag}<b>【${sk.name}】</b> <span style="font-size:11px;color:#6b5539;">[${sk.route || '通用'}] 配重 ${w} ｜ ${sk.ap} AP${sk.cd ? ` / CD ${sk.cd}` : ''} ｜ ${sk.range ? `射程 ${sk.range}` : '自身'}</span>
              <div style="font-size:11px;color:#4a3a26;margin-top:2px;">${sk.shortDesc || sk.desc}</div>
            </div>
            <button class="pixel-btn sm ${active ? '' : 'gold'} btn-sk-toggle" data-skid="${sk.id}" ${overWeight ? 'disabled' : ''}>
              ${isDormant ? '卸下休眠技' : (active ? '已裝配（卸下）' : '裝配招式')}
            </button>
            ${branchHtml}
          </div>
        `;
      }).join('');
    };

    const bodyEl = document.getElementById('buildBody');
    bodyEl.innerHTML = `
      <div style="margin-bottom:10px; display:flex; align-items:center; gap:8px; flex-wrap:wrap; font-size:12px;">
        <b>裸體素質總和：${nakedSum}</b> ｜ ${milestonesHtml} ｜ 已裝天賦 <b>${h.keystones.length} / ${maxKs}</b>
      </div>
      <div style="font-size:13px; font-weight:bold; color:#5c3a16; margin-bottom:6px;">✨ 依你的前三高素質浮現之核心天賦（免費切換）：</div>
      <div class="equip-slots-list" style="margin-bottom:14px; max-height:24vh; overflow-y:auto;">${ksHtml}</div>
      <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px;margin-bottom:6px;">
        <div style="font-size:13px; font-weight:bold; color:#5c3a16;">
          📚 當前武器相容技能書（已裝 ${h.skills.length} / 5 招 ｜ 配重 ${usedWeight} / ${maxWeight}）：
        </div>
        <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;">
          <select id="buildSkillCatSel" class="pixel-select" style="background:#f8f2e4;color:#2b2118;border-color:#9c7d54;font-size:11.5px;padding:2px 6px;">
            <option value="all" ${buildSkillCat === 'all' ? 'selected' : ''}>全部分類</option>
            <option value="equipped" ${buildSkillCat === 'equipped' ? 'selected' : ''}>只看已裝配</option>
            <option value="attack_skill" ${buildSkillCat === 'attack_skill' ? 'selected' : ''}>⚔️ 武器戰技</option>
            <option value="offensive_spell" ${buildSkillCat === 'offensive_spell' ? 'selected' : ''}>🔮 攻擊法術</option>
            <option value="utility" ${buildSkillCat === 'utility' ? 'selected' : ''}>✨ 輔助／態勢</option>
          </select>
          <select id="buildSkillSortSel" class="pixel-select" style="background:#f8f2e4;color:#2b2118;border-color:#9c7d54;font-size:11.5px;padding:2px 6px;">
            <option value="default" ${buildSkillSort === 'default' ? 'selected' : ''}>預設排序</option>
            <option value="weight_desc" ${buildSkillSort === 'weight_desc' ? 'selected' : ''}>配重高→低</option>
            <option value="weight_asc" ${buildSkillSort === 'weight_asc' ? 'selected' : ''}>配重低→高</option>
            <option value="ap_asc" ${buildSkillSort === 'ap_asc' ? 'selected' : ''}>AP 消耗低→高</option>
            <option value="mult_desc" ${buildSkillSort === 'mult_desc' ? 'selected' : ''}>傷害倍率高→低</option>
          </select>
          <input id="buildSkillSearch" type="text" value="${buildSkillQuery.replace(/"/g, '&quot;')}" placeholder="🔍 搜招式／關鍵字..." style="width:130px;padding:3px 7px;font-size:11.5px;border:1.5px solid #9c7d54;border-radius:4px;background:#fffaf0;color:#2b2118;" />
        </div>
      </div>
      <div id="buildSkillList" class="equip-slots-list" style="max-height:36vh; overflow-y:auto;">${renderSkillItemsHtml()}</div>
    `;

    const bindSkillListEvents = () => {
      const listEl = document.getElementById('buildSkillList');
      if (!listEl) return;
      listEl.querySelectorAll('.btn-sk-toggle').forEach(btn => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.skid;
          if (h.skills.some(s => s.id === id)) {
            if (h.skills.length <= 1) return;
            h.skills = h.skills.filter(s => s.id !== id);
          } else {
            const picked = availSkills.find(s => s.id === id);
            if (!picked) return;
            h.skills.push(picked);
          }
          h.gambits = buildDefaultGambits(h.skills);
          saveGameProgress();
          renderBuildModal();
          renderRosterModal();
          renderTown();
        });
      });
      listEl.querySelectorAll('.sel-br-slot').forEach(sel => {
        sel.addEventListener('change', () => {
          const skid = sel.dataset.skid;
          const slotIdx = Number(sel.dataset.slot);
          const nextVal = sel.value || '';
          const sk = availSkills.find(s => s.id === skid);
          if (!sk) return;
          if (!h.skillBranches) h.skillBranches = {};
          const cur = [...(h.skillBranches[skid] || [])];
          const slots = [cur[0] || '', cur[1] || ''];
          slots[slotIdx] = nextVal;
          const cleaned = [...new Set(slots.filter(Boolean))];
          const allMods = getAllSkillModules(sk);
          const nextObjs = cleaned.map(id => allMods.find(b => b.id === id)).filter(Boolean);
          const morphCnt = nextObjs.filter(o => o.kind === '質變').length;
          const nextPts = nextObjs.reduce((s, o) => s + (o.cost || 1), 0);
          const prevPts = cur.map(id => allMods.find(b => b.id === id)).filter(Boolean).reduce((s, o) => s + (o.cost || 1), 0);
          if (morphCnt > 1 || nextPts > 3) {
            window.alert('每招最多選 2 個模組（質變限 1 個、單招模組上限 3 點）！');
            renderBuildModal();
            return;
          }
          if (usedWeight - prevPts + nextPts > maxWeight) {
            window.alert(`總出戰配重不足（目前 ${usedWeight} / ${maxWeight}）！`);
            renderBuildModal();
            return;
          }
          h.skillBranches[skid] = cleaned;
          saveGameProgress();
          renderBuildModal();
        });
      });
      bindSkillTooltips(listEl);
    };

    document.getElementById('buildSkillCatSel')?.addEventListener('change', e => {
      buildSkillCat = e.target.value;
      document.getElementById('buildSkillList').innerHTML = renderSkillItemsHtml();
      bindSkillListEvents();
    });
    document.getElementById('buildSkillSortSel')?.addEventListener('change', e => {
      buildSkillSort = e.target.value;
      document.getElementById('buildSkillList').innerHTML = renderSkillItemsHtml();
      bindSkillListEvents();
    });
    document.getElementById('buildSkillSearch')?.addEventListener('input', e => {
      buildSkillQuery = e.target.value;
      document.getElementById('buildSkillList').innerHTML = renderSkillItemsHtml();
      bindSkillListEvents();
    });

    bodyEl.querySelectorAll('.btn-ks-toggle').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.ksid;
        if (h.keystones.includes(id)) {
          h.keystones = h.keystones.filter(x => x !== id);
        } else if (h.keystones.length < maxKs) {
          h.keystones.push(id);
        }
        saveGameProgress();
        renderBuildModal();
      });
    });

    bindSkillListEvents();
    bindSkillTooltips(bodyEl);
  }

  document.getElementById('btnCloseEquip')?.addEventListener('click', () => {
    document.getElementById('equipModal')?.classList.remove('open');
    renderRosterModal();
    renderTown();
  });
  document.getElementById('btnCloseBuild')?.addEventListener('click', () => {
    document.getElementById('buildModal')?.classList.remove('open');
    renderRosterModal();
    renderTown();
  });

  return { autoEquipHero, openEquipModal, openBuildModal, renderBuildModal };
}
