/**
 * Gate Tactics Arena — L2 Combat Depletion Pools & FIFO AP Economy Module
 * Extracted from combat_engine.js (Batch D modularization, 0 behavior change).
 * Covers:
 *  - 3-Turn FIFO Universal AP Bucket + 6-Stat Naked Special AP
 *  - Gambit 2.0 Smart Ultimate AP Reserve (FIFO-aware)
 *  - Dual-Track Innate Poise & Active Stance Pools (破勢 / 失衡)
 *  - Buff / Dispel Pools, Holy Ward (聖潔護幕), Debuff / Purify Pools, Freeze Break (+1 AP)
 */
import { hexDistance } from './hex_engine.js';
import {
  computeInnatePoiseMax,
  computeApplyPower,
  computeResistPower,
  normalizeGambitRule,
} from './formulas.js';
import { applySkillBranches } from './skills_talents.js';

export const COMBAT_POOL_METHODS = {
  syncUnitAp(u) {
    if (!u) return 0;
    if (!Array.isArray(u.apBuckets)) u.apBuckets = [0, 0, Math.max(0, u.ap || 0)];
    u.ap = u.apBuckets.reduce((a, b) => a + Math.max(0, b), 0);
    return u.ap;
  },

  grantUniversalAp(u, amount, lifetime = 3, maxCap = 8) {
    if (!u || amount <= 0) return 0;
    if (!Array.isArray(u.apBuckets)) u.apBuckets = [0, 0, Math.max(0, u.ap || 0)];
    const wantLen = this.hasKeystone(u, 'ks_per_cha') ? Math.max(4, lifetime) : Math.max(3, lifetime);
    while (u.apBuckets.length < wantLen) u.apBuckets.push(0);
    const cur = this.syncUnitAp(u);
    const add = Math.max(0, Math.min(amount, maxCap - cur));
    if (add > 0) {
      const idx = Math.min(u.apBuckets.length - 1, Math.max(0, lifetime - 1));
      u.apBuckets[idx] += add;
      this.syncUnitAp(u);
    }
    return add;
  },

  getSkillCompatibleStats(sk) {
    if (!sk) return [];
    if (sk.kind === 'guard' || sk.id === 'guard') return ['CON'];
    if (sk.reqStats && typeof sk.reqStats === 'object') return Object.keys(sk.reqStats);
    if (sk.route) return String(sk.route).split('+').map(s => s.trim()).filter(Boolean);
    return [];
  },

  getAvailableSpecialApCount(u, sk) {
    if (!u || !Array.isArray(u.specialAp) || u.specialAp.length === 0) return 0;
    const compat = this.getSkillCompatibleStats(sk);
    if (compat.length === 0) return 0;
    return u.specialAp.filter(st => compat.includes(st)).length;
  },

  canAffordAp(u, cost, sk = null) {
    if (!u) return false;
    if (cost <= 0) return true;
    return (u.ap || 0) + this.getAvailableSpecialApCount(u, sk) >= cost;
  },

  spendAp(u, cost, sk = null) {
    if (!u || cost <= 0) return 0;
    if (!Array.isArray(u.apBuckets)) u.apBuckets = [0, 0, Math.max(0, u.ap || 0)];
    let rem = cost;
    if (Array.isArray(u.specialAp) && u.specialAp.length > 0 && sk) {
      const compat = this.getSkillCompatibleStats(sk);
      for (let i = u.specialAp.length - 1; i >= 0 && rem > 0; i--) {
        if (compat.includes(u.specialAp[i])) {
          u.specialAp.splice(i, 1);
          rem--;
        }
      }
    }
    for (let i = 0; i < u.apBuckets.length && rem > 0; i++) {
      const take = Math.min(u.apBuckets[i], rem);
      u.apBuckets[i] -= take;
      rem -= take;
    }
    this.syncUnitAp(u);
    return cost - rem;
  },

  expireTurnEndAp(u) {
    if (!u) return;
    if (!Array.isArray(u.apBuckets)) u.apBuckets = [0, 0, 0];
    const expired = u.apBuckets.shift() || 0;
    if (this.gambitStats && expired > 0) this.gambitStats.apExpiredTotal += expired;
    if (this.gambitStats && u.specialAp?.length > 0) this.gambitStats.specialApExpiredTotal += u.specialAp.length;
    u.apBuckets.push(0);
    u.specialAp = [];
    this.syncUnitAp(u);
  },

  getUltimateReserveInfo(actor, currentSkillId) {
    if (!actor || !Array.isArray(actor.gambits)) return null;
    const ultRule = actor.gambits.find(r => r && r.enabled && r.isUltimate);
    if (!ultRule || ultRule.skillId === currentSkillId) return null;
    const rawUlt = (actor.skills || []).find(s => s.id === ultRule.skillId);
    if (!rawUlt) return null;
    const ultSk = applySkillBranches(rawUlt, actor.skillBranches?.[rawUlt.id]);
    const normUlt = normalizeGambitRule(ultRule);
    const condAp = normUlt.condition === 'self_ap_ge'
      ? Number(normUlt.params?.min_ap || 3)
      : (ultRule.condition === 'self_ap_ge_5' ? 5 : ultRule.condition === 'self_ap_ge_4' ? 4 : ultRule.condition === 'self_ap_ge_3' ? 3 : 0);
    const needAp = Math.max(ultSk.ap || 1, condAp) + (actor.freeze > 0 ? 1 : 0);
    const cdLeft = actor.cds?.[ultSk.id] || 0;
    let futureGain = cdLeft * 3;
    if (cdLeft > 0 && (actor.meditateTurns || 0) > 0) {
      futureGain += Math.min(cdLeft, actor.meditateTurns) * (actor.meditateApPerTurn || 2);
    }
    if (cdLeft > 0 && (actor.storedApNextTurn || 0) > 0) futureGain += actor.storedApNextTurn;
    const ultSpec = cdLeft === 0 ? this.getAvailableSpecialApCount(actor, ultSk) : 0;
    const keepSurvivingAp = Math.max(0, needAp - futureGain - ultSpec);
    return { keepSurvivingAp, cdLeft, ultSk };
  },

  canSpendWithoutBreakingUlt(actor, cost, sk) {
    if (!actor || cost <= 0) return true;
    const info = this.getUltimateReserveInfo(actor, sk?.id);
    if (!info || info.keepSurvivingAp <= 0) return true;
    let rem = cost;
    const specUse = Math.min(rem, this.getAvailableSpecialApCount(actor, sk));
    rem -= specUse;
    const buckets = Array.isArray(actor.apBuckets) ? [...actor.apBuckets] : [0, 0, actor.ap || 0];
    for (let i = 0; i < buckets.length && rem > 0; i++) {
      const take = Math.min(buckets[i], rem);
      buckets[i] -= take;
      rem -= take;
    }
    let surviving = 0;
    for (let i = Math.max(0, info.cdLeft); i < buckets.length; i++) {
      surviving += buckets[i];
    }
    return surviving >= info.keepSurvivingAp;
  },

  getPoiseBase(actor, isSpell = false, useConApply = false) {
    const s = actor?.effectiveStats || actor?.baseStats || {};
    if (useConApply) {
      const a = Number(s.STR) || 0, b = Number(s.CON) || 0;
      return Math.max(a, b) * 1.0 + Math.min(a, b) * 0.3;
    }
    if (isSpell) {
      const m = Number(s.MAG) || 0;
      const sub = Math.max(Number(s.AGI) || 0, Number(s.PER) || 0);
      return m * 1.0 + sub * 0.3;
    }
    const vals = [Number(s.STR) || 0, Number(s.AGI) || 0, Number(s.PER) || 0].sort((a, b) => b - a);
    return vals[0] * 1.0 + vals[1] * 0.3;
  },

  initStancePool(u, key, statValSum, k, bonusPct = 0) {
    if (!u) return 0;
    if (!u.stancePools) u.stancePools = {};
    const max = Math.max(20, Math.round(statValSum * k * (1 + bonusPct)));
    u.stancePools[key] = { cur: max, max };
    return max;
  },

  applyStanceSelfDecay(u, key, baseCost, mult = 1.0) {
    if (!u || !u.stancePools?.[key]) return false;
    const cost = Math.floor(baseCost * mult);
    u.stancePools[key].cur = Math.max(0, u.stancePools[key].cur - cost);
    if (u.stancePools[key].cur <= 0) {
      delete u.stancePools[key];
      if (u.stance === key) u.stance = null;
      this.addPopup(u, '收勢', '#cbd5e1');
      return true;
    }
    return false;
  },

  applyPoiseDamage(actor, target, skill = {}, isSpell = false, opts = {}) {
    if (!target || !target.alive) return { staggered: false, brokenStances: [] };
    if (typeof target.maxPoise !== 'number' || target.maxPoise <= 0) {
      target.maxPoise = computeInnatePoiseMax(target.effectiveStats || target.baseStats || {});
      target.poise = target.maxPoise;
    }
    const pBase = opts.pBase ?? this.getPoiseBase(actor, isSpell, !!skill.use_con_apply);
    let mPer = 1.0;
    if (!opts.ignorePer) {
      const aPer = Number((actor?.effectiveStats || actor?.baseStats)?.PER) || 0;
      const tPer = Number((target?.effectiveStats || target?.baseStats)?.PER) || 0;
      const minOff = (skill.perMinMult ?? 0.75) - 1.0;
      const maxOff = skill.perMaxBonus ?? 0.25;
      mPer = 1.0 + Math.max(minOff, Math.min(maxOff, (aPer - tPer) * 0.005));
    }
    const baseMult = opts.baseMult ?? (
      skill.kind === 'basic_attack' ? 0.3
        : isSpell ? (skill.heavy_impact_spell ? 1.0 : 0.4)
          : 1.0
    );
    const addBase = skill.basePoiseMultBonus || 0;
    const innateBonus = (skill.innate_bonus_mult || 0) + (skill.innateBonusMult || 0) + (opts.innateBonus || 0);
    const stanceBonus = (skill.stance_bonus_mult || 0) + (skill.stanceBonusMult || 0) + (opts.stanceBonus || 0);
    const colScale = opts.scale || 1.0;

    const innateDmg = opts.innateFlat !== undefined
      ? opts.innateFlat
      : Math.round(pBase * (baseMult + addBase + innateBonus) * mPer * colScale);
    const stanceDmg = opts.stancePct !== undefined
      ? 0
      : Math.round(pBase * (baseMult + addBase + stanceBonus) * mPer * colScale);

    const brokenStances = [];
    const pools = target.stancePools || {};
    const poolKeys = Object.keys(pools);
    if (poolKeys.length > 0 && (stanceDmg > 0 || (opts.stancePct || 0) > 0)) {
      if (!opts.isFall && this.hasAffix(target, 'aff_stance_aegis') && (target.stanceAegisReadyCycle || 0) <= this.cycleNum) {
        target.stanceAegisReadyCycle = this.cycleNum + 4;
        this.addPopup(target, '磐石護勢!', '#91d5ff');
        this.log(`🛡️ ${target.name} 觸發【磐石護勢】免疫本次態勢池破勢削扣（冷卻 4 輪）！`);
      } else {
        for (const pk of poolKeys) {
          const loss = opts.stancePct > 0 ? Math.round(pools[pk].max * opts.stancePct) : stanceDmg;
          pools[pk].cur = Math.max(0, pools[pk].cur - loss);
          if (pools[pk].cur <= 0) {
            delete pools[pk];
            brokenStances.push(pk);
            if (target.stance === pk) target.stance = null;
          }
        }
        if (brokenStances.length > 0) {
          this.addPopup(target, '破勢!', '#ffa940');
        }
      }
    }

    let staggered = false;
    if (!target.poiseLockedZero && innateDmg > 0) {
      target.poise = Math.max(0, (target.poise ?? target.maxPoise) - innateDmg);
      if (target.poise <= 0) {
        target.poiseLockedZero = true;
        staggered = true;
        if (this.gambitStats) this.gambitStats.staggers++;
        const stgAmt = 100 + (skill.staggerCtbBonus || 0) + (opts.extraStagger || 0);
        this.applyStagger(target, stgAmt, `失衡 +${stgAmt}!`);
        this.log(`💥 ${target.name} 天然架勢條歸零，陷入【失衡】（CTB +${stgAmt}，鎖 0 期間受敵方直傷 +10%）！`);
        if (actor && actor.alive && this.hasKeystone(actor, 'ks_con_agi')) {
          actor.ctb = Math.max(0, actor.ctb - 100);
          this.addPopup(actor, '借力 -100!', '#ffd666');
        }
        if (actor && actor.alive && this.hasKeystone(actor, 'ks_str_cha')) {
          for (const ally of this.units) {
            if (ally.alive && ally.faction === actor.faction && hexDistance(actor.coord, ally.coord) <= 2) {
              ally.ctb = Math.max(0, ally.ctb - 50);
            }
          }
          this.applyDebuffPool(actor, target, 'vulnerable', 'magic', 1.0, skill);
        }
      }
    }
    return { staggered, brokenStances };
  },

  applyBuffPool(caster, target, key, k = 1.0, decayMode = 'fixed_turn_end', opts = {}) {
    if (!target || !target.alive) return 0;
    if (!target.buffPools) target.buffPools = {};
    const apPow = computeApplyPower(caster?.effectiveStats || caster?.baseStats || {}, 'magic', false);
    const bonusPct = opts.poolPctBonus || 0;
    const init = Math.max(10, Math.round((50 + apPow * 0.5) * k * (1 + bonusPct)));
    const prev = target.buffPools[key];
    const cur = prev ? Math.max(prev.cur, init) + Math.round(0.10 * Math.min(prev.cur, init)) : init;
    target.buffPools[key] = {
      cur,
      max: Math.max(cur, init),
      decayMode,
      decayMult: opts.decayMult ?? (prev?.decayMult ?? 1.0),
      undispellable: !!(opts.undispellable || prev?.undispellable),
      val: Math.max(opts.val || 0, prev?.val || 0),
    };
    return cur;
  },

  executeDispel(caster, target, k = 1.0, flatPower = null) {
    if (!target || !target.alive || !target.buffPools) return 0;
    let power = flatPower;
    if (power === null) {
      const apPow = computeApplyPower(caster?.effectiveStats || caster?.baseStats || {}, 'magic', false);
      const tCon = Number((target.effectiveStats || target.baseStats)?.CON) || 0;
      const ksBonus = (caster && this.hasKeystone(caster, 'ks_cha')) ? 8 : 0;
      power = Math.max(20, Math.round((50 + apPow - tCon * 0.15) * k)) + ksBonus;
    }
    let cleared = 0;
    for (const [bk, bp] of Object.entries(target.buffPools)) {
      if (bp.undispellable) continue;
      bp.cur = Math.max(0, bp.cur - power);
      if (bp.cur <= 0) {
        delete target.buffPools[bk];
        cleared++;
        if (bk === 'fireHeart') target.fireHeartTurns = 0;
        if (bk === 'flameBlade') target.flameBladeTurns = 0;
        if (bk === 'lifeBloom') target.lifeBloomTurns = 0;
        if (bk === 'rally') target.rallyTurns = 0;
        if (bk === 'shield') target.shield = 0;
      }
    }
    if (cleared > 0) {
      if (this.gambitStats) this.gambitStats.dispels += cleared;
      this.addPopup(target, `驅散 ×${cleared}`, '#c084fc');
    }
    return cleared;
  },

  consumeHolyWard(target, category, incomingPool = 0) {
    const wp = target?.buffPools?.holyWard;
    if (!wp || wp.cur <= 0) return { blocked: false, remPool: incomingPool };
    const fixedMult = wp.decayMult ?? 1.0;
    const refundCleanseAp = () => {
      if (wp.cleanseRefundAp && wp.refundCycle !== this.cycleNum) {
        wp.refundCycle = this.cycleNum;
        target.ap = Math.min(8, (target.ap || 0) + 1);
        this.addPopup(target, '✨潔淨激勵 +1AP', '#fde047');
      }
    };
    if (category === 'hard_cc' || category === 'dot') {
      const baseCost = category === 'hard_cc' ? 80 : 50;
      const cost = Math.max(1, Math.round(baseCost * fixedMult));
      if (wp.cur >= cost) {
        wp.cur -= cost;
        if (wp.cur <= 0) delete target.buffPools.holyWard;
        refundCleanseAp();
        this.addPopup(target, '🛡️聖潔護幕抵擋!', '#fef08a');
        return { blocked: true, remPool: 0 };
      }
      delete target.buffPools.holyWard;
      this.addPopup(target, '💔聖潔護幕碎裂', '#cbd5e1');
      return { blocked: false, remPool: incomingPool };
    }
    if (wp.cur >= incomingPool) {
      wp.cur -= incomingPool;
      if (wp.cur <= 0) delete target.buffPools.holyWard;
      refundCleanseAp();
      this.addPopup(target, '🛡️聖潔護幕抵擋!', '#fef08a');
      return { blocked: true, remPool: 0 };
    }
    const remPool = incomingPool - wp.cur;
    delete target.buffPools.holyWard;
    this.addPopup(target, '💔聖潔護幕碎裂', '#cbd5e1');
    return { blocked: false, remPool };
  },

  applyDebuffPool(caster, target, key, track = 'magic', k = 1.0, skill = {}) {
    if (!target || !target.alive) return 0;
    if (!target.debuffPools) target.debuffPools = {};
    let apPow = computeApplyPower(caster?.effectiveStats || caster?.baseStats || {}, track, !!skill.use_con_apply);
    if (track === 'magic' && caster && this.hasKeystone(caster, 'ks_mag_cha')) apPow += 15;
    const bonusPct = skill.debuffPoolPctBonus || 0;
    let init = Math.max(10, Math.round((40 + apPow) * k * (1 + bonusPct)));
    const wardRes = this.consumeHolyWard(target, 'soft_curse', init);
    if (wardRes.blocked) return 0;
    init = Math.max(1, wardRes.remPool);
    const prev = target.debuffPools[key];
    const cur = prev ? Math.max(prev.cur, init) + Math.round(0.10 * Math.min(prev.cur, init)) : init;
    target.debuffPools[key] = {
      cur,
      max: Math.max(cur, init),
      track,
      decayMult: Math.min(skill.debuffDecayMult ?? 1.0, prev?.decayMult ?? 1.0),
    };
    target[key] = Math.max(target[key] || 0, 1);
    return cur;
  },

  tickTurnEndPools(u) {
    if (!u || !u.alive) return;
    if (u.buffPools) {
      for (const [bk, bp] of Object.entries(u.buffPools)) {
        if (bp.decayMode === 'fixed_turn_end') {
          const loss = Math.floor(50 * (bp.decayMult ?? 1.0));
          bp.cur = Math.max(0, bp.cur - loss);
          if (bp.cur <= 0) {
            delete u.buffPools[bk];
            if (bk === 'fireHeart') u.fireHeartTurns = 0;
            if (bk === 'rally') u.rallyTurns = 0;
          }
        }
      }
    }
    if (u.debuffPools) {
      const eff = u.effectiveStats || u.baseStats || {};
      for (const [dk, dp] of Object.entries(u.debuffPools)) {
        const res = computeResistPower(eff, dp.track || 'magic');
        const loss = Math.floor(Math.round(20 + res * 0.6) * (dp.decayMult ?? 1.0));
        dp.cur = Math.max(0, dp.cur - loss);
        if (dp.cur <= 0) {
          delete u.debuffPools[dk];
          u[dk] = 0;
          if (dk === 'frost') u.freeze = 0;
        }
      }
    }
  },

  // v0.9.66: Independent hidden decay bar (fixed speed 200, track 500, flat -10 decay per tick)
  // Coexists with existing resistance/opposing reduction; decoupled from target AGI; leaves DOTs & hard CC untouched.
  tickHiddenPoolBars(minDt) {
    if (!minDt || minDt <= 0) return;
    const adv = minDt * 200;
    for (const u of this.units) {
      if (!u || !u.alive) continue;
      if (u.buffPools) {
        for (const [bk, bp] of Object.entries(u.buffPools)) {
          if (bp.decayMode !== 'fixed_turn_end') continue;
          bp.hiddenBar = (bp.hiddenBar || 0) + adv;
          while (bp.hiddenBar >= 500 && bp.cur > 0) {
            bp.hiddenBar -= 500;
            bp.cur = Math.max(0, bp.cur - Math.round(10 * (bp.decayMult ?? 1.0)));
          }
          if (bp.cur <= 0) {
            delete u.buffPools[bk];
            if (bk === 'fireHeart') u.fireHeartTurns = 0;
            if (bk === 'rally') u.rallyTurns = 0;
          }
        }
      }
      if (u.debuffPools) {
        for (const [dk, dp] of Object.entries(u.debuffPools)) {
          dp.hiddenBar = (dp.hiddenBar || 0) + adv;
          while (dp.hiddenBar >= 500 && dp.cur > 0) {
            dp.hiddenBar -= 500;
            dp.cur = Math.max(0, dp.cur - Math.round(10 * (dp.decayMult ?? 1.0)));
          }
          if (dp.cur <= 0) {
            delete u.debuffPools[dk];
            u[dk] = 0;
            if (dk === 'frost') u.freeze = 0;
          }
        }
      }
    }
  },

  executePurify(caster, target, k = 1.0, flatPower = null) {
    if (!target || !target.alive) return 0;
    let power = flatPower;
    if (power === null) {
      const apPow = computeApplyPower(caster?.effectiveStats || caster?.baseStats || {}, 'magic', false);
      const tCon = Number((target.effectiveStats || target.baseStats)?.CON) || 0;
      const ksBonus = (caster && this.hasKeystone(caster, 'ks_cha')) ? 8 : 0;
      power = Math.round((50 + apPow + tCon * 0.15) * k) + ksBonus;
    }
    let cleared = 0;
    if (target.debuffPools) {
      for (const [dk, dp] of Object.entries(target.debuffPools)) {
        dp.cur = Math.max(0, dp.cur - power);
        if (dp.cur <= 0) {
          delete target.debuffPools[dk];
          target[dk] = 0;
          if (dk === 'frost') target.freeze = 0;
          cleared++;
        }
      }
    }
    const legacyKeys = flatPower === null
      ? ['stun', 'freeze', 'frost', 'root', 'burn', 'bleed', 'poison', 'armorBreak', 'vulnerable', 'slowTurns', 'weaken', 'grievous', 'resShred']
      : ['frost', 'armorBreak', 'vulnerable', 'slowTurns', 'weaken', 'grievous', 'resShred'];
    for (const lk of legacyKeys) {
      if (!(target[lk] > 0) || target.debuffPools?.[lk]) continue;
      if (flatPower === null) {
        const isHard1 = (lk === 'stun' || lk === 'freeze' || lk === 'root');
        if (power >= 100 || isHard1) { target[lk] = 0; cleared++; }
        else { target[lk] = Math.max(0, target[lk] - 1); cleared++; }
        if (lk === 'frost' && target[lk] === 0) target.freeze = 0;
      } else if (power >= 50) {
        target[lk] = Math.max(0, target[lk] - 1);
        cleared++;
      }
    }
    if (flatPower === null && target.stalkMarkBy) {
      const marker = this.getUnit(target.stalkMarkBy);
      if (marker && marker.pendingTeleport?.kind === 'stalk' && marker.pendingTeleport.targetId === target.id) {
        marker.pendingTeleport = null;
      }
      target.stalkMarkBy = null;
      target.stalkBountyBy = null;
      cleared++;
    }
    if (this.gambitStats && cleared > 0) this.gambitStats.purifies += cleared;
    return cleared;
  },

  payFreezeBreakIfNeeded(actor, baseApCost, sk = null) {
    if (actor.freeze > 0 && baseApCost > 0) {
      if (!this.canAffordAp(actor, baseApCost + 1, sk)) return false;
      this.spendAp(actor, 1, null);
      actor.freeze = 0;
      actor.frost = 0;
      if (actor.debuffPools?.frost) delete actor.debuffPools.frost;
      this.addPopup(actor, '強制破冰!', '#91d5ff');
      this.log(`🧊 ${actor.name} 額外消耗 1 AP 強制破冰，解除【冰凍】與【結霜】！`);
    }
    return this.canAffordAp(actor, baseApCost, sk);
  },
};

export function installCombatPoolMethods(BattleSessionClass) {
  Object.assign(BattleSessionClass.prototype, COMBAT_POOL_METHODS);
}
