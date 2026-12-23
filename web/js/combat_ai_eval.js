/**
 * Gate Tactics Arena — L2/L3 Utility AI Evaluation, Squad Blackboard & Threat Matrix Module
 * Extracted from combat_engine.js (Batch D modularization, 0 behavior change).
 */
import { HEX_DIRS, coordKey, hexDistance, hexDirectionIndex, effectiveRange } from './hex_engine.js';

export const COMBAT_AI_EVAL_METHODS = {
  refreshFocusTarget(faction) {
    const tac = this.squadTactics[faction];
    if (!tac) return null;
    if (tac.policy === 'max_damage') {
      tac.focusTargetId = null;
      tac.focusCycle = this.cycleNum;
      return null;
    }
    const existing = tac.focusTargetId ? this.getUnit(tac.focusTargetId) : null;
    if (existing && existing.alive && existing.stealth === 0 && tac.focusCycle === this.cycleNum) {
      return existing.id;
    }
    const foes = this.units.filter(u => u.alive && u.faction !== faction && u.stealth === 0);
    if (foes.length === 0) { tac.focusTargetId = null; return null; }
    const realFoes = foes.filter(f => !(f.isSummon && f.stance !== 'guard'));
    const pool = realFoes.length > 0 ? realFoes : foes;
    const effHp = u => (u.hp + (u.shield || 0)) * (u.isSummon && f_not_guard(u) ? 1.35 : 1.0);
    function f_not_guard(u) { return u.stance !== 'guard'; }
    const hasSupportTag = u => (u.skills || []).some(s => s.kind === 'utility_spell' && (s.heal_base_mult || s.heal_max_hp_pct || s.shield_max_hp_pct || s.pull_ctb || s.purify));

    const pickByPol = (pol) => {
      if (!pol || pol === 'none' || pol === 'max_damage') return null;
      if (pol === 'focus_fighter') {
        const melees = pool.filter(f => (f.skills || []).some(s => (s.range || 1) <= 2 && s.kind === 'attack_skill') || f.behaviorMode === 'vanguard' || f.behaviorMode === 'flank');
        if (melees.length === 0) return null;
        const scoreFighter = f => {
          let th = (f.derived?.phys_atk || 20) * 1.5 - ((f.derived?.phys_def || 20) + (f.derived?.mag_def || 20)) * 0.4;
          if (f.stance === 'guard' || f.stance === 'shield_brace' || f.behaviorMode === 'hold_line') th *= 0.6;
          return th;
        };
        return [...melees].sort((a, b) => scoreFighter(b) - scoreFighter(a))[0];
      }
      if (pol === 'focus_support') {
        const sups = pool.filter(hasSupportTag);
        return sups.length > 0 ? [...sups].sort((a, b) => effHp(a) - effHp(b))[0] : null;
      }
      if (pol === 'focus_dps') {
        const casters = pool.filter(f => f.casting || f.charging);
        const maxAtk = u => Math.max(u.derived?.phys_atk || 0, u.derived?.mag_atk || 0);
        if (casters.length > 0) return [...casters].sort((a, b) => maxAtk(b) - maxAtk(a))[0];
        return [...pool].sort((a, b) => {
          const diff = maxAtk(b) - maxAtk(a);
          if (diff !== 0) return diff;
          const ha = this.map.tiles.get(coordKey(a.coord))?.height || 0;
          const hb = this.map.tiles.get(coordKey(b.coord))?.height || 0;
          return hb !== ha ? hb - ha : (a.shield || 0) - (b.shield || 0);
        })[0];
      }
      return null;
    };
    const chosen = pickByPol(tac.policy) || pickByPol(tac.policy2) || [...pool].sort((a, b) => effHp(a) - effHp(b))[0];
    tac.focusTargetId = chosen ? chosen.id : null;
    tac.focusCycle = this.cycleNum;
    return tac.focusTargetId;
  },

  getFocusBonus(actor, target) {
    const tac = this.squadTactics[actor.faction];
    if (!tac || !tac.focusTargetId || !target || target.id !== tac.focusTargetId) return 0;
    const m = actor.behaviorMode;
    if (m === 'flank' || m === 'snipe' || m === 'kite') return 54;
    if (m === 'vanguard') return 45;
    return 18;
  },

  assessUnitRisk(u, refActor = null, customCoord = null) {
    if (!u || !u.alive) return { ratio: 0, level: 'safe', incoming: 0, will_break_shield: false, in_red_zone: false };
    const isSelfEval = !!(refActor && refActor.id === u.id);
    const coord = customCoord || u.coord;
    if (!customCoord) {
      if (this._riskCacheTurn !== this.turnCount) {
        this._riskCacheTurn = this.turnCount;
        this._riskCache = new Map();
      }
      const ck = `${u.id}:${isSelfEval ? 1 : 0}`;
      if (this._riskCache.has(ck)) return this._riskCache.get(ck);
    }

    const uTile = this.map.tiles.get(coordKey(coord));
    const uHeight = uTile?.height || 0;
    const uSpd = Math.max(30, u.derived?.ctb_speed || 100);
    const tWindow = isSelfEval ? (1120 / uSpd) : ((u.ctb || 0) / uSpd);
    const foes = this.units.filter(e => e.alive && e.faction !== u.faction && (e.stun || 0) <= 0);
    const allies = this.units.filter(a => a.alive && a.faction === u.faction);
    const inRedZone = this.isInLethalRedZone(coord, u.faction);

    const physDef = Math.max(0, u.derived?.phys_def || 0);
    const magDef = Math.max(0, u.derived?.mag_def || 0);
    const tough = Math.min(0.65, (u.derived?.toughness_pct || 0) / 100);
    const vulnMult = (1 + ((u.vulnerable > 0 ? (u.vulnPct || 15) : 0) / 100)) * (u.poiseLockedZero ? 1.10 : 1.0);
    const baseDodge = Math.min(0.75, Math.max(0, (u.derived?.dodge_pct || 0) / 100));
    const baseBlock = Math.min(0.75, Math.max(0, (u.derived?.block_pct || 0) / 100));
    const blockDR = 0.40;

    let incoming = 0;
    let incomingPhys = 0;
    let incomingMag = 0;
    for (const e of foes) {
      const eSpd = Math.max(30, e.derived?.ctb_speed || 100);
      const tE = (e.ctb || 0) / eSpd;
      const lockedOnU = !!(e.casting && e.casting.targetId === u.id);
      if (!lockedOnU && tE >= tWindow) continue;

      const eTile = this.map.tiles.get(coordKey(e.coord));
      const eHeight = eTile?.height || 0;
      const moveHex = Math.floor((e.derived?.move_points || 6) / 2);
      const dist = hexDistance(e.coord, coord);

      let bestRaw = 0;
      let isMag = false;
      let isSureHit = false;
      const eSkills = (e.skills || []).filter(s => (s.kind === 'attack_skill' || s.kind === 'offensive_spell') && !(e.cds?.[s.id] > 0));
      const basicRange = e.weaponRange || 1;
      const effBasicR = basicRange > 1 ? effectiveRange(basicRange, eHeight, uHeight) : 1;
      if (dist <= moveHex + effBasicR) {
        const staffMag = this.getUnitWeaponType(e) === 'staff';
        bestRaw = staffMag ? (e.derived?.mag_atk || 20) : (e.derived?.phys_atk || 20);
        isMag = staffMag;
      }
      for (const sk of eSkills) {
        const baseR = Math.max(1, sk.range || 1);
        const effR = baseR > 1 ? effectiveRange(baseR, eHeight, uHeight) : 1;
        if (dist > moveHex + effR) continue;
        const mag = sk.kind === 'offensive_spell';
        const raw = (mag ? (e.derived?.mag_atk || 20) : (e.derived?.phys_atk || 20)) * (sk.mult || 1.0);
        if (raw > bestRaw) {
          bestRaw = raw;
          isMag = mag;
          isSureHit = sk.id === 'sk_404_5' || sk.id === 'sk_421_4';
        }
      }
      if (bestRaw <= 0) continue;

      const eTotAp = (e.ap || 0) + (e.specialAp?.length || 0);
      if (eTotAp >= 4) bestRaw *= 1.25;

      const pen = isMag ? ((e.derived?.mag_pen_pct || 0) / 100) : ((e.derived?.phys_pen_pct || 0) / 100);
      const effDef = (isMag ? magDef : physDef) * (1 - Math.min(0.60, pen));
      const drMult = (100 / (100 + effDef)) * (1 - tough);

      const acc = (e.derived?.accuracy_pct || 0) / 100;
      const effDodge = isSureHit ? 0 : Math.min(1.0, Math.max(0, baseDodge - acc));
      const avoidMult = isSureHit
        ? 1.0
        : (isMag
          ? Math.max(0.35, Math.min(1.0, 1 - 0.5 * effDodge))
          : Math.max(0.35, Math.min(1.0, 1 - 0.5 * (1 - (1 - effDodge) * (1 - baseBlock * blockDR)))));

      let wFocus = 1.0;
      if (!lockedOnU && !inRedZone && allies.length > 1) {
        const reachableAllies = allies.filter(a => hexDistance(e.coord, a.coord) <= moveHex + Math.max(effBasicR, 3));
        if (reachableAllies.length > 1) {
          const minD = Math.min(...reachableAllies.map(a => hexDistance(e.coord, a.coord)));
          wFocus = dist <= minD ? 0.85 : 0.55;
        }
      }
      const estE = bestRaw * drMult * vulnMult * avoidMult * wFocus;
      incoming += estE;
      if (isMag) incomingMag += estE;
      else incomingPhys += estE;
    }

    const statusResMult = 1 - Math.min(0.75, (u.derived?.status_res || 0) / 100);
    let nextDot = 0;
    if ((u.bleed || 0) > 0) nextDot += (u.maxHp || 100) * 0.05 * statusResMult;
    if ((u.poison || 0) > 0) nextDot += (u.maxHp || 100) * Math.min(0.15, u.poison * 0.015) * statusResMult;
    if ((u.burn || 0) > 0) nextDot += (u.maxHp || 100) * 0.05 * statusResMult;
    incoming += nextDot;

    const pool = Math.max(1, (u.hp || 0) + (u.shield || 0));
    const ratio = incoming / pool;
    const level = ratio >= 0.85 ? 'lethal' : ratio >= 0.45 ? 'high' : (ratio >= 0.15 || inRedZone) ? 'moderate' : 'safe';
    const res = {
      ratio,
      level,
      incoming,
      incomingPhys,
      incomingMag,
      will_break_shield: (u.shield || 0) > 0 && incoming >= u.shield,
      in_red_zone: inRedZone,
    };
    if (!customCoord && this._riskCache) this._riskCache.set(`${u.id}:${isSelfEval ? 1 : 0}`, res);
    return res;
  },

  knockbackCanCollide(actor, target, kbDist = 2) {
    if (!actor || !target || this.hasKeystone(actor, 'ks_str')) return false;
    const dirIdx = hexDirectionIndex(actor.coord, target.coord);
    const dir = HEX_DIRS[dirIdx] || HEX_DIRS[0];
    const startH = this.map.tiles.get(coordKey(target.coord))?.height || 0;
    const occ = this.getOccupiedKeys(target.id);
    let cur = { ...target.coord };
    for (let step = 1; step <= kbDist; step++) {
      const nxt = { q: cur.q + dir.q, r: cur.r + dir.r, s: cur.s + dir.s };
      const nt = this.map.tiles.get(coordKey(nxt));
      if (!nt || nt.terrain === 'wall' || (nt.height || 0) >= startH + 2) return true;
      if (occ.has(coordKey(nxt))) return true;
      if ((nt.height || 0) < startH) return true;
      cur = nxt;
    }
    return false;
  },

  getEffectiveRisk(actor, foes = null, riskOverride = null) {
    const RISK_BASE = { vanguard: 0.2, hold_line: 0.4, snipe: 1.0, flank: 1.2, kite: 1.3, support: 1.5 };
    const M_DISC = { reckless: 0.6, tactical: 1.0, cautious: 1.4 };
    const M_RISK = { safe: 0.6, moderate: 1.0, high: 1.5, lethal: 2.0 };
    const R_FLOOR = { safe: 0.0, moderate: 0.0, high: 0.8, lethal: 1.2 };
    const rBase = RISK_BASE[actor.behaviorMode] ?? 0.6;
    const disc = actor.survivalDiscipline || 'tactical';
    const rStatic = rBase * (M_DISC[disc] ?? 1.0);
    const rk = riskOverride || this.assessUnitRisk(actor, actor);
    const tier = rk.level || 'safe';
    const inCrisis = rk.ratio >= 0.45 || rk.in_red_zone;
    let finalR = disc === 'reckless'
      ? rStatic * (M_RISK[tier] ?? 1.0)
      : Math.max(R_FLOOR[tier] ?? 0, rStatic * (M_RISK[tier] ?? 1.0));
    if (this.isEmergencySubstituteReady(actor)) finalR *= 0.65;
    const abandonMin = disc === 'reckless' ? -30 : (disc === 'cautious' ? 15 : (inCrisis ? 15 : 0));
    return { R: finalR, abandonMin, inCrisis, risk: rk, disc };
  },

  getEnemyThreatMatrix(faction) {
    if (this._threatMatTurn !== this.turnCount) {
      this._threatMatTurn = this.turnCount;
      this._threatMatCache = new Map();
    }
    if (this._threatMatCache.has(faction)) return this._threatMatCache.get(faction);
    const allies = this.units.filter(u => u.alive && u.faction === faction && !u.isSummon);
    const foes = this.units.filter(u => u.alive && u.faction !== faction && (u.stun || 0) <= 0);
    const allyRisks = new Map();
    let teamRiskBefore = 0;
    for (const a of allies) {
      const rk = this.assessUnitRisk(a, null);
      allyRisks.set(a.id, rk);
      teamRiskBefore += Math.min(1.50, rk.ratio);
    }
    const contrib = new Map();
    const maxWeight = new Map();
    for (const e of foes) {
      const cMap = new Map();
      let mw = 0.2;
      const eAtk = Math.max(e.derived?.phys_atk || 20, e.derived?.mag_atk || 20);
      const eTotAp = (e.ap || 0) + (e.specialAp?.length || 0);
      const apMult = eTotAp >= 4 ? 1.25 : 1.0;
      const moveHex = Math.floor((e.derived?.move_points || 6) / 2);
      const maxR = Math.max(e.weaponRange || 1, ...(e.skills || []).map(s => s.range || 1));
      for (const a of allies) {
        const d = hexDistance(e.coord, a.coord);
        if (d > moveHex + maxR + 1 && !(e.casting && e.casting.targetId === a.id)) continue;
        const pool = Math.max(1, (a.hp || 0) + (a.shield || 0));
        const avgDef = ((a.derived?.phys_def || 0) + (a.derived?.mag_def || 0)) * 0.5;
        const est = eAtk * apMult * (100 / (100 + avgDef)) * (1 - Math.min(0.6, (a.derived?.toughness_pct || 0) / 100));
        const ratioHit = est / pool;
        cMap.set(a.id, est);
        if (ratioHit > mw) mw = ratioHit;
      }
      contrib.set(e.id, cMap);
      maxWeight.set(e.id, Math.max(0.2, Math.min(1.5, mw)));
    }
    const mat = { allies, allyRisks, teamRiskBefore, contrib, maxWeight };
    this._threatMatCache.set(faction, mat);
    return mat;
  },

  scoreSupportSkillDeltaRisk(actor, ally, sk) {
    if (!ally || !ally.alive || !sk) return -999;
    const rk = this.assessUnitRisk(ally, actor);
    const pool = Math.max(1, (ally.hp || 0) + (ally.shield || 0));
    const isShield = !!(sk.shield_max_hp_pct || sk.shield_base_mult || sk.shield_val);
    const isHeal = !!(sk.heal_base_mult || sk.heal_max_hp_pct);
    const isHot = !!sk.lifeBloom;
    const hpPct = (ally.hp || 0) / Math.max(1, ally.maxHp || 1);

    if (isHeal && !isShield && !isHot && !sk.overflowShield && !sk.holyWardPurifyShield && hpPct >= 0.95) return -60;

    if (sk.holyWardPurifyShield) {
      const wp = ally.buffPools?.holyWard;
      if (wp && wp.max > 0 && wp.cur / wp.max >= 0.50) return -80;
      const foes = this.units.filter(f => f.alive && f.faction !== actor.faction);
      const hasHardOrGriev = foes.some(f => (f.skills || []).some(fs => fs.stun_turns || fs.freeze_turns || fs.grievous_turns));
      const hasAnyNeg = hasHardOrGriev || foes.some(f => (f.skills || []).some(fs => fs.bleed_turns || fs.poison_turns || fs.burn_turns || fs.frost_turns || fs.weaken_turns || fs.vulnerable_turns));
      if (!hasAnyNeg) return -80;
      return (hasHardOrGriev ? 40 : 22) + (rk.ratio >= 0.45 ? 12 : 0);
    }

    let addedPool = 0;
    let effHeal = 0;
    const nextIncoming = rk.incoming;
    if (isShield) {
      const hs = (actor.derived?.heal_shield_pct || 100) / 100;
      addedPool += (sk.shield_max_hp_pct ? ally.maxHp * sk.shield_max_hp_pct : (sk.shield_val || 60)) * hs;
    }
    if (isHeal && !isHot) {
      const hs = (actor.derived?.heal_shield_pct || 100) / 100;
      const rawH = (sk.heal_max_hp_pct ? ally.maxHp * sk.heal_max_hp_pct : 80 * (sk.heal_base_mult || 0.9)) * hs;
      effHeal = Math.min(Math.max(0, ally.maxHp - ally.hp), rawH);
      addedPool += effHeal;
    }
    if (sk.physDrOnly && rk.incomingPhys <= 1 && rk.incomingMag > 10) return -40;
    if (sk.magDrOnly && rk.incomingMag <= 1 && rk.incomingPhys > 10) return -40;

    const afterRatio = nextIncoming / Math.max(1, pool + addedPool);
    if (rk.ratio >= 1.30 && afterRatio >= 1.00 && !sk.invuln && !sk.taunt) return -45;

    const deltaRisk = Math.max(0, Math.min(1.50, rk.ratio) - Math.min(1.50, afterRatio));
    let score = Math.round(deltaRisk * 80);
    if ((rk.ratio >= 0.85 && afterRatio < 0.85) || (rk.will_break_shield && isShield && (ally.casting || ally.charging))) {
      score += 25;
    }
    if (effHeal > 0) score += Math.round((effHeal / Math.max(1, ally.maxHp)) * 30);
    return score;
  },

  computeCtbOpportunityCost(actor, sk, target, willKillOrCc = false) {
    if (!actor || !sk) return 0;
    const isBasic = sk.id === 'basic_attack' || sk.kind === 'basic_attack';
    const isStaffBasic = isBasic && this.getUnitWeaponType(actor) === 'staff';
    const apEff = isBasic ? (this.getBasicAttackApCost(actor) || 0) : (sk.ap || 1);
    let deltaDelay = 0;
    if (sk.noBackswing || (sk.id === 'sk_405_1' && sk.zoneNoBackswing && (this.groundZones || []).some(z => z.faction === actor.faction && hexDistance(actor.coord, z.centerCoord) <= z.radius))) {
      deltaDelay = 0;
    } else if (isStaffBasic) {
      deltaDelay = 60;
    } else if (isBasic) {
      deltaDelay = 120;
    } else if (sk.halfBackswing) {
      deltaDelay = apEff * 60;
    } else {
      deltaDelay = apEff * 120;
    }
    if (deltaDelay <= 0) return 0;

    const spd = Math.max(30, actor.derived?.ctb_speed || 100);
    const ctbIdle = 1000 + (actor.turnBackswingAccum || 0);
    const tIdle = ctbIdle / spd;
    const tAct = (ctbIdle + deltaDelay) / spd;
    const baseTempoCost = Math.round((deltaDelay / spd) * 15);

    const mat = this.getEnemyThreatMatrix(actor.faction);
    const rEff = this.getEffectiveRisk(actor).R;
    let overtakePen = 0;
    for (const e of this.units) {
      if (!e.alive || e.faction === actor.faction || (e.stun || 0) > 0) continue;
      if (willKillOrCc && target && e.id === target.id) continue;
      const eSpd = Math.max(30, e.derived?.ctb_speed || 100);
      const tE = (e.ctb || 0) / eSpd;
      if (tE >= tIdle && tE < tAct) {
        let tw = mat.maxWeight.get(e.id) || 0.3;
        if (e.casting || e.charging) tw *= 1.2;
        overtakePen += Math.round(tw * 35) * Math.max(0.5, rEff);
      }
    }
    return Math.round(baseTempoCost + overtakePen);
  },

  computeApOpportunityCost(actor, cost, sk) {
    if (!actor || cost <= 0) return 0;
    let rem = cost;
    let weightedSum = 0;
    const specAvail = this.getAvailableSpecialApCount(actor, sk);
    const specUse = Math.min(rem, specAvail);
    weightedSum += specUse * 0.15;
    rem -= specUse;

    const buckets = Array.isArray(actor.apBuckets) ? [...actor.apBuckets] : [0, 0, actor.ap || 0];
    const b0 = buckets[0] || 0, b1 = buckets[1] || 0, b2 = buckets[2] || 0;
    const medGain = (actor.meditateTurns || 0) > 0 ? (actor.meditateApPerTurn || 2) : 0;
    const apCap = medGain > 0 ? 8 : 6;
    let overflowB1 = Math.max(0, (b1 + b2 + 3 + medGain) - apCap);

    const ultInfo = this.getUltimateReserveInfo(actor, sk?.id);
    const keepSurv = ultInfo ? ultInfo.keepSurvivingAp : 0;
    const cdLeft = ultInfo ? ultInfo.cdLeft : 0;
    const curSurv = (cdLeft <= 1 ? b1 : 0) + b2;
    let survLeft = curSurv;

    const takeB0 = Math.min(rem, b0);
    weightedSum += takeB0 * 0.20;
    rem -= takeB0;

    if (rem > 0) {
      const takeB1 = Math.min(rem, b1);
      for (let i = 0; i < takeB1; i++) {
        let w = overflowB1 > 0 ? 0.20 : 0.65;
        if (overflowB1 > 0) overflowB1--;
        if (cdLeft <= 1 && survLeft - 1 < keepSurv) w *= 2.2;
        if (cdLeft <= 1) survLeft--;
        weightedSum += w;
      }
      rem -= takeB1;
    }
    if (rem > 0) {
      const takeB2 = Math.min(rem, b2);
      for (let i = 0; i < takeB2; i++) {
        let w = 1.00;
        if (survLeft - 1 < keepSurv) w *= 2.2;
        survLeft--;
        weightedSum += w;
      }
    }
    let apCost = Math.round(weightedSum * 18);
    const univSpent = Math.max(0, cost - specUse);
    if (this.hasPersonality(actor, '游刃有餘') && (actor.ap || 0) >= 1 && (actor.ap - univSpent) <= 0) {
      apCost += 12;
    }
    return apCost;
  },

  computeUnifiedActionGain(actor, target, sk, destCoord, targetPool) {
    const isSpell = sk.kind === 'offensive_spell';
    const estRaw = (isSpell ? (actor.derived?.mag_atk || 20) : (actor.derived?.phys_atk || 20)) * (sk.mult || 1.0);
    const tgtDef = isSpell ? (target.derived?.mag_def || 0) : (target.derived?.phys_def || 0);
    const estDmg = estRaw * (100 / (100 + Math.max(0, tgtDef))) * (1 - Math.min(0.6, (target.derived?.toughness_pct || 0) / 100));
    const pool = Math.max(1, (target.hp || 0) + (target.shield || 0));
    const hitRate = Math.max(0.1, Math.min(1.0, (100 + (actor.derived?.accuracy_pct || 0) - (target.derived?.dodge_pct || 0)) / 100));
    const expDmg = estDmg * hitRate;
    const confirmedKill = estDmg >= pool && hitRate >= 0.80;

    const aoeHits = sk.aoe_radius ? this.countAoeHits(sk.aoe_center_self ? destCoord : target.coord, sk.aoe_radius, targetPool) : 1;
    let dmgVal = Math.round(Math.min(1.0, expDmg / pool) * 70) + (confirmedKill ? 35 : 0);
    if (aoeHits > 1) dmgVal += (aoeHits - 1) * Math.round(Math.min(0.8, (expDmg * 0.75) / pool) * 55);

    const mat = this.getEnemyThreatMatrix(actor.faction);
    const willNeutralize = confirmedKill || !!(sk.stun_turns || (target.casting && (sk.knockback || sk.pull)));
    const willSoftMit = !willNeutralize && !!(sk.stagger || sk.weaken_turns || sk.id === 'sk_403_3' || sk.dispel);
    let deltaTeamRisk = 0;
    if (willNeutralize || willSoftMit) {
      const eMap = mat.contrib.get(target.id);
      if (eMap) {
        const factor = willNeutralize ? 1.0 : 0.35;
        for (const a of mat.allies) {
          const cDmg = eMap.get(a.id) || 0;
          if (cDmg <= 0) continue;
          const rk = mat.allyRisks.get(a.id);
          if (!rk) continue;
          const aPool = Math.max(1, (a.hp || 0) + (a.shield || 0));
          const afterR = Math.max(0, rk.incoming - cDmg * factor) / aPool;
          deltaTeamRisk += Math.max(0, Math.min(1.50, rk.ratio) - Math.min(1.50, afterR));
        }
      }
    }
    const threatRemoval = Math.round(deltaTeamRisk * 80);

    let utility = 0;
    if (this.hasAnyStance(target) && (sk.stance_break || sk.stance_bonus_mult)) utility += 25;
    if (target.poiseLockedZero || ((target.poise || 0) <= (target.maxPoise || 100) * 0.35 && (sk.stagger || sk.innate_bonus_mult))) utility += 20;
    if ((sk.armor_break_turns || sk.id === 'sk_404_3') && !(target.vulnerable > 0)) utility += 18;
    if (target.isSummon && targetPool.some(f => !f.isSummon)) utility -= 16;

    return {
      actionGain: dmgVal + threatRemoval + utility + this.getFocusBonus(actor, target),
      confirmedKill,
      willNeutralize,
    };
  },
};

export function installCombatAiEvalMethods(BattleSessionClass) {
  Object.assign(BattleSessionClass.prototype, COMBAT_AI_EVAL_METHODS);
}
