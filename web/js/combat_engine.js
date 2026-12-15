/**
 * Gate Tactics Arena — Pure JS CTB 5v5 Auto-Battle Engine
 * Supports persistent HP/MP across stages, editable Gambit rules,
 * step-by-step hex movement animation events, physical lunge/recoil/knockback,
 * and per-unit battle telemetry.
 */
import {
  HEX_DIRS,
  coordKey,
  effectiveRange,
  facingMultiplier,
  findReachableTiles,
  hasDirectLoS,
  hexDirectionIndex,
  hexDistance,
  offsetToCube,
} from './hex_engine.js';
import { CORE_KEYSTONES, applySkillBranches } from './skills_talents.js';
import { resolveSkillVfx } from './skill_vfx_map.js';
import {
  getDefaultUnitTactics,
  getReserveApTarget,
  isSkillUsableWithWeapon,
} from './formulas.js';

const CTB_TRACK = 1000;
const PASSIVE_PULL = 80;

export class BattleSession {
  constructor(hmap, units, options = {}) {
    this.map = hmap;
    this.options = options;
    this.seed = Number.isFinite(Number(options.seed))
      ? (Number(options.seed) >>> 0)
      : ((Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0);
    this._rngState = this.seed || 1;
    this.rand = () => {
      let t = (this._rngState += 0x6d2b79f5);
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    this.groundObjects = []; // { id, kind: 'axe'|'trap'|'crystal_wall', ownerId, faction, coord, col, row, expiresCycle, power }
    this.groundZones = [];   // { id, kind, ownerId, faction, centerCoord, col, row, radius, expiresCycle, power, reflectUsed, shotsCycle, shotsCount }
    this.soulLinks = [];     // { casterId, targetId, apResonance, ctbShare, longRange, shareBonus, dmgBonus }
    const hasBossOrElite = units.some(u => u.faction === 'enemy' && (u.boss || options.nodeType === 'elite' || options.nodeType === 'boss' || options.nodeType === 'ghost'));
    this.squadTactics = {
      ally: {
        policy: options.allySquadPolicy || 'focus_dps',
        tempo: options.allySquadTempo || 'steady',
        focusTargetId: null,
        focusCycle: 0,
      },
      enemy: {
        policy: options.enemySquadPolicy || (hasBossOrElite ? 'focus_support' : 'max_damage'),
        tempo: options.enemySquadTempo || 'steady',
        focusTargetId: null,
        focusCycle: 0,
      },
    };
    this.nodeType = options.nodeType || 'battle';
    this.standbyPool = [];
    this.units = units.map(u => {
      const startHp = typeof u.hp === 'number' ? Math.min(u.derived.max_hp, Math.max(1, u.hp)) : u.derived.max_hp;
      const startMp = typeof u.curMp === 'number' ? Math.min(u.derived.max_mp, Math.max(0, u.curMp)) : u.derived.max_mp;
      const floorNum = options.floor || 1;
      const isT1Beast = u.faction === 'enemy' && !u.boss && !u.elite && floorNum === 1 && (options.nodeType === 'battle' || options.nodeType === 'normal');
      const defTac = getDefaultUnitTactics(u.behaviorMode || 'vanguard');
      let unitFlags;
      if (isT1Beast) {
        unitFlags = { dodge_lethal_zone: false, avoid_guard_and_hazards: false, bodyguard_squishy: false, priority_interrupt_break: false, prefer_backstab: false, los_courtesy_and_cover: false };
      } else {
        unitFlags = { ...defTac.tacticFlags, ...(u.tacticFlags || {}) };
        if (u.faction === 'enemy' && (u.elite || u.boss || floorNum >= 2)) {
          unitFlags.dodge_lethal_zone = true;
          unitFlags.priority_interrupt_break = true;
          if (u.behaviorMode === 'flank' || String(u.id || '').includes('chihuahua') || String(u.id || '').includes('rogue')) {
            unitFlags.prefer_backstab = true;
          }
          if (u.behaviorMode === 'hold_line' || String(u.id || '').includes('axolotl') || String(u.id || '').includes('knight_boar')) {
            unitFlags.bodyguard_squishy = true;
          }
        }
      }
      return {
        ...u,
        survivalDiscipline: u.survivalDiscipline || (isT1Beast ? 'reckless' : defTac.survivalDiscipline),
        idleAction: u.idleAction || (isT1Beast ? 'basic_attack' : defTac.idleAction),
        tacticFlags: unitFlags,
        inStandby: false,
        standbyElapsed: 0,
        standbyStartCycle: 0,
        healedCycle: 0,
        healedCountThisCycle: 0,
        staggerCycle: 0,
        staggerAccumThisCycle: 0,
        alive: startHp > 0,
        hp: startHp,
        maxHp: u.derived.max_hp,
        ctb: Math.max(0, CTB_TRACK - Math.min(250, u.derived?.opening_ctb_pull || 0)),
        ap: 3,
        curMp: startMp,
        maxMp: u.derived.max_mp,
        cds: {},
        shield: 0,
        burn: 0,
        bleed: 0,
        bleedPower: 0,
        poison: 0,
        poisonUnitDmg: 10,
        frost: 0,
        frostMult: 1.0,
        freeze: 0,
        root: 0,
        physicalRoot: 0,
        ccAdapt: 0,
        ccQuietTurns: 0,
        statusApplyPower: {},
        lastActionKind: null,
        counterEmpowered: false,
        highgroundUsedThisTurn: false,
        chosenUsedThisTurn: false,
        fleeTurnsLeft: u.behaviorMode === 'flee' ? 4 : 0,
        dummyPassive: !!u.dummyPassive,
        dummyCastLoop: !!u.dummyCastLoop,
        stun: 0,
        armorBreak: 0,
        vulnerable: 0,
        slowTurns: 0,
        slowPct: 0,
        tempoBroken: 0,
        movePenalty: 0,
        martyrPool: 0,
        movedThisTurn: false,
        hitPullAccum: 0,
        absorbPullAccum: 0,
        insightUsedCycle: 0,
        insightTargetId: null,
        insightBlockCharges: 2,
        blockedSkillsThisTurn: new Set(),
        mindEyeTargetId: null,
        mindEyeTurns: 0,
        stalkMarkBy: null,
        stalkBonusTargetId: null,
        foresightUsedCycle: 0,
        luckyGrazeUsed: false,
        quickExitReady: false,
        stealth: 0,
        stance: null,
        charging: null,
        casting: null,
        stats: {
          dmgDealt: 0,
          dmgTaken: 0,
          healDone: 0,
          shieldDone: 0,
          kills: 0,
          turnsActed: 0,
          skillsUsed: {},
        },
      };
    });

    // Apply opening event modifiers & personality opening bonuses
    for (const u of this.units) {
      if (this.hasPersonality(u, '冷靜佈局')) u.ctb = Math.max(0, u.ctb - 80);
      if (u.faction === 'ally') {
        if (options.allyFirstStrike) u.ctb = Math.max(0, u.ctb - (options.nodeType === 'ghost' || options.nodeType === 'replay' ? 190 : 200));
        if (typeof options.allyCtbBonus === 'number' && options.allyCtbBonus !== 0) u.ctb = Math.max(0, u.ctb + options.allyCtbBonus);
        if (options.allyAmbushPenalty && options.nodeType !== 'ghost' && options.nodeType !== 'replay') u.ctb += 250;
        if (options.allyBleed > 0) u.bleed = Math.max(u.bleed, options.allyBleed);
        if (options.allyPoison > 0) u.poison += options.allyPoison;
        if (options.allyVulnerable > 0) {
          u.vulnerable = Math.max(u.vulnerable || 0, options.allyVulnerable);
          u.vulnPct = Math.max(u.vulnPct || 0, 15);
        }
      } else {
        if (options.allyAmbushPenalty && (options.nodeType === 'ghost' || options.nodeType === 'replay')) u.ctb = Math.max(0, u.ctb - 190);
        if (typeof options.enemyCtbBonus === 'number' && options.enemyCtbBonus !== 0) u.ctb = Math.max(0, u.ctb + options.enemyCtbBonus);
        if (options.enemyRootPoison) {
          u.root = 1;
          u.poison += 2;
        }
        if (options.constructionBomb) {
          u.ctb += 100;
        }
      }
    }
    if (options.constructionBomb) {
      for (const tile of this.map.tiles.values()) {
        if (tile.terrain === 'fragile') {
          tile.terrain = 'plain';
          tile.height = 0;
        }
      }
    }

    // Campfire Rest Map: permanent 7-hex burning hearth at center (7, 6), radius <= 1
    if (this.map?.campfire_center) {
      const cc = this.map.campfire_center;
      const cCoord = offsetToCube(cc.col, cc.row);
      this.groundZones.push({
        id: 'gz_campfire_hearth',
        kind: 'burning',
        ownerId: null,
        faction: 'neutral',
        centerCoord: cCoord,
        col: cc.col,
        row: cc.row,
        radius: cc.radius ?? 1,
        expiresCycle: 999,
        power: 0,
      });
    }
    this.patrolReinforcedCycles = new Set();
    this.turnCount = 0;
    this.cycleClock = 0;
    this.cycleNum = 1;
    this.logs = [];
    this.cycleLogs = {};
    this.popups = [];
    this.animQueue = []; // Consumed by app.js for physical movement & lunge playback
    this.winner = null;
    this.activeUnitId = null;
    // 04.【帝王引擎】& Monster Variant Opening Shields
    for (const u of this.units) {
      if (!u.alive) continue;
      if (this.hasPersonality(u, '帝王引擎')) {
        let cnt = 0;
        for (const f of this.units) {
          if (f.alive && f.faction !== u.faction && hexDistance(u.coord, f.coord) <= 4) {
            f.weaken = Math.max(f.weaken || 0, 1);
            cnt++;
          }
        }
        if (cnt > 0) this.log(`👑 ${u.name} 發動【帝王引擎】震懾周圍 ${cnt} 名敵軍（1 輪虛弱 -15% 傷）！`);
      }
      const ve = u.variant?.effect;
      if (ve === 'open_aegis_15') {
        const mates = this.units.filter(a => a.alive && a.faction === u.faction).sort((a, b) => a.maxHp - b.maxHp).slice(0, 3);
        if (!mates.includes(u)) mates[0] = u;
        for (const m of mates) {
          const sh = Math.round(m.maxHp * 0.15);
          m.shield = Math.max(m.shield || 0, sh);
        }
      } else if (ve === 'open_shield_12') {
        u.shield = Math.max(u.shield || 0, Math.round(u.maxHp * 0.12));
      }
      // Elite Signature【六眼術式感知】(五條狗): Opening 25% MaxHP cursed shield (displacement immunity while shielded)
      if (u.race_trait === '六眼術式感知') {
        u.shield = Math.max(u.shield || 0, Math.round(u.maxHp * 0.25));
      }
    }
  }

  getUnit(id) {
    return this.units.find(u => u.id === id);
  }

  /** 【久戰疲勞】(undispellable): 僅適用於幽靈隊／PvP／武鬥大會，避免與 PvE 層主第 8 輪軟狂暴疊加 */
  isPvpFatigueMode() {
    return this.nodeType === 'ghost' || this.nodeType === 'pvp' || this.nodeType === 'arena' || this.nodeType === 'tournament';
  }

  getFatigueStacks() {
    if (!this.isPvpFatigueMode()) return 0;
    return Math.max(0, (this.cycleNum || 1) - 9);
  }

  getFatigueRecvHealShieldMult() {
    const st = this.getFatigueStacks();
    return st > 0 ? Math.pow(0.95, st) : 1.0;
  }

  getFatiguedStat(u, key, perStackRate) {
    const total = u?.derived?.[key] || 0;
    const st = this.getFatigueStacks();
    if (st <= 0 || total <= 0) return Math.max(0, total);
    const base = typeof u.derivedBase?.[key] === 'number' ? Math.min(total, Math.max(0, u.derivedBase[key])) : total;
    const gearPart = Math.max(0, total - base);
    return Math.max(0, base * Math.pow(perStackRate, st) + gearPart);
  }

  getUnitAt(key) {
    return this.units.find(u => u.alive && coordKey(u.coord) === key) || null;
  }

  getOccupiedKeys(excludeId = null) {
    const s = new Set();
    for (const u of this.units) {
      if (u.alive && u.id !== excludeId) s.add(coordKey(u.coord));
    }
    for (const o of this.groundObjects || []) {
      if (o.kind === 'crystal_wall') s.add(coordKey(o.coord));
    }
    return s;
  }

  hasPersonality(u, name) {
    return (u.personalities || []).some(p => p.name === name);
  }

  rollChance(pct, unit, favorable = true) {
    const r1 = this.rand() * 100 < pct;
    if (unit && this.hasPersonality(unit, '天選之人') && !unit.chosenUsedThisTurn) {
      unit.chosenUsedThisTurn = true;
      const r2 = this.rand() * 100 < pct;
      return favorable ? (r1 || r2) : (r1 && r2);
    }
    return r1;
  }

  getKeystoneEffects(u) {
    const ids = u.keystones || [];
    const list = [];
    for (const id of ids) {
      const ks = CORE_KEYSTONES.find(k => k.id === id);
      if (ks && ks.effect) list.push(ks.effect);
    }
    return list;
  }

  hasKeystone(u, ksId) {
    return (u.keystones || []).includes(ksId);
  }

  /** Return Set of active special affix IDs on unit's 5 equipment slots (1:1 naked stat load + unique lock). */
  getActiveAffixes(u) {
    const active = new Set();
    const eqMap = u.equipment || {};
    const naked = {};
    for (const k of ['STR', 'AGI', 'CON', 'PER', 'MAG', 'CHA']) {
      naked[k] = (u.baseStats?.[k] || 0) + (u.evStats?.[k] || 0);
    }
    for (const eq of Object.values(eqMap)) {
      if (!eq || !eq.specialAffix) continue;
      const a = eq.specialAffix;
      if ((naked[a.reqStat] || 0) >= a.reqVal) {
        active.add(a.id);
      }
    }
    return active;
  }

  hasAffix(u, affId) {
    return this.getActiveAffixes(u).has(affId);
  }

  /** 423【洞察先機】(v2): On enemy active skill cast, check PER gap -> block that skill for this turn without spending resources (1 successful block per action interval). */
  notifyTacticalTrigger(_sourceUnit) {
    // Kept as no-op hook for legacy stance/casting trigger calls
  }

  tryInsightSkillBlock(caster, sk) {
    if (!caster || !sk || sk.id === 'basic_attack' || sk.kind === 'basic_attack' || sk.isCounter) return false;
    if (caster.blockedSkillsThisTurn?.has(sk.id)) return true; // Already blocked this turn
    if ((caster.blockedSkillsThisTurn?.size || 0) >= 1) return false; // Guardrail: max 1 skill blocked per enemy per turn
    if (caster.stealth > 0) return false; // Cannot read stealthed enemies
    const casterPer = caster.effectiveStats?.PER || caster.baseStats?.PER || 0;
    for (const foe of this.units) {
      if (!foe.alive || foe.faction === caster.faction) continue;
      if (!this.hasKeystone(foe, 'ks_per')) continue;
      if ((foe.insightBlockCharges || 0) <= 0 || foe.stun > 0 || foe.freeze > 0) continue;
      const foePer = foe.effectiveStats?.PER || foe.baseStats?.PER || 0;
      const deltaPer = Math.max(0, foePer - casterPer);
      if (deltaPer <= 0) continue;
      const chance = Math.min(75, deltaPer * 1.2);
      if (this.rollChance(chance, foe, true)) {
        foe.insightBlockCharges = Math.max(0, (foe.insightBlockCharges || 1) - 1);
        if (!caster.blockedSkillsThisTurn) caster.blockedSkillsThisTurn = new Set();
        caster.blockedSkillsThisTurn.add(sk.id);
        this.addPopup(foe, `👁️洞察封招 (餘${foe.insightBlockCharges})`, '#ffd666');
        this.addPopup(caster, `🚫【${sk.name}】遭看破!`, '#ff7875');
        this.log(`👁️ ${foe.name} 觸發【洞察先機】看破並阻止 ${caster.name} 本回合施放【${sk.name}】（未消耗資源，剩餘 ${foe.insightBlockCharges} 次）！`);
        return true;
      }
    }
    return false;
  }

  /** 423【勢如破竹】: Pull allies within radius 2 by -50 CTB and apply CHA-scaled Vulnerable. */
  triggerMomentumWave(actor, victim) {
    if (!this.hasKeystone(actor, 'ks_str_cha')) return;
    const cha = (actor.baseStats?.CHA || 15) + (actor.evStats?.CHA || 0);
    if (victim && victim.alive) {
      victim.vulnerable = Math.max(victim.vulnerable, 2);
      victim.vulnPct = Math.min(25, 15 + Math.floor(cha * 0.1));
    }
    for (const ally of this.units) {
      if (ally.alive && ally.faction === actor.faction && ally.id !== actor.id && hexDistance(actor.coord, ally.coord) <= 2) {
        ally.ctb = Math.max(0, ally.ctb - 50);
      }
    }
  }

  /** 423【拒敵千里】: Dynamic distance tier for AGI+PER keystone. */
  getKeepAwayTier(u) {
    if (!this.hasKeystone(u, 'ks_agi_per')) return { spd: 1.0, dmg: 1.0 };
    const foes = this.units.filter(f => f.alive && f.faction !== u.faction);
    if (foes.length === 0) return { spd: 1.0, dmg: 1.0 };
    const minD = Math.min(...foes.map(f => hexDistance(u.coord, f.coord)));
    if (minD <= 2) return { spd: 1.0, dmg: 0.85 };
    if (minD >= 6) return { spd: 1.20, dmg: 1.20 };
    if (minD >= 4) return { spd: 1.10, dmg: 1.10 };
    return { spd: 1.0, dmg: 1.0 };
  }

  effectiveSpeed(u) {
    const base = u.derived.ctb_speed;
    const minSpd = Math.max(30, Math.round(base * 0.25));
    let mult = 1.0;
    if (u.slowTurns > 0) mult *= (1 - u.slowPct);
    if (u.tempoBroken > 0) mult *= 0.75; // 【勢大力沉】氣機受挫 -25%
    if (u.frost > 0) mult *= Math.max(0.5, 1 - 0.10 * (u.frostMult || 1.0));
    if (u.freeze > 0) mult *= 0.75;
    mult *= this.getKeepAwayTier(u).spd;
    return Math.max(minSpd, Math.round(base * mult));
  }

  effectiveMovePoints(u) {
    if (u.root > 0 || u.physicalRoot > 0) return 0;
    let mp = u.movePoints || 6;
    if (u.frost > 0) mp = Math.max(2, mp - Math.round(1 * (u.frostMult || 1.0)));
    if (u.movePenalty > 0) mp = Math.max(2, mp - u.movePenalty);
    return mp;
  }

  /** Dual-track apply/resist power (0-150 scale, zero RNG). */
  getTrackPowers(caster, target, track = 'phys') {
    const cs = caster.baseStats || {};
    const ts = target.baseStats || {};
    if (track === 'magic') {
      return {
        apply: Math.round((cs.MAG || 15) * 0.5 + (cs.CHA || 15) * 0.5),
        resist: Math.round((ts.CON || 15) * 0.5 + (ts.CHA || 15) * 0.5),
      };
    }
    return {
      apply: Math.round(cs.STR || 15),
      resist: Math.round(ts.CON || 15),
    };
  }

  getUnitWeaponType(u) {
    return u?.equipment?.weapon?.weaponType || u?.appearance?.weaponType || 'greatsword';
  }

  getTierCcResistBonus(u) {
    if (u.boss || u.areaBoss) return 25;
    if (u.elite || (u.faction === 'enemy' && this.nodeType === 'elite')) return 15;
    return 0;
  }

  applyStagger(target, amount, label = '失衡!') {
    if (!target || !target.alive || amount <= 0) return 0;
    let eff = amount;
    if (target.areaBoss) {
      if (target.staggerCycle !== this.cycleNum) {
        target.staggerCycle = this.cycleNum;
        target.staggerAccumThisCycle = 0;
      }
      const rem = Math.max(0, 150 - target.staggerAccumThisCycle);
      eff = Math.min(amount, rem);
      target.staggerAccumThisCycle += eff;
      if (eff <= 0) {
        this.addPopup(target, '區王抗失衡!', '#91d5ff');
        return 0;
      }
    }
    target.ctb += eff;
    if (label) this.addPopup(target, label, '#ffa940');
    return eff;
  }

  /** Deterministic Hard CC with cc_adapt & enemy tier resistance (-25 threshold). */
  applyHardControl(caster, target, track, statusKey, turns = 1, useConApply = false) {
    if (!target.alive) return false;
    if (target.timeStasisTurns > 0) {
      this.addPopup(target, '⏳ 凝滯免疫!', '#d3adf7');
      return false;
    }
    if (statusKey === 'stun' && target.shield > 0 && this.getKeystoneEffects(target).some(ef => ef.shieldCcImmune)) {
      this.addPopup(target, '霸體免疫暈眩!', '#91d5ff');
      return false;
    }
    let { apply, resist } = this.getTrackPowers(caster || { baseStats: { STR: 20, MAG: 20, CHA: 20 } }, target, track);
    if (useConApply && caster) {
      const conEff = (caster.effectiveStats?.CON || caster.baseStats?.CON || 20);
      const strEff = (caster.effectiveStats?.STR || caster.baseStats?.STR || 20);
      apply = Math.max(apply, Math.max(strEff, conEff) * 2);
    }
    const adjCoreBonus = this.units.some(a => a.alive && a.faction === target.faction && a.id !== target.id && hexDistance(a.coord, target.coord) <= 1 && this.hasPersonality(a, '陣線核心')) ? 10 : 0;
    const persCcMod = (this.hasPersonality(target, '步履沉重') ? 15 : 0) - (this.hasPersonality(target, '刀尖舔血') ? 25 : 0) + adjCoreBonus;
    const tierRes = this.getTierCcResistBonus(target) + (target.derived?.cc_resist || 0) + persCcMod;
    const resShredPenalty = (target.resShred > 0) ? 25 : 0;
    const effResist = resist + tierRes - resShredPenalty;
    const deltaCc = apply - (effResist + (target.ccAdapt || 0));
    target.ccQuietTurns = 0;
    if (deltaCc >= -25) {
      target[statusKey] = Math.max(target[statusKey] || 0, turns);
      if (!target.statusApplyPower) target.statusApplyPower = {};
      target.statusApplyPower[statusKey] = apply;
      target.ccAdapt = (target.ccAdapt || 0) + 35 + Math.max(0, effResist - apply);
      // 35.【見義勇為】: Any other ally suffers hard CC -> self -40 CTB & next attack +10% dmg (max 3/battle)
      for (const mate of this.units) {
        if (mate.alive && mate.faction === target.faction && mate.id !== target.id && this.hasPersonality(mate, '見義勇為') && (mate.righteousFuryCount || 0) < 3) {
          mate.righteousFuryCount = (mate.righteousFuryCount || 0) + 1;
          mate.ctb = Math.max(0, mate.ctb - 40);
          mate.righteousFuryNext = true;
          this.addPopup(mate, '見義勇為 -40!', '#ffd666');
        }
      }
      if (statusKey === 'stun' || statusKey === 'freeze') {
        this.checkChannelBreak(target, 'hard_cc');
      }
      return true;
    }
    target.ccAdapt = 0;
    this.addPopup(target, '抗控免疫!', '#91d5ff');
    this.log(`🛡️ ${target.name} 觸發【抗控適應】免疫硬控（適應值清空）！`);
    return false;
  }

  /** Deterministic Displacement CC (Over-shoulder throw, Hook pull, Swap, Knockback). */
  applyDisplacementControl(caster, target, track = 'phys') {
    if (!target || !target.alive) return false;
    if (target.boss || target.areaBoss) {
      this.addPopup(target, '霸主威嚴!', '#ffd666');
      return false;
    }
    if (this.hasKeystone(target, 'ks_con') || target.stance === 'turret') {
      this.addPopup(target, '不動如山!', '#91d5ff');
      return false;
    }
    if (target.shield > 0 && (this.hasKeystone(target, 'ks_con_mag') || target.race_trait === '六眼術式感知')) {
      this.addPopup(target, target.race_trait === '六眼術式感知' ? '六眼盾免位移!' : '霸體免位移!', '#91d5ff');
      return false;
    }
    const { apply, resist } = this.getTrackPowers(caster || { baseStats: { STR: 20 } }, target, track);
    const adjCoreBonus = this.units.some(a => a.alive && a.faction === target.faction && a.id !== target.id && hexDistance(a.coord, target.coord) <= 1 && this.hasPersonality(a, '陣線核心')) ? 10 : 0;
    const persCcMod = (this.hasPersonality(target, '步履沉重') ? 15 : 0) - (this.hasPersonality(target, '刀尖舔血') ? 25 : 0) + adjCoreBonus;
    const tierRes = this.getTierCcResistBonus(target) + (target.derived?.cc_resist || 0) + persCcMod;
    const deltaCc = apply - (resist + tierRes + (target.ccAdapt || 0));
    target.ccQuietTurns = 0;
    if (deltaCc >= -25) {
      target.ccAdapt = (target.ccAdapt || 0) + 20;
      this.checkChannelBreak(target, 'displacement');
      return true;
    }
    target.ccAdapt = 0;
    this.addPopup(target, '抗控免位移!', '#91d5ff');
    this.log(`🛡️ ${target.name} 觸發【抗控適應】免疫強制位移（適應值清空）！`);
    return false;
  }

  /** Unified 4-tier Purify (removes/reduces ally ailments & curses; ignores physical_root & cc_adapt). */
  executePurify(caster, target) {
    const cs = caster.baseStats || {};
    const ts = target.baseStats || {};
    const casterPow = Math.round((cs.MAG || 15) * 0.5 + (cs.CHA || 15) * 0.5);
    const targetBonus = Math.round((ts.CON || 15) * 0.15);
    const keys = ['stun', 'freeze', 'frost', 'root', 'burn', 'bleed', 'poison', 'armorBreak', 'vulnerable', 'slowTurns'];
    let cleared = 0;
    for (const k of keys) {
      if (!target || !target.alive) break;
      if (!(target[k] > 0)) continue;
      const stPow = target.statusApplyPower?.[k] ?? 20;
      const delta = (casterPow + targetBonus) - stPow;
      const isHard1 = (k === 'stun' || k === 'freeze' || k === 'root');
      if (delta >= 15) {
        target[k] = 0;
        if (k === 'frost') target.freeze = 0;
        cleared++;
      } else if (delta >= -10) {
        target[k] = isHard1 ? 0 : Math.max(0, target[k] - 2);
        if (k === 'frost' && target[k] === 0) target.freeze = 0;
        cleared++;
      } else if (delta >= -30 && !isHard1) {
        target[k] = Math.max(0, target[k] - 1);
        cleared++;
      }
    }
    // 403【追殺印記】: Infinite-duration mark can be purified away
    if (target && target.alive && target.stalkMarkBy) {
      const marker = this.getUnit(target.stalkMarkBy);
      if (marker && marker.pendingTeleport?.kind === 'stalk' && marker.pendingTeleport.targetId === target.id) {
        marker.pendingTeleport = null;
      }
      target.stalkMarkBy = null;
      target.stalkBountyBy = null;
      cleared++;
    }
    return cleared;
  }

  /** Shatter Freeze (+1 AP) when performing any AP-spending action while frozen. */
  payFreezeBreakIfNeeded(actor, baseApCost) {
    if (actor.freeze > 0 && baseApCost > 0) {
      if (actor.ap < baseApCost + 1) return false;
      actor.ap -= 1;
      actor.freeze = 0;
      actor.frost = 0;
      this.addPopup(actor, '強制破冰!', '#91d5ff');
      this.log(`🧊 ${actor.name} 額外消耗 1 AP 強制破冰，解除【冰凍】與【結霜】！`);
    }
    return actor.ap >= baseApCost;
  }

  /**
   * Continuous 2D true-ray hex query from fromCoord through toCoord.
   * Eliminates 60-degree hex-axis snapping for all long-range piercing beams/arrows.
   */
  getRayTiles(fromCoord, toCoord, { maxDist = 25, halfWidth = 0.88, stopAtWall = true } = {}) {
    const sq3 = Math.sqrt(3);
    const ax = sq3 * (fromCoord.q + fromCoord.r * 0.5);
    const ay = 1.5 * fromCoord.r;
    const tx = sq3 * (toCoord.q + toCoord.r * 0.5);
    const ty = 1.5 * toCoord.r;
    let dx = tx - ax;
    let dy = ty - ay;
    let len = Math.hypot(dx, dy);
    if (len < 1e-4) { dx = 1; dy = 0; len = 1; }
    const ux = dx / len;
    const uy = dy / len;
    const maxProj = maxDist * sq3 + 0.15;

    let wallProj = Infinity;
    if (stopAtWall) {
      for (const tile of this.map.tiles.values()) {
        if (tile.terrain !== 'wall') continue;
        const px = sq3 * (tile.coord.q + tile.coord.r * 0.5);
        const py = 1.5 * tile.coord.r;
        const proj = (px - ax) * ux + (py - ay) * uy;
        if (proj <= 0.1 || proj > maxProj) continue;
        const perp = Math.abs((px - ax) * (-uy) + (py - ay) * ux);
        if (perp <= 0.72 && proj < wallProj) wallProj = proj;
      }
    }

    const candidates = [];
    for (const tile of this.map.tiles.values()) {
      if (stopAtWall && tile.terrain === 'wall') continue;
      const px = sq3 * (tile.coord.q + tile.coord.r * 0.5);
      const py = 1.5 * tile.coord.r;
      const proj = (px - ax) * ux + (py - ay) * uy;
      if (proj <= 0.1 || proj > maxProj || proj >= wallProj) continue;
      const perp = Math.abs((px - ax) * (-uy) + (py - ay) * ux);
      if (perp <= halfWidth) candidates.push({ tile, proj, perp });
    }
    candidates.sort((a, b) => a.proj - b.proj);
    const tiles = candidates.map(c => c.tile);
    const tileKeys = new Set(tiles.map(t => coordKey(t.coord)));
    const centerTiles = candidates.filter(c => c.perp <= 0.88).map(c => c.tile);
    const farTile = (centerTiles.length ? centerTiles[centerTiles.length - 1] : tiles[tiles.length - 1])
      || this.map.tiles.get(coordKey(toCoord))
      || this.map.tiles.get(coordKey(fromCoord));
    return { tiles, centerTiles, tileKeys, farTile, hitWall: wallProj < Infinity };
  }

  /** Dispel up to maxCount active buffs on an enemy (shield partial/clear, rally, tempDodge, hover, haste, etc.). */
  dispelEnemyBuffs(actor, foe, maxCount = 2) {
    if (!foe || !foe.alive) return 0;
    let dispelled = 0;
    if (foe.shield > 0 && dispelled < maxCount) {
      const cut = Math.min(foe.shield, Math.max(120, Math.round(foe.shield * 0.5)));
      foe.shield = Math.max(0, foe.shield - cut);
      dispelled++;
    }
    if (foe.rallyTurns > 0 && dispelled < maxCount) { foe.rallyTurns = 0; dispelled++; }
    if (foe.tempDodgeBonus > 0 && dispelled < maxCount) { foe.tempDodgeBonus = 0; dispelled++; }
    if (foe.hoverTurns > 0 && dispelled < maxCount) { foe.hoverTurns = 0; foe.flying = false; dispelled++; }
    if (foe.guaranteedNextSkillCrit && dispelled < maxCount) { foe.guaranteedNextSkillCrit = false; dispelled++; }
    if (foe.pullDmgBonus > 0 && dispelled < maxCount) { foe.pullDmgBonus = 0; dispelled++; }
    if (dispelled > 0) {
      this.addPopup(foe, `💧驅散 ${dispelled} 項!`, '#38bdf8');
    }
    return dispelled;
  }

  /** Trigger snare traps when an enemy moves or is displaced (knockback/pull) into radius (teleport excluded). */
  checkSnareTrapTrigger(u, stepCoord) {
    if (!u || !u.alive || u.flying || this.hasAffix(u, 'aff_levitate_boots')) return false;
    const trapIdx = this.groundObjects.findIndex(o =>
      o.kind === 'trap' && o.faction !== u.faction && hexDistance(stepCoord, o.coord) <= (o.radius || 0)
    );
    if (trapIdx < 0) return false;
    const trap = this.groundObjects.splice(trapIdx, 1)[0];
    const owner = this.getUnit(trap.ownerId);
    const rad = trap.radius || 0;
    const victims = rad > 0
      ? this.units.filter(f => f.alive && f.faction === u.faction && !f.flying && hexDistance(f.coord, trap.coord) <= rad)
      : [u];
    if (!victims.some(v => v.id === u.id)) victims.push(u);
    this.animQueue.push({ type: 'vfx', shape: 'curse_sigil', fromCol: trap.col, fromRow: trap.row, toCol: trap.col, toRow: trap.row, color: '#f59e0b', color2: '#fef08a', size: rad > 0 ? 1.45 : 1.0, duration: 20 });
    for (const v of victims) {
      const tDmg = Math.max(15, Math.round((trap.power || 60) * 0.80 * (100 / (100 + v.derived.phys_def))));
      const rooted = this.applyHardControl(owner, v, 'phys', 'root', 2);
      if (rooted && trap.rootCritVuln > 0) {
        v.rootCritVuln = Math.max(v.rootCritVuln || 0, trap.rootCritVuln);
        v.rootCritVulnTurns = 2;
      }
      this.applyRawDamage(v, tDmg, `🪤 繩網 -${tDmg}`, '#f59e0b', owner);
    }
    this.log(`🪤 ${u.name} 位移踏入【束縛陷阱】感應區，引爆繩網命中 ${victims.length} 名敵人並附加【定身】2 輪！`);
    return true;
  }

  /**
   * Unified Channel/Stance state machine (mutually exclusive slot; Mind's Eye sk_417_2 stays independent).
   * Supports traveledTicks (蓄勢掙脫 >= 900) and pushbackOnHit (0/40/80).
   */
  enterChannel(unit, config) {
    if (!unit || !unit.alive) return null;
    if (unit.activeChannel) this.clearChannel(unit, 'replaced');
    unit.activeChannel = {
      skillId: config.skillId || 'unknown',
      variantKey: config.variantKey || null,
      type: config.type || 'stance',
      locksAction: !!config.locksAction,
      locksMove: !!config.locksMove,
      durationTicks: config.durationTicks ?? 1000,
      remainingTicks: config.durationTicks ?? 1000,
      traveledTicks: config.traveledTicks ?? 0,
      pushbackOnHit: config.pushbackOnHit ?? 0,
      onExpire: config.onExpire || 'clear',
      triggerOn: config.triggerOn || 'passive',
      maxTriggers: config.maxTriggers ?? -1,
      triggersLeft: config.maxTriggers ?? -1,
      breakOn: Array.isArray(config.breakOn) ? [...config.breakOn] : ['hard_cc'],
      vfxMode: config.vfxMode || 'stance_ring',
      color: config.color || '#38bdf8',
      targetPos: config.targetPos || null,
      payload: config.payload || {},
    };
    return unit.activeChannel;
  }

  clearChannel(unit, reason = 'cleared') {
    if (!unit || !unit.activeChannel) return;
    const prev = unit.activeChannel;
    unit.activeChannel = null;
    if (reason.startsWith('broken_')) {
      if (prev.type === 'stance') unit.stance = null;
      if (prev.type === 'charge') { unit.casting = null; unit.charging = null; }
      this.addPopup(unit, '⚡專注中斷!', '#ff7875');
      this.log(`⚡ ${unit.name} 的【${prev.skillId}】專注狀態因 ${reason.replace('broken_', '')} 中斷！`);
    }
  }

  checkChannelBreak(unit, reason) {
    if (!unit || !unit.alive || !unit.activeChannel) return false;
    if (unit.activeChannel.breakOn.includes(reason)) {
      this.clearChannel(unit, 'broken_' + reason);
      return true;
    }
    return false;
  }

  syncUnitChannel(unit) {
    if (!unit || !unit.alive) { if (unit) unit.activeChannel = null; return; }
    if (unit.casting || unit.charging) {
      const src = unit.casting || unit.charging;
      const sk = src.skill || {};
      if (!unit.activeChannel || unit.activeChannel.skillId !== (sk.id || 'cast')) {
        this.enterChannel(unit, {
          skillId: sk.id || 'cast',
          type: 'charge',
          locksAction: true,
          locksMove: true,
          durationTicks: sk.casting_track || sk.charge_ctb || 500,
          traveledTicks: src.traveled || 0,
          pushbackOnHit: (sk.steadyCastPushback || sk.steadyCastHalvePushback) ? 40 : 80,
          onExpire: 'fire',
          triggerOn: 'expire',
          maxTriggers: 1,
          breakOn: ['hard_cc', 'displacement'],
          vfxMode: 'converge',
          color: sk.kind === 'offensive_spell' ? '#38bdf8' : '#f59e0b',
        });
      } else {
        unit.activeChannel.traveledTicks = src.traveled || 0;
      }
      return;
    }
    if (unit.stance) {
      const STANCE_META = {
        guard: { vfxMode: 'stance_ring', color: '#f59e0b', locksMove: false, breakOn: ['hard_cc', 'dispel'] },
        shield_wall: { vfxMode: 'stance_ring', color: '#eab308', locksMove: false, breakOn: ['hard_cc', 'dispel'] },
        deflect: { vfxMode: 'stance_ring', color: '#fbbf24', locksMove: false, breakOn: ['hard_cc', 'dispel'] },
        taiji: { vfxMode: 'stance_ring', color: '#94a3b8', locksMove: false, breakOn: ['hard_cc', 'dispel'] },
        turret: { vfxMode: 'stance_ring', color: '#f97316', locksMove: true, breakOn: ['hard_cc', 'displacement', 'self_move'] },
        benlei: { vfxMode: 'stance_ring', color: '#38bdf8', locksMove: false, breakOn: ['hard_cc', 'dispel'] },
        assist_fire: { vfxMode: 'aim_zone', color: '#38bdf8', locksMove: false, breakOn: ['hard_cc', 'dispel'] },
        overwatch: { vfxMode: 'aim_zone', color: '#f59e0b', locksMove: true, breakOn: ['hard_cc', 'self_move', 'dispel'] },
        punish_stance: { vfxMode: 'aim_zone', color: '#ef4444', locksMove: false, breakOn: ['hard_cc', 'dispel'] },
      };
      const meta = STANCE_META[unit.stance] || { vfxMode: 'stance_ring', color: '#ffd666', locksMove: false, breakOn: ['hard_cc', 'dispel'] };
      if (!unit.activeChannel || unit.activeChannel.skillId !== unit.stance) {
        this.enterChannel(unit, { skillId: unit.stance, type: 'stance', locksAction: false, ...meta });
      }
      return;
    }
    if (unit.activeChannel) this.clearChannel(unit, 'synced_none');
  }

  addStagger(target, amount = 100, source = null) {
    if (!target || !target.alive || amount <= 0) return;
    if (target.timeStasisTurns > 0) return;
    target.ctb = (target.ctb || 0) + amount;
    if (source && (source.baguaQiShiMode || source.baguaFleshReflectMode)) {
      source.qiShiStacks = Math.min(10, (source.qiShiStacks || 0) + 1);
      source.qiShiGainedThisTurn = true;
      this.addPopup(source, `☯️起勢 ${source.qiShiStacks}層`, '#facc15');
    }
  }

  addPopup(u, text, color = '#ffe58f') {
    this.animQueue.push({ type: 'popup', col: u.col, row: u.row, text, color });
  }

  emitSkillVfx(skill, fromUnit, toUnit, fallback) {
    const brList = fromUnit?.skillBranches?.[skill?.id];
    let cfg = null;
    if (skill?.id) {
      if (Array.isArray(brList)) {
        for (const bid of brList) {
          const v = resolveSkillVfx(skill.id, bid);
          if (v && v !== resolveSkillVfx(skill.id)) { cfg = v; break; }
        }
      }
      if (!cfg) cfg = resolveSkillVfx(skill.id);
    }
    const fc = fromUnit?.col ?? 0;
    const fr = fromUnit?.row ?? 0;
    const tc = toUnit?.col ?? fc;
    const tr = toUnit?.row ?? fr;
    if (cfg) {
      this.animQueue.push({
        type: 'vfx',
        shape: cfg.shape,
        fromCol: fc,
        fromRow: fr,
        toCol: tc,
        toRow: tr,
        color: cfg.color,
        color2: cfg.color2,
        size: cfg.size,
        duration: cfg.duration,
        subShape: cfg.subShape,
        subSize: cfg.subSize,
        count: cfg.count,
        delay: cfg.delay,
      });
      return true;
    }
    this.animQueue.push({
      type: 'vfx',
      fromCol: fc,
      fromRow: fr,
      toCol: tc,
      toRow: tr,
      ...fallback,
    });
    return false;
  }

  log(msg) {
    this.logs.unshift(msg);
    if (this.logs.length > 50) this.logs.pop();
    const c = Math.max(1, this.cycleNum || 1);
    if (!this.cycleLogs[c]) this.cycleLogs[c] = [];
    this.cycleLogs[c].push(msg);
  }

  checkWinner() {
    const allies = this.units.some(u => u.alive && !u.isSummon && u.faction === 'ally');
    const enemies = this.units.some(u => u.alive && !u.isSummon && u.faction === 'enemy');
    if (!enemies) { this.winner = 'ally'; return true; }
    if (!allies) { this.winner = 'enemy'; return true; }
    // 20-Cycle Force Resolution
    if (this.cycleNum > 20 || this.turnCount >= 180) {
      const allyNonSum = this.units.filter(u => !u.isSummon && u.faction === 'ally');
      const enemyNonSum = this.units.filter(u => !u.isSummon && u.faction === 'enemy');
      if (this.options.nodeType === 'arena') {
        const aliveAllies = allyNonSum.filter(u => u.alive).length;
        const aliveEnemies = enemyNonSum.filter(u => u.alive).length;
        const allyHpPct = Number(((allyNonSum.reduce((s, u) => s + (u.alive ? Math.max(0, u.hp) : 0), 0) / Math.max(1, allyNonSum.reduce((s, u) => s + (u.maxHp || 1), 0))) * 100).toFixed(1));
        const enemyHpPct = Number(((enemyNonSum.reduce((s, u) => s + (u.alive ? Math.max(0, u.hp) : 0), 0) / Math.max(1, enemyNonSum.reduce((s, u) => s + (u.maxHp || 1), 0))) * 100).toFixed(1));
        if (aliveAllies !== aliveEnemies) {
          this.winner = aliveAllies > aliveEnemies ? 'ally' : 'enemy';
        } else if (allyHpPct !== enemyHpPct) {
          this.winner = allyHpPct > enemyHpPct ? 'ally' : 'enemy';
        } else {
          this.winner = 'draw';
        }
        this.log(`⏳ 競技場達 20 輪上限，依存活數（${aliveAllies} vs ${aliveEnemies}）與全隊血量（${allyHpPct}% vs ${enemyHpPct}%）決勝：${this.winner === 'ally' ? '我方獲勝' : this.winner === 'enemy' ? '敵方獲勝' : '完全相同真平手'}！`);
        return true;
      }
      const deadAllies = allyNonSum.filter(u => !u.alive).length;
      const deadEnemies = enemyNonSum.filter(u => !u.alive).length;
      if (deadEnemies - deadAllies >= 2) this.winner = 'ally';
      else if (deadAllies - deadEnemies >= 2) this.winner = 'enemy';
      else this.winner = 'draw';
      this.log(`⏳ 已達 20 戰場輪次上限，依陣亡數強制結算（結果：${this.winner === 'ally' ? '我方獲勝' : this.winner === 'enemy' ? '敵方獲勝' : '平局結束'}）！`);
      return true;
    }
    return false;
  }

  // === v0.9.10 Unified 0-Token Squad Blackboard, Risk, Standby & Free Basic Helpers ===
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
    const effHp = u => (u.hp + (u.shield || 0)) * (u.isSummon && u.stance !== 'guard' ? 1.35 : 1.0);
    const hasSupportTag = u => (u.skills || []).some(s => s.kind === 'utility_spell' && (s.heal_base_mult || s.heal_max_hp_pct || s.shield_max_hp_pct || s.pull_ctb || s.purify));

    let chosen = pool[0];
    if (tac.policy === 'focus_fighter') {
      const melees = pool.filter(f => (f.skills || []).some(s => (s.range || 1) <= 2 && s.kind === 'attack_skill') || f.behaviorMode === 'vanguard' || f.behaviorMode === 'flank');
      if (melees.length > 0) {
        const scoreFighter = f => {
          let th = (f.derived?.phys_atk || 20) * 1.5 - ((f.derived?.phys_def || 20) + (f.derived?.mag_def || 20)) * 0.4;
          if (f.stance === 'guard' || f.stance === 'shield_brace' || f.behaviorMode === 'hold_line') th *= 0.6;
          return th;
        };
        chosen = [...melees].sort((a, b) => scoreFighter(b) - scoreFighter(a))[0];
      } else {
        const myBack = this.units.filter(a => a.alive && a.faction === faction).sort((a, b) => a.maxHp - b.maxHp)[0];
        chosen = myBack ? [...pool].sort((a, b) => hexDistance(myBack.coord, a.coord) - hexDistance(myBack.coord, b.coord))[0] : pool[0];
      }
    } else if (tac.policy === 'focus_support') {
      const sups = pool.filter(hasSupportTag);
      if (sups.length > 0) {
        chosen = [...sups].sort((a, b) => effHp(a) - effHp(b))[0];
      } else {
        chosen = [...pool].sort((a, b) => ((a.derived?.phys_def || 0) + (a.derived?.mag_def || 0)) - ((b.derived?.phys_def || 0) + (b.derived?.mag_def || 0)))[0];
      }
    } else if (tac.policy === 'focus_dps') {
      const casters = pool.filter(f => f.casting || f.charging);
      const maxAtk = u => Math.max(u.derived?.phys_atk || 0, u.derived?.mag_atk || 0);
      if (casters.length > 0) {
        chosen = [...casters].sort((a, b) => maxAtk(b) - maxAtk(a))[0];
      } else {
        chosen = [...pool].sort((a, b) => {
          const diff = maxAtk(b) - maxAtk(a);
          if (diff !== 0) return diff;
          const ha = this.map.tiles.get(coordKey(a.coord))?.height || 0;
          const hb = this.map.tiles.get(coordKey(b.coord))?.height || 0;
          if (hb !== ha) return hb - ha;
          return (a.shield || 0) - (b.shield || 0);
        })[0];
      }
    }
    tac.focusTargetId = chosen ? chosen.id : null;
    tac.focusCycle = this.cycleNum;
    return tac.focusTargetId;
  }

  getFocusBonus(actor, target) {
    const tac = this.squadTactics[actor.faction];
    if (!tac || !tac.focusTargetId || !target || target.id !== tac.focusTargetId) return 0;
    const m = actor.behaviorMode;
    if (m === 'flank' || m === 'snipe' || m === 'kite') return 54;
    if (m === 'vanguard') return 45;
    return 18; // hold_line / support
  }

  getEffectiveRisk(actor, foes = null) {
    const RISK_BASE = { vanguard: 0.2, hold_line: 0.4, snipe: 1.0, flank: 1.2, kite: 1.3, support: 1.5 };
    const rBase = RISK_BASE[actor.behaviorMode] ?? 0.6;
    const tempo = this.squadTactics[actor.faction]?.tempo || 'steady';
    if (tempo === 'push') return { R: rBase * 0.65, abandonMin: -25, inCrisis: false };
    const activeFoes = foes || this.units.filter(u => u.alive && u.faction !== actor.faction && u.stealth === 0);
    const adjFoes = activeFoes.filter(f => hexDistance(actor.coord, f.coord) <= 1).length;
    const isFrontliner = actor.behaviorMode === 'hold_line' || actor.behaviorMode === 'vanguard';
    const crisisHp = tempo === 'fortify' ? 0.65 : 0.50;
    const inCrisis = (actor.hp / actor.maxHp < crisisHp) || (!isFrontliner && adjFoes >= (tempo === 'fortify' ? 1 : 2));
    let finalR = inCrisis ? rBase * 1.45 : (tempo === 'fortify' ? rBase * 1.2 : rBase);
    // 【危急替身】就緒時，近身危險扣分乘上 ×0.65，讓刺客敢於切入繞背打背刺減 CD
    if (this.isEmergencySubstituteReady(actor)) finalR *= 0.65;
    return { R: finalR, abandonMin: inCrisis ? 15 : 0, inCrisis };
  }

  /** 【危急替身】(morph_emergency_substitute): 純被動反應判定與減 CD */
  hasEmergencySubstitute(u) {
    if (!u) return false;
    const hasSk = (u.skills || []).some(s => s.id === 'sk_410_1');
    if (!hasSk) return false;
    const brs = u.skillBranches?.['sk_410_1'] || [];
    return brs.includes('sk_410_1_b2') || (u.skills || []).some(s => s.id === 'sk_410_1' && s.morph_emergency_substitute);
  }

  isEmergencySubstituteReady(u) {
    if (!this.hasEmergencySubstitute(u)) return false;
    if ((u.cds?.['sk_410_1'] || 0) > 0) return false;
    if (u.stun > 0 || u.freeze > 0 || u.petrify > 0) return false;
    return true;
  }

  reduceEmergencySubstituteCd(actor) {
    if (!actor || !actor.alive) return;
    if (this.activeUnitId !== actor.id) return; // 嚴格限定自身行動輪次內，防敵方回合或反擊洗 CD
    if (!this.hasEmergencySubstitute(actor)) return;
    if (actor.subCdReducedTurn === this.turnCount) return; // 每行動輪次上限 1 次
    const curCd = actor.cds?.['sk_410_1'] || 0;
    if (curCd <= 0) return;
    actor.subCdReducedTurn = this.turnCount;
    actor.cds['sk_410_1'] = Math.max(0, curCd - 1);
    this.addPopup(actor, '替身CD -1!', '#b37feb');
  }

  triggerEmergencySubstitute(target, attacker) {
    const brs = target.skillBranches?.['sk_410_1'] || [];
    const cdVal = brs.includes('sk_410_1_b3') ? 3 : 4; // 基礎 CD 4，搭【冷卻壓縮】鎖死最低 CD 3
    if (!target.cds) target.cds = {};
    target.cds['sk_410_1'] = cdVal;
    target.stealth = Math.max(target.stealth || 0, 1);

    const rooted = (target.root > 0) || (target.physicalRoot > 0);
    let blinked = false;
    if (!rooted) {
      // Deterministic BFS within 2 hexes (blink, ignores Guard/ZoC), maximize distance from attacker & avoid burning/obstacles
      const occ = this.getOccupiedKeys(target.id);
      const startKey = coordKey(target.coord);
      const visited = new Map([[startKey, 0]]);
      const queue = [{ coord: target.coord, dist: 0 }];
      let bestTile = null;
      let bestScore = -1e9;
      while (queue.length > 0) {
        const cur = queue.shift();
        if (cur.dist >= 2) continue;
        for (const d of HEX_DIRS) {
          const nc = { q: cur.coord.q + d.q, r: cur.coord.r + d.r, s: cur.coord.s + d.s };
          const nk = coordKey(nc);
          if (visited.has(nk)) continue;
          const nt = this.map.tiles.get(nk);
          if (!nt || nt.terrain === 'wall') continue;
          visited.set(nk, cur.dist + 1);
          queue.push({ coord: nc, dist: cur.dist + 1 });
          if (occ.has(nk)) continue;
          const isDanger = this.isEnemyThunderJail(nc, target.faction) || this.isInLethalRedZone(nc, target.faction);
          const distAttacker = attacker ? hexDistance(nc, attacker.coord) : 2;
          const adjFoes = this.units.filter(f => f.alive && f.faction !== target.faction && hexDistance(nc, f.coord) <= 1).length;
          const sc = distAttacker * 25 - adjFoes * 30 - (isDanger ? 200 : 0) + (nt.terrain === 'bush' ? 12 : 0);
          if (sc > bestScore) {
            bestScore = sc;
            bestTile = nt;
          }
        }
      }
      if (bestTile) {
        const fc = target.col, fr = target.row;
        target.coord = bestTile.coord;
        target.col = bestTile.col;
        target.row = bestTile.row;
        blinked = true;
        this.animQueue.push({ type: 'blink', unitId: target.id, fromCol: fc, fromRow: fr, toCol: bestTile.col, toRow: bestTile.row });
      }
    }
    this.addPopup(target, blinked ? '🥷危急替身・瞬隱!' : '🥷危急替身・潛行!', '#b37feb');
    this.log(`🥷 ${target.name} 觸發純被動【危急替身】（CD ${cdVal}）：完全免疫 ${attacker?.name || '敵軍'} 之直擊並進入【潛行】${blinked ? '，無借機瞬移脫離！' : '（受定身限制留於原地）！'}`);
  }

  getBasicAttackApCost(actor) {
    return ((actor.skillsCastThisTurn || 0) === 0 && (actor.basicAttacksThisTurn || 0) === 0) ? 0 : 1;
  }

  isInLethalRedZone(coord, myFaction) {
    const k = coordKey(coord);
    return this.units.some(u =>
      u.alive && u.faction !== myFaction && u.charging && Array.isArray(u.charging.lineCoords) &&
      u.charging.lineCoords.some(c => coordKey(c) === k)
    );
  }

  /** Built-in Combat IQ Red-Zone Dodge: every unit dodges lethal red zones landing before their next turn,
   *  EXCEPT a healthy frontline tank body-blocking a stop-on-first-hit linear charge for an ally behind them! */
  shouldDodgeRedZone(actor, coord) {
    const k = coordKey(coord);
    const threats = this.units.filter(u =>
      u.alive && u.faction !== actor.faction && u.charging && Array.isArray(u.charging.lineCoords) &&
      u.charging.lineCoords.some(c => coordKey(c) === k)
    );
    if (threats.length === 0) return false;
    const mySpeed = Math.max(30, this.effectiveSpeed(actor));
    const myNextTurnTime = CTB_TRACK / mySpeed;
    const isTank = actor.behaviorMode === 'hold_line' || this.getUnitWeaponType(actor) === 'shield_sword';
    return threats.some(u => {
      const uSpeed = Math.max(30, this.effectiveSpeed(u));
      const impactTime = Math.max(0, u.ctb) / uSpeed;
      if (myNextTurnTime < impactTime) return false;
      // Tank body-block exception: if skill stops on first hit & a teammate stands further down the line behind me, hold the line!
      if (isTank && actor.hp / actor.maxHp >= 0.40 && u.charging.skill?.stop_on_first_hit) {
        const line = u.charging.lineCoords;
        const myIdx = line.findIndex(c => coordKey(c) === k);
        if (myIdx >= 0 && myIdx < line.length - 1) {
          const behindKeys = new Set(line.slice(myIdx + 1).map(c => coordKey(c)));
          const allyBehind = this.units.some(a => a.alive && a.faction === actor.faction && a.id !== actor.id && behindKeys.has(coordKey(a.coord)));
          if (allyBehind) return false;
        }
      }
      return true;
    });
  }

  isEnemyGuardAdj(coord, myFaction, myHeight = 0) {
    return this.units.some(u => {
      if (!u.alive || u.faction === myFaction || u.stance !== 'guard') return false;
      const guardRing = this.getUnitWeaponType(u) === 'polearm' ? 2 : 1;
      if (hexDistance(coord, u.coord) !== guardRing) return false;
      const uh = this.map.tiles.get(coordKey(u.coord))?.height || 0;
      return Math.abs(uh - myHeight) <= 1;
    });
  }

  hasReadyGambit(actor) {
    if (!actor.alive || actor.stun > 0 || actor.charging || actor.casting) return false;
    const foes = this.units.filter(u => u.alive && u.faction !== actor.faction && u.stealth === 0);
    const allies = this.units.filter(u => u.alive && u.faction === actor.faction);
    if (foes.length === 0) return false;
    const actorWp = actor.equipment?.weapon?.weaponType || actor.appearance?.weaponType || actor.weaponType;
    const mp = this.effectiveMovePoints(actor);
    const reach = findReachableTiles(this.map, actor.coord, mp, this.getOccupiedKeys(actor.id), false, {
      levitate: this.hasAffix(actor, 'aff_levitate_boots'),
      acrobat: this.hasAffix(actor, 'aff_acrobat_boots'),
    });
    for (const rule of (actor.gambits || [])) {
      if (!rule.enabled) continue;
      const rawSk = (actor.skills || []).find(s => s.id === rule.skillId);
      if (!rawSk) continue;
      const sk = applySkillBranches(rawSk, actor.skillBranches?.[rawSk.id]);
      if (actorWp && !isSkillUsableWithWeapon(sk, actorWp)) continue;
      const resTarget = getReserveApTarget(rule.condition, sk);
      const needAp = (resTarget > 0 ? resTarget : (sk.ap || 1)) + (actor.freeze > 0 ? 1 : 0);
      if (actor.ap < needAp || actor.curMp < (sk.mp || 0) || actor.cds[sk.id] > 0) continue;
      const tgt = this.pickGambitTarget(rule.target, actor, foes, allies, sk);
      if (!tgt) continue;
      if (resTarget === 0 && !this.checkGambitCondition(rule.condition, actor, tgt, foes, allies, sk)) continue;
      if (sk.self_only) {
        if (sk.summon_kind && this.units.some(u => u.alive && u.isSummon && u.ownerId === actor.id && u.summonKind === sk.summon_kind)) continue;
        return true;
      }
      const isHeal = sk.id === 'sk_420_4' || (sk.kind === 'utility_spell' && (sk.heal_max_hp_pct || sk.heal_base_mult || sk.shield_max_hp_pct || sk.pull_ctb || sk.purify));
      const range = Math.max(1, sk.range || 1) + (actor.aimBonusRange || 0);
      if (this.pickBestTileInRange(actor, tgt, reach, range, isHeal || !!sk.arc)) return true;
    }
    return false;
  }

  stepTurn() {
    if (this.winner || this.checkWinner()) return null;

    // 1. Standby Pool maintenance & CTB endpoint interruption scan (docs/03 & 400)
    if (this.standbyPool.length > 0) {
      const keep = [];
      for (const uid of this.standbyPool) {
        const u = this.getUnit(uid);
        if (!u || !u.alive) { if (u) u.inStandby = false; continue; }
        if (u.stun > 0 || u.standbyElapsed >= 500 || this.cycleNum > u.standbyStartCycle) {
          u.inStandby = false;
          u.justLeftStandby = true;
          u.ctb = CTB_TRACK;
          continue;
        }
        keep.push(uid);
      }
      this.standbyPool = keep;

      // Scan ready standby units by ctb_speed descending for immediate interruption
      const readyStandby = this.standbyPool
        .map(id => this.getUnit(id))
        .filter(u => u && this.hasReadyGambit(u))
        .sort((a, b) => this.effectiveSpeed(b) - this.effectiveSpeed(a));
      if (readyStandby.length > 0) {
        const chosen = readyStandby[0];
        chosen.inStandby = false;
        this.standbyPool = this.standbyPool.filter(id => id !== chosen.id);
        this.addPopup(chosen, '⚡待命插隊!', '#91d5ff');
        return this.executeActorTurn(chosen);
      }

      // Deadlock guard: if ALL alive units are in standby, kick out fastest unit
      const aliveAll = this.units.filter(u => u.alive);
      if (aliveAll.length > 0 && aliveAll.every(u => u.inStandby)) {
        const fastest = [...aliveAll].sort((a, b) => this.effectiveSpeed(b) - this.effectiveSpeed(a))[0];
        fastest.inStandby = false;
        fastest.ctb = CTB_TRACK;
        this.standbyPool = this.standbyPool.filter(id => id !== fastest.id);
      }
    }

    const alive = this.units.filter(u => u.alive && !u.inStandby);
    if (alive.length === 0) return null;
    let minDt = Infinity;
    for (const u of alive) {
      const spd = this.effectiveSpeed(u);
      const dt = Math.max(0, u.ctb / spd);
      if (dt < minDt) minDt = dt;
    }
    let avgSpd = 0;
    for (const u of alive) {
      const spd = this.effectiveSpeed(u);
      avgSpd += spd;
      const adv = minDt * spd;
      u.ctb = Math.max(0, u.ctb - adv);
      if (u.charging) u.charging.traveled += adv;
      if (u.casting) u.casting.traveled += adv;
    }
    const elapsedGlobal = alive.length > 0 ? minDt * (avgSpd / alive.length) : 0;
    if (elapsedGlobal > 0) {
      const prevCycle = this.cycleNum;
      this.cycleClock += elapsedGlobal;
      this.cycleNum = 1 + Math.floor(this.cycleClock / CTB_TRACK);
      for (const uid of this.standbyPool) {
        const su = this.getUnit(uid);
        if (su && su.alive) su.standbyElapsed += elapsedGlobal;
      }
      // 【久戰疲勞】僅限幽靈隊／PvP／武鬥大會：第 10 戰場輪起每輪結束扣除 3%×層數 MaxHP（無視護盾，可致死）＋ 3%×層數 MaxMP
      if (this.isPvpFatigueMode() && this.cycleNum > prevCycle) {
        for (let endedCyc = prevCycle; endedCyc < this.cycleNum; endedCyc++) {
          if (endedCyc < 10) continue;
          const stacks = endedCyc - 9;
          const pctLoss = 0.03 * stacks;
          for (const u of this.units) {
            if (!u.alive) continue;
            const hpLoss = Math.max(1, Math.round(u.maxHp * pctLoss));
            const mpLoss = Math.round((u.maxMp || u.derived?.max_mp || 0) * pctLoss);
            u.hp = Math.max(0, u.hp - hpLoss);
            u.curMp = Math.max(0, (u.curMp || 0) - mpLoss);
            u.stats.dmgTaken += hpLoss;
            if (u.hp <= 0) {
              u.alive = false;
              this.log(`💀 ${u.name} 因【久戰疲勞 ×${stacks}】氣血透支倒下！`);
            }
          }
          this.log(`⏳ 【久戰疲勞 ×${stacks}】第 ${endedCyc} 輪結束：全場透支 ${stacks * 3}% 生命與魔力，人物雙攻 ×${Math.pow(0.95, stacks).toFixed(2)}、人物雙防／閃格／治護 ×${Math.pow(0.82, stacks).toFixed(2)}（裝備不衰減）！`);
          if (this.checkWinner()) return null;
        }
      }
    }

    alive.sort((a, b) => a.ctb - b.ctb || this.effectiveSpeed(b) - this.effectiveSpeed(a));
    return this.executeActorTurn(alive[0]);
  }

  executeActorTurn(actor) {
    this.refreshFocusTarget('ally');
    this.refreshFocusTarget('enemy');
    this.activeUnitId = actor.id;
    this.turnCount++;
    actor.stats.turnsActed++;
    actor.skillsCastThisTurn = 0;
    actor.basicAttacksThisTurn = 0;
    actor.didFreeBasicThisTurn = false;
    actor.enteredStandbyThisTurn = false;
    actor.reservedBrakeThisTurn = false;

    // Event【豬公爵的豪華行軍帳】Patrol Reinforce at cycle 6, 12, 18 (max 7 alive enemies)
    if (this.options.patrolReinforceFactory && (this.cycleNum === 6 || this.cycleNum === 12 || this.cycleNum === 18) && !this.patrolReinforcedCycles.has(this.cycleNum)) {
      this.patrolReinforcedCycles.add(this.cycleNum);
      const aliveEnemies = this.units.filter(u => u.alive && u.faction === 'enemy').length;
      const toSpawn = Math.min(2, Math.max(0, 7 - aliveEnemies));
      if (toSpawn > 0) {
        const occ = this.getOccupiedKeys(null);
        const candidates = [];
        for (const t of this.map.tiles.values()) {
          if ((t.col === 11 || t.col === 12) && t.terrain !== 'wall' && !occ.has(coordKey(t.coord))) candidates.push(t);
        }
        let spawned = 0;
        for (let i = 0; i < toSpawn && candidates.length > 0; i++) {
          const idx = Math.floor(this.rand() * candidates.length);
          const tile = candidates.splice(idx, 1)[0];
          const rawUnit = this.options.patrolReinforceFactory(tile.col, tile.row, this.units.length + i);
          if (rawUnit) {
            this.units.push({
              ...rawUnit,
              alive: true,
              ctb: CTB_TRACK,
              ap: 3,
              cds: {},
              shield: 0, burn: 0, bleed: 0, poison: 0, frost: 0, freeze: 0, root: 0, stun: 0,
              ccAdapt: 0, ccQuietTurns: 0, statusApplyPower: {}, statusApplyPower: {}, armorBreak: 0, vulnerable: 0,
              slowTurns: 0, slowPct: 0, tempoBroken: 0, movePenalty: 0, stealth: 0, stance: null,
              tacticFlags: getDefaultUnitTactics(rawUnit.behaviorMode || 'vanguard').tacticFlags,
              survivalDiscipline: 'tactical', idleAction: 'basic_attack',
              stats: { dmgDealt: 0, dmgTaken: 0, healDone: 0, shieldDone: 0, kills: 0, skillsUsed: {} },
            });
            spawned++;
          }
        }
        if (spawned > 0) {
          this.log(`🚨 第 ${this.cycleNum} 輪【巡邏援軍】抵達！${spawned} 隻第 2 層敵方增援自邊界進場！`);
        }
      }
    }

    // Floor 2 Boss【豬公爵】豪華便當: Heal 6% maxHp at turn start (halved by Grievous -50%)
    if (actor.id.includes('boss_pig_duke') && actor.hp < actor.maxHp) {
      const gMult = (actor.grievous > 0) ? 0.50 : 1.0;
      const bentoHeal = Math.max(20, Math.round(actor.maxHp * 0.06 * gMult));
      actor.hp = Math.min(actor.maxHp, actor.hp + bentoHeal);
      this.addPopup(actor, `🍱豪華便當 +${bentoHeal}`, '#ffd666');
      this.log(`🍱 ${actor.name} 大口享用【豪華便當】回復 ${bentoHeal} 生命${actor.grievous > 0 ? '（受重傷減半）' : ''}！`);
    }
    if (actor.shatterArmorTurns > 0) actor.shatterArmorTurns--;

    // Floor 2 Boss【巨浪巨熊】潮濕霸主: Heal 3.5% maxHp at turn start when standing in shallow basin
    const curTileBear = this.map.tiles.get(coordKey(actor.coord));
    if (actor.id.includes('boss_wave_bear') && curTileBear && curTileBear.terrain === 'basin' && actor.hp < actor.maxHp) {
      const bHeal = Math.max(10, Math.round(actor.maxHp * 0.035));
      actor.hp = Math.min(actor.maxHp, actor.hp + bHeal);
      this.addPopup(actor, `潮濕霸主 +${bHeal}`, '#69c0ff');
    }

    // BOSS Cycle 8+ Soft Enrage (+12% dmg/cycle & auto-switch enemy tempo to push)
    if (actor.boss && this.cycleNum >= 8 && actor.enrageLoggedCycle !== this.cycleNum) {
      actor.enrageLoggedCycle = this.cycleNum;
      this.squadTactics.enemy.tempo = 'push';
      const pct = (this.cycleNum - 7) * 12;
      this.addPopup(actor, `🔥狂怒 +${pct}%`, '#ff4d4f');
      this.log(`🔥 ${actor.name} 進入第 ${this.cycleNum} 輪軟狂暴（全傷害 +${pct}%，敵陣全面強攻）！`);
    }

    for (const k of Object.keys(actor.cds)) {
      if (actor.cds[k] > 0) actor.cds[k]--;
    }
    let mpBonus = 0;
    for (const ef of this.getKeystoneEffects(actor)) {
      if (ef.mpRegenBonus) mpBonus += ef.mpRegenBonus;
    }
    actor.curMp = Math.min(actor.maxMp, actor.curMp + Math.round(actor.derived.mp_regen) + mpBonus);
    if (this.options.sandboxFreeMode && actor.faction === 'ally') {
      actor.ap = 6;
      actor.curMp = actor.maxMp;
      actor.cds = {};
    }
    if (actor.stance === 'deflect' && actor.deflectShockwave && (actor.deflectStoredDmg || 0) > 0) {
      const waveDmg = Math.max(15, Math.round(actor.deflectStoredDmg * 0.40));
      const waveFoes = this.units.filter(u => u.alive && u.faction !== actor.faction && hexDistance(actor.coord, u.coord) <= 1);
      if (waveFoes.length > 0) {
        this.animQueue.push({
          type: 'vfx',
          shape: 'shockwave',
          x1: actor.col, y1: actor.row,
          x2: actor.col, y2: actor.row,
          color: '#eab308', color2: '#fef08a', size: 1.35, duration: 22,
        });
        this.log(`💥 ${actor.name}【蓄勢震波】釋放蓄存衝擊，對周身 ${waveFoes.length} 名敵人造成 ${waveDmg} 範圍傷害並附加【失衡】！`);
        for (const wf of waveFoes) {
          this.applyRawDamage(wf, waveDmg, `蓄勢震波 -${waveDmg}`, '#fadb14', actor);
          if (wf.alive) this.addStagger(wf, 100);
        }
      }
    }
    actor.actionTurns = (actor.actionTurns || 0) + 1;
    if (!this.hasAffix(actor, 'aff_stance_extend')) {
      if (actor.stance === 'turret') {
        actor.aimBonusRange = 1;
        if (actor.turretRampEnabled) {
          actor.turretRampStacks = Math.min(3, (actor.turretRampStacks || 0) + 1);
          this.addPopup(actor, `穩固重座 +${actor.turretRampStacks * 10}%`, '#fbbf24');
        }
      } else {
        actor.stance = null;
        actor.turretRampEnabled = false;
        actor.turretRampStacks = 0;
        actor.turretKbDist = 1;
      }
      actor.deflectShockwave = false;
      actor.deflectDesperate = false;
      actor.ironFortressActive = false;
      actor.desperateGuardActive = false;
      actor.shieldWallTiles = null;
    }
    actor.deflectStoredDmg = 0;
    actor.lightRecoveryThisTurn = false;
    actor.poisonHitApRefundUsed = false;
    if (actor.stealth > 0 && (actor.stealthMoveBonus || 0) > 0) {
      actor.movePoints = (actor.movePoints || 0) + actor.stealthMoveBonus;
    } else if (actor.stealth <= 0) {
      actor.stealthAmbushReady = false;
      actor.stealthMoveBonus = 0;
    }
    actor.highgroundUsedThisTurn = false;
    actor.insightBlockCharges = 2;
    actor.blockedSkillsThisTurn = new Set();
    actor.chosenUsedThisTurn = false;
    actor.movedThisTurn = false;
    actor.aimBonusRange = 0;
    actor.aimDoubleShotReady = false;
    actor.aimDoubleShotUsedThisTurn = false;
    actor.aimHighGroundBonus = 0;
    actor.guaranteedNextSkillCrit = false;
    // 404【信號箭】: Clear expired 集火信標 from this caster & drop 2nd-stage tracking arrow rain
    for (const u of this.units) {
      if (u.flareBeaconBy === actor.id) u.flareBeaconBy = null;
    }
    if (actor.pendingFlareTargetId) {
      const fTgt = this.getUnit(actor.pendingFlareTargetId);
      const revealFlag = !!actor.pendingFlareReveal;
      actor.pendingFlareTargetId = null;
      actor.pendingFlareReveal = false;
      if (fTgt && fTgt.alive) {
        const rainFoes = this.units.filter(u => u.alive && u.faction !== actor.faction && hexDistance(fTgt.coord, u.coord) <= 1);
        this.animQueue.push({ type: 'vfx', shape: 'impact_drop', x1: fTgt.col, y1: fTgt.row, x2: fTgt.col, y2: fTgt.row, color: '#f43f5e', color2: '#fef08a', size: 1.45, duration: 22 });
        this.log(`🎯 ${actor.name}【信號箭】二段追蹤箭雨降落於 ${fTgt.name} 周身（覆蓋 ${rainFoes.length} 名敵人）！`);
        for (const rf of rainFoes) {
          if (revealFlag && rf.stealth > 0) {
            rf.stealth = 0;
            this.addPopup(rf, '照明破隱!', '#fef08a');
          }
          this.executeAttack(actor, rf, { id: 'flare_rain_2', name: '信號箭雨', kind: 'attack_skill', ap: 0, mp: 0, cd: 0, range: 99, mult: 0.85, isCounter: true }, true);
        }
      }
    }
    actor.benleiCount = 0;
    actor.assistFireCount = 0;
    actor.scapegoatActive = false;
    actor.scapegoatTakeAilments = false;
    actor.sanctuaryGuardApUsed = false;
    actor.tempDodgeBonus = 0;
    actor.vaultBackstabBonus = 0;
    actor.killPullUsedThisTurn = false;
    if (actor.fireHeartTurns > 0) actor.fireHeartTurns--;
    if (actor.flameBladeTurns > 0) {
      actor.flameBladeTurns--;
      if (actor.flameBladeTurns === 0 && actor.flameArmorBurstActive && actor.alive) {
        actor.flameArmorBurstActive = false;
        const bDmg = Math.max(25, Math.round((actor.derived?.mag_atk || 100) * 0.85));
        this.animQueue.push({ type: 'vfx', shape: 'fire_bloom', fromCol: actor.col, fromRow: actor.row, toCol: actor.col, toRow: actor.row, color: '#ea580c', color2: '#fef08a', size: 1.4, duration: 20 });
        for (const nf of this.units.filter(f => f.alive && f.faction !== actor.faction && hexDistance(actor.coord, f.coord) <= 1)) {
          this.applyRawDamage(nf, bDmg, `🔥炎鎧震爆 -${bDmg}`, '#ea580c', actor);
        }
        this.log(`🔥 ${actor.name}【炎鎧震爆】附魔到期引爆，震傷周圍 1 環敵軍！`);
      }
    }
    if ((actor.phoenixTurns || 0) > 0 && (actor.phoenixStacks || 0) > 0 && actor.alive) {
      const pHeal = Math.min(actor.maxHp - actor.hp, Math.round((actor.maxHp - actor.hp) * 0.06 * actor.phoenixStacks));
      if (pHeal > 0) {
        actor.hp += pHeal;
        this.addPopup(actor, `🔥浴火 +${pHeal}`, '#fb923c');
      }
      actor.phoenixTurns--;
      if (actor.phoenixTurns <= 0) actor.phoenixStacks = 0;
    }
    if ((actor.bloodDebtTurns || 0) > 0 && (actor.bloodDebtPerTurn || 0) > 0 && actor.alive) {
      actor.bloodDebtTurns--;
      this.applyRawDamage(actor, actor.bloodDebtPerTurn, `🩸血債 -${actor.bloodDebtPerTurn}`, '#dc2626', null);
    }
    if (actor.rallyTurns > 0) actor.rallyTurns--;
    if (actor.grievous > 0) actor.grievous--;
    if (actor.shieldBreakTurns > 0) actor.shieldBreakTurns--;
    // 408【大地抓握】質變【地脈汲取】: Turn-start 3% HP & MP drain while rooted by earthDrainBy
    if (actor.root > 0 && actor.earthDrainBy) {
      const drainer = this.getUnit(actor.earthDrainBy);
      if (drainer && drainer.alive) {
        const hpSteal = Math.max(1, Math.round(actor.hp * 0.03));
        const mpSteal = Math.max(1, Math.round((actor.curMp || 0) * 0.03));
        actor.hp = Math.max(1, actor.hp - hpSteal);
        actor.curMp = Math.max(0, (actor.curMp || 0) - mpSteal);
        drainer.hp = Math.min(drainer.maxHp, drainer.hp + hpSteal);
        drainer.curMp = Math.min(drainer.maxMp, (drainer.curMp || 0) + mpSteal);
        this.addPopup(actor, `汲取 -${hpSteal}`, '#a16207');
        this.addPopup(drainer, `地脈 +${hpSteal}`, '#fbbf24');
      } else {
        actor.earthDrainBy = null;
      }
    } else if (actor.root <= 0 && actor.earthDrainBy) {
      actor.earthDrainBy = null;
    }
    if (actor.ailmentImmuneTurns > 0) actor.ailmentImmuneTurns--;
    if (actor.overloadShieldTurns > 0) {
      actor.overloadShieldTurns--;
      if (actor.overloadShieldTurns === 0) actor.overloadShieldMax = 0;
    }
    actor.lifeBloomHitUsedThisTurn = false;
    if (actor.lifeBloomTurns > 0) {
      actor.lifeBloomTurns--;
      const bAmt = Math.min(actor.maxHp - actor.hp, Math.max(10, Math.round(actor.maxHp * 0.08 * (actor.lifeBloomPower || 1) * this.getFatigueRecvHealShieldMult())));
      if (bAmt > 0) {
        actor.hp += bAmt;
        this.addPopup(actor, `🌸綻放 +${bAmt}`, '#73d13d');
      }
    }
    // 406【靈魂連結】: Maintain active links (deduct 1 AP upkeep on caster's turn, drop if dead or out of range)
    this.soulLinks = (this.soulLinks || []).filter(lk => {
      const c = this.getUnit(lk.casterId);
      const t = this.getUnit(lk.targetId);
      if (!c || !t || !c.alive || !t.alive) return false;
      if (!lk.longRange && hexDistance(c.coord, t.coord) > 7) return false;
      if (c.id === actor.id && !this.options.sandboxFreeMode) {
        if (actor.ap >= 1) {
          actor.ap -= 1;
        } else {
          this.log(`💔 ${actor.name} AP 不足，【靈魂連結】中斷。`);
          return false;
        }
      }
      return true;
    });
    actor.hitPullAccum = 0;
    actor.absorbPullAccum = 0;
    actor.quickExitReady = false;
    actor.movePenalty = 0;
    // Race Trait【敏銳嗅覺】(長尾犬): Auto-reveal stealthed enemies within radius 2
    if (actor.race_trait === '敏銳嗅覺') {
      for (const f of this.units) {
        if (f.alive && f.faction !== actor.faction && f.stealth > 0 && hexDistance(actor.coord, f.coord) <= 2) {
          f.stealth = 0;
          this.addPopup(f, '嗅覺破隱!', '#ffd666');
        }
      }
    }

    // 423【殉道聖光】: Turn-start discharge of stored martyrPool across self + radius 2 injured allies
    // Expire outdated ground objects & formations (detonate expiring crystal_wall if 晶爆破甲)
    const keptObjs = [];
    for (const o of this.groundObjects) {
      if (this.cycleNum <= o.expiresCycle) {
        keptObjs.push(o);
      } else if (o.kind === 'crystal_wall' && o.explodeBreak) {
        this.detonateCrystalWall(o);
      }
    }
    this.groundObjects = keptObjs;
    // Decay expired temporary walls (e.g. 401【躍擊】外環升壁)
    for (const tile of this.map.tiles.values()) {
      if (tile._tempWallExpires && this.cycleNum > tile._tempWallExpires) {
        tile.terrain = tile._origTerrain || 'plain';
        tile.height = tile._origHeight || 0;
        delete tile._tempWallExpires;
      }
    }
    this.groundZones = this.groundZones.filter(z => this.cycleNum <= z.expiresCycle);
    if (actor.root > 0) actor.root--;
    if (actor.mindEyeTurns > 0) {
      actor.mindEyeTurns--;
      if (actor.mindEyeTurns === 0) {
        actor.mindEyeTargetId = null;
        actor.mindEyeDuelContract = false;
        actor.mindEyeKnightHonor = false;
      }
    }
    if (actor.vanguardWillTurns > 0) actor.vanguardWillTurns--;
    if (actor.hoverTurns > 0) {
      actor.hoverTurns--;
      if (actor.hoverTurns === 0 && !actor.isSummon) {
        actor.flying = false;
        if (actor.stance === 'hover') actor.stance = null;
        this.log(`🍃 ${actor.name} 結束【馭風凌空】安全降落地面。`);
      }
    }

    // 411【磁極雙星】: Whenever Pole A OR Pole B starts their turn -> pull 2 hexes (or repel 2 hexes) & BOTH poles take magic damage!
    for (const owner of this.units) {
      if (!owner.magneticLink) continue;
      const ml = owner.magneticLink;
      if (this.cycleNum > ml.expiresCycle) { owner.magneticLink = null; continue; }
      const ua = this.getUnit(ml.aId);
      const ub = this.getUnit(ml.bId);
      if (!ua || !ua.alive || !ub || !ub.alive) { owner.magneticLink = null; continue; }
      if (actor.id !== ua.id && actor.id !== ub.id) continue;
      const other = actor.id === ua.id ? ub : ua;
      const baseDir = hexDirectionIndex(actor.coord, other.coord);
      const pushDir = ml.repel ? ((baseDir + 3) % 6) : baseDir;
      if (ml.repel || hexDistance(actor.coord, other.coord) > 1) {
        this.applyKnockback(actor, pushDir, 2, owner, true);
      }
      this.animQueue.push({ type: 'vfx', shape: 'lightning_bolt', fromCol: ua.col, fromRow: ua.row, toCol: ub.col, toRow: ub.row, color: '#ec4899', color2: '#38bdf8', size: 1.3, duration: 16 });
      for (const pole of [ua, ub]) {
        if (!pole.alive) continue;
        const mDmg = Math.max(18, Math.round((owner.derived?.mag_atk || 100) * 0.55 * (100 / (100 + Math.max(0, pole.derived?.mag_def || 0)))));
        this.applyRawDamage(pole, mDmg, `磁極 -${mDmg}`, '#ec4899', owner);
      }
      if (!ml.repel && ua.alive && ub.alive && hexDistance(ua.coord, ub.coord) <= 1) {
        this.addStagger(ua, 100);
        this.addStagger(ub, 100);
        this.addPopup(ua, '🧲磁撞失衡!', '#38bdf8');
        this.addPopup(ub, '🧲磁撞失衡!', '#ec4899');
      }
      this.log(`🧲 ${actor.name} 輪次開始觸發【磁極雙星${ml.repel ? '・同極互斥' : ''}】，強制位移 2 格且 ${ua.name} 與 ${ub.name} 雙方皆承受磁力魔傷！`);
    }

    // 414【先知溯時】質變【時光凝滯】: Release stasis when caster's next turn starts
    for (const stU of this.units) {
      if (stU.timeStasisTurns > 0 && stU.timeStasisBy === actor.id) {
        stU.timeStasisTurns = 0;
        stU.timeStasisBy = null;
        this.addPopup(stU, '⏳ 凝滯解除', '#d3adf7');
      }
    }

    // 414【先知溯時】: Start-of-turn 0-AP tactical rewind (allies: lost >= 15% HP; enemies: moved >= 1 hex or healed)
    if (actor.timeAnchor) {
      const anc = actor.timeAnchor;
      actor.timeAnchor = null;
      const t = this.getUnit(anc.targetId);
      const isAllyAnchor = t && t.faction === actor.faction;
      const shouldRewind = t && t.alive && (isAllyAnchor
        ? (t.hp < anc.hp - Math.round(t.maxHp * 0.15))
        : (hexDistance(t.coord, anc.coord) >= 1 || t.hp > anc.hp));
      if (shouldRewind) {
        const occ = this.getOccupiedKeys(t.id);
        let dst = anc.coord;
        let dt = this.map.tiles.get(coordKey(dst));
        if (!dt || dt.terrain === 'wall' || occ.has(coordKey(dst))) {
          for (const d of HEX_DIRS) {
            const alt = { q: anc.coord.q + d.q, r: anc.coord.r + d.r, s: anc.coord.s + d.s };
            const at = this.map.tiles.get(coordKey(alt));
            if (at && at.terrain !== 'wall' && !occ.has(coordKey(alt))) { dst = alt; dt = at; break; }
          }
        }
        if (dt) { t.coord = dst; t.col = dt.col; t.row = dt.row; }
        const restored = isAllyAnchor ? Math.max(0, anc.hp - t.hp) : 0;
        t.hp = Math.min(t.maxHp, anc.hp);
        t.curMp = Math.min(t.maxMp, anc.mp);
        if (restored > 0) actor.stats.healDone += restored;
        this.animQueue.push({ type: 'vfx', shape: 'vortex_ring', fromCol: t.col, fromRow: t.row, toCol: t.col, toRow: t.row, color: '#a855f7', color2: '#fef08a', size: 1.35, duration: 22, subShape: 'heal_pillar', subSize: 0.95 });
        this.addPopup(t, isAllyAnchor ? `⏳ 溯時 +${restored}` : '⏳ 溯時拉回!', '#d3adf7');
        this.log(`⏳ ${actor.name} 觸發【先知溯時】將 ${t.name} 倒帶回快照位置${isAllyAnchor ? `並復原 ${restored} HP` : ''}！`);
      }
    }

    // 403【追殺印記】& 411【奔雷閃】: Start-of-turn 0-AP teleport behind marked target
    if (actor.pendingTeleport && actor.root === 0 && actor.stun === 0) {
      const pt = actor.pendingTeleport;
      actor.pendingTeleport = null;
      const tgt = this.getUnit(pt.targetId);
      const markValid = pt.kind !== 'stalk' || (tgt && tgt.stalkMarkBy === actor.id);
      if (tgt && tgt.alive && markValid) {
        if (pt.kind === 'stalk') {
          tgt.stalkMarkBy = null;
          actor.stalkBonusTargetId = tgt.id;
        }
        const behindDir = (tgt.facing + 3) % 6;
        const d = HEX_DIRS[behindDir];
        const occ = this.getOccupiedKeys(actor.id);
        let dst = { q: tgt.coord.q + d.q, r: tgt.coord.r + d.r, s: tgt.coord.s + d.s };
        let dt = this.map.tiles.get(coordKey(dst));
        if (!dt || dt.terrain === 'wall' || occ.has(coordKey(dst))) {
          dt = null;
          for (const dir of HEX_DIRS) {
            const alt = { q: tgt.coord.q + dir.q, r: tgt.coord.r + dir.r, s: tgt.coord.s + dir.s };
            const at = this.map.tiles.get(coordKey(alt));
            if (at && at.terrain !== 'wall' && !occ.has(coordKey(alt))) { dst = alt; dt = at; break; }
          }
        }
        if (dt) {
          actor.coord = dst; actor.col = dt.col; actor.row = dt.row;
          actor.facing = hexDirectionIndex(actor.coord, tgt.coord);
          this.animQueue.push({ type: 'vfx', shape: 'orb_bolt', fromCol: actor.col, fromRow: actor.row, toCol: tgt.col, toRow: tgt.row, color: pt.kind === 'thunder' ? '#91d5ff' : '#b37feb', size: 1.2 });
          this.addPopup(actor, pt.kind === 'thunder' ? '⚡ 奔雷瞬移!' : '🥷 追殺背閃!', '#b37feb');
          this.log(`⚡ ${actor.name} 發動【${pt.kind === 'thunder' ? '奔雷閃' : '追殺印記'}】0 AP 瞬移至 ${tgt.name} 正背後！`);
          if (pt.kind === 'thunder') {
            const blastFoes = this.units.filter(f => f.alive && f.faction !== actor.faction && hexDistance(actor.coord, f.coord) <= 1);
            for (const bf of blastFoes) {
              const lDmg = Math.max(15, Math.round(actor.derived.mag_atk * 0.85 * (100 / (100 + bf.derived.mag_def))));
              this.applyRawDamage(bf, lDmg, `奔雷閃 -${lDmg}`, '#91d5ff', actor);
            }
          }
        }
      }
    }

    // 418【裂地飛斧】Phase 2: Auto-leap to recover embedded battle-axe at start of owner's turn
    const myAxeIdx = this.groundObjects.findIndex(o => o.kind === 'axe' && o.ownerId === actor.id);
    if (myAxeIdx >= 0 && actor.root === 0 && actor.stun === 0) {
      const axe = this.groundObjects[myAxeIdx];
      const occ = this.getOccupiedKeys(actor.id);
      const axeKey = coordKey(axe.coord);
      let landCoord = !occ.has(axeKey) ? axe.coord : null;
      if (!landCoord) {
        for (const d of HEX_DIRS) {
          const adj = { q: axe.coord.q + d.q, r: axe.coord.r + d.r, s: axe.coord.s + d.s };
          const ak = coordKey(adj);
          const at = this.map.tiles.get(ak);
          if (at && at.terrain !== 'wall' && !occ.has(ak)) { landCoord = adj; break; }
        }
      }
      if (landCoord) {
        this.groundObjects.splice(myAxeIdx, 1);
        this.moveUnit(actor, landCoord, occ);
        const brs = actor.skillBranches?.['sk_418_2'] || [];
        if (brs.includes('sk_418_2_b1')) {
          actor.cds['sk_418_2'] = 0; // [質變] 回收重製
          this.addPopup(actor, '🪓 拔斧重置CD!', '#ffd666');
        } else {
          this.addPopup(actor, '🪓 回收戰斧!', '#ffa940');
        }
        this.log(`🪓 ${actor.name} 二段撲擊回收插地戰斧${brs.includes('sk_418_2_b1') ? '並立即重置【裂地飛斧】冷卻' : ''}！`);
        if (brs.includes('sk_418_2_b2') && actor.alive) {
          // [強化] 拔斧連斬: radius-1 cleave around landing hex
          const adjFoes = this.units.filter(f => f.alive && f.faction !== actor.faction && hexDistance(actor.coord, f.coord) <= 1);
          for (const foe of adjFoes) {
            this.executeAttack(actor, foe, { id: 'axe_cleave', name: '拔斧連斬', kind: 'attack_skill', ap: 0, mp: 0, cd: 0, range: 1, mult: 0.85, isCounter: true }, true);
          }
        }
      }
    }

    // Apply start-of-turn Ground Zone effects (max 1 active zone per kind per unit, no overlap stacking)
    const triggeredZoneKinds = new Set();
    for (const z of this.groundZones) {
      if (hexDistance(actor.coord, z.centerCoord) > z.radius) continue;
      if (triggeredZoneKinds.has(z.kind)) continue;
      if (z.kind === 'sanctuary' && actor.faction === z.faction) {
        triggeredZoneKinds.add('sanctuary');
        const sh = Math.max(15, Math.round(actor.maxHp * 0.14 * (z.power || 1)));
        actor.shield = Math.max(actor.shield, sh);
        this.addPopup(actor, `庇護盾 +${sh}`, '#ffd666');
      } else if (z.kind === 'mirage_mist' && actor.faction === z.faction && !z.backlash) {
        triggeredZoneKinds.add('mirage_mist');
        const hAmt = Math.min(actor.maxHp - actor.hp, Math.max(20, Math.round(z.power || 60)));
        if (hAmt > 0) {
          actor.hp += hAmt;
          this.addPopup(actor, `水霧 +${hAmt}`, '#87e8de');
        }
      } else if (z.kind === 'fire_warn' && z.mortarMode && actor.faction !== z.faction) {
        triggeredZoneKinds.add('fire_warn');
        const owner = this.getUnit(z.ownerId);
        if (owner && owner.alive) {
          const ownH = this.map.tiles.get(coordKey(owner.coord))?.height || 0;
          const actH = this.map.tiles.get(coordKey(actor.coord))?.height || 0;
          const hgMult = (z.highGroundBonus > 0 && ownH > actH) ? (1 + z.highGroundBonus) : 1.0;
          this.animQueue.push({ type: 'vfx', shape: 'impact_drop', fromCol: owner.col, fromRow: owner.row, toCol: actor.col, toRow: actor.row, color: '#ef4444', color2: '#fde047', size: 1.15, duration: 18 });
          this.executeAttack(owner, actor, { id: 'mortar_shell', name: '迫擊砲陣', kind: 'basic_attack', ap: 0, mp: 0, cd: 0, range: 9, mult: 0.80 * hgMult, isCounter: true }, true);
          const ft = this.map.tiles.get(coordKey(actor.coord));
          if (ft && ft.terrain === 'fragile') {
            ft.durability = Math.max(0, (ft.durability ?? 2) - 1);
            if (ft.durability <= 0) {
              const prevH = Math.max(1, ft.height || 1);
              ft.terrain = 'plain'; ft.height = 0;
              this.applyGroundCollapseFall(actor, prevH, owner);
            }
          }
        }
      } else if (z.kind === 'abyss_vortex' && actor.faction !== z.faction && !actor.flying) {
        triggeredZoneKinds.add('abyss_vortex');
        const pullDir = hexDirectionIndex(actor.coord, z.centerCoord);
        if (hexDistance(actor.coord, z.centerCoord) >= 1) {
          this.applyKnockback(actor, pullDir, 1, this.getUnit(z.ownerId), true);
          this.addPopup(actor, '🌊漩渦牽引!', '#38bdf8');
        }
      } else if (z.kind === 'frost_ground' && actor.faction !== z.faction && !actor.flying && !this.hasAffix(actor, 'aff_levitate_boots')) {
        triggeredZoneKinds.add('frost_ground');
        this.addStagger(actor, 100);
        this.addPopup(actor, '❄️冰面失衡!', '#7dd3fc');
      } else if (z.kind === 'poison_mist' && actor.faction !== z.faction) {
        triggeredZoneKinds.add('poison_mist');
        actor.poison = Math.min(10, (actor.poison || 0) + 2);
        actor.poisonUnitDmg = Math.max(actor.poisonUnitDmg || 0, z.power || 10);
        this.addPopup(actor, '☠️毒霧 +2層!', '#a3e635');
      } else if (z.kind === 'thunder_jail' && actor.faction !== z.faction && !actor.flying && !this.hasAffix(actor, 'aff_levitate_boots')) {
        triggeredZoneKinds.add('thunder_jail');
        const lDmg = Math.max(12, Math.round((z.power || 60) * 0.45 * (100 / (100 + actor.derived.mag_def))));
        const owner = this.getUnit(z.ownerId);
        this.animQueue.push({ type: 'vfx', shape: 'lightning_bolt', fromCol: actor.col, fromRow: actor.row, toCol: actor.col, toRow: actor.row, color: '#2563eb', color2: '#fde047', size: 1.35, duration: 16 });
        this.applyRawDamage(actor, lDmg, `雷獄 -${lDmg}`, '#91d5ff', owner);
        if (!actor.alive) { this.finishTurn(actor, 0); return actor; }
      } else if (z.kind === 'burning' && !actor.flying && !this.hasAffix(actor, 'aff_levitate_boots')) {
        triggeredZoneKinds.add('burning');
        const resMult = 1 - Math.min(0.60, (actor.derived?.status_res || 0) / 100);
        const fDmg = Math.max(10, Math.round(actor.maxHp * 0.06 * resMult));
        actor.burn = Math.max(actor.burn || 0, 1);
        this.applyRawDamage(actor, fDmg, `營火灼傷 -${fDmg}`, '#ff7a45', null);
        if (!actor.alive) { this.finishTurn(actor, 0); return actor; }
      }
    }

    if (this.hasKeystone(actor, 'ks_con_cha') && actor.martyrPool > 0) {
      const pool = actor.martyrPool;
      actor.martyrPool = 0;
      const injured = this.units.filter(a => a.alive && a.faction === actor.faction && a.hp < a.maxHp && hexDistance(actor.coord, a.coord) <= 2);
      if (injured.length > 0) {
        const share = Math.max(10, Math.round(pool / injured.length));
        for (const a of injured) {
          a.hp = Math.min(a.maxHp, a.hp + share);
          actor.stats.healDone += share;
          this.addPopup(a, `聖光 +${share}`, '#73d13d');
        }
        this.log(`✨ ${actor.name} 釋放【殉道聖光】聖光池，治療周圍 ${injured.length} 名友軍各 ${share} HP！`);
      }
    }

    if (actor.burn > 0) {
      const dmg = Math.max(6, Math.round(actor.maxHp * 0.05 * (1 - actor.derived.status_res / 100)));
      this.applyRawDamage(actor, dmg, `點燃 -${dmg}`, '#ff9c6e', null);
      actor.burn--;
      if (!actor.alive) { this.finishTurn(actor, 0); return actor; }
    }

    if (actor.bleed > 0) {
      const baseBleed = Math.max(8, Math.round((actor.bleedPower || 60) * 0.25));
      const dmg = Math.max(4, Math.round(baseBleed * (1 - actor.derived.status_res / 100)));
      this.applyRawDamage(actor, dmg, `流血 -${dmg}`, '#e05a5a', null);
      actor.bleed--;
      if (actor.bleed === 0) actor.bleedPower = 0;
      if (!actor.alive) { this.finishTurn(actor, 0); return actor; }
    }
    if (actor.poison > 0) {
      const perStack = actor.poisonUnitDmg || 10;
      const dmg = Math.max(4, Math.round(actor.poison * perStack * (1 - actor.derived.status_res / 100)));
      this.applyRawDamage(actor, dmg, `中毒 -${dmg}`, '#a66be0', null);
      actor.poison = Math.max(0, actor.poison - 1);
      if (actor.poison === 0) actor.poisonUnitDmg = 10;
      if (!actor.alive) { this.finishTurn(actor, 0); return actor; }
    }

    if (actor.charging) {
      if (actor.charging.traveled >= 900) actor.stun = 0;
      const ch = actor.charging;
      actor.charging = null;
      this.executeBossChargeRelease(actor, ch);
      this.finishTurn(actor, 0);
      return actor;
    }

    if (actor.casting) {
      if (actor.casting.traveled >= 900) actor.stun = 0;
      const cs = actor.casting;
      actor.casting = null;
      const maxR = Math.max(1, cs.skill.range || 1) + (actor.aimBonusRange || 0) + (cs.skill.aoe_radius ? 1 : 0);
      let tgt = this.getUnit(cs.targetId);
      if (!tgt || !tgt.alive || hexDistance(actor.coord, tgt.coord) > maxR) {
        tgt = this.units
          .filter(u => u.alive && u.faction !== actor.faction && (cs.skill.id === 'sk_413_4' || u.stealth === 0) && hexDistance(actor.coord, u.coord) <= maxR)
          .sort((a, b) => hexDistance(actor.coord, a.coord) - hexDistance(actor.coord, b.coord))[0] || null;
      }
      if (tgt && tgt.alive) {
        this.executeAttack(actor, tgt, { ...cs.skill, ap: 0, mp: 0 });
      } else {
        this.addPopup(actor, '目標脫離射程!', '#bfbfbf');
        this.log(`💨 ${actor.name} 的【${cs.skill.name}】釋放時目標已脫離射程，攻擊落空！`);
      }
      this.finishTurn(actor, 0);
      return actor;
    }

    if (actor.timeStasisTurns > 0) {
      this.addPopup(actor, '⏳ 時光凝滯', '#d3adf7');
      this.log(`⏳ ${actor.name} 處於【時光凝滯】免疫狀態，跳過本輪行動。`);
      this.finishTurn(actor, 0);
      return actor;
    }

    if (actor.reconFalcon) {
      const nearFoes = this.units
        .filter(f => f.alive && f.faction !== actor.faction)
        .sort((a, b) => hexDistance(actor.coord, a.coord) - hexDistance(actor.coord, b.coord))
        .slice(0, 2);
      for (const nf of nearFoes) {
        if (nf.stealth > 0) nf.stealth = 0;
        nf.vulnerable = Math.max(nf.vulnerable || 0, 1);
        nf.vulnPct = Math.max(nf.vulnPct || 0, 20);
        this.animQueue.push({ type: 'vfx', shape: 'target_reticle', fromCol: actor.col, fromRow: actor.row, toCol: nf.col, toRow: nf.row, color: '#38bdf8', color2: '#fef08a', size: 1.0, duration: 16 });
        this.addPopup(nf, '🦅高空破隱易傷!', '#38bdf8');
      }
      if (nearFoes.length > 0) {
        this.log(`🦅 ${actor.name} 懸停高空鎖定 ${nearFoes.map(f => f.name).join('、')}，強制破隱並附加 1 輪【易傷】！`);
      }
      this.finishTurn(actor, 0);
      return actor;
    }

    if (actor.stun > 0) {
      actor.stun--;
      if (actor.stun === 0 && this.hasPersonality(actor, '百折不撓') && (actor.unyieldingCount || 0) < 2) {
        actor.unyieldingCount = (actor.unyieldingCount || 0) + 1;
        const sh = Math.round(actor.maxHp * 0.10);
        actor.shield = Math.max(actor.shield, sh);
        actor.ctb = Math.max(0, actor.ctb - 50);
        this.addPopup(actor, `百折不撓 盾+${sh}`, '#91d5ff');
      }
      this.addPopup(actor, '暈眩跳過', '#ffd666');
      this.log(`💫 ${actor.name} 陷入暈眩，跳過本輪！`);
      this.finishTurn(actor, 0);
      return actor;
    }

    actor.ap = Math.min(6, actor.ap + 3);
    actor.dealtDmgThisTurn = false;
    actor.stepsMovedThisTurn = 0;
    actor.firstStrikeExemptAp = 0;
    actor.chargeBonusUsedThisTurn = false;
    if (actor.weaken > 0) actor.weaken--;
    // 06.【沉著待機】: If previous turn ended without dealing damage -> gain 8% MaxHP shield & +4 MP
    if (actor.calmWaitBonusPending) {
      actor.calmWaitBonusPending = false;
      const sh = Math.round(actor.maxHp * 0.08);
      actor.shield = Math.max(actor.shield, sh);
      actor.curMp = Math.min(actor.maxMp, actor.curMp + 4);
      this.addPopup(actor, `沉著 盾+${sh}/+4MP`, '#91d5ff');
    }
    if (actor.equipAntiHealTurns > 0) {
      actor.equipAntiHealTurns--;
      if (actor.equipAntiHealTurns === 0) actor.equipAntiHealPct = 0;
    }
    actor.usedSelfBuffsThisTurn = new Set();
    if (actor.meditateTurns > 0) {
      actor.meditateTurns--;
      let gainAp = actor.meditateApPerTurn || 2;
      if ((actor.meditateZoneBonusAp || 0) > 0 && this.groundZones.some(z => z.faction === actor.faction && hexDistance(actor.coord, z.centerCoord) <= z.radius)) {
        gainAp += actor.meditateZoneBonusAp;
      }
      actor.ap = Math.min(8, actor.ap + gainAp);
      this.addPopup(actor, `冥想 +${gainAp} AP!`, '#69c0ff');
      if (actor.meditateTurns === 0) {
        actor.meditateApPerTurn = 2;
        actor.meditateZoneBonusAp = 0;
      }
    }
    if (actor.storedApNextTurn > 0) {
      const bonusAp = actor.storedApNextTurn;
      const wasInterrupted = !!actor.storedApInterrupted;
      actor.storedApNextTurn = 0;
      actor.storedApInterrupted = false;
      if (wasInterrupted) {
        if (actor.storeApHalfKeep) {
          const kept = Math.floor(bonusAp / 2);
          if (kept > 0) {
            actor.ap = Math.min(8, actor.ap + kept);
            this.addPopup(actor, `穩如泰山 保底 +${kept} AP!`, '#95de64');
            this.log(`🛡️ ${actor.name}【養精蓄銳・穩如泰山】雖遭強制位移仍保底返還 ${kept} AP！`);
          }
        } else {
          this.addPopup(actor, '養精蓄銳被打斷!', '#ff7875');
        }
      } else {
        const totalGain = bonusAp + (actor.storeApExtra || 0);
        actor.ap = Math.min(8, actor.ap + totalGain);
        if (actor.storeApCritRush) {
          actor.guaranteedNextSkillCrit = true;
          actor.movePoints = (actor.movePoints || 0) + 2;
          this.addPopup(actor, `蓄勢急襲 +${totalGain}AP 必暴+2步!`, '#ffd666');
        } else {
          this.addPopup(actor, `養精蓄銳 +${totalGain} AP!`, '#95de64');
        }
      }
      actor.storeApCritRush = false;
      actor.storeApExtra = 0;
      actor.storeApHalfKeep = false;
    }
    const startAp = actor.ap;

    this.runUnitAI(actor);

    const foes = this.units.filter(u => u.alive && u.faction !== actor.faction);
    if (foes.length > 0) {
      foes.sort((a, b) => hexDistance(actor.coord, a.coord) - hexDistance(actor.coord, b.coord));
      actor.facing = hexDirectionIndex(actor.coord, foes[0].coord);
      // Personality【謹慎游擊】: +3 MP if not adjacent to any enemy at turn end
      if (this.hasPersonality(actor, '謹慎游擊') && hexDistance(actor.coord, foes[0].coord) > 1) {
        actor.curMp = Math.min(actor.maxMp, actor.curMp + 3);
      }
    }

    // Affix【整裝待戰】: Auto-enter free Guard at normal turn end when eff phys_def >= 150
    if (actor.alive && !actor.casting && !actor.charging && actor.freeze <= 0 && !actor.meditatedThisTurn && actor.stance !== 'guard' && this.isReadyForBattle(actor)) {
      actor.stance = 'guard';
      this.notifyTacticalTrigger(actor);
      this.addPopup(actor, '整裝堅守!', '#91d5ff');
      this.log(`🛡️ ${actor.name} 觸發【整裝待戰】於輪末自動免費進入【堅守】！`);
    }
    actor.meditatedThisTurn = false;

    // Unbroken Freeze chill backlash (+150 CTB) & Frost/Freeze natural decay
    if (actor.freeze > 0) {
      actor.freeze = 0;
      actor.frost = 0;
      actor.ctb += 150;
      this.addPopup(actor, '寒氣反噬 +150', '#91d5ff');
      this.log(`❄️ ${actor.name} 未能破冰，受寒氣反噬退條 +150！`);
    } else if (actor.frost > 0) {
      actor.frost--;
    }

    if (actor.armorBreak > 0) actor.armorBreak--;
    if (actor.magDefBreak > 0) actor.magDefBreak--;
    if (actor.vulnerable > 0) actor.vulnerable--;
    if (actor.slowTurns > 0) actor.slowTurns--;
    if (actor.stealth > 0) actor.stealth--;
    if (actor.root > 0) actor.root--;
    if (actor.mindEyeTurns > 0) {
      actor.mindEyeTurns--;
      if (actor.mindEyeTurns === 0) {
        actor.mindEyeTargetId = null;
        actor.mindEyeDuelContract = false;
        actor.mindEyeKnightHonor = false;
      }
    }
    if (actor.vanguardWillTurns > 0) actor.vanguardWillTurns--;
    if (actor.hoverTurns > 0) {
      actor.hoverTurns--;
      if (actor.hoverTurns === 0 && !actor.isSummon) {
        actor.flying = false;
        if (actor.stance === 'hover') actor.stance = null;
        this.log(`🍃 ${actor.name} 結束【馭風凌空】安全降落地面。`);
      }
    }

    // 411【磁極雙星】: Whenever Pole A OR Pole B starts their turn -> pull 2 hexes (or repel 2 hexes) & BOTH poles take magic damage!
    for (const owner of this.units) {
      if (!owner.magneticLink) continue;
      const ml = owner.magneticLink;
      if (this.cycleNum > ml.expiresCycle) { owner.magneticLink = null; continue; }
      const ua = this.getUnit(ml.aId);
      const ub = this.getUnit(ml.bId);
      if (!ua || !ua.alive || !ub || !ub.alive) { owner.magneticLink = null; continue; }
      if (actor.id !== ua.id && actor.id !== ub.id) continue;
      const other = actor.id === ua.id ? ub : ua;
      const baseDir = hexDirectionIndex(actor.coord, other.coord);
      const pushDir = ml.repel ? ((baseDir + 3) % 6) : baseDir;
      if (ml.repel || hexDistance(actor.coord, other.coord) > 1) {
        this.applyKnockback(actor, pushDir, 2, owner, true);
      }
      this.animQueue.push({ type: 'vfx', shape: 'lightning_bolt', fromCol: ua.col, fromRow: ua.row, toCol: ub.col, toRow: ub.row, color: '#ec4899', color2: '#38bdf8', size: 1.3, duration: 16 });
      for (const pole of [ua, ub]) {
        if (!pole.alive) continue;
        const mDmg = Math.max(18, Math.round((owner.derived?.mag_atk || 100) * 0.55 * (100 / (100 + Math.max(0, pole.derived?.mag_def || 0)))));
        this.applyRawDamage(pole, mDmg, `磁極 -${mDmg}`, '#ec4899', owner);
      }
      if (!ml.repel && ua.alive && ub.alive && hexDistance(ua.coord, ub.coord) <= 1) {
        this.addStagger(ua, 100);
        this.addStagger(ub, 100);
        this.addPopup(ua, '🧲磁撞失衡!', '#38bdf8');
        this.addPopup(ub, '🧲磁撞失衡!', '#ec4899');
      }
      this.log(`🧲 ${actor.name} 輪次開始觸發【磁極雙星${ml.repel ? '・同極互斥' : ''}】，強制位移 2 格且 ${ua.name} 與 ${ub.name} 雙方皆承受磁力魔傷！`);
    }

    // 414【先知溯時】質變【時光凝滯】: Release stasis when caster's next turn starts
    for (const stU of this.units) {
      if (stU.timeStasisTurns > 0 && stU.timeStasisBy === actor.id) {
        stU.timeStasisTurns = 0;
        stU.timeStasisBy = null;
        this.addPopup(stU, '⏳ 凝滯解除', '#d3adf7');
      }
    }

    // 414【先知溯時】: Start-of-turn 0-AP tactical rewind (allies: lost >= 15% HP; enemies: moved >= 1 hex or healed)
    if (actor.timeAnchor) {
      const anc = actor.timeAnchor;
      actor.timeAnchor = null;
      const t = this.getUnit(anc.targetId);
      const isAllyAnchor = t && t.faction === actor.faction;
      const shouldRewind = t && t.alive && (isAllyAnchor
        ? (t.hp < anc.hp - Math.round(t.maxHp * 0.15))
        : (hexDistance(t.coord, anc.coord) >= 1 || t.hp > anc.hp));
      if (shouldRewind) {
        const occ = this.getOccupiedKeys(t.id);
        let dst = anc.coord;
        let dt = this.map.tiles.get(coordKey(dst));
        if (!dt || dt.terrain === 'wall' || occ.has(coordKey(dst))) {
          for (const d of HEX_DIRS) {
            const alt = { q: anc.coord.q + d.q, r: anc.coord.r + d.r, s: anc.coord.s + d.s };
            const at = this.map.tiles.get(coordKey(alt));
            if (at && at.terrain !== 'wall' && !occ.has(coordKey(alt))) { dst = alt; dt = at; break; }
          }
        }
        if (dt) { t.coord = dst; t.col = dt.col; t.row = dt.row; }
        const restored = isAllyAnchor ? Math.max(0, anc.hp - t.hp) : 0;
        t.hp = Math.min(t.maxHp, anc.hp);
        t.curMp = Math.min(t.maxMp, anc.mp);
        if (restored > 0) actor.stats.healDone += restored;
        this.animQueue.push({ type: 'vfx', shape: 'vortex_ring', fromCol: t.col, fromRow: t.row, toCol: t.col, toRow: t.row, color: '#a855f7', color2: '#fef08a', size: 1.35, duration: 22, subShape: 'heal_pillar', subSize: 0.95 });
        this.addPopup(t, isAllyAnchor ? `⏳ 溯時 +${restored}` : '⏳ 溯時拉回!', '#d3adf7');
        this.log(`⏳ ${actor.name} 觸發【先知溯時】將 ${t.name} 倒帶回快照位置${isAllyAnchor ? `並復原 ${restored} HP` : ''}！`);
      }
    }

    // 403【追殺印記】& 411【奔雷閃】: Start-of-turn 0-AP teleport behind marked target
    if (actor.pendingTeleport && actor.root === 0 && actor.stun === 0) {
      const pt = actor.pendingTeleport;
      actor.pendingTeleport = null;
      const tgt = this.getUnit(pt.targetId);
      const markValid = pt.kind !== 'stalk' || (tgt && tgt.stalkMarkBy === actor.id);
      if (tgt && tgt.alive && markValid) {
        if (pt.kind === 'stalk') {
          tgt.stalkMarkBy = null;
          actor.stalkBonusTargetId = tgt.id;
        }
        const behindDir = (tgt.facing + 3) % 6;
        const d = HEX_DIRS[behindDir];
        const occ = this.getOccupiedKeys(actor.id);
        let dst = { q: tgt.coord.q + d.q, r: tgt.coord.r + d.r, s: tgt.coord.s + d.s };
        let dt = this.map.tiles.get(coordKey(dst));
        if (!dt || dt.terrain === 'wall' || occ.has(coordKey(dst))) {
          dt = null;
          for (const dir of HEX_DIRS) {
            const alt = { q: tgt.coord.q + dir.q, r: tgt.coord.r + dir.r, s: tgt.coord.s + dir.s };
            const at = this.map.tiles.get(coordKey(alt));
            if (at && at.terrain !== 'wall' && !occ.has(coordKey(alt))) { dst = alt; dt = at; break; }
          }
        }
        if (dt) {
          actor.coord = dst; actor.col = dt.col; actor.row = dt.row;
          actor.facing = hexDirectionIndex(actor.coord, tgt.coord);
          this.animQueue.push({ type: 'vfx', shape: 'orb_bolt', fromCol: actor.col, fromRow: actor.row, toCol: tgt.col, toRow: tgt.row, color: pt.kind === 'thunder' ? '#91d5ff' : '#b37feb', size: 1.2 });
          this.addPopup(actor, pt.kind === 'thunder' ? '⚡ 奔雷瞬移!' : '🥷 追殺背閃!', '#b37feb');
          this.log(`⚡ ${actor.name} 發動【${pt.kind === 'thunder' ? '奔雷閃' : '追殺印記'}】0 AP 瞬移至 ${tgt.name} 正背後！`);
          if (pt.kind === 'thunder') {
            const blastFoes = this.units.filter(f => f.alive && f.faction !== actor.faction && hexDistance(actor.coord, f.coord) <= 1);
            for (const bf of blastFoes) {
              const lDmg = Math.max(15, Math.round(actor.derived.mag_atk * 0.85 * (100 / (100 + bf.derived.mag_def))));
              this.applyRawDamage(bf, lDmg, `奔雷閃 -${lDmg}`, '#91d5ff', actor);
            }
          }
        }
      }
    }
    if (actor.physicalRoot > 0) actor.physicalRoot--;

    // Natural cc_adapt decay after 3 quiet turns
    if (actor.ccAdapt > 0) {
      actor.ccQuietTurns = (actor.ccQuietTurns || 0) + 1;
      if (actor.ccQuietTurns >= 3) {
        actor.ccAdapt = 0;
        actor.ccQuietTurns = 0;
      }
    }

    const spentAp = Math.max(0, startAp - actor.ap);
    this.finishTurn(actor, spentAp);
    return actor;
  }

  finishTurn(actor, spentAp) {
    if (actor.tempoBroken > 0) actor.tempoBroken--;
    if (actor.alive && actor.enteredStandbyThisTurn && !actor.charging && !actor.casting) {
      actor.inStandby = true;
      actor.ctb = 0;
      actor.standbyElapsed = 0;
      actor.standbyStartCycle = this.cycleNum;
      if (!this.standbyPool.includes(actor.id)) this.standbyPool.push(actor.id);
      return;
    }
    if (actor.alive && !actor.charging && !actor.casting) {
      // 411【奔雷】質變【雷霆引流】: End-of-turn discharge accumulated thunder charges at nearest foe
      if (actor.benleiChargeMode && (actor.benleiCharges || 0) > 0) {
        const nearFoe = this.units
          .filter(f => f.alive && f.faction !== actor.faction && f.stealth === 0)
          .sort((a, b) => hexDistance(actor.coord, a.coord) - hexDistance(actor.coord, b.coord))[0];
        if (nearFoe) {
          const cDmg = Math.max(20, Math.round(actor.derived.mag_atk * 0.45 * actor.benleiCharges * (100 / (100 + Math.max(0, nearFoe.derived.mag_def)))));
          this.animQueue.push({ type: 'vfx', shape: 'lightning_bolt', fromCol: actor.col, fromRow: actor.row, toCol: nearFoe.col, toRow: nearFoe.row, color: '#0284c7', color2: '#fef9c3', size: 1.4, duration: 18 });
          this.applyRawDamage(nearFoe, cDmg, `雷霆引流 -${cDmg}`, '#38bdf8', actor);
          if (nearFoe.alive) this.addStagger(nearFoe, 100);
          this.log(`⚡ ${actor.name}【雷霆引流】傾瀉 ${actor.benleiCharges} 層雷荷劈向 ${nearFoe.name}，造成 ${cDmg} 傷害並【失衡】！`);
        }
        actor.benleiCharges = 0;
      }
      // 411【雷獄】強化【高壓磁場】: Stationary enemy inside enemy thunder_jail takes lightning strike at turn end
      if (!actor.movedThisTurn && !actor.flying && !this.hasAffix(actor, 'aff_levitate_boots')) {
        const staticZone = this.groundZones.find(z => z.kind === 'thunder_jail' && z.staticShock && z.faction !== actor.faction && hexDistance(actor.coord, z.centerCoord) <= z.radius);
        if (staticZone) {
          const sDmg = Math.max(15, Math.round((staticZone.power || 60) * 0.45 * (100 / (100 + Math.max(0, actor.derived.mag_def)))));
          this.animQueue.push({ type: 'vfx', shape: 'lightning_bolt', fromCol: actor.col, fromRow: actor.row, toCol: actor.col, toRow: actor.row, color: '#2563eb', color2: '#fde047', size: 1.35, duration: 18 });
          this.applyRawDamage(actor, sDmg, `高壓磁場 -${sDmg}`, '#38bdf8', this.getUnit(staticZone.ownerId));
        }
      }
      // 06.【沉著待機】: Mark bonus for next turn if no damage was dealt this turn
      if (!actor.dealtDmgThisTurn && this.hasPersonality(actor, '沉著待機')) {
        actor.calmWaitBonusPending = true;
      }
      // 423【迅猛連擊】 / 22.【先聲奪人】: Exempt AP backswing penalty
      const effectiveApBackswing = Math.max(0, spentAp + (actor.didFreeBasicThisTurn ? 1 : 0) - (actor.firstStrikeExemptAp || 0));
      const backswingPerAp = actor.lightRecoveryThisTurn ? 60 : 120;
      let backswing = actor.quickExitReady ? 0 : effectiveApBackswing * backswingPerAp;
      // 25.【游刃有餘】: End turn with >= 1 unspent AP -> +6% MaxHP shield & -30 CTB
      if (actor.ap >= 1 && this.hasPersonality(actor, '游刃有餘')) {
        const sh = Math.round(actor.maxHp * 0.06);
        actor.shield = Math.max(actor.shield, sh);
        backswing -= 30;
        this.addPopup(actor, `游刃 盾+${sh}`, '#91d5ff');
      }
      actor.ctb = Math.max(0, CTB_TRACK + backswing);
    }
    // 414 Rule: Summon turns do NOT trigger global -80 passive CTB pull
    if (!actor.isSummon) {
      for (const u of this.units) {
        if (u.alive && !u.inStandby && u.id !== actor.id) {
          // 423【後發先至】: If effective AGI <= 49, passive pull upgrades from 8% (-80) to 12% (-120)
          const effAgi = (u.baseStats?.AGI || 15) + (u.evStats?.AGI || 0);
          const pull = (this.hasKeystone(u, 'ks_str_con') && effAgi <= 49) ? 120 : PASSIVE_PULL;
          u.ctb = Math.max(0, u.ctb - pull);
          if (u.charging) u.charging.traveled += pull;
          if (u.casting) u.casting.traveled += pull;
        }
      }
    }
    this.checkWinner();
  }

  /** Compute 3-hex front arc keys (center + left/right 60 deg at distance 1) or 360-deg ring 1. */
  getSweepArcKeys(originCoord, dirIdx, is360 = false) {
    const keys = new Set();
    if (is360) {
      for (const d of HEX_DIRS) {
        keys.add(coordKey({ q: originCoord.q + d.q, r: originCoord.r + d.r, s: originCoord.s + d.s }));
      }
      return keys;
    }
    for (const idx of [(dirIdx + 5) % 6, dirIdx, (dirIdx + 1) % 6]) {
      const d = HEX_DIRS[idx];
      keys.add(coordKey({ q: originCoord.q + d.q, r: originCoord.r + d.r, s: originCoord.s + d.s }));
    }
    return keys;
  }

  getCrescentWaveKeys(originCoord, dirIdx, depth = 2) {
    const keys = new Set();
    const dMain = HEX_DIRS[dirIdx];
    const dL = HEX_DIRS[(dirIdx + 5) % 6];
    const dR = HEX_DIRS[(dirIdx + 1) % 6];
    let center = { ...originCoord };
    for (let step = 1; step <= depth; step++) {
      center = { q: center.q + dMain.q, r: center.r + dMain.r, s: center.s + dMain.s };
      keys.add(coordKey(center));
      keys.add(coordKey({ q: center.q + dL.q, r: center.r + dL.r, s: center.s + dL.s }));
      keys.add(coordKey({ q: center.q + dR.q, r: center.r + dR.r, s: center.s + dR.s }));
    }
    return keys;
  }

  countAoeHits(centerCoord, radius, pool) {
    if (!centerCoord) return 0;
    const r = Math.max(1, radius || 1);
    return pool.filter(u => u.alive && hexDistance(centerCoord, u.coord) <= r).length;
  }

  buildBasicAttackSkill(actor) {
    const wp = actor.equipment?.weapon?.weaponType || actor.appearance?.weaponType || actor.weaponType || '';
    const isStaff = wp === 'staff';
    const isBow = wp === 'bow' || (!wp && actor.behaviorMode === 'snipe');
    const isPole = wp === 'polearm';
    const baseR = isBow ? 4 : (isStaff ? 3 : (isPole ? 2 : 1));
    return {
      id: 'basic_attack',
      name: isBow ? '遠程普攻' : (isStaff ? '魔導普攻' : '普攻'),
      kind: isStaff ? 'offensive_spell' : 'basic_attack',
      ap: 1,
      mp: 0,
      cd: 0,
      range: baseR + (actor.aimBonusRange || 0),
      mult: 0.9,
    };
  }

  isReadyForBattle(u) {
    if (!this.hasAffix(u, 'aff_ready_for_battle')) return false;
    const effDef = u.armorBreak > 0 ? Math.round((u.derived?.phys_def || 0) * 0.75) : (u.derived?.phys_def || 0);
    return effDef >= 150;
  }

  canFollowUpBasic(actor, tgt, basicSk) {
    const needAp = this.getBasicAttackApCost(actor) + (actor.freeze > 0 ? 1 : 0);
    if (!actor.alive || !tgt || !tgt.alive || actor.ap < needAp) return false;
    const d = hexDistance(actor.coord, tgt.coord);
    if (d > basicSk.range) return false;
    if (basicSk.range > 1) {
      const occ = this.getOccupiedKeys(actor.id);
      occ.delete(coordKey(tgt.coord));
      return hasDirectLoS(this.map, actor.coord, tgt.coord, occ, false, this.hasAffix(actor, 'aff_eagle_pierce'));
    }
    return true;
  }

  /** Built-in post-attack retreat driven by squad tempo + personal behaviorMode */
  tryFlankRetreat(actor, foes) {
    if (!actor.alive || actor.stance === 'turret') return;
    const tempo = this.squadTactics[actor.faction]?.tempo || 'steady';
    if (tempo === 'push' && actor.behaviorMode !== 'flank') return;
    const adjFoes = foes.filter(f => f.alive && hexDistance(actor.coord, f.coord) <= 1).length;
    const isFront = actor.behaviorMode === 'hold_line' || actor.behaviorMode === 'vanguard';
    const wantRetreat = tempo === 'fortify'
      ? (!isFront && (adjFoes >= 1 || actor.hp / actor.maxHp < 0.65))
      : (actor.behaviorMode === 'flank' && (adjFoes >= 2 || actor.hp / actor.maxHp < 0.50)) || (!isFront && (adjFoes >= 2 || actor.hp / actor.maxHp < 0.50));
    if (!wantRetreat) return;
    const occ = this.getOccupiedKeys(actor.id);
    const retreatReach = findReachableTiles(this.map, actor.coord, 4, occ, false, {
      levitate: this.hasAffix(actor, 'aff_levitate_boots'),
      acrobat: this.hasAffix(actor, 'aff_acrobat_boots'),
    });
    let bestCoord = actor.coord;
    let bestScore = -1e9;
    for (const [k] of retreatReach.entries()) {
      const t = this.map.tiles.get(k);
      if (!t) continue;
      const aF = foes.filter(f => f.alive && hexDistance(t.coord, f.coord) <= 1).length;
      const nF = foes.filter(f => f.alive && hexDistance(t.coord, f.coord) <= 2).length;
      let sc = -aF * 45 - nF * 18;
      if (t.terrain === 'bush') sc += 20;
      if (t.row <= 2 || t.row >= 10) sc += 12;
      if (sc > bestScore) {
        bestScore = sc;
        bestCoord = t.coord;
      }
    }
    if (coordKey(bestCoord) !== coordKey(actor.coord)) {
      this.moveUnit(actor, bestCoord, occ);
      this.addPopup(actor, '側翼抽身!', '#91d5ff');
    }
  }

  hasAnyAilment(u) {
    return !!(u && (u.bleed > 0 || u.poison > 0 || u.armorBreak > 0 || u.slowTurns > 0 || u.frost > 0 || u.freeze > 0 || u.stun > 0 || u.stalkMarkBy));
  }

  checkGambitCondition(cond, actor, target, foes, allies, sk = null) {
    if (cond === 'always') return true;
    if (cond === 'ally_hp_lt_65') return allies.some(a => a.hp / a.maxHp < 0.65);
    if (cond === 'ally_hp_lt_40') return allies.some(a => a.hp / a.maxHp < 0.40);
    if (cond === 'ally_has_ailment') return allies.some(a => this.hasAnyAilment(a));
    if (cond === 'enemy_hp_lt_50') return !!(target && target.hp / target.maxHp < 0.50);
    if (cond === 'enemy_hp_lt_30') return !!(target && target.hp / target.maxHp < 0.30);
    if (cond === 'enemy_hit_this_cycle') return !!(target && (target.hitCycle === this.cycleNum || target.hp / target.maxHp < 0.35));
    if (cond === 'enemy_no_vulnerable') return !!(target && !(target.vulnerable > 0));
    if (cond === 'enemy_not_rooted') return !!(target && !(target.root > 0) && !(target.stun > 0));
    if (cond === 'enemy_has_bleed') return !!(target && target.bleed > 0);
    if (cond === 'enemy_charging') return foes.some(f => !!(f.charging || f.casting));
    if (cond === 'enemy_has_ailment') return !!(target && this.hasAnyAilment(target));
    if (cond === 'enemy_has_shield') return !!(target && target.shield > 0);
    if (cond === 'aoe_enemies_ge_2' || cond === 'aoe_enemies_ge_3') {
      const need = cond === 'aoe_enemies_ge_3' ? 3 : 2;
      const center = sk?.aoe_center_self ? actor.coord : (target ? target.coord : actor.coord);
      return this.countAoeHits(center, sk?.aoe_radius || 1, foes) >= need;
    }
    if (cond === 'enemy_in_range') {
      if (target && target.faction !== actor.faction) {
        const effRange = Math.max(1, sk?.range || 1) + (actor.aimBonusRange || 0);
        return hexDistance(actor.coord, target.coord) <= effRange;
      }
      return foes.some(f => hexDistance(actor.coord, f.coord) <= 4);
    }
    if (cond === 'self_not_moved') return !actor.movedThisTurn;
    if (cond === 'self_no_buff') {
      if (sk?.id === 'sk_419_3') return !(actor.fireHeartTurns > 0);
      if (sk?.id === 'sk_419_2') return !(actor.flameBladeTurns > 0);
      if (sk?.id === 'sk_417_2') return !(actor.mindEyeTurns > 0);
      if (sk?.id === 'sk_411_2') return actor.stance !== 'benlei';
      return !actor.stance || actor.stance !== sk?.id;
    }
    if (cond === 'self_hp_lt_65') return actor.hp / actor.maxHp < 0.65;
    if (cond === 'self_hp_gt_40') return actor.hp / actor.maxHp > 0.40;
    return true;
  }

  pickGambitTarget(targetRule, actor, foes, allies, sk = null) {
    if (targetRule === 'self' || sk?.self_only) {
      if (sk && !sk.self_only && (sk.kind === 'attack_skill' || sk.kind === 'offensive_spell')) {
        return [...foes].sort((a, b) => hexDistance(actor.coord, a.coord) - hexDistance(actor.coord, b.coord))[0] || null;
      }
      return actor;
    }
    const isAttackSk = sk && (sk.kind === 'attack_skill' || sk.kind === 'offensive_spell');
    if (isAttackSk && ['lowest_hp_ally', 'highest_atk_ally', 'slowest_ally', 'casting_ally', 'ally_has_ailment'].includes(targetRule)) {
      return [...foes].sort((a, b) => hexDistance(actor.coord, a.coord) - hexDistance(actor.coord, b.coord))[0] || null;
    }
    // docs/03 Sec 4: Pull-CTB auto-excludes self, stunned, and CTB <= 150
    if (sk?.pull_ctb) {
      const valid = allies.filter(a => a.id !== actor.id && a.stun <= 0 && a.ctb > 150);
      if (valid.length === 0) return null;
      if (targetRule === 'casting_ally') {
        const ch = valid.find(a => a.charging || a.casting);
        if (ch) return ch;
      }
      if (targetRule === 'slowest_ally') return [...valid].sort((a, b) => b.ctb - a.ctb)[0];
      if (targetRule === 'lowest_hp_ally') return [...valid].sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
      return [...valid].sort((a, b) => Math.max(b.derived.phys_atk, b.derived.mag_atk) - Math.max(a.derived.phys_atk, a.derived.mag_atk))[0];
    }
    // docs/03 Sec 9: Purify auto-excludes clean allies
    if (sk?.purify || targetRule === 'ally_has_ailment') {
      const sick = allies.filter(a => this.hasAnyAilment(a));
      return sick.sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0] || null;
    }
    if (targetRule === 'lowest_hp_ally') {
      return [...allies].sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0] || null;
    }
    if (targetRule === 'highest_atk_ally') {
      return [...allies].sort((a, b) => Math.max(b.derived.phys_atk, b.derived.mag_atk) - Math.max(a.derived.phys_atk, a.derived.mag_atk))[0] || null;
    }
    if (targetRule === 'slowest_ally') {
      return [...allies].sort((a, b) => b.ctb - a.ctb)[0] || null;
    }
    if (targetRule === 'max_aoe_enemies') {
      const r = sk?.aoe_radius || 1;
      return [...foes].sort((a, b) => {
        const diff = this.countAoeHits(b.coord, r, foes) - this.countAoeHits(a.coord, r, foes);
        return diff !== 0 ? diff : hexDistance(actor.coord, a.coord) - hexDistance(actor.coord, b.coord);
      })[0] || null;
    }
    if (targetRule === 'charging_enemy') {
      const ch = foes.filter(f => f.charging || f.casting);
      if (ch.length > 0) return ch.sort((a, b) => hexDistance(actor.coord, a.coord) - hexDistance(actor.coord, b.coord))[0];
      return null;
    }
    if (targetRule === 'lowest_hp_enemy') {
      return [...foes].sort((a, b) => a.hp - b.hp)[0] || null;
    }
    if (targetRule === 'hit_this_cycle_enemy') {
      const hitFoes = foes.filter(f => f.hitCycle === this.cycleNum);
      const pool = hitFoes.length > 0 ? hitFoes : foes;
      return [...pool].sort((a, b) => a.hp - b.hp)[0] || null;
    }
    if (targetRule === 'bleeding_enemy') {
      const bleedFoes = foes.filter(f => f.bleed > 0);
      if (bleedFoes.length > 0) return [...bleedFoes].sort((a, b) => a.hp - b.hp)[0];
      return null;
    }
    if (targetRule === 'unmarked_high_hp') {
      const unmarked = foes.filter(f => !(f.vulnerable > 0));
      const pool = unmarked.length > 0 ? unmarked : foes;
      return [...pool].sort((a, b) => b.hp - a.hp)[0] || null;
    }
    if (targetRule === 'non_focus_melee') {
      const focusId = this.squadTactics[actor.faction]?.focusTargetId || null;
      const unrooted = foes.filter(f => !(f.root > 0) && !(f.stun > 0));
      const nonFocus = unrooted.filter(f => f.id !== focusId);
      const pool = nonFocus.length > 0 ? nonFocus : (unrooted.length > 0 ? unrooted : foes);
      return [...pool].sort((a, b) => hexDistance(actor.coord, a.coord) - hexDistance(actor.coord, b.coord))[0] || null;
    }
    if (targetRule === 'highest_atk_enemy') {
      return [...foes].sort((a, b) => Math.max(b.derived.phys_atk, b.derived.mag_atk) - Math.max(a.derived.phys_atk, a.derived.mag_atk))[0] || null;
    }
    if (targetRule === 'lowest_def_enemy') {
      return [...foes].sort((a, b) => (a.derived.phys_def + a.derived.mag_def) - (b.derived.phys_def + b.derived.mag_def))[0] || null;
    }
    if (targetRule === 'highest_threat') {
      return [...foes].sort((a, b) => (b.boss ? 2 : 0) - (a.boss ? 2 : 0) || b.maxHp - a.maxHp)[0] || null;
    }
    return [...foes].sort((a, b) => hexDistance(actor.coord, a.coord) - hexDistance(actor.coord, b.coord))[0] || null;
  }

  makeSummonSprite(kind) {
    if (kind === 'golden_bear') {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><circle cx="20" cy="18" r="7" fill="#d97706" stroke="#451a03" stroke-width="2.5"/><circle cx="44" cy="18" r="7" fill="#d97706" stroke="#451a03" stroke-width="2.5"/><ellipse cx="32" cy="40" rx="21" ry="18" fill="#f59e0b" stroke="#451a03" stroke-width="2.5"/><circle cx="32" cy="27" r="15" fill="#fbbf24" stroke="#451a03" stroke-width="2.5"/><ellipse cx="32" cy="32" rx="7" ry="5" fill="#fef3c7"/><circle cx="26" cy="24" r="2.2" fill="#1a120b"/><circle cx="38" cy="24" r="2.2" fill="#1a120b"/><ellipse cx="32" cy="30" rx="3" ry="2" fill="#451a03"/><path d="M16 42 Q32 54 48 42" fill="none" stroke="#fef08a" stroke-width="3.5"/></svg>`;
      return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
    }
    if (kind === 'bear') {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><circle cx="20" cy="18" r="7" fill="#6b4423" stroke="#2b1a0d" stroke-width="2.5"/><circle cx="44" cy="18" r="7" fill="#6b4423" stroke="#2b1a0d" stroke-width="2.5"/><ellipse cx="32" cy="40" rx="20" ry="18" fill="#7c4f28" stroke="#2b1a0d" stroke-width="2.5"/><circle cx="32" cy="27" r="15" fill="#8b5a2b" stroke="#2b1a0d" stroke-width="2.5"/><ellipse cx="32" cy="32" rx="7" ry="5" fill="#d9b38c"/><circle cx="26" cy="24" r="2.2" fill="#1a120b"/><circle cx="38" cy="24" r="2.2" fill="#1a120b"/><ellipse cx="32" cy="30" rx="3" ry="2" fill="#2b1a0d"/><path d="M18 44 Q32 52 46 44" fill="none" stroke="#c9a456" stroke-width="3"/></svg>`;
      return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
    }
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><path d="M8 28 Q22 12 32 24 Q42 12 56 28 Q44 34 32 30 Q20 34 8 28 Z" fill="#c9933b" stroke="#3b260b" stroke-width="2.5"/><circle cx="32" cy="24" r="9" fill="#f5e6c8" stroke="#3b260b" stroke-width="2.2"/><polygon points="32,24 38,27 32,30" fill="#e6a23c" stroke="#3b260b" stroke-width="1.5"/><circle cx="29" cy="22" r="2" fill="#1a120b"/><path d="M24 34 L32 48 L40 34 Z" fill="#8c5e22" stroke="#3b260b" stroke-width="2"/></svg>`;
    return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
  }

  summonCompanion(actor, sk) {
    // 414 Rule: Max 1 active companion per owner (re-summoning replaces previous)
    for (const old of this.units) {
      if (old.alive && old.isSummon && old.ownerId === actor.id) {
        old.alive = false;
        old.hp = 0;
      }
    }
    const occ = this.getOccupiedKeys(null);
    let spawnTile = null;
    for (let dist = 1; dist <= 2 && !spawnTile; dist++) {
      for (const t of this.map.tiles.values()) {
        if (t.terrain === 'wall') continue;
        const k = coordKey(t.coord);
        if (occ.has(k)) continue;
        if (hexDistance(actor.coord, t.coord) === dist) {
          spawnTile = t;
          break;
        }
      }
    }
    if (!spawnTile) return false;

    const per = actor.baseStats?.PER || 20;
    const cha = actor.baseStats?.CHA || 20;
    const kind = sk.summon_kind;
    const isBear = kind === 'bear';
    const isGoldenBear = isBear && !!sk.goldenBear;
    const isFalcon = kind === 'falcon';
    const isReconFalcon = isFalcon && !!sk.reconFalcon;
    const maxHp = isBear
      ? Math.round((180 + (per + cha) * 3.2) * (isGoldenBear ? 1.35 : 1.0))
      : isFalcon
        ? Math.round(110 + (per + cha) * 1.6)
        : Math.max(50, Math.round(actor.maxHp * 0.20));
    const physAtk = isBear
      ? Math.round(45 + cha * 1.1)
      : isFalcon
        ? Math.round(55 + per * 1.35)
        : Math.round(actor.derived.phys_atk * 0.65);
    const derived = {
      ...actor.derived,
      max_hp: maxHp,
      max_mp: 0,
      phys_atk: physAtk,
      mag_atk: Math.round(actor.derived.mag_atk * 0.65),
      phys_def: isBear ? Math.round((55 + per * 1.1) * (isGoldenBear ? 1.45 : 1.0)) : Math.round(actor.derived.phys_def * 0.7),
      mag_def: isBear ? Math.round((40 + cha * 0.9) * (isGoldenBear ? 1.45 : 1.0)) : Math.round(actor.derived.mag_def * 0.7),
      dodge_pct: isFalcon ? 28 : (isBear ? 4 : actor.derived.dodge_pct),
      ctb_speed: isFalcon ? (240 + (sk.falconSpeedBonus || 0)) : (isBear ? 145 : actor.derived.ctb_speed),
      move_points: isFalcon ? 10 : (isBear ? 6 : actor.derived.move_points),
    };
    const summonSkills = isBear
      ? [{ id: 'bear_swipe', name: '熊掌猛拍', kind: 'attack_skill', ap: 1, mp: 0, cd: 1, range: 1, mult: 1.0, knockback: 1 }]
      : isReconFalcon
        ? []
        : isFalcon
          ? [{ id: 'falcon_dive', name: '高空俯衝', kind: 'attack_skill', ap: 1, mp: 0, cd: 0, range: 1, mult: 1.05 }]
          : [{ id: 'clone_strike', name: '影襲', kind: 'attack_skill', ap: 1, mp: 0, cd: 0, range: 1, mult: 0.95 }];

    const unit = {
      id: `sum_${actor.id}_${kind}_${this.turnCount}`,
      name: isGoldenBear ? `${actor.name}的金熊` : isBear ? `${actor.name}的戰熊` : isReconFalcon ? `${actor.name}的偵查鷹` : isFalcon ? `${actor.name}的獵鷹` : `${actor.name}的分身`,
      faction: actor.faction,
      isSummon: true,
      ownerId: actor.id,
      summonKind: kind,
      flying: isFalcon,
      reconFalcon: isReconFalcon,
      sprite: kind === 'shadow_clone' ? actor.sprite : this.makeSummonSprite(isGoldenBear ? 'golden_bear' : kind),
      coord: spawnTile.coord,
      col: spawnTile.col,
      row: spawnTile.row,
      facing: actor.facing,
      hp: maxHp,
      maxHp,
      curMp: 0,
      maxMp: 0,
      shield: 0,
      ap: 2,
      ctb: 450,
      alive: true,
      baseStats: { ...actor.baseStats },
      derived,
      personalities: [],
      keystones: (isBear && sk.bearImmovable) ? ['ks_con'] : [],
      equipment: {},
      behaviorMode: isBear ? 'hold_line' : 'flank',
      skills: summonSkills,
      gambits: [],
      cds: {},
      stun: 0, bleed: 0, bleedPower: 0, poison: 0, poisonUnitDmg: 10,
      burn: 0, frost: 0, freeze: 0, root: 0, armorBreak: 0, vulnerable: 0, slowTurns: 0, slowPct: 0,
      stealth: 0, stance: null, charging: null, casting: null,
      ccAdapt: 0, ccQuietTurns: 0, statusApplyPower: {},
      stats: { dmgDealt: 0, dmgTaken: 0, healDone: 0, shieldDone: 0, kills: 0, turnsActed: 0, skillsUsed: {} },
    };
    this.units.push(unit);
    this.emitSkillVfx(sk, actor, unit, { shape: 'heal_pillar', color: '#ffd666', size: 1.15 });
    this.addPopup(unit, isBear ? '🐻 戰熊登場!' : isFalcon ? '🦅 獵鷹升空!' : '🥷 影分身!', '#ffd666');
    this.log(`✨ ${actor.name} 召喚了【${unit.name}】（HP ${maxHp}）加入戰場！`);
    return true;
  }

  castSelfBuff(actor, sk) {
    if (actor.didFreeBasicThisTurn) return false; // 0-AP free basic locks out active skills for the rest of the turn
    if (this.tryInsightSkillBlock(actor, sk)) return false;
    let selfApCost = sk.ap || 0;
    if (sk.firstTurnApDiscount > 0 && (actor.actionTurns || 1) <= 1 && !actor.firstTurnDiscountUsed) {
      actor.firstTurnDiscountUsed = true;
      selfApCost = Math.max(1, selfApCost - sk.firstTurnApDiscount);
      this.addPopup(actor, '固有先機 -1AP!', '#ffd666');
    }
    if (!this.payFreezeBreakIfNeeded(actor, selfApCost)) return false;
    actor.ap = Math.max(0, actor.ap - selfApCost);
    actor.curMp = Math.max(0, actor.curMp - (sk.mp || 0));
    actor.skillsCastThisTurn = (actor.skillsCastThisTurn || 0) + 1;
    if (sk.cd > 0) actor.cds[sk.id] = sk.cd;
    actor.stats.skillsUsed[sk.name] = (actor.stats.skillsUsed[sk.name] || 0) + 1;
    if (sk.id === 'sk_410_1' && this.hasEmergencySubstitute(actor)) return false; // 純被動【危急替身】不可主動施放
    if (sk.summon_kind) {
      const ok = this.summonCompanion(actor, sk);
      // 410【暗影分身】質變【影遁替身】: 本體立即潛行 2 輪並無借機傳送至 3 格內安全空位
      if (ok && sk.id === 'sk_410_1' && sk.shadowStepDecoy && actor.alive) {
        actor.stealth = Math.max(actor.stealth || 0, 2);
        const occ = this.getOccupiedKeys(actor.id);
        const foes = this.units.filter(f => f.alive && f.faction !== actor.faction);
        let bestSafe = null, bestScore = -Infinity;
        for (const tile of this.map.tiles.values()) {
          const tk = coordKey(tile.coord);
          if (tile.terrain === 'wall' || occ.has(tk)) continue;
          const dSelf = hexDistance(actor.coord, tile.coord);
          if (dSelf < 1 || dSelf > 3) continue;
          const minFoeD = foes.length ? Math.min(...foes.map(f => hexDistance(tile.coord, f.coord))) : dSelf;
          if (minFoeD > bestScore) { bestScore = minFoeD; bestSafe = tile; }
        }
        if (bestSafe) {
          const fc = actor.col, fr = actor.row;
          actor.coord = { ...bestSafe.coord }; actor.col = bestSafe.col; actor.row = bestSafe.row;
          this.animQueue.push({ type: 'vfx', shape: 'shadow_dash', fromCol: fc, fromRow: fr, toCol: bestSafe.col, toRow: bestSafe.row, color: '#312e81', color2: '#818cf8', size: 1.2, duration: 16 });
          this.addPopup(actor, '影遁替身!', '#a78bfa');
        }
      }
      return ok;
    }
    let note = `施展【${sk.name}】進入增益態勢！`;
    if (sk.id === 'sk_404_1' || sk.id === 'sk_407_3') {
      actor.stance = sk.id === 'sk_404_1' ? 'aim' : 'turret';
      if (sk.id === 'sk_404_1' && sk.aimDoubleShot) {
        actor.aimBonusRange = 0;
        actor.aimDoubleShotReady = true;
      } else {
        actor.aimBonusRange = 1;
        actor.aimDoubleShotReady = false;
      }
      if (sk.id === 'sk_407_3') {
        actor.turretRampEnabled = !!sk.turretRampDmg;
        actor.turretRampStacks = 0;
        actor.turretKbDist = 1 + (sk.turretKbBonus || 0);
      }
      actor.aimHighGroundBonus = sk.aimHighGroundBonus || 0;
      if (sk.lightRecovery) actor.lightRecoveryThisTurn = true;
      note = sk.id === 'sk_404_1' && sk.aimDoubleShot
        ? `進入【瞄準・雙重連發】態勢（遠程普攻自動額外連射 0.55× 1 箭${actor.aimHighGroundBonus > 0 ? '、高地 +15%' : ''}）！`
        : `進入【${sk.name}】態勢（射程 +1${sk.id === 'sk_407_3' ? `、免疫擊退拉拽、無視 30% 物防、擊退 ${actor.turretKbDist} 格` : ''}${actor.aimHighGroundBonus > 0 ? '、高地 +15%' : ''}）！`;
    } else if (sk.id === 'sk_402_1') {
      actor.stance = 'deflect';
      actor.deflectShockwave = !!sk.deflectShockwave;
      actor.deflectStoredDmg = 0;
      actor.deflectDesperate = !!sk.desperateDeflect;
      if (sk.lightRecovery) actor.lightRecoveryThisTurn = true;
      const tags = [];
      if (actor.deflectShockwave) tags.push('蓄勢震波 40% 範圍反震');
      else tags.push('反擊近身敵人');
      if (actor.lightRecoveryThisTurn) tags.push('輕盈收招後搖減半');
      if (actor.deflectDesperate) tags.push('半血以下額外減傷與增反');
      note = `展開【卸力】態勢（減傷 25%、${tags.join('、')}）！`;
    } else if (sk.id === 'sk_402_4') {
      this.activateShieldWall(actor, null, sk, sk._aimCoord || null);
      return true;
    } else if (sk.id === 'sk_403_4') {
      actor.stealth = sk.stealthAmbush ? 1 : 2;
      actor.stealthAmbushReady = !!sk.stealthAmbush;
      actor.stealthMoveBonus = sk.stealthMoveBonus || 0;
      if (actor.stealthMoveBonus > 0) {
        actor.movePoints = (actor.movePoints || 0) + actor.stealthMoveBonus;
      }
      if (sk.lightRecovery) actor.lightRecoveryThisTurn = true;
      this.reduceEmergencySubstituteCd(actor);
      const sTags = [`${actor.stealth} 輪`];
      if (actor.stealthAmbushReady) sTags.push('暗影伏殺破隱 +35% 暴傷＋失衡');
      if (actor.stealthMoveBonus > 0) sTags.push('鬼影疾步 +2 步');
      if (sk.lightRecovery) sTags.push('輕盈收招後搖減半');
      note = `施展【暗影潛行】隱匿身形（${sTags.join('、')}）！`;
    } else if (sk.id === 'sk_408_1' || sk.id === 'sk_409_4' || sk.id === 'sk_419_2') {
      let sh = sk.id === 'sk_409_4'
        ? Math.round((actor.baseStats?.CON || 20) * 6 * (1 + (actor.derived?.heal_shield_pct || 0) / 100))
        : Math.round(actor.maxHp * 0.22);
      if (sk.id === 'sk_409_4' && sk.desperateShieldBonus > 0 && actor.hp / Math.max(1, actor.maxHp) <= 0.50) {
        sh = Math.round(sh * (1 + sk.desperateShieldBonus));
      }
      if (sk.id === 'sk_419_2' && sk.lowHpShieldBonus > 0 && actor.hp / Math.max(1, actor.maxHp) <= 0.50) {
        sh = Math.round(sh * (1 + sk.lowHpShieldBonus));
      }
      actor.shield = Math.max(actor.shield, sh);
      actor.stats.shieldDone += sh;
      if (sk.id === 'sk_409_4') {
        actor.scapegoatActive = true;
        actor.scapegoatTakeAilments = !!sk.scapegoatTakeAilments;
        for (const al of this.units) {
          if (al.alive && al.faction === actor.faction && al.id !== actor.id) {
            this.emitSkillVfx(sk, actor, al, { shape: 'tether_link', color: '#f59e0b', color2: '#fef3c7', size: 1.25 });
            this.addPopup(al, '🛡️代罪連結!', '#f59e0b');
          }
        }
        this.animQueue.push({ type: 'vfx', shape: 'shield_dome', fromCol: actor.col, fromRow: actor.row, toCol: actor.col, toRow: actor.row, color: '#f59e0b', color2: '#fef3c7', size: 1.4, duration: 22 });
        note = `展開【代罪羔羊】獲得 ${sh} 護盾並建立全隊 70% 轉傷連結${actor.scapegoatTakeAilments ? '（萬罪承身：代承全隊異常）' : ''}！`;
      } else if (sk.id === 'sk_419_2') {
        const fDur = 2 + (sk.flameBladeDurBonus || 0);
        actor.flameBladeTurns = fDur;
        actor.flameArmorBurstActive = !!sk.flameArmorBurst;
        note = `展開【炎鎧魔劍】獲得 ${sh} 護盾與 ${fDur} 輪烈焰附魔${sk.flameArmorBurst ? '（炎鎧震爆就緒）' : ''}！`;
      } else {
        note = `展開【${sk.name}】獲得 ${sh} 點護盾！`;
      }
    } else if (sk.id === 'sk_419_3') {
      if (sk.bloodResetSpellCd) {
        let bestId = null, bestCd = 0;
        for (const [sid, cdVal] of Object.entries(actor.cds || {})) {
          if (sid !== 'sk_419_3' && cdVal > bestCd) { bestCd = cdVal; bestId = sid; }
        }
        if (bestId && bestCd > 0) {
          const hpCost = Math.round(actor.maxHp * 0.08 * bestCd);
          if (sk.bloodDebtInstallments > 0) {
            actor.cds[bestId] = 0;
            actor.bloodDebtTurns = sk.bloodDebtInstallments;
            actor.bloodDebtPerTurn = Math.max(10, Math.round(hpCost / sk.bloodDebtInstallments));
            this.addPopup(actor, `🔥分期血債 CD歸0!`, '#ef4444');
          } else if (actor.hp > hpCost) {
            actor.hp -= hpCost;
            actor.cds[bestId] = 0;
            this.addPopup(actor, `🔥焚血續詠 -${hpCost}HP`, '#ef4444');
          }
        }
        if (sk.bloodForAp && actor.ap < 2 && actor.hp > Math.round(actor.maxHp * 0.10)) {
          const apCostHp = Math.round(actor.maxHp * 0.10);
          actor.hp -= apCostHp;
          actor.ap = Math.min(8, (actor.ap || 0) + 1);
          this.addPopup(actor, `以血代步 +1AP!`, '#ef4444');
        }
        actor.fireHeartTurns = 2;
        note = `發動【烈火焚心・焚血續詠】燃燒血氣強行重置法術冷卻！`;
      } else {
        const hpCost = Math.max(1, Math.round(actor.maxHp * 0.10));
        actor.hp = Math.max(1, actor.hp - hpCost);
        this.addPopup(actor, `焚心 -${hpCost}`, '#ef4444');
        actor.fireHeartTurns = 2;
        note = `施展【烈火焚心】自損 ${hpCost} 生命，物魔互補並以目標較低防禦結算（2 輪）！`;
      }
    } else if (sk.id === 'sk_411_2') {
      actor.stance = 'benlei';
      actor.benleiChargeMode = !!sk.thunderChargeMode;
      actor.benleiCharges = 0;
      if (sk.lightRecovery) actor.lightRecoveryThisTurn = true;
      note = actor.benleiChargeMode
        ? `進入【奔雷・雷霆引流】態勢（移動累積雷荷，輪次結束集中劈雷＋失衡）！`
        : `進入【奔雷態勢】移動即劈落雷擊（單輪上限 3 次）！`;
    } else if (sk.id === 'sk_421_1') {
      actor.stance = 'assist_fire';
      actor.assistFireCount = 0;
      actor.assistFireLimit = sk.unlimitedAssistFire ? 99 : 3;
      actor.assistTacticalTrigger = !!sk.tacticalAssistTrigger;
      if (sk.lightRecovery) actor.lightRecoveryThisTurn = true;
      note = `進入【援護射擊】態勢（${sk.unlimitedAssistFire ? '火力傾瀉：無限次' : '上限 3 次'}），友軍出手時同步補射！`;
    } else if (sk.id === 'sk_421_3') {
      actor.stance = 'overwatch';
      actor.overwatchCharges = (sk.overwatchSnipeCrit || sk.doubleOverwatch) ? 2 : 1;
      actor.overwatchSnipeCrit = !!sk.overwatchSnipeCrit;
      actor.overwatchStagger = 100 + (sk.heavyStaggerBonus || 0);
      note = sk.overwatchSnipeCrit
        ? `進入【戒備射擊・搶先狙殺】態勢（最多 2 次 1.4× 必暴搶先狙擊）！`
        : `進入【戒備射擊】態勢（最多 ${actor.overwatchCharges} 次搶先斷招＋失衡 +${actor.overwatchStagger}）！`;
    } else if (sk.id === 'sk_405_2') {
      actor.meditateTurns = sk.meditateBurst4Ap ? 1 : 2;
      actor.meditateApPerTurn = sk.meditateBurst4Ap ? 4 : 2;
      actor.meditateZoneBonusAp = sk.meditateZoneBonusAp || 0;
      if (sk.lightRecovery) actor.lightRecoveryThisTurn = true;
      note = sk.meditateBurst4Ap
        ? `進入【冥想・凝神爆發】（下輪開局直接 +4 AP${actor.meditateZoneBonusAp ? '、法陣內額外 +1 AP' : ''}）！`
        : `進入【冥想】凝神聚氣（下 2 輪開局各額外 +2 AP${actor.meditateZoneBonusAp ? '、法陣內額外 +1 AP' : ''}）！`;
    } else if (sk.id === 'sk_404_4') {
      const stored = actor.ap;
      actor.ap = 0;
      actor.storedApNextTurn = Math.min(6, (actor.storedApNextTurn || 0) + stored);
      actor.storedApInterrupted = false;
      actor.storeApCritRush = !!sk.storeApCritRush;
      actor.storeApExtra = sk.storeApExtra || 0;
      actor.storeApHalfKeep = !!sk.storeApHalfKeep;
      note = `施展【養精蓄銳】蓄存 ${stored} 點 AP 留待下輪爆發${actor.storeApCritRush ? '（蓄勢急襲：下輪首技必暴＋2步）' : ''}！`;
    } else if (sk.id === 'sk_405_3') {
      const zCenter = sk._aimCoord || actor.coord;
      const zRad = 1 + (sk.zoneRadiusBonus || 0);
      const zKind = sk.arcaneReverseZone ? 'arcane_reverse' : 'arcane_amp';
      this.placeGroundZone(actor, zKind, zCenter, zRad, 2, sk.arcaneReverseZone ? 0.20 : 0.25);
      const gz = this.groundZones[this.groundZones.length - 1];
      if (gz && sk.zoneMpDiscount > 0) gz.mpDiscount = sk.zoneMpDiscount;
      note = sk.arcaneReverseZone
        ? `展開【奧術逆轉陣】（半徑 ${zRad} 環敵方受魔傷 +20%、雙防 -15%）！`
        : `展開【奧術增幅陣】（半徑 ${zRad} 環友軍法傷 +25%${sk.zoneMpDiscount ? '、施法 MP -30%' : ''}）！`;
    } else if (sk.id === 'sk_413_2') {
      const pCoord = sk._aimCoord || actor.coord;
      const pt = this.map.tiles.get(coordKey(pCoord));
      if (pt) {
        const pDur = 2 + (sk.zoneDurBonus || 0);
        this.groundObjects = this.groundObjects.filter(o => !(o.kind === 'ice_prism' && o.ownerId === actor.id));
        this.groundObjects.push({
          id: `prism_${actor.id}_${this.turnCount}`,
          kind: 'ice_prism',
          ownerId: actor.id,
          faction: actor.faction,
          coord: { ...pt.coord },
          col: pt.col,
          row: pt.row,
          expiresCycle: this.cycleNum + pDur,
          novaAoE: !!sk.prismNovaAoE,
        });
      }
      note = `立起【寒冰稜鏡】（${sk.prismNovaAoE ? '廣域冰爆：遭射擊碎裂引爆半徑 2 環' : '六芒折射：遭射擊同時折射 6 道寒冰光束'}）！`;
    } else if (sk.id === 'sk_412_3') {
      actor.flying = true;
      actor.stance = sk.windCruiseMode ? 'cruise' : 'hover';
      actor.hoverTurns = 2;
      actor.hoverHighGroundBonus = sk.hoverHighGroundBonus || 0;
      actor.aimBonusRange = sk.windCruiseMode ? 2 : 99;
      note = sk.windCruiseMode
        ? `施展【馭風凌空・御風巡航】升空至 H+7（2 輪，射程 +2、自由飛行無視地形與堅守）！`
        : `施展【馭風凌空】升空懸浮至 H+7（2 輪，全圖無限射程、免疫純近戰主動攻擊）！`;
    } else if (sk.id === 'sk_417_2') {
      const lockR = 5 + (sk.lockRangeBonus || 0);
      const visibleFoes = this.units.filter(f => f.alive && f.faction !== actor.faction && (sk.calmMindPullReveal || f.stealth === 0));
      const inRange = visibleFoes.filter(f => hexDistance(actor.coord, f.coord) <= lockR);
      const targetFoe = (inRange.length ? inRange : visibleFoes).sort((a, b) => hexDistance(actor.coord, a.coord) - hexDistance(actor.coord, b.coord))[0];
      if (targetFoe) {
        actor.mindEyeTargetId = targetFoe.id;
        actor.mindEyeTurns = 2; // Lasts through this turn + next turn (does NOT overwrite actor.stance)
        actor.mindEyeDuelContract = !!sk.duelContract;
        actor.mindEyeKnightHonor = !!sk.knightHonorDuel;
        if (sk.calmMindPullReveal && targetFoe.stealth > 0) {
          targetFoe.stealth = 0;
          this.addPopup(targetFoe, '👁️心眼破隱!', '#38bdf8');
        }
        this.animQueue.push({ type: 'vfx', shape: 'tether_link', fromCol: actor.col, fromRow: actor.row, toCol: targetFoe.col, toRow: targetFoe.row, color: '#38bdf8', color2: '#e2e8f0', size: 1.05, duration: 20 });
        this.animQueue.push({ type: 'vfx', shape: 'target_reticle', fromCol: actor.col, fromRow: actor.row, toCol: targetFoe.col, toRow: targetFoe.row, color: '#e2e8f0', color2: '#38bdf8', size: 1.3, duration: 24 });
        this.addPopup(targetFoe, '👁️心眼鎖定!', '#38bdf8');
      }
      if (sk.calmMindPullReveal && !actor.movedThisTurn) {
        actor.ctb = Math.max(0, (actor.ctb || 0) - 100);
        this.addPopup(actor, '氣定神閒 -100條!', '#38bdf8');
      }
      note = `瞬發開啟【心眼】，鎖定 ${targetFoe ? targetFoe.name : '目標'}（必中且無視格擋${sk.duelContract ? '、決鬥邀約' : ''}${sk.knightHonorDuel ? '、騎士榮譽 +15%' : ''}）！`;
    } else if (sk.id === 'sk_416_4') {
      if (sk.baguaQiShiPassive || sk.baguaFleshReflect) {
        actor.baguaQiShiMode = !!sk.baguaQiShiPassive;
        actor.baguaFleshReflectMode = !!sk.baguaFleshReflect;
        actor.noQiShiDecay = !!sk.noQiShiDecay;
        actor.qiShiStacks = Math.min(10, Math.max(actor.qiShiStacks || 0, 1));
        note = sk.baguaFleshReflect
          ? `啟動【八卦陣・肉身反震】被動（起勢 ${actor.qiShiStacks} 層，閃避歸 0，每層返還 8% 受擊傷害）！`
          : `啟動【八卦陣・起勢】被動（起勢 ${actor.qiShiStacks} 層，每層 +2% 閃避、-2.5% 受擊減傷）！`;
      } else {
        const bDur = 2 + (sk.zoneDurBonus || 0);
        this.placeGroundZone(actor, 'bagua', actor.coord, 1, bDur, 1);
        note = `展開【八卦陣】（持續 ${bDur} 輪，反彈陣內首發遠程與近戰攻擊）！`;
      }
    } else {
      actor.stance = sk.id;
    }
    this.syncUnitChannel(actor);
    this.emitSkillVfx(sk, actor, actor, { shape: 'shield_dome', color: '#ffd666', size: 1.05 });
    this.addPopup(actor, `✦ ${sk.name}`, '#ffd666');
    this.log(`✨ ${actor.name} ${note}`);
    return true;
  }

  runUnitAI(actor) {
    if (actor.dummyPassive) {
      this.log(`🪵 ${actor.name}（測試假人）原地待機。`);
      return;
    }
    const foes = this.units.filter(u => u.alive && u.faction !== actor.faction && u.stealth === 0);
    const allies = this.units.filter(u => u.alive && u.faction === actor.faction);
    if (foes.length === 0) return;
    if (actor.dummyCastLoop) {
      if (!actor.casting) {
        actor.casting = {
          skill: { id: 'dummy_cast', name: '假人詠唱測試', kind: 'offensive_spell', ap: 0, mp: 0, cd: 0, range: 6, mult: 0.05 },
          targetId: foes[0].id,
          traveled: 0,
        };
        actor.ctb = 400;
        this.notifyTacticalTrigger(actor);
        this.addPopup(actor, '🔮詠唱測試 400!', '#b37feb');
        this.log(`🔮 ${actor.name}（詠唱靶機）開始詠唱【假人詠唱測試】（400 軌距，可供測試斷法與洞察先機）！`);
      }
      return;
    }

    const occ = this.getOccupiedKeys(actor.id);
    const mp = this.effectiveMovePoints(actor);
    const moveOpts = {
      levitate: this.hasAffix(actor, 'aff_levitate_boots'),
      acrobat: this.hasAffix(actor, 'aff_acrobat_boots'),
    };
    const reach = findReachableTiles(this.map, actor.coord, mp, occ, false, moveOpts);

    // Meditate (【調息】 1 AP -> recover 25% max_mp + CHA*0.5, ends turn) if caster is out of MP
    const hasMpSkills = (actor.skills || []).some(s => (s.mp || 0) > 0);
    if (hasMpSkills && actor.curMp < 10 && actor.ap >= 1 && this.payFreezeBreakIfNeeded(actor, 1)) {
      actor.ap -= 1;
      const regen = Math.round(actor.maxMp * 0.25 + (actor.baseStats?.CHA || 15) * 0.5);
      actor.curMp = Math.min(actor.maxMp, actor.curMp + regen);
      this.animQueue.push({ type: 'vfx', shape: 'heal_pillar', fromCol: actor.col, fromRow: actor.row, toCol: actor.col, toRow: actor.row, color: '#69c0ff', size: 1.0 });
      this.addPopup(actor, `調息 +${regen} MP`, '#69c0ff');
      this.log(`🧘 ${actor.name} 施展【調息】回復 ${regen} MP 並結束本輪。`);
      actor.meditatedThisTurn = true;
      return;
    }

    // Special Fleeing AI (Crystal Frog Intercept)
    if (actor.behaviorMode === 'flee') {
      let bestTile = actor.coord;
      let bestScore = actor.col * 20;
      for (const [k] of reach.entries()) {
        const t = this.map.tiles.get(k);
        if (!t) continue;
        const minFoeDist = Math.min(...foes.map(f => hexDistance(t.coord, f.coord)));
        const score = t.col * 22 + minFoeDist * 6;
        if (score > bestScore) {
          bestScore = score;
          bestTile = t.coord;
        }
      }
      this.moveUnit(actor, bestTile, occ);
      actor.fleeTurnsLeft--;
      if (actor.alive && (actor.col >= 13 || actor.fleeTurnsLeft <= 0)) {
        this.addPopup(actor, '溜走啦!', '#ffd666');
        this.log(`🐸 ${actor.name} 縱身一躍鑽進界門裂隙逃走了！`);
        this.winner = 'escaped';
      } else if (actor.alive) {
        this.addPopup(actor, `剩 ${actor.fleeTurnsLeft} 輪逃脫`, '#ffe58f');
        this.log(`🐸 ${actor.name} 死命往裂隙深處竄逃！（剩餘 ${actor.fleeTurnsLeft} 次行動即逃脫）`);
      }
      return;
    }

    // 0. Hero / Ghost Squad Gambit rules (evaluated in strict priority order, multi-action loop per docs/03 Sec 3)
    if (Array.isArray(actor.gambits) && actor.gambits.length > 0) {
      // docs/03 Sec 6: Turn-1 Flank Ambush — don't dive solo into 2+ foes before frontline tank engages
      if (actor.behaviorMode === 'flank' && this.cycleNum === 1) {
        const hasTank = allies.some(a => a.id !== actor.id && (a.behaviorMode === 'hold_line' || a.behaviorMode === 'vanguard'));
        const tankEngaged = allies.some(a => a.id !== actor.id && (a.behaviorMode === 'hold_line' || a.behaviorMode === 'vanguard') && foes.some(f => hexDistance(a.coord, f.coord) <= 2));
        if (hasTank && !tankEngaged) {
          let ambushCoord = actor.coord;
          let bestSc = -1e9;
          for (const [k] of reach.entries()) {
            const t = this.map.tiles.get(k);
            if (!t) continue;
            const minD = Math.min(...foes.map(f => hexDistance(t.coord, f.coord)));
            if (minD <= 3) continue; // Stay outside enemy Turn-1 melee dive range
            let sc = -Math.abs(minD - 4) * 10;
            if (t.row <= 2 || t.row >= 10) sc += 22;
            if (t.terrain === 'bush') sc += 25;
            if (sc > bestSc) { bestSc = sc; ambushCoord = t.coord; }
          }
          if (coordKey(ambushCoord) !== coordKey(actor.coord)) {
            this.moveUnit(actor, ambushCoord, occ);
            this.addPopup(actor, '側翼埋伏', '#95de64');
            this.log(`🥷 ${actor.name} 先行繞往側翼埋伏，等待前排接敵後切入！`);
            return;
          }
        }
      }

      let actedCount = 0;
      let didCombatAction = false;
      let lastAttackTgt = null;
      let reservedWait = false;
      for (let pass = 0; pass < 4 && actor.alive && actor.ap >= 1 && !actor.casting && !actor.charging; pass++) {
        const curFoes = this.units.filter(u => u.alive && u.faction !== actor.faction && u.stealth === 0);
        const curAllies = this.units.filter(u => u.alive && u.faction === actor.faction);
        if (curFoes.length === 0) break;
        const curReach = actor.movedThisTurn
          ? new Map([[coordKey(actor.coord), { cost: 0, path: [actor.coord], climb: false }]])
          : findReachableTiles(this.map, actor.coord, mp, this.getOccupiedKeys(actor.id), false, moveOpts);

        let firedThisPass = false;
        for (const rule of actor.gambits) {
          if (!rule.enabled) continue;
          const rawSk = (actor.skills || []).find(s => s.id === rule.skillId);
          if (!rawSk) continue;
          const sk = applySkillBranches(rawSk, actor.skillBranches?.[rawSk.id]);
          if (sk.id === 'sk_410_1' && this.hasEmergencySubstitute(actor)) continue; // ai_skip_active_eval = true
          const actorWp = actor.equipment?.weapon?.weaponType || actor.appearance?.weaponType || actor.weaponType;
          if (actorWp && !isSkillUsableWithWeapon(sk, actorWp)) continue;
          if (actor.curMp < (sk.mp || 0) || actor.cds[sk.id] > 0) continue;

          const resTarget = getReserveApTarget(rule.condition, sk);
          const tgt = this.pickGambitTarget(rule.target, actor, curFoes, curAllies, sk);
          if (!tgt) continue;
          if (resTarget === 0 && !this.checkGambitCondition(rule.condition, actor, tgt, curFoes, curAllies, sk)) continue;

          // Single-rule Reserve AP brake (docs/03): if CD==0, MP OK, valid target exists, and ONLY short on AP -> brake!
          const reqAp = (resTarget > 0 ? resTarget : (sk.ap || 1)) + (actor.freeze > 0 ? 1 : 0);
          if (actor.ap < reqAp) {
            if (resTarget > 0) {
              actor.reservedBrakeThisTurn = true;
              reservedWait = true;
              break;
            }
            continue;
          }

          // Dedicated self-stance / self-buff / summon branch (never attacks self & never spams same stance in 1 turn!)
          if (sk.self_only || sk.id === 'sk_405_2' || sk.id === 'sk_405_3' || sk.id === 'sk_413_2' || sk.id === 'sk_417_2') {
            if (sk.id === 'sk_417_2') {
              // 【心眼】瞬發連段防呆：已有連結或本輪剩餘 AP 不足以立刻接攻時跳過
              if (actor.mindEyeTurns > 0 || actor.ap < (sk.ap || 1) + 1) continue;
            }
            if (sk.summon_kind && this.units.some(u => u.alive && u.isSummon && u.ownerId === actor.id && u.summonKind === sk.summon_kind)) {
              continue; // Already have this companion alive -> skip re-summon
            }
            if ((sk.id === 'sk_404_1' && actor.stance === 'aim') || (sk.id === 'sk_407_3' && actor.stance === 'turret') || (sk.id === 'sk_411_2' && actor.stance === 'benlei') || actor.stance === sk.id) {
              continue; // Already in this stance -> skip redundant recast
            }
            if (sk.id === 'sk_411_2' && actor.movedThisTurn) {
              continue; // 【奔雷】須在移動前開啟，已移動完畢則留待下輪開局先開再走
            }
            if (sk.id === 'sk_419_3' && !sk.bloodResetSpellCd && (actor.fireHeartTurns > 0 || actor.hp / Math.max(1, actor.maxHp) < 0.30 || actor.ap < (sk.ap || 1) + 1)) {
              continue; // 【烈火焚心】不重複施放、殘血不自燒、確保開完有 AP 可出手
            }
            if (actor.usedSelfBuffsThisTurn?.has(sk.id)) continue;
            if (this.tryInsightSkillBlock(actor, sk)) continue;
            if (!actor.usedSelfBuffsThisTurn) actor.usedSelfBuffsThisTurn = new Set();
            actor.usedSelfBuffsThisTurn.add(sk.id);
            this.castSelfBuff(actor, sk);
            actedCount++;
            firedThisPass = true;
            break;
          }

          const isHeal = sk.id === 'sk_420_4' || (sk.kind === 'utility_spell' && (sk.heal_max_hp_pct || sk.heal_base_mult || sk.shield_max_hp_pct || sk.pull_ctb || sk.purify));
          const range = Math.max(1, sk.range || 1) + (actor.aimBonusRange || 0);
          const dest = this.pickBestTileInRange(actor, tgt, curReach, range, isHeal || !!sk.arc);
          if (dest) {
            if (this.tryInsightSkillBlock(actor, sk)) continue;
            this.moveUnit(actor, dest, this.getOccupiedKeys(actor.id));
            if (isHeal) {
              this.castHeal(actor, tgt, sk);
            } else if (sk.casting_track && !actor.casting) {
              // 400 Rule: Enter Charging (martial) or Casting (spell) bar before release
              actor.ap = Math.max(0, actor.ap - sk.ap);
              actor.curMp = Math.max(0, actor.curMp - (sk.mp || 0));
              if (sk.cd > 0) actor.cds[sk.id] = sk.cd;
              actor.casting = { skill: sk, targetId: tgt.id, traveled: 0 };
              actor.ctb = sk.casting_track;
              this.notifyTacticalTrigger(actor);
              const isSpellCast = sk.kind === 'offensive_spell' || sk.kind === 'utility_spell';
              this.addPopup(actor, `${isSpellCast ? '詠唱' : '蓄力'}【${sk.name}】`, isSpellCast ? '#b37feb' : '#ff9c6e');
              this.log(`${isSpellCast ? '🔮' : '⚔️'} ${actor.name} 開始${isSpellCast ? '詠唱' : '蓄力'}【${sk.name}】（${sk.casting_track} 軌距）！`);
            } else {
              this.executeAttack(actor, tgt, sk);
              lastAttackTgt = tgt;
            }
            didCombatAction = true;
            actedCount++;
            firedThisPass = true;
            break;
          }
        }
        if (reservedWait || !firedThisPass) break;
      }

      if (actedCount > 0) {
        if (!reservedWait && !actor.casting && !actor.charging) {
          const followBasic = this.buildBasicAttackSkill(actor);
          const curFoes = this.units.filter(u => u.alive && u.faction !== actor.faction && u.stealth === 0);
          const followTgt = (lastAttackTgt && lastAttackTgt.alive)
            ? lastAttackTgt
            : curFoes.sort((a, b) => hexDistance(actor.coord, a.coord) - hexDistance(actor.coord, b.coord))[0];
          const tempo = this.squadTactics[actor.faction]?.tempo || 'steady';
          const wantFollow = tempo === 'push' || actor.idleAction === 'basic_attack' || this.getBasicAttackApCost(actor) === 0;
          if (wantFollow && followTgt && this.canFollowUpBasic(actor, followTgt, followBasic)) {
            this.executeAttack(actor, followTgt, followBasic);
            didCombatAction = true;
          }
        }
        if (didCombatAction || actor.movedThisTurn) {
          this.tryFlankRetreat(actor, this.units.filter(u => u.alive && u.faction !== actor.faction));
          return;
        }
      }
      if (reservedWait) return;
    }

    // 1. Default Healing fallback for non-gambit units (e.g. monsters)
    const injuredAlly = [...allies].filter(a => a.hp / a.maxHp < 0.75).sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
    if (injuredAlly) {
      const healSk = (actor.skills || []).find(
        sk => sk.kind === 'utility_spell' && (sk.heal_max_hp_pct || sk.heal_base_mult) && actor.ap >= sk.ap && actor.curMp >= (sk.mp || 0) && !(actor.cds[sk.id] > 0)
      );
      if (healSk) {
        const dest = this.pickBestTileInRange(actor, injuredAlly, reach, healSk.range, true);
        if (dest) {
          this.moveUnit(actor, dest, occ);
          this.castHeal(actor, injuredAlly, healSk);
          return;
        }
      }
    }

    // 2. Boss special: Oathwood Mad Dog
    if (actor.boss) {
      const howl = (actor.skills || []).find(s => s.id === 'b_dog_howl' && actor.ap >= s.ap && !(actor.cds[s.id] > 0));
      if (howl && allies.some(a => a.id.includes('oathwood_pup'))) {
        actor.ap -= howl.ap;
        actor.cds[howl.id] = howl.cd;
        actor.stats.skillsUsed[howl.name] = (actor.stats.skillsUsed[howl.name] || 0) + 1;
        for (const pup of allies.filter(a => a.id.includes('oathwood_pup'))) {
          pup.ctb = Math.max(0, pup.ctb - 150);
          this.addPopup(pup, '拉條!', '#ffd666');
        }
        for (const f of foes) {
          if (hexDistance(actor.coord, f.coord) <= 2) f.vulnerable = 2;
        }
        this.log(`🐺 ${actor.name} 發出【嗜血咆哮】，幼犬加速衝鋒！`);
        this.animQueue.push({ type: 'vfx', shape: 'shockwave', fromCol: actor.col, fromRow: actor.row, toCol: actor.col, toRow: actor.row, color: '#ff7875', size: 1.5 });
      }
      const chSk = (actor.skills || []).find(s => s.id === 'b_dog_charge' && actor.ap >= s.ap && !(actor.cds[s.id] > 0));
      if (chSk) {
        // Scan all 6 hex lines and only charge if at least 1 enemy is actually standing on the line!
        let bestCharge = null;
        for (let dIdx = 0; dIdx < 6; dIdx++) {
          const dir = HEX_DIRS[dIdx];
          const lineCoords = [];
          let cur = actor.coord;
          let hits = 0;
          for (let step = 1; step <= 4; step++) {
            cur = { q: cur.q + dir.q, r: cur.r + dir.r, s: cur.s + dir.s };
            const tk = coordKey(cur);
            if (!this.map.tiles.has(tk)) break;
            const tile = this.map.tiles.get(tk);
            lineCoords.push(cur);
            if (tile.terrain === 'wall') break;
            if (foes.some(f => coordKey(f.coord) === tk)) hits++;
          }
          if (hits > 0 && (!bestCharge || hits > bestCharge.hits)) {
            bestCharge = { dirIdx: dIdx, lineCoords, hits };
          }
        }
        if (bestCharge) {
          actor.ap -= chSk.ap;
          actor.cds[chSk.id] = chSk.cd;
          actor.facing = bestCharge.dirIdx;
          actor.charging = { skill: chSk, dirIdx: bestCharge.dirIdx, lineCoords: bestCharge.lineCoords, traveled: 0 };
          actor.ctb = 750;
          actor.stats.skillsUsed[chSk.name] = (actor.stats.skillsUsed[chSk.name] || 0) + 1;
          this.notifyTacticalTrigger(actor);
          this.addPopup(actor, '蓄力衝鋒!', '#ff7875');
          this.log(`⚠️ ${actor.name} 鎖定路徑敵軍，進入【誓木衝鋒】蓄力，前方直線亮起危險紅區！`);
          return;
        }
      }
    }

    // 3. Unified Ally/Enemy Fallback, Idle Action & Tactical Scoring (v0.9.10)
    const tac = this.squadTactics[actor.faction] || { policy: 'max_damage', tempo: 'steady', focusTargetId: null };
    const flags = actor.tacticFlags || {};
    const riskInfo = this.getEffectiveRisk(actor, foes);
    const otherAlliesAlive = allies.some(a => a.id !== actor.id && !a.isSummon);
    const effIdle = (actor.behaviorMode === 'support' && !otherAlliesAlive) ? 'basic_attack' : (actor.idleAction || 'basic_attack');

    // Standby check (docs/03): only enter standby when NOT in push tempo and already positioned near combat
    if (effIdle === 'standby' && tac.tempo !== 'push' && !actor.movedThisTurn && (actor.skillsCastThisTurn || 0) === 0 && !actor.didFreeBasicThisTurn && !actor.reservedBrakeThisTurn && (actor.gambits || []).length > 0 && !actor.justLeftStandby) {
      const nearestFoeD = Math.min(...foes.map(f => hexDistance(actor.coord, f.coord)));
      const frontAlly = allies.filter(a => a.id !== actor.id && !a.isSummon).sort((a, b) => actor.faction === 'ally' ? (b.col - a.col) : (a.col - b.col))[0];
      const nearTeam = !frontAlly || hexDistance(actor.coord, frontAlly.coord) <= 3;
      const positionedForStandby = actor.behaviorMode === 'support' ? nearTeam : (nearestFoeD <= 5);
      if (positionedForStandby && !this.shouldDodgeRedZone(actor, actor.coord)) {
        actor.enteredStandbyThisTurn = true;
        this.addPopup(actor, '待命待機', '#91d5ff');
        return;
      }
    }
    actor.justLeftStandby = false;

    const actorWp = actor.equipment?.weapon?.weaponType || actor.appearance?.weaponType || actor.weaponType;
    const readyAtkSkills = (actor.skills || []).filter(
      sk => (sk.kind === 'attack_skill' || sk.kind === 'offensive_spell') &&
        (actor.faction !== 'ally' || isSkillUsableWithWeapon(sk, actorWp)) &&
        actor.ap >= (sk.ap || 1) + (actor.freeze > 0 ? 1 : 0) && actor.curMp >= (sk.mp || 0) && !(actor.cds[sk.id] > 0)
    );
    const basicSk = this.buildBasicAttackSkill(actor);
    const canAffordBasic = actor.ap >= this.getBasicAttackApCost(actor) + (actor.freeze > 0 ? 1 : 0);
    const candidateSkills = canAffordBasic ? [...readyAtkSkills, basicSk] : [...readyAtkSkills];

    const canHitFlying = sk => sk.kind === 'offensive_spell' || (sk.range || 1) > 1;
    const anyRangedOrSpell = candidateSkills.some(canHitFlying);
    const groundFoes = foes.filter(f => !f.flying);
    const targetPool = (!anyRangedOrSpell && groundFoes.length > 0) ? groundFoes : foes;

    const effHpWeight = u => (u.hp + (u.shield || 0)) * (u.isSummon && u.stance !== 'guard' ? 1.35 : 1.0);
    const sortedFoes = [...targetPool].sort((a, b) => {
      const fb = this.getFocusBonus(actor, b) - this.getFocusBonus(actor, a);
      if (fb !== 0) return fb;
      if (actor.behaviorMode === 'flank' || actor.behaviorMode === 'snipe') {
        const diff = effHpWeight(a) - effHpWeight(b);
        return diff !== 0 ? diff : hexDistance(actor.coord, a.coord) - hexDistance(actor.coord, b.coord);
      }
      const distDiff = hexDistance(actor.coord, a.coord) - hexDistance(actor.coord, b.coord);
      return distDiff !== 0 ? distDiff : effHpWeight(a) - effHpWeight(b);
    });

    // Evaluate all reachable (target, skill) pairs with Squad Policy, Interrupt/Break, and Abandon Threshold
    let bestPlan = null;
    for (let ti = 0; ti < sortedFoes.length; ti++) {
      const candTgt = sortedFoes[ti];
      for (const sk of candidateSkills) {
        if (candTgt.flying && !canHitFlying(sk)) continue;
        const r = Math.max(1, sk.range || 1) + (actor.aimBonusRange || 0);
        const destObj = this.pickBestTileInRange(actor, candTgt, reach, r, !!sk.arc, true);
        if (!destObj) continue;
        const { coord: dest, tileScore } = destObj;
        const isBasic = sk.id === 'basic_attack';
        const aoeHits = sk.aoe_radius ? this.countAoeHits(sk.aoe_center_self ? dest : candTgt.coord, sk.aoe_radius, targetPool) : 1;
        const aoeWeight = tac.policy === 'max_damage' ? 15 : 10;
        const estRaw = (sk.kind === 'offensive_spell' ? actor.derived.mag_atk : actor.derived.phys_atk) * (sk.mult || 1.0);
        const estKill = estRaw * 0.72 >= candTgt.hp + (candTgt.shield || 0);

        let planScore = (isBasic ? 14 : 45) + (sk.mult || 1.0) * 16 + Math.max(0, aoeHits - 1) * aoeWeight + this.getFocusBonus(actor, candTgt) + tileScore * 0.35;
        if (estKill) planScore += 120;
        // Tactical AI timing for synergy/control skills (大地抓握 / 獵人印記 / 斬將奪旗)
        if (sk.id === 'sk_408_3') {
          // 【大地抓握】: 1 耐久定身易被隊友打碎，優先控住未定身且非集火對象的敵方近戰
          if (candTgt.root > 0) planScore -= 55;
          else if (candTgt.id !== tac.focusTargetId && !estKill) planScore += 35;
          else if (candTgt.id === tac.focusTargetId) planScore -= 20;
        } else if (sk.id === 'sk_404_3') {
          // 【獵人印記】: 優先上給滿血／高血量且尚未易傷的目標，不浪費在殘血上
          if (candTgt.vulnerable > 0) planScore -= 40;
          else if (candTgt.hp / Math.max(1, candTgt.maxHp) >= 0.55) planScore += 45;
          else if (candTgt.hp / Math.max(1, candTgt.maxHp) < 0.30) planScore -= 25;
        } else if (sk.id === 'sk_420_2') {
          // 【斬將奪旗】: 優先打本輪已受友軍傷害（+35%）或可擊殺觸發奪旗揚威的目標
          if (estKill) planScore += 60;
          else if (candTgt.hitCycle === this.cycleNum) planScore += 35;
          else if (candTgt.hp / Math.max(1, candTgt.maxHp) > 0.85) planScore -= 25;
        }
        if (tac.policy === 'max_damage' && candTgt.hp / candTgt.maxHp <= 0.35) planScore += 40;
        if (flags.priority_interrupt_break) {
          if (candTgt.casting && (sk.stun_turns || sk.knockback || sk.pull)) planScore += 95;
          else if (candTgt.charging && (sk.stagger || sk.stun_turns)) planScore += 65;
          if (candTgt.stance && sk.stance_break) planScore += 75;
          if (candTgt.shield > 0 && (sk.id === 'sk_407_2' || sk.dispel)) planScore += 55;
        }
        if (candTgt.isSummon && targetPool.some(f => !f.isSummon)) planScore -= 16;
        // Survival Discipline abandon threshold (-30 reckless / 0 tactical / +15 crisis & cautious)
        if (planScore < riskInfo.abandonMin && !estKill) continue;
        if (!bestPlan || planScore > bestPlan.score) {
          bestPlan = { target: candTgt, skill: sk, dest, score: planScore };
        }
      }
    }

    const target = bestPlan ? bestPlan.target : sortedFoes[0];
    if (bestPlan) {
      this.moveUnit(actor, bestPlan.dest, occ);
      this.executeAttack(actor, bestPlan.target, bestPlan.skill);
      const followBasic = this.buildBasicAttackSkill(actor);
      const canFollow = !bestPlan.target.flying || canHitFlying(followBasic);
      const wantFollow = tac.tempo === 'push' || effIdle === 'basic_attack';
      if (wantFollow && canFollow && this.canFollowUpBasic(actor, bestPlan.target, followBasic)) {
        this.executeAttack(actor, bestPlan.target, followBasic);
      }
      this.tryFlankRetreat(actor, foes);
    } else if (mp > 0 && target) {
      // Unified Risk-Weighted Advance Routing (Squad Tempo + 6 Tactic Flags + Bodyguard)
      const R = riskInfo.R;
      const avoidThunder = !actor.flying && !this.hasAffix(actor, 'aff_levitate_boots');
      const squishyAlly = flags.bodyguard_squishy
        ? [...allies].filter(a => a.id !== actor.id && !a.isSummon).sort((a, b) => a.maxHp - b.maxHp)[0]
        : null;
      const threatToSquishy = squishyAlly
        ? [...foes].sort((a, b) => hexDistance(squishyAlly.coord, a.coord) - hexDistance(squishyAlly.coord, b.coord))[0]
        : null;

      let bestTile = actor.coord;
      let bestScore = -1e9;
      for (const [k] of reach.entries()) {
        const t = this.map.tiles.get(k);
        if (!t) continue;
        const d = hexDistance(t.coord, target.coord);
        const adjFoes = foes.filter(f => hexDistance(t.coord, f.coord) <= 1).length;
        const nearFoes = foes.filter(f => hexDistance(t.coord, f.coord) <= 2).length;
        let sc = -d * 10;

        // Squad Tempo (push / steady / fortify)
        if (tac.tempo === 'push') {
          sc += (actor.faction === 'ally' ? t.col : (14 - t.col)) * 8;
        } else if (tac.tempo === 'fortify') {
          const pastMid = actor.faction === 'ally' ? Math.max(0, t.col - 7) : Math.max(0, 7 - t.col);
          sc -= pastMid * 12;
          if (pastMid === 0) sc += 15;
        }

        if (actor.behaviorMode === 'flank') {
          if (t.row <= 2 || t.row >= 10) sc += 18;
          if (t.terrain === 'bush') sc += 10;
          sc -= adjFoes * 32 * R;
          if (nearFoes >= 2) sc -= (nearFoes - 1) * 20 * R;
        } else if (actor.behaviorMode === 'snipe' || actor.behaviorMode === 'kite' || actor.behaviorMode === 'support') {
          sc += t.height * 16 - Math.abs(d - 5) * 6 - adjFoes * 35 * R - nearFoes * 14 * R;
          if (flags.los_courtesy_and_cover && nearFoes > 0 && t.terrain === 'bush') sc += 22;
        } else if (actor.behaviorMode === 'hold_line') {
          sc += t.height * 8 + Math.min(adjFoes, 2) * 8;
        }

        // Bodyguard Squishy flag (+40 on Ally_S <-> Enemy_T corridor with D<=2)
        if (squishyAlly && threatToSquishy) {
          const dS = hexDistance(t.coord, squishyAlly.coord);
          const dE = hexDistance(t.coord, threatToSquishy.coord);
          const dSE = hexDistance(squishyAlly.coord, threatToSquishy.coord);
          if (dS <= 2 && dS + dE <= dSE + 1) sc += 40;
          if (dE <= 2 && Math.abs((t.height || 0) - (this.map.tiles.get(coordKey(threatToSquishy.coord))?.height || 0)) <= 1) sc += 15;
        }

        // Discipline-aware Lethal Red Zone Dodge (reckless=never, tactical=CTB check, cautious=always)
        if (this.shouldDodgeRedZone(actor, t.coord)) {
          sc -= 220;
        }
        // Avoid Guard & Hazards flag
        if (flags.avoid_guard_and_hazards) {
          if (!actor.flying && actor.stealth === 0 && this.isEnemyGuardAdj(t.coord, actor.faction, t.height)) sc -= 45 * R;
          if (avoidThunder && this.isEnemyThunderJail(t.coord, actor.faction)) sc -= 30 * R;
          if (!actor.flying && (this.groundObjects || []).some(o => o.kind === 'trap' && o.faction !== actor.faction && coordKey(o.coord) === k)) sc -= 55 * R;
        } else if (avoidThunder && this.isEnemyThunderJail(t.coord, actor.faction)) {
          sc -= 28;
        }

        if (sc > bestScore) {
          bestScore = sc;
          bestTile = t.coord;
        }
      }
      this.moveUnit(actor, bestTile, occ);
      const bestDist = hexDistance(actor.coord, target.coord);
      const guardCost = (this.hasPersonality(actor, '銅牆鐵壁') || this.isReadyForBattle(actor)) ? 0 : 1;
      const wantGuard = (effIdle === 'auto_guard' || tac.tempo === 'fortify' || actor.behaviorMode === 'hold_line') && !actor.reservedBrakeThisTurn;
      if (wantGuard && actor.ap >= guardCost && bestDist <= 3) {
        actor.ap -= guardCost;
        actor.stance = 'guard';
        this.notifyTacticalTrigger(actor);
        this.animQueue.push({ type: 'vfx', shape: 'shield_dome', fromCol: actor.col, fromRow: actor.row, toCol: actor.col, toRow: actor.row, color: '#91d5ff', size: 1.0 });
        this.addPopup(actor, guardCost === 0 ? '免費堅守' : '堅守', '#91d5ff');
        this.log(`🛡️ ${actor.name} 推進就位並進入【堅守】${guardCost === 0 ? '（免費 0 AP）' : ''}。`);
      }
    }
  }

  isEnemyThunderJail(coord, myFaction) {
    return (this.groundZones || []).some(
      z => (z.kind === 'burning' || (z.kind === 'thunder_jail' && z.faction !== myFaction)) && hexDistance(coord, z.centerCoord) <= z.radius
    );
  }

  pickBestTileInRange(actor, target, reach, baseRange, ignoreLoS, returnObj = false) {
    const tTile = this.map.tiles.get(coordKey(target.coord));
    const occ = this.getOccupiedKeys(actor.id);
    occ.delete(coordKey(target.coord));
    const foes = this.units.filter(u => u.alive && u.faction !== actor.faction && u.stealth === 0);
    const { R } = this.getEffectiveRisk(actor, foes);
    const flags = actor.tacticFlags || {};
    const tac = this.squadTactics[actor.faction] || { tempo: 'steady' };
    const rangedAllies = (baseRange === 1 && flags.los_courtesy_and_cover)
      ? this.units.filter(a => a.alive && a.faction === actor.faction && a.id !== actor.id && (a.behaviorMode === 'snipe' || a.behaviorMode === 'kite'))
      : [];

    let bestCoord = null;
    let bestScore = -1e9;
    for (const [k] of reach.entries()) {
      const tile = this.map.tiles.get(k);
      if (!tile) continue;
      const effR = baseRange > 1 ? effectiveRange(baseRange, tile.height, tTile.height) : baseRange;
      const dist = hexDistance(tile.coord, target.coord);
      if (dist > effR) continue;
      if (baseRange > 1 && !ignoreLoS && !hasDirectLoS(this.map, tile.coord, target.coord, occ, false, this.hasAffix(actor, 'aff_eagle_pierce'))) continue;

      let score = 0;
      const isFlank = actor.behaviorMode === 'flank';
      if (baseRange === 1) {
        const isDagger = this.getUnitWeaponType(actor) === 'dagger';
        const rawFm = facingMultiplier(tile.coord, target.coord, target.facing);
        const fm = (isDagger && rawFm >= 1.3) ? 1.5 : rawFm;
        if (fm >= 1.5) score += (flags.prefer_backstab || isFlank) ? 50 : 25;
        else if (fm >= 1.3) score += (flags.prefer_backstab || isFlank) ? 30 : 15;
      }
      score += tile.height * 16;
      if (tile.terrain === 'bush') score += (flags.los_courtesy_and_cover ? 18 : 10);
      if (isFlank && (tile.row <= 2 || tile.row >= 10)) score += 15;
      if (actor.behaviorMode === 'snipe' || actor.behaviorMode === 'kite') score += dist * 6;
      if (tac.tempo === 'fortify') {
        const pastMid = actor.faction === 'ally' ? Math.max(0, tile.col - 7) : Math.max(0, 7 - tile.col);
        score -= pastMid * 12;
      }

      // Discipline-aware Lethal Red Zone Dodge (reckless=never, tactical=CTB check, cautious=always)
      if (this.shouldDodgeRedZone(actor, tile.coord)) {
        score -= 200;
      }

      // Anti-focus-fire surround penalty scaled by effective risk R
      const adjFoes = foes.filter(f => hexDistance(tile.coord, f.coord) <= 1).length;
      const nearFoes = foes.filter(f => hexDistance(tile.coord, f.coord) <= 2).length;
      if (R >= 0.9) {
        if (adjFoes > 1) score -= (adjFoes - 1) * 26 * R;
        if (nearFoes >= 3) score -= (nearFoes - 2) * 18 * R;
      } else if (actor.behaviorMode === 'hold_line') {
        score += Math.min(adjFoes, 3) * 8;
      }
      if (flags.avoid_guard_and_hazards) {
        if (!actor.flying && actor.stealth === 0 && this.isEnemyGuardAdj(tile.coord, actor.faction, tile.height)) score -= 45 * R;
        if (!actor.flying && !this.hasAffix(actor, 'aff_levitate_boots') && this.isEnemyThunderJail(tile.coord, actor.faction)) score -= 30 * R;
        if (!actor.flying && (this.groundObjects || []).some(o => o.kind === 'trap' && o.faction !== actor.faction && coordKey(o.coord) === k)) score -= 55 * R;
      } else if (!actor.flying && !this.hasAffix(actor, 'aff_levitate_boots') && this.isEnemyThunderJail(tile.coord, actor.faction)) {
        score -= 28;
      }
      // LoS courtesy: avoid standing directly on an allied ranged unit's line of fire
      if (rangedAllies.length > 0) {
        const testOcc = new Set([k]);
        for (const ra of rangedAllies) {
          if (!hasDirectLoS(this.map, ra.coord, target.coord, testOcc, false)) {
            score -= 18;
            break;
          }
        }
      }

      if (score > bestScore) {
        bestScore = score;
        bestCoord = tile.coord;
      }
    }
    if (!bestCoord) return null;
    return returnObj ? { coord: bestCoord, tileScore: bestScore } : bestCoord;
  }

  /** Reconstruct shortest walkable hex path for smooth step-by-step walking animation. */
  findPath(startCoord, endCoord, occ) {
    const startKey = coordKey(startCoord);
    const endKey = coordKey(endCoord);
    if (startKey === endKey) return [];
    const queue = [startCoord];
    const parent = new Map([[startKey, null]]);
    while (queue.length > 0) {
      const cur = queue.shift();
      const ck = coordKey(cur);
      if (ck === endKey) break;
      for (const d of HEX_DIRS) {
        const nxt = { q: cur.q + d.q, r: cur.r + d.r, s: cur.s + d.s };
        const nk = coordKey(nxt);
        if (parent.has(nk)) continue;
        const tile = this.map.tiles.get(nk);
        if (!tile || tile.terrain === 'wall') continue;
        if (nk !== endKey && occ && occ.has(nk)) continue;
        parent.set(nk, cur);
        queue.push(nxt);
      }
    }
    if (!parent.has(endKey)) {
      const st = this.map.tiles.get(startKey);
      const et = this.map.tiles.get(endKey);
      return st && et ? [{ col: st.col, row: st.row }, { col: et.col, row: et.row }] : [];
    }
    const path = [];
    let cur = endCoord;
    while (cur) {
      const t = this.map.tiles.get(coordKey(cur));
      if (t) path.unshift({ col: t.col, row: t.row });
      cur = parent.get(coordKey(cur));
    }
    return path;
  }

  getTileByColRow(col, row) {
    for (const t of this.map.tiles.values()) {
      if (t.col === col && t.row === row) return t;
    }
    return null;
  }

  shatterIcePrism(prism, shooter, baseMult = 1.15) {
    this.groundObjects = this.groundObjects.filter(o => o !== prism);
    const atk = Math.max(shooter.derived?.mag_atk || 100, shooter.derived?.phys_atk || 100);
    if (prism.novaAoE) {
      this.animQueue.push({ type: 'vfx', shape: 'ice_shard', fromCol: prism.col, fromRow: prism.row, toCol: prism.col, toRow: prism.row, color: '#0284c7', color2: '#f0f9ff', size: 2.0, duration: 26, subShape: 'vortex_ring', subSize: 1.5 });
      const foes = this.units.filter(u => u.alive && u.faction !== prism.faction && hexDistance(prism.coord, u.coord) <= 2);
      for (const f of foes) {
        const dmg = Math.max(20, Math.round(atk * baseMult * (100 / (100 + Math.max(0, f.derived?.mag_def || 0)))));
        this.applyRawDamage(f, dmg, `❄️冰爆 -${dmg}`, '#38bdf8', shooter);
        if (f.alive) f.frost = Math.max(f.frost || 0, 2);
      }
      this.log(`❄️ ${shooter.name} 擊碎【寒冰稜鏡・廣域冰爆】，引爆半徑 2 環波及 ${foes.length} 名敵軍並附加 2 輪【結霜】！`);
      return;
    }
    // 6-way hexagonal beam refraction!
    let hitCnt = 0;
    const hitSet = new Set();
    for (let dIdx = 0; dIdx < 6; dIdx++) {
      const d = HEX_DIRS[dIdx];
      let cur = { ...prism.coord };
      let endT = this.map.tiles.get(coordKey(cur));
      for (let step = 1; step <= 8; step++) {
        cur = { q: cur.q + d.q, r: cur.r + d.r, s: cur.s + d.s };
        const ck = coordKey(cur);
        const ct = this.map.tiles.get(ck);
        if (!ct || ct.terrain === 'wall') break;
        endT = ct;
        const foe = this.units.find(u => u.alive && u.faction !== prism.faction && coordKey(u.coord) === ck);
        if (foe && !hitSet.has(foe.id)) {
          hitSet.add(foe.id);
          hitCnt++;
          const dmg = Math.max(20, Math.round(atk * baseMult * (100 / (100 + Math.max(0, foe.derived?.mag_def || 0)))));
          this.applyRawDamage(foe, dmg, `❄️折射 -${dmg}`, '#7dd3fc', shooter);
          if (foe.alive) foe.frost = Math.max(foe.frost || 0, 1);
        }
      }
      if (endT) {
        this.animQueue.push({ type: 'vfx', shape: 'beam_laser', fromCol: prism.col, fromRow: prism.row, toCol: endT.col, toRow: endT.row, color: '#0ea5e9', color2: '#ffffff', size: 0.9, duration: 18 });
      }
    }
    this.log(`❄️ ${shooter.name} 射擊【寒冰稜鏡】觸發六芒折射，6 道寒冰光束命中 ${hitCnt} 名敵軍！`);
  }

  detonateCrystalWall(obj) {
    const owner = this.getUnit(obj.ownerId);
    const baseMag = owner ? (owner.derived?.mag_atk || 120) : 120;
    const foes = this.units.filter(u => u.alive && u.faction !== obj.faction && hexDistance(obj.coord, u.coord) <= 1);
    this.animQueue.push({ type: 'vfx', shape: 'shockwave', x1: obj.col, y1: obj.row, x2: obj.col, y2: obj.row, color: '#06b6d4', color2: '#cffafe', size: 1.5, duration: 22 });
    for (const f of foes) {
      const dmg = Math.max(20, Math.round(baseMag * 0.9 * (100 / (100 + Math.max(0, f.derived?.mag_def || 0)))));
      this.applyRawDamage(f, dmg, `晶爆 -${dmg}`, '#22d3ee', owner);
      if (f.alive) {
        f.armorBreak = Math.max(f.armorBreak || 0, 2);
        f.armorBreakPct = Math.max(f.armorBreakPct || 0, 25);
        this.addPopup(f, '晶爆破甲!', '#22d3ee');
      }
    }
    this.log(`💎 結晶壁壘於 (${obj.col},${obj.row}) 碎裂觸發【晶爆破甲】，波及 ${foes.length} 名敵軍！`);
  }

  placeGroundZone(actor, kind, centerCoord, radius, baseCycles, power = 1) {
    const ext = this.hasAffix(actor, 'aff_formation_extend') ? 1 : 0;
    const t = this.map.tiles.get(coordKey(centerCoord));
    if (!t) return;
    // Replace same owner+kind zone to avoid clutter
    this.groundZones = this.groundZones.filter(z => !(z.ownerId === actor.id && z.kind === kind));
    this.groundZones.push({
      id: `gz_${actor.id}_${kind}_${this.turnCount}`,
      kind,
      ownerId: actor.id,
      faction: actor.faction,
      centerCoord,
      col: t.col,
      row: t.row,
      radius,
      expiresCycle: this.cycleNum + baseCycles + ext,
      power,
      reflectUsed: false,
      shotsCycle: this.cycleNum,
      shotsCount: 0,
    });
  }

  getShieldWallTiles(tank) {
    const keys = new Set();
    if (!tank || !tank.alive || tank.stance !== 'shield_wall') return keys;
    if (tank.ironFortressActive) {
      for (const d of HEX_DIRS) {
        const nc = { q: tank.coord.q + d.q, r: tank.coord.r + d.r, s: tank.coord.s + d.s };
        const nk = coordKey(nc);
        if (this.map.tiles.has(nk)) keys.add(nk);
      }
      return keys;
    }
    const backDir = ((tank.facing ?? 0) + 3) % 6;
    const dMain = HEX_DIRS[backDir];
    const dL = HEX_DIRS[(backDir + 5) % 6];
    const dR = HEX_DIRS[(backDir + 1) % 6];
    const cands = [
      // 身後第 1 排（3 格：正後方＋身旁左後／右後 2 格，不含坦克腳下格）
      { q: tank.coord.q + dMain.q, r: tank.coord.r + dMain.r, s: tank.coord.s + dMain.s },
      { q: tank.coord.q + dL.q, r: tank.coord.r + dL.r, s: tank.coord.s + dL.s },
      { q: tank.coord.q + dR.q, r: tank.coord.r + dR.r, s: tank.coord.s + dR.s },
      // 身後第 2 排（3 格：正後 2 格＋左後 2 格＋右後 2 格）
      { q: tank.coord.q + dMain.q * 2, r: tank.coord.r + dMain.r * 2, s: tank.coord.s + dMain.s * 2 },
      { q: tank.coord.q + dMain.q + dL.q, r: tank.coord.r + dMain.r + dL.r, s: tank.coord.s + dMain.s + dL.s },
      { q: tank.coord.q + dMain.q + dR.q, r: tank.coord.r + dMain.r + dR.r, s: tank.coord.s + dMain.s + dR.s },
    ];
    for (const c of cands) {
      const ck = coordKey(c);
      if (this.map.tiles.has(ck)) keys.add(ck);
    }
    return keys;
  }

  activateShieldWall(actor, targetAlly, skill, aimCoord = null) {
    const effHealShieldPct = Math.max(10, (actor.derived?.heal_shield_pct || 100) + (actor.healBuffTurns > 0 ? 25 : 0));
    const enemies = this.units.filter(u => u.alive && u.faction !== actor.faction);
    if (skill.shieldWallLeap) {
      let ally = (targetAlly && targetAlly.alive && targetAlly.faction === actor.faction && targetAlly.id !== actor.id)
        ? targetAlly
        : this.units
          .filter(a => a.alive && a.faction === actor.faction && a.id !== actor.id && hexDistance(actor.coord, a.coord) <= (skill.range || 4))
          .sort((a, b) => (a.hp / Math.max(1, a.maxHp)) - (b.hp / Math.max(1, b.maxHp)))[0];
      if (ally) {
        const nearEnemy = enemies.sort((a, b) => hexDistance(ally.coord, a.coord) - hexDistance(ally.coord, b.coord))[0];
        const enemyDir = nearEnemy ? hexDirectionIndex(ally.coord, nearEnemy.coord) : (actor.facing ?? 0);
        const occ = this.getOccupiedKeys(actor.id);
        const candDirs = [enemyDir, (enemyDir + 1) % 6, (enemyDir + 5) % 6, (enemyDir + 2) % 6, (enemyDir + 4) % 6, (enemyDir + 3) % 6];
        let bestTile = null;
        for (const dIdx of candDirs) {
          const d = HEX_DIRS[dIdx];
          const c = { q: ally.coord.q + d.q, r: ally.coord.r + d.r, s: ally.coord.s + d.s };
          const ck = coordKey(c);
          const t = this.map.tiles.get(ck);
          if (t && t.terrain !== 'wall' && !occ.has(ck)) {
            bestTile = t;
            break;
          }
        }
        if (bestTile) {
          const fromCol = actor.col, fromRow = actor.row;
          actor.coord = { ...bestTile.coord };
          actor.col = bestTile.col;
          actor.row = bestTile.row;
          actor.facing = enemyDir;
          this.animQueue.push({ type: 'move', unitId: actor.id, path: [{ col: fromCol, row: fromRow }, { col: bestTile.col, row: bestTile.row }] });
          this.animQueue.push({ type: 'vfx', shape: 'shadow_dash', x1: fromCol, y1: fromRow, x2: bestTile.col, y2: bestTile.row, color: '#eab308', color2: '#fef9c3', size: 1.25, duration: 18 });
          this.addPopup(actor, `盾牆進軍!`, '#ffd666');
          this.log(`🛡️ ${actor.name} 發動質變【盾牆進軍】，飛身躍至 ${ally.name} 身前 (${bestTile.col},${bestTile.row})！`);
        }
      }
    } else if (aimCoord && coordKey(aimCoord) !== coordKey(actor.coord)) {
      actor.facing = hexDirectionIndex(actor.coord, aimCoord);
    } else if (enemies.length > 0) {
      const nearEnemy = enemies.sort((a, b) => hexDistance(actor.coord, a.coord) - hexDistance(actor.coord, b.coord))[0];
      actor.facing = hexDirectionIndex(actor.coord, nearEnemy.coord);
    }
    const shAmt = Math.max(0, Math.round(actor.maxHp * (skill.shield_max_hp_pct || 0.16) * (effHealShieldPct / 100)));
    actor.shield = Math.max(actor.shield || 0, shAmt);
    actor.stats.shieldDone += shAmt;
    actor.stance = 'shield_wall';
    actor.ironFortressActive = !!skill.ironFortress;
    actor.desperateGuardActive = !!skill.desperateGuard;
    actor.shieldWallTiles = Array.from(this.getShieldWallTiles(actor));
    this.emitSkillVfx(skill, actor, actor, { shape: 'shield_dome', color: '#eab308', color2: '#fef9c3', size: 1.35 });
    this.addPopup(actor, actor.ironFortressActive ? `鐵壁孤城 盾+${shAmt}` : `雄心重盾 +${shAmt}`, '#ffd666');
    this.log(`🛡️ ${actor.name} 展開【雄心重盾】獲得 ${shAmt} 護盾（${actor.ironFortressActive ? '360° 周身 6 格鐵壁孤城＋不動如山，無法主動移動' : '身後 2 排 7 格扇形護衛，代扛單體與範圍中心'}${actor.desperateGuardActive ? '、半血以下轉傷額外 -15%' : ''}）！`);
  }

  moveUnit(u, newCoord, occ = null, isForced = false) {
    if (!isForced && (u.stance === 'turret' || u.stance === 'hover' || u.ironFortressActive || u.root > 0)) return; // 407【重座砲台】/ 412【馭風凌空】/ 402【鐵壁孤城】/【定身】
    if (coordKey(u.coord) === coordKey(newCoord)) return;
    const endT = this.map.tiles.get(coordKey(newCoord));
    if (!endT) return;
    const rawPath = this.findPath(u.coord, newCoord, occ);
    if (rawPath.length < 2) return;

    const finalPath = [rawPath[0]];
    let prevTile = this.getTileByColRow(rawPath[0].col, rawPath[0].row);
    let interceptedBy = null;
    let climbed = false;
    let crackedPenalty = 0;

    for (let i = 1; i < rawPath.length; i++) {
      const step = rawPath[i];
      const stepTile = this.getTileByColRow(step.col, step.row);
      if (!stepTile) break;
      // 407【重錨鎖區】: Unit inside enemy anchor_zone cannot leave its radius by any movement
      const anchorBlock = this.groundZones.find(z =>
        z.kind === 'anchor_zone' && z.faction !== u.faction &&
        hexDistance(u.coord, z.centerCoord) <= z.radius &&
        hexDistance(stepTile.coord, z.centerCoord) > z.radius
      );
      if (anchorBlock) {
        this.addPopup(u, '⚓重錨鎖區!', '#94a3b8');
        break;
      }

      // 400 Rule: Auto-Climb when active movement crosses ΔH >= +2 (bypassed by【飛簷走壁】aff_acrobat_boots)
      if (!isForced && prevTile && (stepTile.height - prevTile.height) >= 2 && !this.hasAffix(u, 'aff_acrobat_boots')) {
        if (u.ap < 1) break;
        u.ap -= 1;
        climbed = true;
        finalPath.push(step);
        prevTile = stepTile;
        this.addPopup(u, '攀爬 -1 AP', '#ffe58f');
        this.log(`🧗 ${u.name} 消耗 1 AP【攀爬】登上高台！`);
        break;
      }

      finalPath.push(step);
      prevTile = stepTile;

      // Ground Objects trigger on step (enemy crushes battle-axe OR triggers snare trap)
      const stepKey = coordKey(stepTile.coord);
      const axeIdx = this.groundObjects.findIndex(o => o.kind === 'axe' && o.faction !== u.faction && coordKey(o.coord) === stepKey);
      if (axeIdx >= 0 && !u.flying) {
        this.groundObjects.splice(axeIdx, 1);
        this.addPopup(u, '踩碎戰斧!', '#ffa940');
        this.log(`💥 ${u.name} 踏碎了敵方插在地上的戰斧！`);
      }
      if (this.checkSnareTrapTrigger(u, stepTile.coord)) {
        break;
      }

      // Ground Zones trigger on entry (haste_trail ally speed, thunder_jail step dmg, cracked slow, fire_warn suppressive shot)
      let hasteBoostedStep = false;
      for (const z of this.groundZones) {
        if (z.kind === 'haste_trail' && z.faction === u.faction && !isForced && !hasteBoostedStep) {
          const inTrail = Array.isArray(z.tileKeys)
            ? z.tileKeys.includes(stepKey)
            : hexDistance(stepTile.coord, z.centerCoord) <= z.radius;
          if (inTrail) {
            hasteBoostedStep = true;
            crackedPenalty = Math.max(-1, crackedPenalty - 1);
            if (!u._hasteTrailNotified) {
              u._hasteTrailNotified = true;
              this.addPopup(u, '破陣加速!', '#5cdbd3');
            }
          }
          continue;
        }
        if (z.faction === u.faction) continue;
        if (z.kind === 'thunder_jail' && !u.flying && !this.hasAffix(u, 'aff_levitate_boots') && hexDistance(stepTile.coord, z.centerCoord) <= z.radius) {
          const lDmg = Math.max(10, Math.round((z.power || 60) * (z.paralyze ? 0.25 : 0.35) * (100 / (100 + u.derived.mag_def))));
          this.animQueue.push({ type: 'vfx', shape: 'lightning_bolt', fromCol: stepTile.col, fromRow: stepTile.row, toCol: stepTile.col, toRow: stepTile.row, color: '#2563eb', color2: '#fde047', size: 1.3, duration: 15 });
          this.applyRawDamage(u, lDmg, z.paralyze ? `麻痺雷 -${lDmg}` : `雷獄 -${lDmg}`, '#91d5ff', this.getUnit(z.ownerId));
          if (z.paralyze && u.alive) {
            this.addStagger(u, 100);
            crackedPenalty += 1;
            this.addPopup(u, '⚡麻痺失衡!', '#fde047');
          }
          if (!u.alive) break;
        }
        if (z.kind === 'frost_ground' && !isForced && !u.flying && !this.hasAffix(u, 'aff_levitate_boots') && prevTile && hexDistance(prevTile.coord, z.centerCoord) <= z.radius && hexDistance(stepTile.coord, z.centerCoord) > z.radius) {
          crackedPenalty += 1;
          this.addPopup(u, '冰面滯步!', '#7dd3fc');
        }
        if (z.kind === 'caltrops' && !u.flying && !this.hasAffix(u, 'aff_levitate_boots') && hexDistance(stepTile.coord, z.centerCoord) <= z.radius) {
          const cDmg = Math.max(15, Math.round((z.power || 100) * 0.25 * (100 / (100 + Math.max(0, u.derived?.phys_def || 0)))));
          this.applyRawDamage(u, cDmg, `釘陣 -${cDmg}`, '#cbd5e1', this.getUnit(z.ownerId));
          if (u.alive) {
            u.slowTurns = Math.max(u.slowTurns || 0, 2);
            u.slowPct = Math.max(u.slowPct || 0, 25);
            this.addPopup(u, '踩釘緩速!', '#94a3b8');
          }
          if (!u.alive) break;
        }
        if (z.kind === 'abyss_vortex' && !isForced && !u.flying && !this.hasAffix(u, 'aff_levitate_boots') && hexDistance(stepTile.coord, z.centerCoord) <= z.radius) {
          crackedPenalty += 2;
          this.addPopup(u, '🌊漩渦減步!', '#38bdf8');
        }
        if (z.kind === 'cracked' && !isForced && !u.flying && !this.hasAffix(u, 'aff_levitate_boots')) {
          const inCracked = Array.isArray(z.tileKeys)
            ? z.tileKeys.includes(stepKey)
            : hexDistance(stepTile.coord, z.centerCoord) <= z.radius;
          if (inCracked) {
            crackedPenalty += 2;
            this.addPopup(u, '碎裂地 減步!', '#d4a373');
          }
        }
        if (z.kind === 'fire_warn' && !z.mortarMode && hexDistance(stepTile.coord, z.centerCoord) <= z.radius) {
          if (z.shotsCycle !== this.cycleNum) { z.shotsCycle = this.cycleNum; z.shotsCount = 0; }
          const owner = this.getUnit(z.ownerId);
          if (owner && owner.alive && z.shotsCount < 2) {
            z.shotsCount++;
            const ownH = this.map.tiles.get(coordKey(owner.coord))?.height || 0;
            const uH = stepTile.height || 0;
            const hgMult = (z.highGroundBonus > 0 && ownH > uH) ? (1 + z.highGroundBonus) : 1.0;
            this.log(`🎯 ${u.name} 踏入【火力警告】警戒區，遭到 ${owner.name} 壓制射擊！`);
            this.executeAttack(owner, u, { id: 'fire_warn_shot', name: '火力警告', kind: 'basic_attack', ap: 0, mp: 0, cd: 0, range: 6, mult: 0.80 * hgMult, isCounter: true }, true);
            if (!u.alive) break;
          }
        }
      }
      if (!u.alive) break;
      if (crackedPenalty > 0 && (i + crackedPenalty) >= rawPath.length - 1) break;

      // 400 Rule: Active movement entering Guard ring (polearm = Ring 2 only; others = Ring 1) triggers intercept (|ΔH| < 2, non-stealth, non-flying)
      if (!isForced && u.stealth === 0 && !u.flying) {
        const guardFoe = this.units.find(f => {
          if (!f.alive || f.faction === u.faction || f.stance !== 'guard') return false;
          const ft = this.map.tiles.get(coordKey(f.coord));
          if (!ft || Math.abs(ft.height - stepTile.height) >= 2) return false;
          const guardRing = this.getUnitWeaponType(f) === 'polearm' ? 2 : 1;
          return hexDistance(f.coord, stepTile.coord) === guardRing;
        });
        if (guardFoe) {
          // Keystone【電光石火】can spend 15 MP to phase through Guard
          const canPhase = (u.keystones || []).includes('ks_agi_mag') && u.curMp >= 15;
          if (canPhase) {
            u.curMp -= 15;
            this.addPopup(u, '雷閃穿線!', '#91d5ff');
            this.log(`⚡ ${u.name} 消耗 15 MP 發動【電光石火】穿過 ${guardFoe.name} 的《堅守》警戒！`);
          } else {
            interceptedBy = guardFoe;
            break;
          }
        }
      }
    }

    if (finalPath.length < 2) return;
    const landStep = finalPath[finalPath.length - 1];
    const landTile = this.getTileByColRow(landStep.col, landStep.row);
    if (!landTile) return;

    this.animQueue.push({ type: 'move', unitId: u.id, path: finalPath });
    u.coord = landTile.coord;
    u.col = landTile.col;
    u.row = landTile.row;
    if (!isForced) {
      u.movedThisTurn = true;
      u.stepsMovedThisTurn = (u.stepsMovedThisTurn || 0) + Math.max(0, finalPath.length - 1);
    }

    // 423【搖曳生姿】: Passing/landing adjacent to allies pulls them -80 CTB & self -60 CTB
    if (!isForced && this.hasKeystone(u, 'ks_agi_cha')) {
      let inspired = 0;
      for (const ally of this.units) {
        if (ally.alive && ally.faction === u.faction && ally.id !== u.id && hexDistance(u.coord, ally.coord) === 1) {
          ally.ctb = Math.max(0, ally.ctb - 80);
          inspired++;
        }
      }
      if (inspired > 0) {
        u.ctb = Math.max(0, u.ctb - 60);
        this.addPopup(u, '搖曳生姿!', '#ffd666');
      }
    }

    if (u.bleed > 0) {
      const baseBleed = Math.max(8, Math.round((u.bleedPower || 60) * 0.25));
      const dmg = Math.max(4, Math.round(baseBleed * (1 - u.derived.status_res / 100)));
      this.applyRawDamage(u, dmg, `流血位移 -${dmg}`, '#ff7875', null);
    }

    // Resolve Guard intercept counter-attack exchange (isCounter = true, no secondary recursion)
    if (interceptedBy && u.alive && interceptedBy.alive) {
      this.addPopup(interceptedBy, '堅守攔截!', '#91d5ff');
      this.log(`🛡️ ${interceptedBy.name} 發動《堅守》攔停了 ${u.name}，雙方互換一次普攻！`);
      const counterSk = { id: 'counter_basic', name: '攔截反擊', kind: 'basic_attack', ap: 0, mp: 0, cd: 0, range: 1, mult: 0.9, isCounter: true };
      this.executeAttack(interceptedBy, u, counterSk);
      if (u.alive && interceptedBy.alive) {
        this.executeAttack(u, interceptedBy, { ...counterSk, name: '反擊互換' });
      }
      // 409【庇護法陣】強化【堅守回氣】: 施法者自身在法陣內觸發堅守攔截回復 +1 AP（每輪限 1 次）
      if (interceptedBy.alive && !interceptedBy.sanctuaryGuardApUsed && this.groundZones.some(z => z.kind === 'sanctuary' && z.ownerId === interceptedBy.id && z.selfGuardAp && hexDistance(interceptedBy.coord, z.centerCoord) <= z.radius)) {
        interceptedBy.sanctuaryGuardApUsed = true;
        interceptedBy.ap = Math.min(8, (interceptedBy.ap || 0) + 1);
        this.addPopup(interceptedBy, '堅守回氣 +1AP!', '#ffd666');
      }
      // 409【誓約壁壘】: Guard intercept counter-attack heals lowest-HP ally (or 質變【聖盾威嚇】refreshes AoE shield + 2-turn Weaken)
      if (interceptedBy.alive && interceptedBy.oathWallActive) {
        if (interceptedBy.oathWeakenShield) {
          for (const a of this.units.filter(x => x.alive && x.faction === interceptedBy.faction && hexDistance(interceptedBy.coord, x.coord) <= 1)) {
            const oSh = Math.round(a.maxHp * 0.10);
            a.shield = Math.max(a.shield || 0, oSh);
            interceptedBy.stats.shieldDone += oSh;
            this.addPopup(a, `聖盾 +${oSh}`, '#ffd666');
          }
          if (u.alive) {
            u.weaken = Math.max(u.weaken || 0, 2);
            this.addPopup(u, '威嚇虛弱 2輪!', '#94a3b8');
          }
        } else {
          const healTgt = this.units
            .filter(a => a.alive && a.faction === interceptedBy.faction && hexDistance(interceptedBy.coord, a.coord) <= 1)
            .sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
          if (healTgt) {
            const em = (interceptedBy.oathLowHpBonus > 0 && healTgt.hp / Math.max(1, healTgt.maxHp) <= 0.40) ? (1 + interceptedBy.oathLowHpBonus) : 1.0;
            const hAmt = Math.round(healTgt.maxHp * 0.08 * em);
            healTgt.hp = Math.min(healTgt.maxHp, healTgt.hp + hAmt);
            interceptedBy.stats.healDone += hAmt;
            this.addPopup(healTgt, `誓約 +${hAmt}`, '#73d13d');
          }
        }
      }
    }
    // 411【奔雷】: Moving/displacing in benlei stance strikes random enemy with lightning_bolt (or accumulates 雷荷)
    if (u.alive && u.stance === 'benlei') {
      if (u.benleiChargeMode) {
        const gained = Math.max(1, finalPath.length - 1);
        u.benleiCharges = Math.min(5, (u.benleiCharges || 0) + gained);
        this.addPopup(u, `⚡雷荷 ×${u.benleiCharges}`, '#fde047');
      } else if ((u.benleiCount || 0) < 3) {
        const foes = this.units.filter(f => f.alive && f.faction !== u.faction && f.stealth === 0);
        if (foes.length > 0) {
          u.benleiCount = (u.benleiCount || 0) + 1;
          const foe = foes[Math.floor(this.rand() * foes.length)];
          const lDmg = Math.max(12, Math.round(u.derived.mag_atk * 0.55 - foe.derived.mag_def * 0.25));
          this.animQueue.push({ type: 'vfx', shape: 'lightning_bolt', fromCol: u.col, fromRow: u.row, toCol: foe.col, toRow: foe.row, color: '#0284c7', color2: '#fef9c3', size: 1.25, duration: 16 });
          this.applyRawDamage(foe, lDmg, `奔雷 -${lDmg}`, '#91d5ff', u);
          this.log(`⚡ ${u.name}【奔雷】劈落雷擊，對 ${foe.name} 造成 ${lDmg} 傷害！`);
        }
      }
    }
    if (climbed) {
      u.ap = 0;
    }
  }

  castHeal(actor, target, skill) {
    if (actor.didFreeBasicThisTurn) return false; // 0-AP free basic locks out active skills for the rest of the turn
    if (this.tryInsightSkillBlock(actor, skill)) return false;
    actor.ap -= skill.ap;
    actor.skillsCastThisTurn = (actor.skillsCastThisTurn || 0) + 1;
    let mpCost = skill.mp || 0;
    // 12.【元素親和】: Standing in any ground zone -> -20% MP cost (min save 1)
    if (mpCost > 0 && this.hasPersonality(actor, '元素親和') && this.groundZones.some(z => hexDistance(actor.coord, z.centerCoord) <= z.radius)) {
      mpCost = Math.max(0, mpCost - Math.max(1, Math.round(mpCost * 0.20)));
    }
    let overloadMult = 1.0;
    // 423【奧術超載】: MP >= 50% auto-spends +25% MP for +20% spell/shield power
    if (mpCost > 0 && this.hasKeystone(actor, 'ks_mag') && actor.curMp >= actor.maxMp * 0.5) {
      const extraMp = Math.round(mpCost * 0.25);
      if (actor.curMp >= mpCost + extraMp) {
        mpCost += extraMp;
        overloadMult = 1.20;
      }
    }
    actor.curMp -= mpCost;
    // Affix【魔力迴響】: 30% chance to skip cooldown on spells
    if (skill.cd > 0 && !(this.hasAffix(actor, 'aff_mana_echo') && this.rand() < 0.30)) {
      actor.cds[skill.id] = skill.cd;
    }
    actor.stats.skillsUsed[skill.name] = (actor.stats.skillsUsed[skill.name] || 0) + 1;

    let healKsMult = overloadMult;
    const effHealShieldPct = this.getFatiguedStat(actor, 'heal_shield_pct', 0.82);
    // 【久戰疲勞】受術方受療／受盾衰退（0.95^層數，獨立於 ★續療% 外層乘算，不計入異常／詛咒）
    const fatigueRecvMult = this.getFatigueRecvHealShieldMult();
    // 15.【戰地急救】: +30% heal/shield on ally below 30% HP
    if (target && target.hp / Math.max(1, target.maxHp) < 0.30 && this.hasPersonality(actor, '戰地急救')) {
      healKsMult *= 1.30;
    }
    for (const ef of this.getKeystoneEffects(actor)) {
      if (ef.healMult) healKsMult *= ef.healMult;
      if (ef.healMpRefund) actor.curMp = Math.min(actor.maxMp, actor.curMp + ef.healMpRefund);
      if (ef.spellPull) actor.ctb = Math.max(0, actor.ctb - ef.spellPull);
    }

    // 406【聖光治癒】質變【生命綻放】: Cancel instant heal -> 3-turn Bloom HoT + reactive hit heal
    if (skill.id === 'sk_406_1' && skill.lifeBloom) {
      target.lifeBloomTurns = 3;
      target.lifeBloomPower = (effHealShieldPct / 100) * healKsMult;
      target.lifeBloomHitUsedThisTurn = false;
      if (skill.grantAilmentImmune > 0) target.ailmentImmuneTurns = Math.max(target.ailmentImmuneTurns || 0, skill.grantAilmentImmune);
      this.emitSkillVfx(skill, actor, target, { shape: 'heal_pillar', color: '#4ade80', color2: '#fef9c3', size: 1.15 });
      this.addPopup(target, '🌸生命綻放 3輪!', '#4ade80');
      this.log(`🌸 ${actor.name} 對 ${target.name} 施放【生命綻放】（3 輪持續回血＋受擊即時微療）！`);
      return;
    }

    // 406【戰術授能】: Grant AP directly (+2 AP single, or +1 AP to 2 allies with 雙重授能) + optional CD -1
    if (skill.grant_ap > 0) {
      const recipients = [target];
      if (skill.dualEmpower) {
        const second = this.units
          .filter(a => a.alive && a.faction === actor.faction && a.id !== actor.id && a.id !== target.id && hexDistance(actor.coord, a.coord) <= (skill.range || 5))
          .sort((a, b) => hexDistance(target.coord, a.coord) - hexDistance(target.coord, b.coord))[0];
        if (second) recipients.push(second);
      }
      const perAp = skill.dualEmpower ? 1 : skill.grant_ap;
      for (const r of recipients) {
        r.ap = Math.min(8, (r.ap || 0) + perAp);
        if (skill.empowerCdReduce > 0) {
          for (const ck of Object.keys(r.cds || {})) {
            if (r.cds[ck] > 0) r.cds[ck] = Math.max(0, r.cds[ck] - skill.empowerCdReduce);
          }
        }
        this.emitSkillVfx(skill, actor, r, { shape: 'tether_link', color: '#fbbf24', color2: '#fef08a', size: 1.05 });
        this.addPopup(r, `⚡授能 +${perAp}AP${skill.empowerCdReduce ? ' CD-1' : ''}!`, '#ffd666');
        // 406【靈魂連結】質變【雙向 AP 共鳴】
        for (const lk of this.soulLinks || []) {
          if (!lk.apResonance) continue;
          const partnerId = lk.casterId === r.id ? lk.targetId : (lk.targetId === r.id ? lk.casterId : null);
          const partner = partnerId ? this.getUnit(partnerId) : null;
          if (partner && partner.alive) {
            partner.ap = Math.min(8, (partner.ap || 0) + Math.min(2, perAp));
            this.addPopup(partner, `AP共鳴 +${Math.min(2, perAp)}!`, '#f472b6');
          }
        }
      }
      this.log(`⚡ ${actor.name} 施放【${skill.name}】，賦予 ${recipients.map(x => x.name).join('、')} 各 +${perAp} AP${skill.empowerCdReduce ? ' 且冷卻 -1' : ''}！`);
      return;
    }

    // 406【靈魂連結】: Persistent bidirectional soul link with continuous beam VFX
    if (skill.soul_link) {
      if (target.id === actor.id) {
        const nearAlly = this.units
          .filter(a => a.alive && a.faction === actor.faction && a.id !== actor.id)
          .sort((a, b) => hexDistance(actor.coord, a.coord) - hexDistance(actor.coord, b.coord))[0];
        if (nearAlly) target = nearAlly;
      }
      if (target.id !== actor.id) {
        this.soulLinks = (this.soulLinks || []).filter(lk => lk.casterId !== actor.id);
        this.soulLinks.push({
          casterId: actor.id,
          targetId: target.id,
          apResonance: !!skill.linkApResonance,
          ctbShare: skill.linkCtbShare || 0,
          longRange: !!skill.linkLongRange,
          shareBonus: skill.linkShareBonus || 0,
          dmgBonus: skill.linkDmgBonus || 0,
        });
        this.emitSkillVfx(skill, actor, target, { shape: 'tether_link', color: '#f472b6', color2: '#fbcfe8', size: 1.25 });
        this.addPopup(target, '💗靈魂連結!', '#f472b6');
        this.log(`💗 ${actor.name} 與 ${target.name} 建立【靈魂連結】（目標 -15% 減傷、傷害分攤＋治療共享${skill.linkDmgBonus ? '、雙方增傷 +10%' : ''}${skill.linkLongRange ? '、無限距離牽絆' : ''}）！`);
      }
      return;
    }

    if (skill.shield_max_hp_pct) {
      if (skill.lowHpEmergencyBonus > 0 && target.hp / Math.max(1, target.maxHp) <= 0.40) {
        healKsMult *= (1 + skill.lowHpEmergencyBonus);
      }
      const shTargets = skill.shieldAoERadius > 0
        ? this.units.filter(a => a.alive && a.faction === actor.faction && hexDistance(target.coord, a.coord) <= skill.shieldAoERadius)
        : [target];
      const shRatio = skill.shieldAoERadius > 0 ? (skill.shieldAoERatio || 0.60) : 1.0;
      const shAmt = Math.max(0, Math.round(target.maxHp * skill.shield_max_hp_pct * shRatio * (effHealShieldPct / 100) * healKsMult * fatigueRecvMult));
      for (const st of shTargets) {
        let curSh = Math.max(0, Math.round(st.maxHp * skill.shield_max_hp_pct * shRatio * (effHealShieldPct / 100) * healKsMult * fatigueRecvMult));
        if (skill.bloodToShield && st.id === target.id) {
          const hpCost = Math.round(actor.maxHp * 0.18);
          if (actor.hp > hpCost) {
            actor.hp -= hpCost;
            const bonusSh = Math.round(hpCost * 1.8);
            curSh += bonusSh;
            this.addPopup(actor, `熔血 -${hpCost}`, '#ef4444');
            this.log(`🩸 ${actor.name}【熔血化盾】消耗 ${hpCost} HP，額外轉化 +${bonusSh} 護盾！`);
          }
        }
        if (st.shieldBreakTurns > 0) curSh = Math.round(curSh * 0.50);
        st.shield = Math.max(st.shield, curSh);
        actor.stats.shieldDone += curSh;
        if (skill.holyOverloadShield || skill.crystalShellBurst) {
          st.overloadShieldMax = curSh;
          st.overloadShieldTurns = 2;
          st.overloadShieldCasterId = actor.id;
          st.overloadShieldIsCrystal = !!skill.crystalShellBurst;
        }
        if (skill.shieldReflectPct > 0) {
          st.shieldReflectPct = Math.max(st.shieldReflectPct || 0, skill.shieldReflectPct);
        }
        if (st.id !== target.id) this.addPopup(st, `結界盾 +${curSh}`, '#91d5ff');
      }
      if (skill.id === 'sk_408_1') {
        target.crystalArmorShield = true;
      }
      if (skill.id === 'sk_409_2') {
        const sRad = 1 + (skill.zoneRadiusBonus || 0);
        const sDur = 2 + (skill.zoneDurBonus || 0);
        this.placeGroundZone(actor, 'sanctuary', target.coord, sRad, sDur, (actor.derived.heal_shield_pct || 100) / 100);
        const sz = this.groundZones[this.groundZones.length - 1];
        if (sz && skill.sanctuarySelfGuardAp) sz.selfGuardAp = true;
      }
      if (skill.id === 'sk_409_3') {
        actor.stance = 'guard';
        actor.oathWallActive = true;
        actor.oathWeakenShield = !!skill.oathWeakenShield;
        actor.oathLowHpBonus = skill.lowHpEmergencyBonus || 0;
      }
      if (skill.id === 'sk_402_4') {
        this.activateShieldWall(actor, target, skill, skill._aimCoord || null);
        return;
      }
      if (skill.id === 'm_gojo_wall') actor.stance = 'gojo_wall';
      if (skill.id === 'm_caxo_guard' || skill.enter_guard) actor.stance = 'guard';
      if (skill.id === 'm_duke_shield') {
        for (const al of this.units.filter(a => a.alive && a.faction === actor.faction && hexDistance(actor.coord, a.coord) <= 4)) {
          const alSh = Math.round(al.maxHp * 0.22);
          al.shield = Math.max(al.shield, alSh);
          if (al.id !== target.id) this.addPopup(al, `👑金盾 +${alSh}`, '#ffd666');
        }
      }
      this.emitSkillVfx(skill, actor, target, { shape: 'shield_dome', color: '#91d5ff', size: 1.15 });
      this.addPopup(target, skill.id === 'sk_408_1' ? `晶岩護盾 +${shAmt}` : `護盾 +${shAmt}`, '#91d5ff');
      this.log(`🛡️ ${actor.name} 施放【${skill.name}】為 ${target.name} 加上 ${shAmt} 護盾${skill.id === 'sk_408_1' ? '（持盾期間免疫受擊詠唱退條）' : ''}！`);
      // 423【聖言迴響】35% splash or Affix【聖諭傳導】50% splash
      if (this.hasKeystone(actor, 'ks_cha') || this.hasAffix(actor, 'aff_edict_relay')) {
        const pct = this.hasAffix(actor, 'aff_edict_relay') ? 0.50 : 0.35;
        const nearAlly = this.units.filter(a => a.alive && a.faction === actor.faction && a.id !== target.id && hexDistance(target.coord, a.coord) <= 2).sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
        if (nearAlly) {
          const spSh = Math.round(shAmt * pct);
          nearAlly.shield = Math.max(nearAlly.shield, spSh);
          actor.stats.shieldDone += spSh;
        }
      }
      return;
    }

    // 420【全軍出擊】: Team-wide rally within radius 5 (-120 CTB, +15% dmg, purify allies)
    if (skill.id === 'sk_420_4') {
      const mates = this.units.filter(a => a.alive && a.faction === actor.faction && hexDistance(actor.coord, a.coord) <= 5);
      for (const m of mates) {
        this.executePurify(actor, m);
        m.ctb = Math.max(0, m.ctb - 120);
        m.rallyTurns = Math.max(m.rallyTurns || 0, 2);
        this.addPopup(m, '🎺全軍出擊!', '#ffd666');
      }
      actor.bannerKillApActive = !!skill.bannerKillAp;
      actor.bannerKillApCount = 0;
      this.emitSkillVfx(skill, actor, actor, { shape: 'rally_banner', color: '#ef4444', color2: '#fde047', size: 1.6 });
      this.log(`🎺 ${actor.name} 吹響【全軍出擊】！半徑 5 環內我軍淨化、拉條 -120 並獲得 +15% 激勵！`);
      return;
    }

    if (skill.purify) {
      const pTargets = skill.purifyAoE
        ? this.units.filter(a => a.alive && a.faction === actor.faction && hexDistance(target.coord, a.coord) <= (skill.aoe_radius || 1))
        : [target];
      let totalCleaned = 0;
      for (const pt of pTargets) {
        const cnt = this.executePurify(actor, pt);
        totalCleaned += cnt;
        if (cnt > 0 && skill.purifyApRefund > 0) {
          pt.ap = Math.min(8, (pt.ap || 0) + skill.purifyApRefund);
          this.addPopup(pt, `淨化 +${skill.purifyApRefund}AP!`, '#ffd666');
        } else {
          this.addPopup(pt, cnt > 0 ? `淨化 ${cnt} 項!` : '淨化', '#91d5ff');
        }
      }
      this.emitSkillVfx(skill, actor, target, { shape: 'heal_pillar', color: '#91d5ff', size: skill.purifyAoE ? 1.45 : 1.1 });
      this.log(`✨ ${actor.name} 施放【${skill.name}】為 ${pTargets.map(x => x.name).join('、')} 淨化了 ${totalCleaned} 項異常！`);
      if (!skill.heal_base_mult && !skill.heal_max_hp_pct && skill.id !== 'sk_420_4') return;
    }

    if (skill.pull_ctb) {
      if (skill.id === 'sk_412_4' && target.id === actor.id) {
        const otherAlly = this.units
          .filter(a => a.alive && a.faction === actor.faction && a.id !== actor.id)
          .sort((a, b) => b.ctb - a.ctb)[0];
        if (otherAlly) target = otherAlly;
      }
      if (skill.tempoSwapCtb) {
        const swapFoe = this.units
          .filter(f => f.alive && f.faction !== actor.faction && !f.boss && !f.casting && !f.charging)
          .sort((a, b) => a.ctb - b.ctb)[0];
        if (swapFoe) {
          const tmp = target.ctb;
          target.ctb = swapFoe.ctb;
          swapFoe.ctb = tmp;
          this.emitSkillVfx(skill, actor, target, { shape: 'tether_link', color: '#34d399', color2: '#fef9c3', size: 1.2 });
          this.addPopup(target, '⏳節奏顛倒!', '#34d399');
          this.addPopup(swapFoe, '⏳節奏顛倒!', '#ff7875');
          this.log(`⏳ ${actor.name}【節奏顛倒】互換 ${target.name} 與 ${swapFoe.name} 的行動條！`);
          return;
        }
      }
      if (skill.id === 'm_duke_edict' || skill.id === 'm_wulala_cry') {
        const rad = skill.aoe_radius || 4;
        const mates = this.units.filter(a => a.alive && a.faction === actor.faction && hexDistance(actor.coord, a.coord) <= rad);
        for (const m of mates) {
          m.ctb = Math.max(0, (m.ctb || 0) - (skill.pull_ctb || 100));
          m.rallyTurns = Math.max(m.rallyTurns || 0, 2);
          this.addPopup(m, skill.id === 'm_duke_edict' ? '👑貴族激勵!' : '🐱戰吼激勵!', '#ffd666');
        }
        this.emitSkillVfx(skill, actor, actor, { shape: 'shockwave', color: '#ffd666', size: 1.45 });
        this.log(`👑 ${actor.name} 施放【${skill.name}】，半徑 ${rad} 環全體友軍拉條並獲得 2 輪激勵增傷！`);
        return;
      }
      const pulledAmt = Math.min(target.ctb || 0, skill.pull_ctb);
      target.ctb = Math.max(0, target.ctb - skill.pull_ctb);
      if (skill.pullDmgBonusPer100 > 0 && pulledAmt > 0) {
        target.pullDmgBonus = Math.min(0.24, Math.floor(pulledAmt / 100) * skill.pullDmgBonusPer100);
        if (target.pullDmgBonus > 0) this.addPopup(target, `蓄勢增傷 +${Math.round(target.pullDmgBonus * 100)}%!`, '#ffd666');
      }
      for (const lk of this.soulLinks || []) {
        if (!(lk.ctbShare > 0)) continue;
        const pId = lk.casterId === target.id ? lk.targetId : (lk.targetId === target.id ? lk.casterId : null);
        const partner = pId ? this.getUnit(pId) : null;
        if (partner && partner.alive) {
          const shPull = Math.round(skill.pull_ctb * lk.ctbShare);
          partner.ctb = Math.max(0, partner.ctb - shPull);
          this.addPopup(partner, `拉條共享 -${shPull}!`, '#f472b6');
        }
      }
      if (this.hasAffix(actor, 'aff_edict_relay')) {
        const nearAlly = this.units.filter(a => a.alive && a.faction === actor.faction && a.id !== target.id && hexDistance(target.coord, a.coord) <= 2)[0];
        if (nearAlly) nearAlly.ctb = Math.max(0, nearAlly.ctb - Math.round(skill.pull_ctb * 0.5));
      }
      this.emitSkillVfx(skill, actor, target, { shape: 'shockwave', color: '#ffd666', size: 1.2 });
      this.addPopup(target, `拉條 -${skill.pull_ctb}!`, '#ffd666');
      this.log(`🎺 ${actor.name} 施放【${skill.name}】，大幅推進 ${target.name} 的行動條！`);
      return;
    }

    // 414【先知溯時】: Snapshot anchor on target (ally or enemy) OR 質變【時光凝滯】on ally
    if (skill.id === 'sk_414_4') {
      if (skill.timeStasis && target.faction === actor.faction) {
        target.timeStasisTurns = 1;
        target.timeStasisBy = actor.id;
        this.animQueue.push({ type: 'vfx', shape: 'shield_dome', fromCol: actor.col, fromRow: actor.row, toCol: target.col, toRow: target.row, color: '#a855f7', color2: '#fef08a', size: 1.35, duration: 22 });
        this.addPopup(target, '⏳ 時光凝滯!', '#d3adf7');
        this.log(`⏳ ${actor.name} 對 ${target.name} 施放【先知溯時・時光凝滯】（免疫一切傷害、位移與異常直到下次行動前）！`);
        return;
      }
      actor.timeAnchor = { targetId: target.id, coord: { ...target.coord }, col: target.col, row: target.row, hp: target.hp, mp: target.curMp };
      this.emitSkillVfx(skill, actor, target, { shape: 'vortex_ring', color: '#a855f7', color2: '#fef08a', size: 1.3 });
      this.addPopup(target, '⏳ 時間錨點!', '#d3adf7');
      this.log(`⏳ ${actor.name} 為 ${target.name} 打下【先知溯時】時間錨點（HP ${target.hp}）！`);
      return;
    }

    // 420【全軍出擊】: Team-wide rally within radius 4 (-120 CTB & +15% dmg for 1 turn)
    if (skill.id === 'sk_420_4') {
      const mates = this.units.filter(a => a.alive && a.faction === actor.faction && hexDistance(actor.coord, a.coord) <= 4);
      for (const m of mates) {
        m.ctb = Math.max(0, m.ctb - 120);
        m.rallyTurns = Math.max(m.rallyTurns || 0, 1);
        this.addPopup(m, '全軍出擊!', '#ffd666');
      }
      this.emitSkillVfx(skill, actor, actor, { shape: 'rally_banner', color: '#ef4444', color2: '#fde047', size: 1.6 });
      this.log(`🎺 ${actor.name} 吹響【全軍出擊】！半徑 4 環內我軍大幅拉條並獲得 +15% 激勵！`);
      return;
    }

    // 406【生命禱言】: X-skill consume remaining AP (+25% per extra AP, or +40% with 聖光洪流)
    if (skill.id === 'sk_406_5') {
      const extraAp = Math.max(0, actor.ap);
      actor.ap = 0;
      const perBonus = skill.prayerSuperAoe ? 0.40 : 0.25;
      healKsMult *= (1 + extraAp * perBonus);
      if (extraAp > 0) this.addPopup(actor, `✨生命禱言 (${extraAp + (skill.ap || 2)} AP)!`, '#4ade80');
    }

    const basePct = skill.heal_max_hp_pct || skill.heal_base_mult || 0.20;
    const healTargets = skill.aoe_radius > 0
      ? this.units.filter(a => a.alive && a.faction === actor.faction && hexDistance(target.coord, a.coord) <= skill.aoe_radius)
      : [target];
    let totalHealed = 0;
    for (const ht of healTargets) {
      // docs/400 Single-Cycle Heal Diminishing (Anti-Turtle: 1st 100%, 2nd 75%, 3rd+ 50%)
      if (ht.healedCycle !== this.cycleNum) {
        ht.healedCycle = this.cycleNum;
        ht.healedCountThisCycle = 0;
      }
      ht.healedCountThisCycle++;
      const dimMult = ht.healedCountThisCycle === 1 ? 1.0 : (ht.healedCountThisCycle === 2 ? 0.75 : 0.50);
      const freezeHealMult = ht.freeze > 0 ? 0.5 : 1.0;
      const grievousMult = ht.grievous > 0 ? 0.5 : 1.0;
      const equipAntiHealMult = ht.equipAntiHealPct > 0 ? Math.max(0.4, 1 - ht.equipAntiHealPct / 100) : 1.0;
      const rawPenalty = freezeHealMult * grievousMult * equipAntiHealMult * dimMult;
      const sustainBonus = (actor.derived?.heal_sustain_pct || 0) / 100;
      const effPenalty = Math.min(1.0, rawPenalty + sustainBonus);
      const emergMult = (skill.lowHpEmergencyBonus > 0 && ht.hp / Math.max(1, ht.maxHp) <= 0.40) ? (1 + skill.lowHpEmergencyBonus) : 1.0;
      const amt = Math.max(0, Math.round(ht.maxHp * basePct * (effHealShieldPct / 100) * healKsMult * emergMult * effPenalty * fatigueRecvMult));
      const actual = Math.min(ht.maxHp - ht.hp, amt);
      const overflow = Math.max(0, amt - actual);
      ht.hp += actual;
      actor.stats.healDone += actual;
      totalHealed += actual;
      if (skill.grantAilmentImmune > 0) {
        ht.ailmentImmuneTurns = Math.max(ht.ailmentImmuneTurns || 0, skill.grantAilmentImmune);
        this.addPopup(ht, '聖光淨護!', '#fef08a');
      }
      if (ht.id !== target.id && actual > 0) this.addPopup(ht, `+${actual}`, '#73d13d');
      if (overflow > 0 && (skill.overhealToShieldPct > 0 || this.hasAffix(actor, 'aff_field_med'))) {
        const convPct = skill.overhealToShieldPct > 0 ? skill.overhealToShieldPct : 1.0;
        const addedSh = Math.min(Math.round(ht.maxHp * 0.30) - (ht.shield || 0), Math.round(overflow * convPct));
        if (addedSh > 0) {
          ht.shield = (ht.shield || 0) + addedSh;
          actor.stats.shieldDone += addedSh;
          if (skill.overhealToShieldPct > 0) this.addPopup(ht, `溢光盾 +${addedSh}`, '#91d5ff');
        }
      }
      // 406【靈魂連結】: Bidirectional heal share (is_linked = true, single-hop no recursion)
      if (actual > 0) {
        for (const lk of this.soulLinks || []) {
          const pId = lk.casterId === ht.id ? lk.targetId : (lk.targetId === ht.id ? lk.casterId : null);
          const partner = pId ? this.getUnit(pId) : null;
          if (partner && partner.alive && partner.hp < partner.maxHp) {
            const distBonus = lk.longRange ? Math.min(0.16, hexDistance(ht.coord, partner.coord) * 0.02) : 0;
            const shareRatio = 0.30 + (lk.shareBonus || 0) + distBonus;
            const shHeal = Math.min(partner.maxHp - partner.hp, Math.max(1, Math.round(actual * shareRatio)));
            if (shHeal > 0) {
              partner.hp += shHeal;
              actor.stats.healDone += shHeal;
              this.addPopup(partner, `💗共享 +${shHeal}`, '#f472b6');
            }
          }
        }
      }
    }
    const amt = totalHealed;
    const actual = totalHealed;
    // 423【聖言迴響】: 35% heal splash to adjacent lowest-HP ally
    if (this.hasKeystone(actor, 'ks_cha')) {
      const adjAlly = this.units.filter(a => a.alive && a.faction === actor.faction && a.id !== target.id && hexDistance(target.coord, a.coord) === 1).sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
      if (adjAlly) {
        const sp = Math.round(amt * 0.35);
        adjAlly.hp = Math.min(adjAlly.maxHp, adjAlly.hp + sp);
        actor.stats.healDone += sp;
        this.addPopup(adjAlly, `迴響 +${sp}`, '#73d13d');
      }
    }
    this.animQueue.push({
      type: 'lunge',
      unitId: actor.id,
      targetId: target.id,
      targetCol: target.col,
      targetRow: target.row,
      isHeal: true,
      isRanged: true,
    });
    this.emitSkillVfx(skill, actor, target, { shape: 'heal_pillar', color: '#73d13d', size: 1.1 });
    this.addPopup(target, `+${amt}`, '#73d13d');
    this.log(`✨ ${actor.name} 施放【${skill.name}】為 ${target.name} 回復 ${amt} HP！`);
  }

  executeAttack(actor, target, skill, isAoeSplash = false) {
    // Ironclad anti-friendly-fire guard: attack skills NEVER target self or allies (except explicit ally-target morphs)!
    const isAllyTargetMorph = (skill.id === 'sk_416_2' && skill.taijiPartnerDance) || (skill.id === 'sk_420_3' && skill.commanderSwapGuard);
    if (!target || !target.alive || (target.faction === actor.faction && !isAllyTargetMorph)) return;

    // 402【雄心重盾】: Redirect enemy single-target & AoE-center attacks aimed at allies inside Shield Wall fan / 360° Iron Fortress
    if (!isAoeSplash && !skill.isCounter && target.id !== '__ground_anchor__') {
      const tKey = coordKey(target.coord);
      const guardian = this.units.find(
        g => g.alive && g.faction === target.faction && g.id !== target.id && g.stance === 'shield_wall' && this.getShieldWallTiles(g).has(tKey)
      );
      if (guardian) {
        const origTarget = target;
        target = guardian;
        skill = { ...skill, _redirectedByShieldWall: true };
        this.addPopup(guardian, '🛡️雄心代扛!', '#ffd666');
        this.log(`🛡️ ${guardian.name}【雄心重盾】挺身擋下 ${actor.name} 對 ${origTarget.name} 的【${skill.name}】！`);
      }
    }

    // Handle dash_to_target melee charges (e.g. 402 陷陣衝鋒, Wild Boar headbutt) so the attacker physically dashes first!
    const chargeStartCoord = { ...actor.coord };
    const chargeStartCol = actor.col;
    const chargeStartRow = actor.row;
    let didChargeDash = false;
    if (!isAoeSplash && skill.dash_to_target && hexDistance(actor.coord, target.coord) >= 1) {
      const occ = this.getOccupiedKeys(actor.id);
      let destCoord = null;
      if (target.id === '__ground_anchor__') {
        const tk = coordKey(target.coord);
        const tt = this.map.tiles.get(tk);
        if (tt && tt.terrain !== 'wall' && !occ.has(tk)) destCoord = target.coord;
      } else if (hexDistance(actor.coord, target.coord) > 1) {
        let bestAdj = null;
        let bestD = Infinity;
        for (const d of HEX_DIRS) {
          const adj = { q: target.coord.q + d.q, r: target.coord.r + d.r, s: target.coord.s + d.s };
          const ak = coordKey(adj);
          const tile = this.map.tiles.get(ak);
          if (!tile || tile.terrain === 'wall' || occ.has(ak)) continue;
          const distFromActor = hexDistance(actor.coord, adj);
          if (distFromActor < bestD) {
            bestD = distFromActor;
            bestAdj = adj;
          }
        }
        destCoord = bestAdj;
      }
      if (destCoord && coordKey(destCoord) !== coordKey(actor.coord)) {
        this.moveUnit(actor, destCoord, occ, true);
        didChargeDash = true;
      }
    }
    if (!isAoeSplash && skill.id === 'sk_402_3') {
      if (skill.leaveHasteTrail) {
        const trailPath = this.findPath(chargeStartCoord, actor.coord, new Set());
        const trailKeys = new Set([coordKey(chargeStartCoord), coordKey(actor.coord)]);
        for (const pt of trailPath) {
          const ptTile = this.getTileByColRow(pt.col, pt.row);
          if (ptTile) trailKeys.add(coordKey(ptTile.coord));
        }
        this.placeGroundZone(actor, 'haste_trail', actor.coord, 4, skill.leaveHasteTrail, 1);
        const hz = this.groundZones[this.groundZones.length - 1];
        if (hz && hz.kind === 'haste_trail') {
          hz.tileKeys = Array.from(trailKeys);
          hz.dirIdx = hexDirectionIndex(chargeStartCoord, actor.coord);
        }
        this.log(`💨 ${actor.name}【破陣開道】在衝鋒路徑留下 ${skill.leaveHasteTrail} 輪我方加速地面！`);
      }
      if (skill.chargeShieldAoE) {
        const conVal = (actor.effectiveStats?.CON || actor.baseStats?.CON || 20);
        const chaVal = (actor.effectiveStats?.CHA || actor.baseStats?.CHA || 15);
        const shAmt = Math.max(15, Math.round((conVal + chaVal) * 2.5 * (1 + (actor.derived?.heal_shield_pct || 0) / 100)));
        const nearAllies = this.units.filter(a => a.alive && a.faction === actor.faction && hexDistance(actor.coord, a.coord) <= 1);
        for (const al of nearAllies) {
          al.shield = Math.max(al.shield || 0, shAmt);
          actor.stats.shieldDone += shAmt;
          this.addPopup(al, `衝鋒庇護 +${shAmt}`, '#91d5ff');
        }
        this.log(`🛡️ ${actor.name}【衝鋒庇護】落地展開護盾，為半徑 1 環 ${nearAllies.length} 名我方單位賦予 ${shAmt} 護盾！`);
      }
      if (target.id === '__ground_anchor__') {
        let apCost = skill.ap || 0;
        if (skill.firstTurnApDiscount > 0 && (actor.actionTurns || 1) <= 1 && !actor.firstTurnChargeUsed) {
          actor.firstTurnChargeUsed = true;
          apCost = Math.max(1, apCost - skill.firstTurnApDiscount);
          this.addPopup(actor, '固有先機 -1AP!', '#ffd666');
        }
        actor.ap = Math.max(0, actor.ap - apCost);
        if (skill.cd > 0) actor.cds[skill.id] = skill.cd;
        this.animQueue.push({ type: 'vfx', shape: 'shadow_dash', x1: chargeStartCol, y1: chargeStartRow, x2: actor.col, y2: actor.row, color: '#b45309', color2: '#fbbf24', size: 1.25, duration: 18 });
        this.log(`⚡ ${actor.name} 施展【陷陣衝鋒】突進至 (${actor.col},${actor.row})！`);
        return;
      }
    }

    const isSpell = skill.kind === 'offensive_spell' || skill.kind === 'utility_spell';
    const isRanged = isSpell || (skill.range || 1) > 1;
    // 414 Rule: Flying units (e.g. Falcon) are immune to enemy-initiated pure melee attacks
    if (target.flying && !isRanged && !skill.isCounter) {
      this.addPopup(target, '🦅 飛行免疫近戰!', '#91d5ff');
      return;
    }
    const aTilePre = this.map.tiles.get(coordKey(actor.coord));
    if (!isAoeSplash) {
      const isBasic = skill.id === 'basic_attack' && !skill.isCounter;
      if (!isBasic && !skill.isCounter && actor.didFreeBasicThisTurn) return false; // 0-AP free basic ends skill casting this turn
      if (!isBasic && !skill.isCounter && this.tryInsightSkillBlock(actor, skill)) return false;
      let apCost = isBasic ? this.getBasicAttackApCost(actor) : (skill.ap || 0);
      let xSuperMultBonus = 0;
      if (!isBasic && !skill.isCounter && skill.xSuperLinearAp) {
        const spendAp = Math.min(8, Math.max(apCost, actor.ap || apCost));
        const extraAp = Math.max(0, spendAp - apCost);
        const stepGains = [0.35, 0.50, 0.70, 0.90];
        for (let i = 0; i < extraAp; i++) {
          xSuperMultBonus += stepGains[Math.min(i, stepGains.length - 1)];
        }
        apCost = spendAp;
        if (extraAp > 0) {
          this.addPopup(actor, `耗點增幅 +${Math.round(xSuperMultBonus * 100)}%`, '#f43f5e');
        }
      }
      skill = xSuperMultBonus > 0 ? { ...skill, _xSuperMultBonus: xSuperMultBonus } : skill;
      if (skill.firstTurnApDiscount > 0 && (actor.actionTurns || 1) <= 1 && !actor.firstTurnChargeUsed) {
        actor.firstTurnChargeUsed = true;
        apCost = Math.max(1, apCost - skill.firstTurnApDiscount);
        this.addPopup(actor, '固有先機 -1AP!', '#ffd666');
      }
      if (skill.id === 'sk_403_2' && Array.isArray(actor.skillBranches?.sk_403_2) && actor.skillBranches.sk_403_2.includes('sk_403_2_b1')) {
        apCost = 0; // 403【追殺印記】質變【狙殺】：改為 0 AP
      }
      // Personality【高地獵手】: First ranged attack per turn from height >= +1 costs -1 AP (min 0)
      if (isRanged && apCost > 0 && !actor.highgroundUsedThisTurn && aTilePre && aTilePre.height >= 1 && this.hasPersonality(actor, '高地獵手')) {
        actor.highgroundUsedThisTurn = true;
        apCost = Math.max(0, apCost - 1);
        this.addPopup(actor, '🎯高地獵手!', '#ffe58f');
      }
      // 400 Freeze Break: even 0-AP free first basic must pay 0+1 = 1 AP to break Freeze!
      if (!this.payFreezeBreakIfNeeded(actor, apCost)) return;
      actor.ap = Math.max(0, actor.ap - apCost);
      if (isBasic) {
        actor.basicAttacksThisTurn = (actor.basicAttacksThisTurn || 0) + 1;
        if (apCost === 0) actor.didFreeBasicThisTurn = true;
      } else if (!skill.isCounter) {
        actor.skillsCastThisTurn = (actor.skillsCastThisTurn || 0) + 1;
        // 22.【先聲奪人】: Cycle 1 first AP-spending active skill exempts its AP backswing
        if (this.cycleNum === 1 && apCost > 0 && !actor.firstStrikeUsed && this.hasPersonality(actor, '先聲奪人')) {
          actor.firstStrikeUsed = true;
          actor.firstStrikeExemptAp = apCost;
          this.addPopup(actor, '先聲奪人!', '#ffd666');
        }
      }
      let skMp = skill.mp || 0;
      if (skMp > 0 && skill.freeMpInZone && this.groundZones.some(z => z.faction === actor.faction && hexDistance(actor.coord, z.centerCoord) <= z.radius)) {
        skMp = 0;
        this.addPopup(actor, '法陣免耗!', '#a855f7');
      } else if (skMp > 0 && isSpell) {
        const mpDiscZone = this.groundZones.find(z => z.faction === actor.faction && (z.mpDiscount || 0) > 0 && hexDistance(actor.coord, z.centerCoord) <= z.radius);
        if (mpDiscZone) skMp = Math.max(0, Math.round(skMp * (1 - mpDiscZone.mpDiscount)));
      }
      if (skMp > 0 && this.hasPersonality(actor, '元素親和') && this.groundZones.some(z => hexDistance(actor.coord, z.centerCoord) <= z.radius)) {
        skMp = Math.max(0, skMp - Math.max(1, Math.round(skMp * 0.20)));
      }
      actor.curMp -= skMp;
      if (skill.cd > 0) actor.cds[skill.id] = skill.cd;
      actor.facing = hexDirectionIndex(actor.coord, target.coord);
      actor.stats.skillsUsed[skill.name] = (actor.stats.skillsUsed[skill.name] || 0) + 1;
      this.animQueue.push({
        type: 'lunge',
        unitId: actor.id,
        targetId: target.id,
        targetCol: target.col,
        targetRow: target.row,
        isHeal: false,
        isRanged,
      });

      // Safe fallback template (for monster skills / unmapped skills; all 90 player skills resolve via SKILL_VFX_MAP)
      let vfxShape = 'slash';
      let vfxColor = '#fff3c4';
      if (skill.id === 'e_scissor_cross') { vfxShape = 'cross_slash'; vfxColor = '#ff7875'; }
      else if (skill.aoe_radius > 0 || skill.stagger || skill.radius) { vfxShape = 'shockwave'; vfxColor = isSpell ? '#ff7a45' : '#ffa940'; }
      else if (skill.arc || (isRanged && !isSpell)) { vfxShape = 'arrow_arc'; vfxColor = isSpell ? '#95de64' : '#ffd666'; }
      else if (isSpell) { vfxShape = 'orb_bolt'; vfxColor = '#91d5ff'; }
      else if (skill.poison_stacks) { vfxShape = 'thrust'; vfxColor = '#b37feb'; }
      let vfxToUnit = (skill.aoe_center_self || skill.sweep360) ? actor : target;
      if (skill.id === 'sk_407_4' || skill.snipePierceLine || skill.skewerDrag) {
        const rayPreview = this.getRayTiles(actor.coord, target.coord, { maxDist: skill.range || 8, halfWidth: 0.88, stopAtWall: true });
        if (rayPreview.farTile) vfxToUnit = rayPreview.farTile;
      }
      if (skill.id !== 'sk_408_4' && skill.id !== 'sk_410_4' && skill.id !== 'sk_413_4' && skill.id !== 'sk_416_3') {
        this.emitSkillVfx(skill, actor, vfxToUnit, {
          shape: vfxShape,
          color: vfxColor,
          size: skill.aoe_radius >= 2 ? 1.65 : (skill.aoe_radius === 1 ? 1.3 : 1.0),
        });
      }
    }

    // Pure non-damage tactical skills (marks, smoke, zones, time anchor, thunder_jail, magnetic): apply effects cleanly on both enemies & empty tiles!
    if (!isAoeSplash && (skill.non_damage || skill.mult === 0 || ['sk_404_3', 'sk_403_2', 'sk_403_3', 'sk_411_3', 'sk_411_4', 'sk_415_1', 'sk_414_4', 'sk_421_2'].includes(skill.id))) {
      if (skill.id === 'sk_404_3') {
        target.stealth = 0;
        target.vulnerable = Math.max(target.vulnerable || 0, 2);
        target.vulnPct = Math.max(target.vulnPct || 0, 20);
        target.hunterMarkBy = actor.id;
        target.hunterChainHunt = !!skill.chainHunt;
        if (skill.aceHunterSureHit) target.hunterSureHitCharge = true;
        this.addPopup(target, skill.aceHunterSureHit ? '🎯獵人印記 必中!' : '🎯獵人印記 +20%易傷!', '#ff7875');
        this.log(`🎯 ${actor.name} 對 ${target.name} 施展【獵人印記】（破隱＋2 輪易傷 +20%${skill.chainHunt ? '、連環狩獵' : ''}${skill.aceHunterSureHit ? '、團隊下招必中' : ''}）！`);
      } else if (skill.id === 'sk_403_3') {
        if (skill.poisonMistZone) {
          const mistPow = 6 + Math.round(Math.max(actor.baseStats?.AGI || 15, actor.baseStats?.MAG || 15) * 0.15);
          this.placeGroundZone(actor, 'poison_mist', target.coord, 1, 2, mistPow);
          this.animQueue.push({ type: 'vfx', shape: 'vortex_ring', x1: target.col, y1: target.row, x2: target.col, y2: target.row, color: '#22c55e', color2: '#86efac', size: 1.7, duration: 26 });
          this.addPopup(target, '☠️劇毒煙霧!', '#4ade80');
          this.log(`☠️ ${actor.name} 投擲【毒霧彈】，展開 2 輪劇毒煙霧（區內敵方每輪自動疊加 2 層中毒）！`);
        } else {
          this.placeGroundZone(actor, 'smoke', target.coord, 1, 2, 1);
          this.animQueue.push({ type: 'vfx', shape: 'shockwave', x1: target.col, y1: target.row, x2: target.col, y2: target.row, color: '#cbd5e1', color2: '#ffffff', size: 1.65, duration: 24 });
          this.addPopup(target, '💨煙霧展開!', '#e2e8f0');
          this.log(`💨 ${actor.name} 投擲【煙霧彈】，於目標區域展開 2 輪濃煙（區內閃避 +25%）！`);
        }
      } else if (skill.id === 'sk_403_2') {
        // 403【追殺印記】: Infinite duration, purifiable, max 1 active mark per caster, does NOT break stealth
        for (const u of this.units) {
          if (u.stalkMarkBy === actor.id) u.stalkMarkBy = null;
          if (u.stalkBountyBy === actor.id) u.stalkBountyBy = null;
        }
        const brs = actor.skillBranches?.sk_403_2 || [];
        const hasSnipe = brs.includes('sk_403_2_b1');
        const hasBounty = brs.includes('sk_403_2_b4');
        actor.stalkFlankPen = skill.stalkFlankPen || (brs.includes('sk_403_2_b3') ? 0.20 : 0);
        target.stalkMarkBy = actor.id;
        if (hasBounty) target.stalkBountyBy = actor.id;
        if (hasSnipe) {
          const aT = this.map.tiles.get(coordKey(actor.coord));
          const tT = this.map.tiles.get(coordKey(target.coord));
          const d3d = hexDistance(actor.coord, target.coord) + Math.abs((aT?.height || 0) - (tT?.height || 0));
          actor.stalkBonusTargetId = target.id;
          actor.stalkSnipeBonus = Math.min(0.45, d3d * 0.06);
          actor.pendingTeleport = null;
          this.addPopup(target, `🎯狙殺印記 (+${Math.round(actor.stalkSnipeBonus * 100)}%)!`, '#ff85c0');
          this.log(`🎯 ${actor.name} 0 AP 對 ${target.name} 打下【追殺印記・狙殺】（3D距 ${d3d}，下招攻擊技能 +${Math.round(actor.stalkSnipeBonus * 100)}%）！`);
        } else {
          actor.pendingTeleport = { kind: 'stalk', targetId: target.id };
          this.addPopup(target, hasBounty ? '💰懸賞印記!' : '🎯追殺印記!', '#ff85c0');
          this.log(`🗡️ ${actor.name} 對 ${target.name} 打下常駐【追殺印記${hasBounty ? '・懸賞' : ''}】（可淨化、不破隱）！`);
        }
      } else if (skill.id === 'sk_405_3') {
        const zRad = 1 + (skill.zoneRadiusBonus || 0);
        const zKind = skill.arcaneReverseZone ? 'arcane_reverse' : 'arcane_amp';
        this.placeGroundZone(actor, zKind, target.coord, zRad, 2, skill.arcaneReverseZone ? 0.20 : 0.25);
        const gz = this.groundZones[this.groundZones.length - 1];
        if (gz && skill.zoneMpDiscount > 0) gz.mpDiscount = skill.zoneMpDiscount;
        this.addPopup(target, skill.arcaneReverseZone ? '🔮奧術逆轉陣!' : '🔮奧術增幅陣!', skill.arcaneReverseZone ? '#f472b6' : '#a855f7');
        this.log(`🔮 ${actor.name} 展開【${skill.arcaneReverseZone ? '奧術逆轉陣' : '奧術增幅陣'}】（半徑 ${zRad} 環）！`);
      } else if (skill.id === 'sk_405_4') {
        const tk = coordKey(target.coord);
        const existIdx = this.groundObjects.findIndex(o => o.kind === 'crystal_wall' && o.faction === actor.faction && coordKey(o.coord) === tk);
        if (existIdx >= 0) {
          const broken = this.groundObjects.splice(existIdx, 1)[0];
          if (broken.explodeBreak || skill.crystalExplodeBreak) this.detonateCrystalWall(broken);
          else this.log(`💎 ${actor.name} 主動擊碎了 (${broken.col},${broken.row}) 的結晶壁壘！`);
        } else {
          const tile = this.map.tiles.get(tk);
          const unitThere = this.getUnitAt(tk);
          if (tile && tile.terrain !== 'wall' && !unitThere) {
            const myWalls = this.groundObjects.filter(o => o.kind === 'crystal_wall' && o.ownerId === actor.id);
            if (myWalls.length >= 3) {
              const oldest = myWalls[0];
              this.groundObjects = this.groundObjects.filter(o => o !== oldest);
              if (oldest.explodeBreak) this.detonateCrystalWall(oldest);
            }
            this.groundObjects.push({
              id: `cw_${actor.id}_${this.turnCount}`,
              kind: 'crystal_wall',
              ownerId: actor.id,
              faction: actor.faction,
              coord: { ...tile.coord },
              col: tile.col,
              row: tile.row,
              expiresCycle: this.cycleNum + 3 + (this.hasAffix(actor, 'aff_formation_extend') ? 1 : 0),
              explodeBreak: !!skill.crystalExplodeBreak,
              coverDr: skill.crystalCoverDr || 0,
            });
            this.addPopup(target, '💎結晶壁壘!', '#22d3ee');
            this.log(`💎 ${actor.name} 於 (${tile.col},${tile.row}) 立起【結晶壁壘】（持續 3 輪，阻擋通行${skill.crystalExplodeBreak ? '、碎裂晶爆破甲' : ''}${skill.crystalCoverDr ? '、周圍掩體 -15% 減傷' : ''}）！`);
          }
        }
      } else if (skill.id === 'sk_411_3') {
        const tDur = 2 + (skill.zoneDurBonus || 0);
        this.placeGroundZone(actor, 'thunder_jail', target.coord, 2, tDur, actor.derived.mag_atk);
        const tz = this.groundZones[this.groundZones.length - 1];
        if (tz) {
          tz.paralyze = !!skill.thunderParalyzeField;
          tz.staticShock = !!skill.thunderStaticShock;
        }
        this.addPopup(target, `⚡雷獄 ${tDur}輪!`, '#38bdf8');
        this.log(`⚡ ${actor.name} 展開【雷獄】半徑 2 環雷爆地帶（${tDur} 輪${skill.thunderParalyzeField ? '、麻痺力場' : ''}${skill.thunderStaticShock ? '、高壓磁場' : ''}）！`);
      } else if (skill.id === 'sk_411_4') {
        const poleA = target.id !== '__ground_anchor__'
          ? target
          : this.units.filter(f => f.alive && f.faction !== actor.faction).sort((a, b) => hexDistance(target.coord, a.coord) - hexDistance(target.coord, b.coord))[0];
        if (poleA) {
          const poleB = this.units
            .filter(f => f.alive && f.faction !== actor.faction && f.id !== poleA.id && hexDistance(poleA.coord, f.coord) <= 4)
            .sort((a, b) => hexDistance(poleA.coord, a.coord) - hexDistance(poleA.coord, b.coord))[0];
          if (poleB) {
            actor.magneticLink = { aId: poleA.id, bId: poleB.id, expiresCycle: this.cycleNum + 2, repel: !!skill.magneticRepel };
            poleA.magDefBreak = Math.max(poleA.magDefBreak || 0, 2);
            poleB.magDefBreak = Math.max(poleB.magDefBreak || 0, 2);
            this.animQueue.push({ type: 'vfx', shape: 'tether_link', fromCol: poleA.col, fromRow: poleA.row, toCol: poleB.col, toRow: poleB.row, color: '#ec4899', color2: '#38bdf8', size: 1.35, duration: 24, subShape: 'vortex_ring', subSize: 1.1 });
            this.addPopup(poleA, skill.magneticRepel ? '🧲同極A 破魔!' : '🧲A極 破魔!', '#38bdf8');
            this.addPopup(poleB, skill.magneticRepel ? '🧲同極B 破魔!' : '🧲B極 破魔!', '#ec4899');
            this.log(`🧲 ${actor.name} 以【磁極雙星${skill.magneticRepel ? '・同極互斥' : ''}】綁定 ${poleA.name} 與 ${poleB.name}（2 輪＋破魔）！`);
          } else {
            this.log(`🧲 ${actor.name} 施展【磁極雙星】，但 ${poleA.name} 周圍 4 格內沒有第 2 名敵軍可配對。`);
          }
        }
      } else if (skill.id === 'sk_413_2') {
        const tk = coordKey(target.coord);
        const tile = this.map.tiles.get(tk);
        if (tile && tile.terrain !== 'wall') {
          const pDur = 2 + (skill.zoneDurBonus || 0);
          this.groundObjects = this.groundObjects.filter(o => !(o.kind === 'ice_prism' && o.ownerId === actor.id));
          this.groundObjects.push({
            id: `prism_${actor.id}_${this.turnCount}`,
            kind: 'ice_prism',
            ownerId: actor.id,
            faction: actor.faction,
            coord: { ...tile.coord },
            col: tile.col,
            row: tile.row,
            expiresCycle: this.cycleNum + pDur,
            novaAoE: !!skill.prismNovaAoE,
          });
          this.addPopup(target, '❄️寒冰稜鏡!', '#38bdf8');
          this.log(`❄️ ${actor.name} 於 (${tile.col},${tile.row}) 立起【寒冰稜鏡】（${pDur} 輪${skill.prismNovaAoE ? '、廣域冰爆' : '、六芒折射'}）！`);
        }
      } else if (skill.id === 'sk_415_1') {
        const mDur = 2 + (skill.zoneDurBonus || 0);
        const chaVal = actor.effectiveStats?.CHA || actor.baseStats?.CHA || 30;
        const healPow = Math.round((40 + chaVal * 1.4) * ((actor.derived?.heal_shield_pct || 100) / 100));
        this.placeGroundZone(actor, 'mirage_mist', target.coord, 1, mDur, healPow);
        const mz = this.groundZones[this.groundZones.length - 1];
        if (mz && mz.kind === 'mirage_mist') {
          mz.backlash = !!skill.mistBacklash;
          mz.backlashPower = actor.derived?.mag_atk || 100;
          mz.missStagger = !!skill.mistMissStagger;
        }
        this.addPopup(target, skill.mistBacklash ? '🌫️幻霧反噬!' : '🌫️鏡花水月!', '#87e8de');
        this.log(`🌫️ ${actor.name} 展開【鏡花水月】迷幻水霧（${mDur} 輪${skill.mistBacklash ? '，幻霧反噬模式' : `，友軍每輪依魅力回血 +${healPow} 與 15% 減傷`}）！`);
      } else if (skill.id === 'sk_414_4') {
        if (skill.timeStasis && target.faction === actor.faction) {
          target.timeStasisTurns = 1;
          target.timeStasisBy = actor.id;
          this.animQueue.push({ type: 'vfx', shape: 'shield_dome', fromCol: actor.col, fromRow: actor.row, toCol: target.col, toRow: target.row, color: '#a855f7', color2: '#fef08a', size: 1.35, duration: 22 });
          this.addPopup(target, '⏳ 時光凝滯!', '#d3adf7');
          this.log(`⏳ ${actor.name} 對 ${target.name} 施放【先知溯時・時光凝滯】！`);
        } else {
          actor.timeAnchor = { targetId: target.id, coord: { ...target.coord }, col: target.col, row: target.row, hp: target.hp, mp: target.curMp };
          this.addPopup(target, '⏳時間錨點!', '#d3adf7');
          this.log(`⏳ ${actor.name} 在 ${target.name} 身上打下【先知溯時】時間錨點（HP ${target.hp}）！`);
        }
      } else if (skill.id === 'sk_421_2') {
        const fwDur = 2 + (skill.zoneDurBonus || 0);
        this.placeGroundZone(actor, 'fire_warn', target.coord, 2, fwDur, actor.derived.phys_atk);
        const fwz = this.groundZones[this.groundZones.length - 1];
        if (fwz && fwz.kind === 'fire_warn') {
          fwz.mortarMode = !!skill.mortarZoneMode;
          fwz.highGroundBonus = skill.highGroundDmgBonus || 0;
        }
        this.addPopup(target, skill.mortarZoneMode ? '💣迫擊砲陣!' : '🎯火力警告區!', '#faad14');
        this.log(`🎯 ${actor.name} 標記【火力警告】半徑 2 環警戒區（${fwDur} 輪${skill.mortarZoneMode ? '，迫擊砲陣模式' : '，踏入即壓制射擊'}）！`);
      } else {
        this.log(`✨ ${actor.name} 對 ${target.name} 施展【${skill.name}】！`);
      }
      return;
    }

    const tTile = this.map.tiles.get(coordKey(target.coord));
    const aTile = this.map.tiles.get(coordKey(actor.coord));

    const bushBonus = tTile && tTile.terrain === 'bush' ? 10 : 0;
    const actorKs = this.getKeystoneEffects(actor);
    const targetKs = this.getKeystoneEffects(target);
    // 416【八卦陣】: Reflect first enemy ranged OR melee attack targeting an ally inside bagua zone (max 1 global reflection per track)
    if (!skill.isReflected && !isAoeSplash && !skill.isCounter && (skill.kind === 'attack_skill' || skill.kind === 'offensive_spell' || skill.id === 'basic_attack')) {
      const bagua = this.groundZones.find(z =>
        z.kind === 'bagua' && z.faction === target.faction &&
        (isRanged ? !z.rangedReflectUsed : !z.meleeReflectUsed) &&
        hexDistance(target.coord, z.centerCoord) <= z.radius
      );
      if (bagua) {
        if (isRanged) bagua.rangedReflectUsed = true;
        else bagua.meleeReflectUsed = true;
        this.addPopup(target, isRanged ? '☯️八卦反彈!' : '☯️八卦近反!', '#facc15');
        this.log(`☯️ ${actor.name} 的${isRanged ? '遠程' : '近戰'}【${skill.name}】被【八卦陣】原路反彈！`);
        this.executeAttack(target, actor, { ...skill, ap: 0, mp: 0, cd: 0, isReflected: true, isCounter: true }, true);
        return;
      }
    }

    let extraDodge = 0;
    for (const ef of targetKs) if (ef.dodgeBonus) extraDodge += ef.dodgeBonus;
    // 403【煙霧彈】: +25% dodge inside smoke zone
    if (this.groundZones.some(z => z.kind === 'smoke' && hexDistance(target.coord, z.centerCoord) <= z.radius)) {
      extraDodge += 25;
    }
    if (target.baguaQiShiMode && (target.qiShiStacks || 0) > 0) {
      extraDodge += target.qiShiStacks * 2;
    }
    if (target.baguaFleshReflectMode) {
      extraDodge = -999; // 416 肉身反震：閃避率強制歸 0
    }
    if ((actor.accuracyPenaltyTurns || 0) > 0) extraDodge += 25;
    if (this.hasPersonality(target, '謹慎游擊')) extraDodge += 5;
    if (this.hasPersonality(target, '莽撞')) extraDodge -= 6;
    if ((actor.derived?.accuracy_pct || 0) > 0) extraDodge -= actor.derived.accuracy_pct;
    // Affix【戰術預判】: First single-target attack each cycle grants +25% dodge & -100 CTB on dodge
    let foresightActive = false;
    if (this.hasAffix(target, 'aff_tactical_foresight') && target.foresightUsedCycle !== this.cycleNum) {
      target.foresightUsedCycle = this.cycleNum;
      extraDodge += 25;
      foresightActive = true;
    }
    if (target.frost > 0) extraDodge -= 6;
    if (target.freeze > 0) extraDodge -= 20;
    // 07.【獨行俠】(+5% dodge if no ally within 2 hexes) & 33.【臨危不亂】(+8% dodge if >=2 adj enemies)
    if (this.hasPersonality(target, '獨行俠') && !this.units.some(a => a.alive && a.faction === target.faction && a.id !== target.id && hexDistance(a.coord, target.coord) <= 2)) {
      extraDodge += 5;
    }
    const targetAdjEnemies = this.units.filter(f => f.alive && f.faction !== target.faction && hexDistance(f.coord, target.coord) <= 1).length;
    if (targetAdjEnemies >= 2 && this.hasPersonality(target, '臨危不亂')) extraDodge += 8;
    const isBasicAtk = skill.kind === 'basic_attack' && !skill.isCounter;
    const actorAccPenalty = this.hasPersonality(actor, '莽撞') ? 8 : 0;
    const actorAccBonus = (isBasicAtk && this.hasPersonality(actor, '大基本功')) ? 10 : 0;
    // Gold 30.【算無遺策】: 1/battle active skill whose est. dmg > 25% target MaxHP -> guaranteed hit (ignores dodge & block)
    let mastermindSureHit = false;
    if (!isBasicAtk && !skill.isCounter && !actor.mastermindUsed && this.hasPersonality(actor, '算無遺策')) {
      const estAtk = isSpell ? actor.derived.mag_atk : actor.derived.phys_atk;
      const estDef = isSpell ? target.derived.mag_def : target.derived.phys_def;
      const estDmg = estAtk * (skill.mult || 1.0) * (100 / (100 + Math.max(0, estDef)));
      if (estDmg > target.maxHp * 0.25) {
        actor.mastermindUsed = true;
        mastermindSureHit = true;
        this.addPopup(actor, '🎯算無遺策 必中!', '#ffd666');
      }
    }
    // 【心眼】連結必中且無視物理格擋；【弱點穿甲狙擊】與【懲戒射擊】無視閃避；最終閃避封頂 80%（保底 20% 命中）
    const mindEyeSureHit = !isSpell && actor.mindEyeTargetId === target.id && (actor.mindEyeTurns || 0) > 0;
    const sureHit = mastermindSureHit || mindEyeSureHit;
    const aceSureHit = !isSpell && skill.kind === 'attack_skill' && !!target.hunterSureHitCharge;
    if (aceSureHit) target.hunterSureHitCharge = false;
    const dodgeSureHit = sureHit || aceSureHit || skill.id === 'sk_404_5' || skill.id === 'sk_421_4' || (isSpell && actor.race_trait === '六眼術式感知');
    const rawDodge = this.getFatiguedStat(target, 'dodge_pct', 0.82) + bushBonus + extraDodge + (target.tempDodgeBonus || 0) - (actor.derived.accuracy_pct + actorAccBonus - actorAccPenalty) * 0.5;
    const effDodge = dodgeSureHit ? 0 : Math.min(80, Math.max(0, rawDodge));
    if (this.rollChance(effDodge, target, true)) {
      if (foresightActive) target.ctb = Math.max(0, target.ctb - 100);
      // 423【借力使力】: Dodge melee attack -> stagger attacker +100 & steal -100 CTB
      if (!isRanged && this.hasKeystone(target, 'ks_con_agi')) {
        actor.ctb += 100;
        if (target.absorbPullAccum < 400) {
          target.ctb = Math.max(0, target.ctb - 100);
          target.absorbPullAccum += 100;
        }
      }
      for (const ef of targetKs) {
        if (ef.dodgePull) target.ctb = Math.max(0, target.ctb - ef.dodgePull);
      }
      if (target.variant?.effect === 'dodge_pull_60') {
        target.ctb = Math.max(0, target.ctb - 60);
      }
      // Elite Signature【利剪修枝】(林間剪刀手): First dodge per cycle pulls -60 CTB
      if (target.race_trait === '利剪修枝' && target.scissorsPullCycle !== this.cycleNum) {
        target.scissorsPullCycle = this.cycleNum;
        target.ctb = Math.max(0, target.ctb - 60);
        this.addPopup(target, '利剪修枝 -60!', '#ffd666');
      }
      // 415【鏡花水月】強化【水鏡反照】: Enemies inside mirage_mist missing an attack suffer +100 CTB stagger
      const missMist = this.groundZones.find(z => z.kind === 'mirage_mist' && z.missStagger && z.faction !== actor.faction && hexDistance(actor.coord, z.centerCoord) <= z.radius);
      if (missMist) {
        this.addStagger(actor, 100);
        this.addPopup(actor, '水鏡反照 失衡!', '#87e8de');
        this.log(`🪞 ${actor.name} 在迷幻水霧中揮空，觸發【水鏡反照】承受【失衡 +100】！`);
      }
      this.addPopup(target, '閃避!', '#91d5ff');
      this.log(`💨 ${actor.name} 的【${skill.name}】被 ${target.name} 靈巧閃避！`);
      return;
    }

    // 【危急替身】純被動反應：即將承受敵方單次直接傷害前自動觸發（不含 DOT／營火／疲勞；硬控期間禁用）
    if (target.alive && target.faction !== actor.faction && this.isEmergencySubstituteReady(target)) {
      this.triggerEmergencySubstitute(target, actor);
      return;
    }

    // 421【戒備射擊】: Enemy overwatch preemptively interrupts (or 質變【搶先狙殺】1.4x guaranteed crit sniper)
    if (!isAoeSplash && !skill.isCounter && (skill.kind === 'attack_skill' || skill.kind === 'offensive_spell')) {
      const watcher = this.units.find(f =>
        f.alive && f.faction !== actor.faction && f.stance === 'overwatch' &&
        hexDistance(f.coord, actor.coord) <= 5
      );
      if (watcher) {
        watcher.overwatchCharges = (watcher.overwatchCharges ?? 1) - 1;
        if (watcher.overwatchCharges <= 0) watcher.stance = null;
        if (watcher.overwatchSnipeCrit) {
          watcher.guaranteedNextSkillCrit = true;
          this.addPopup(watcher, '🎯搶先狙殺!', '#f59e0b');
          this.log(`🎯 ${watcher.name} 觸發【搶先狙殺】對 ${actor.name} 射出 1.4× 必暴狙擊彈！`);
          this.executeAttack(watcher, actor, { id: 'overwatch_snipe', name: '搶先狙殺', kind: 'attack_skill', ap: 0, mp: 0, cd: 0, range: 6, mult: 1.40, isCounter: true }, true);
          if (!actor.alive) return;
        } else {
          const stg = watcher.overwatchStagger || 100;
          this.addPopup(watcher, '戒備斷招!', '#ffe58f');
          this.log(`🎯 ${watcher.name} 觸發【戒備射擊】搶先狙擊並打斷 ${actor.name}（失衡 +${stg}）！`);
          this.executeAttack(watcher, actor, { id: 'overwatch_shot', name: '戒備射擊', kind: 'basic_attack', ap: 0, mp: 0, cd: 0, range: 5, mult: 0.85, isCounter: true }, true);
          if (actor.alive) this.addStagger(actor, stg, watcher);
          return;
        }
      }
    }

    // 421【懲戒射擊】質變【即時懲戒】: 進入「懲戒態勢」（20% 減傷，敵方攻擊其他友軍時反射 1.15× 必中穿透彈＋失衡，上限 3 次）
    if (!isAoeSplash && skill.id === 'sk_421_4' && skill.instantPunishStance && actor.alive) {
      actor.stance = 'punish_stance';
      actor.punishCharges = 3;
      actor.punishShieldBreak = skill.shieldBreakMult || 1;
      this.addPopup(actor, '🎯懲戒態勢 (3發)!', '#dc2626');
      this.log(`🎯 ${actor.name} 進入【懲戒射擊・即時懲戒】態勢（20% 減傷，敵方動手打隊友立刻反射必中穿透彈）！`);
      return;
    }

    let mult = (skill.mult || 1.0) * this.getKeepAwayTier(actor).dmg;
    // 402【重踏】質變【聚敵重踏】: 自身半徑 2 環；第 2 環外圍目標僅受 1/4 (0.25x) 傷害並於命中後朝施法者拉拽 1 格
    const stompDist = hexDistance(actor.coord, target.coord);
    if (skill.pullRing2 && stompDist >= 2) {
      mult *= (skill.ring2DmgMult ?? 0.25);
    }
    // docs/400 BOSS Cycle 8+ Soft Enrage (+12% per cycle from Cycle 8 onward)
    if (actor.boss && this.cycleNum >= 8) {
      mult *= (1 + 0.12 * (this.cycleNum - 7));
    }
    // 403【追殺印記】二段增傷 (+20% 或【狙殺】3D 距離增傷) + 強化【側襲穿甲】
    let stalkFlankPenActive = 0;
    if (skill.kind === 'attack_skill' && actor.stalkBonusTargetId === target.id) {
      mult *= (1 + (actor.stalkSnipeBonus || 0.20));
      stalkFlankPenActive = actor.stalkFlankPen || 0;
      actor.stalkFlankPen = 0;
      actor.stalkBonusTargetId = null;
      actor.stalkSnipeBonus = 0;
      if (target.stalkMarkBy === actor.id && !target.stalkBountyBy) target.stalkMarkBy = null;
    }
    // 403【見血封喉】: 低血量斬殺增傷（每失 1% 血量 +0.8%，上限 +75%）+ 質變【耗點超線性增幅】
    if (skill._xSuperMultBonus > 0) {
      mult += skill._xSuperMultBonus;
    }
    if (skill.execute_low_hp || skill.id === 'sk_403_5') {
      const missingPct = Math.max(0, 1 - target.hp / Math.max(1, target.maxHp));
      mult *= (1 + Math.min(0.75, missingPct * 0.80));
    }
    // 401【躍擊】強化【破陣特化】: +20% damage vs enemies holding any active stance
    if (skill.vsStanceDmgBonus > 0 && target.stance) mult *= (1 + skill.vsStanceDmgBonus);
    // 407【重座砲台】質變【穩固重座】: +10% ranged dmg per maintained turn (up to +30%)
    if (actor.stance === 'turret' && isRanged && (actor.turretRampStacks || 0) > 0) {
      mult *= (1 + actor.turretRampStacks * 0.10);
    }
    // 407【滅龍弩】強化【巨人殺手】: +40% dmg vs MaxHP > actor.maxHp or BOSS
    const isGiantTarget = (target.maxHp > actor.maxHp) || !!target.boss;
    if (skill.giantSlayer && isGiantTarget) {
      mult *= 1.40;
    }
    // 404【瞄準】stance: stationary ranged attacks gain +25% damage (unless replaced by 雙重連發)
    if (isRanged && actor.stance === 'aim' && !actor.movedThisTurn && !actor.aimDoubleShotReady) {
      mult *= 1.25;
    }
    // 404【信號箭】質變【集火信標】: All allied ranged attacks deal +15% damage vs beaconed target
    if (isRanged && target.flareBeaconBy && this.getUnit(target.flareBeaconBy)?.faction === actor.faction) {
      mult *= 1.15;
    }
    // 417【十字連斬】: 站樁 +20%；基礎拆為兩段（第一斬雙倍破盾 2.0× ＋ 第二斬殘血處決）；質變【斷盾重劈】單段 1.8× 3.0× 破盾＋碎盾暈眩
    if (skill.id === 'sk_417_3') {
      if (!actor.movedThisTurn) mult *= 1.20;
      if (skill.shieldShatterCleave) {
        mult = 1.80 * (!actor.movedThisTurn ? 1.20 : 1.0);
      } else if (isAoeSplash) {
        mult *= 1 + Math.min(0.50, (1 - target.hp / Math.max(1, target.maxHp)) * 0.65);
      }
    }
    // 419【炎鎧魔劍】: melee attacks gain +20% fire dmg & apply burn
    if (!isRanged && actor.flameBladeTurns > 0) mult *= 1.20;
    // 420【斬將奪旗】: +35% if target already took ally damage this cycle
    if (skill.id === 'sk_420_2' && target.hitCycle === this.cycleNum) mult *= 1.35;
    // 413【寒冰稜鏡】折射觸發：當我方遠程攻擊／法術點射在己方寒冰稜鏡上時，直接引爆六芒折射或廣域冰爆！
    if (!isAoeSplash && isRanged && target.id === '__ground_anchor__' && skill.id !== 'sk_413_2') {
      const prism = (this.groundObjects || []).find(o => o.kind === 'ice_prism' && o.faction === actor.faction && coordKey(o.coord) === coordKey(target.coord));
      if (prism) {
        this.shatterIcePrism(prism, actor, Math.max(1.0, skill.mult || 1.15));
        return;
      }
    }
    // 420【身先士卒】: 統帥突進至敵旁斬擊並拉最近友軍跟進 1 格；質變【統帥援護】與友軍互換座標＋高額護盾＋落地《堅守》
    if (!isAoeSplash && skill.id === 'sk_420_3' && actor.alive) {
      if (skill.commanderSwapGuard && target.faction === actor.faction && target.id !== actor.id) {
        const ac = actor.coord, acol = actor.col, arow = actor.row;
        actor.coord = target.coord; actor.col = target.col; actor.row = target.row;
        target.coord = ac; target.col = acol; target.row = arow;
        this.animQueue.push({ type: 'move', unitId: actor.id, fromCol: acol, fromRow: arow, toCol: actor.col, toRow: actor.row });
        this.animQueue.push({ type: 'move', unitId: target.id, fromCol: actor.col, fromRow: actor.row, toCol: target.col, toRow: target.row });
        const conV = actor.effectiveStats?.CON || actor.baseStats?.CON || 50;
        const chaV = actor.effectiveStats?.CHA || actor.baseStats?.CHA || 50;
        const sh = Math.round((conV + chaV) * 3.2);
        target.shield = Math.max(target.shield, sh);
        actor.stance = 'guard';
        this.addPopup(target, `🛡️援護盾 +${sh}`, '#eab308');
        this.addPopup(actor, '🛡️統帥堅守!', '#eab308');
        this.log(`🚩 ${actor.name}【統帥援護】與 ${target.name} 互換位置，賦予 ${sh} 護盾並落地進入《堅守》！`);
        return;
      }
      if (target.id !== '__ground_anchor__' && target.faction !== actor.faction) {
        const startCol = actor.col, startRow = actor.row;
        const occ = this.getOccupiedKeys(actor.id);
        let landT = null;
        if (hexDistance(actor.coord, target.coord) > 1) {
          const appDir = hexDirectionIndex(target.coord, actor.coord);
          const dirs = [appDir, (appDir + 1) % 6, (appDir + 5) % 6, (appDir + 2) % 6, (appDir + 4) % 6, (appDir + 3) % 6];
          for (const di of dirs) {
            const d = HEX_DIRS[di];
            const c = { q: target.coord.q + d.q, r: target.coord.r + d.r, s: target.coord.s + d.s };
            const ct = this.map.tiles.get(coordKey(c));
            if (ct && ct.terrain !== 'wall' && !occ.has(coordKey(c))) { landT = ct; break; }
          }
        }
        if (landT) {
          actor.coord = { ...landT.coord }; actor.col = landT.col; actor.row = landT.row;
          this.animQueue.push({ type: 'move', unitId: actor.id, fromCol: startCol, fromRow: startRow, toCol: landT.col, toRow: landT.row });
        }
        this.executeAttack(actor, target, { ...skill, ap: 0, mp: 0, cd: 0 }, true);
        // Pull nearest ally 1 hex closer to follow the commander
        const nearAlly = this.units
          .filter(a => a.alive && a.faction === actor.faction && a.id !== actor.id && hexDistance(a.coord, actor.coord) >= 2 && hexDistance(a.coord, actor.coord) <= 5)
          .sort((a, b) => hexDistance(a.coord, actor.coord) - hexDistance(b.coord, actor.coord))[0];
        if (nearAlly) {
          const fDir = hexDirectionIndex(nearAlly.coord, actor.coord);
          const fd = HEX_DIRS[fDir];
          const nxt = { q: nearAlly.coord.q + fd.q, r: nearAlly.coord.r + fd.r, s: nearAlly.coord.s + fd.s };
          const nt = this.map.tiles.get(coordKey(nxt));
          if (nt && nt.terrain !== 'wall' && !this.getUnitAt(coordKey(nxt))) {
            const fc = nearAlly.col, fr = nearAlly.row;
            nearAlly.coord = nxt; nearAlly.col = nt.col; nearAlly.row = nt.row;
            this.animQueue.push({ type: 'move', unitId: nearAlly.id, fromCol: fc, fromRow: fr, toCol: nt.col, toRow: nt.row });
            this.addPopup(nearAlly, '🚩跟進!', '#eab308');
          }
        }
        this.log(`🚩 ${actor.name}【身先士卒】突進斬擊 ${target.name} 並率隊跟進！`);
        return;
      }
    }

    // 419【裂焰重斬】: 真直線炎刃劍氣貫穿路徑敵人＋終點 1 環烈焰爆裂與擊退（質變【焚陣炎斬】焚毀引爆敵方法陣）
    if (!isAoeSplash && skill.id === 'sk_419_1' && actor.alive) {
      const ray = this.getRayTiles(actor.coord, target.coord, { maxDist: skill.range || 3, halfWidth: 0.88, stopAtWall: false });
      ray.tileKeys.add(coordKey(target.coord));
      const endCoord = target.coord;
      const lineFoes = this.units.filter(u => u.alive && u.faction !== actor.faction && ray.tileKeys.has(coordKey(u.coord)));
      for (const lf of lineFoes) {
        this.executeAttack(actor, lf, { ...skill, ap: 0, mp: 0, cd: 0, aoe_radius: 0, knockback: 0 }, true);
      }
      // Endpoint 1-ring fire blast + knockback
      const kbDist = 1 + (skill.knockback || 0);
      const endFoes = this.units.filter(u => u.alive && u.faction !== actor.faction && hexDistance(endCoord, u.coord) <= 1);
      const blastDmg = Math.max(20, Math.round((actor.derived?.mag_atk || 100) * 0.65));
      for (const ef of endFoes) {
        this.applyRawDamage(ef, blastDmg, `🔥炎爆 -${blastDmg}`, '#ea580c', actor);
        if (ef.alive) {
          const pushDir = hexDistance(endCoord, ef.coord) >= 1 ? hexDirectionIndex(endCoord, ef.coord) : hexDirectionIndex(actor.coord, ef.coord);
          this.applyKnockback(ef, pushDir, kbDist, actor);
        }
      }
      if (skill.burnFormationDetonate) {
        const formKinds = new Set(['sanctuary', 'arcane_amp', 'arcane_reverse', 'mirage_mist', 'bagua', 'thunder_jail']);
        const toBurn = this.groundZones.filter(z =>
          z.faction !== actor.faction && formKinds.has(z.kind) &&
          (hexDistance(endCoord, z.centerCoord) <= z.radius + 1 || [...ray.tileKeys].some(k => {
            const tk = this.map.tiles.get(k);
            return tk && hexDistance(tk.coord, z.centerCoord) <= z.radius;
          }))
        );
        for (const bz of toBurn) {
          const idx = this.groundZones.indexOf(bz);
          if (idx >= 0) this.groundZones.splice(idx, 1);
          const fDmg = Math.max(30, Math.round((actor.derived?.mag_atk || 100) * 0.85));
          for (const zf of this.units.filter(u => u.alive && u.faction !== actor.faction && hexDistance(u.coord, bz.centerCoord) <= bz.radius)) {
            this.applyRawDamage(zf, fDmg, `🔥焚陣爆 -${fDmg}`, '#ef4444', actor);
          }
          this.log(`🔥 ${actor.name}【焚陣炎斬】焚毀並引爆敵方【${bz.kind}】法陣！`);
        }
      }
      this.log(`🔥 ${actor.name} 揮出【裂焰重斬】貫穿 ${lineFoes.length} 敵並於終點引爆烈焰！`);
      return;
    }

    // 419【紅蓮煉獄】: 半徑 2 環火海（質變【焚血紅蓮】【煉獄引爆】【浴火重生】；強化【連鎖爆燃】【異常延時】）
    if (!isAoeSplash && skill.id === 'sk_419_4' && actor.alive) {
      const rad = skill.aoe_radius || 2;
      let bonusMult = 1.0;
      if (skill.lostHpBonusScale) {
        const lostPct = Math.max(0, (actor.maxHp - actor.hp) / Math.max(1, actor.maxHp));
        bonusMult = 1 + Math.min(0.45, Math.floor(lostPct / 0.05) * 0.03);
      }
      const burnDur = 3 + (skill.debuffDurBonus || 0);
      const foesIn = this.units.filter(u => u.alive && u.faction !== actor.faction && hexDistance(target.coord, u.coord) <= rad);
      for (const f of foesIn) {
        const hadBurn = f.burn || 0;
        this.executeAttack(actor, f, { ...skill, ap: 0, mp: 0, cd: 0, aoe_radius: 0, mult: (skill.mult || 1.35) * bonusMult }, true);
        let detDmg = 0;
        if (hadBurn > 0 && skill.infernoDetonate && f.alive) {
          detDmg = Math.max(25, Math.round(hadBurn * (f.maxHp || 1000) * 0.05));
          f.burn = 0;
          this.applyRawDamage(f, detDmg, `🔥煉獄引爆 -${detDmg}`, '#dc2626', actor);
        } else if (f.alive && !skill.infernoDetonate) {
          f.burn = Math.max(f.burn || 0, burnDur);
        }
        if (hadBurn > 0 && skill.phoenixRebirth) {
          actor.phoenixStacks = Math.min(3, (actor.phoenixStacks || 0) + 1);
          actor.phoenixTurns = 2;
          this.addPopup(actor, `🔥浴火 ${actor.phoenixStacks}層`, '#fb923c');
        }
        if (hadBurn > 0 && skill.chainBurnSplash) {
          const spDmg = detDmg > 0 ? Math.max(15, Math.round(detDmg * 0.40)) : Math.max(20, Math.round((actor.derived?.mag_atk || 100) * 0.45));
          for (const sf of this.units.filter(u => u.alive && u.faction !== actor.faction && u.id !== f.id && hexDistance(f.coord, u.coord) <= 1)) {
            this.applyRawDamage(sf, spDmg, `🔥連鎖爆燃 -${spDmg}`, '#ef4444', actor);
          }
        }
      }
      this.log(`🔥 ${actor.name} 降下【紅蓮煉獄】吞沒半徑 2 環共 ${foesIn.length} 名敵軍！`);
      return;
    }

    // 418【鉤索鎖鏈】質變【物件鉤索・碎物衝擊】: 鉤索空地／障礙物飛過去，落地震碎周圍 1 環敵人並降命中 -25%
    if (!isAoeSplash && skill.id === 'sk_418_1' && skill.objectHookSmash && target.id === '__ground_anchor__' && actor.alive) {
      const startCol = actor.col, startRow = actor.row;
      const occ = this.getOccupiedKeys(actor.id);
      let landT = this.map.tiles.get(coordKey(target.coord));
      if (!landT || landT.terrain === 'wall' || occ.has(coordKey(landT.coord))) {
        landT = null;
        for (const d of HEX_DIRS) {
          const alt = { q: target.coord.q + d.q, r: target.coord.r + d.r, s: target.coord.s + d.s };
          const at = this.map.tiles.get(coordKey(alt));
          if (at && at.terrain !== 'wall' && !occ.has(coordKey(alt))) { landT = at; break; }
        }
      }
      if (landT) {
        actor.coord = { ...landT.coord };
        actor.col = landT.col;
        actor.row = landT.row;
        this.animQueue.push({ type: 'move', unitId: actor.id, fromCol: startCol, fromRow: startRow, toCol: landT.col, toRow: landT.row });
      }
      const nearFoes = this.units.filter(f => f.alive && f.faction !== actor.faction && hexDistance(actor.coord, f.coord) <= 1);
      for (const nf of nearFoes) {
        this.executeAttack(actor, nf, { ...skill, ap: 0, mp: 0, cd: 0, mult: 0.85, objectHookSmash: false }, true);
        if (nf.alive) {
          nf.accuracyPenaltyTurns = Math.max(nf.accuracyPenaltyTurns || 0, 1);
          this.addPopup(nf, '碎物降命中 -25%!', '#f97316');
        }
      }
      this.log(`⛓️ ${actor.name} 發動【物件鉤索・碎物衝擊】飛撲至 (${actor.col},${actor.row})，震傷 ${nearFoes.length} 名敵軍並降低其命中！`);
      return;
    }

    // 418【嗜血狂獵】: 高速突進連閃（最多 3 擊），命中【流血】目標額外引爆 1 次流血傷（保留層數）；質變【背擊踢殺】落背後＋擊退 2 格；強化【嗜血遞增】每層 +12%
    if (!isAoeSplash && skill.id === 'sk_418_4' && actor.alive && target.id !== '__ground_anchor__') {
      const struck = new Set();
      let curTarget = target;
      let rampStacks = 0;
      let totalHits = 0;
      for (let hit = 0; hit < 3 && curTarget && curTarget.alive && actor.alive; hit++) {
        struck.add(curTarget.id);
        const startCol = actor.col, startRow = actor.row;
        const occ = this.getOccupiedKeys(actor.id);
        let landTile = null;
        // Prefer directly behind target when backstabKickKb is active (or any open adjacent tile)
        const approachDir = hexDirectionIndex(actor.coord, curTarget.coord);
        const behindD = HEX_DIRS[approachDir];
        const bCoord = { q: curTarget.coord.q + behindD.q, r: curTarget.coord.r + behindD.r, s: curTarget.coord.s + behindD.s };
        const bt = this.map.tiles.get(coordKey(bCoord));
        if (skill.backstabKickKb > 0 && bt && bt.terrain !== 'wall' && !occ.has(coordKey(bCoord))) {
          landTile = bt;
        } else {
          for (const d of HEX_DIRS) {
            const c = { q: curTarget.coord.q + d.q, r: curTarget.coord.r + d.r, s: curTarget.coord.s + d.s };
            const ct = this.map.tiles.get(coordKey(c));
            if (ct && ct.terrain !== 'wall' && !occ.has(coordKey(c))) { landTile = ct; break; }
          }
        }
        if (landTile) {
          actor.coord = { ...landTile.coord };
          actor.col = landTile.col;
          actor.row = landTile.row;
          this.animQueue.push({ type: 'move', unitId: actor.id, fromCol: startCol, fromRow: startRow, toCol: landTile.col, toRow: landTile.row });
        }
        const hadBleed = curTarget.bleed > 0;
        const effMult = (skill.mult || 1.15) * (1 + Math.min(3, rampStacks) * (skill.frenzyRampPct || 0));
        this.executeAttack(actor, curTarget, { ...skill, ap: 0, mp: 0, cd: 0, mult: effMult }, true);
        totalHits++;
        if (curTarget.alive && hadBleed) {
          const bPop = Math.max(12, Math.round((curTarget.bleedPower || actor.derived?.phys_atk || 100) * 0.35));
          this.applyRawDamage(curTarget, bPop, `🩸嗜血爆血 -${bPop}`, '#dc2626', actor);
        }
        if (hadBleed || !curTarget.alive) rampStacks = Math.min(3, rampStacks + 1);
        if (curTarget.alive && skill.backstabKickKb > 0) {
          this.applyKnockback(curTarget, hexDirectionIndex(actor.coord, curTarget.coord), skill.backstabKickKb, actor);
        }
        // Strictly check pre-hit bleed or kill BEFORE chaining (never self-chain off newly applied bleed!)
        if (!hadBleed && curTarget.alive) break;
        // Pick next target within 3 hexes (prioritize bleeding enemies)
        const nextPool = this.units
          .filter(f => f.alive && f.faction !== actor.faction && !struck.has(f.id) && hexDistance(actor.coord, f.coord) <= 3)
          .sort((a, b) => (b.bleed > 0 ? 1 : 0) - (a.bleed > 0 ? 1 : 0) || hexDistance(actor.coord, a.coord) - hexDistance(actor.coord, b.coord));
        curTarget = nextPool[0] || null;
      }
      this.log(`🩸 ${actor.name} 施展【嗜血狂獵】高速連閃 ${totalHits} 擊${skill.backstabKickKb > 0 ? '（背擊踢殺擊退 2 格）' : ''}！`);
      return;
    }

    // 417【無畏突進】: 向前位移推擠撞擊＋擊退＋自動《堅守》（質變【碾壓開陣】3 格連撞開道＋側彈失衡；強化【反震】蓄存受擊傷害）
    if (!isAoeSplash && skill.id === 'sk_417_1' && actor.alive) {
      const startCol = actor.col, startRow = actor.row;
      const dirIdx = hexDirectionIndex(actor.coord, target.coord);
      const d = HEX_DIRS[dirIdx];
      const maxSteps = skill.crushBreakthrough ? 3 : 2;
      let cur = { ...actor.coord };
      let landedTile = this.map.tiles.get(coordKey(cur));
      const hitFoes = [];
      for (let s = 1; s <= maxSteps; s++) {
        const nxt = { q: cur.q + d.q, r: cur.r + d.r, s: cur.s + d.s };
        const nk = coordKey(nxt);
        const nt = this.map.tiles.get(nk);
        if (!nt || nt.terrain === 'wall') break;
        const blk = this.getUnitAt(nk);
        if (blk && blk.id !== actor.id) {
          if (blk.faction !== actor.faction) {
            hitFoes.push(blk);
            if (!skill.crushBreakthrough) break;
            const sideDir = (dirIdx + (s % 2 === 0 ? 1 : 5)) % 6;
            this.applyKnockback(blk, sideDir, 1, actor);
            this.addStagger(blk, 100, actor);
            if (!this.getUnitAt(nk)) { cur = nxt; landedTile = nt; }
          } else {
            break;
          }
        } else {
          cur = nxt;
          landedTile = nt;
        }
      }
      if (landedTile && (landedTile.col !== startCol || landedTile.row !== startRow)) {
        actor.coord = { ...landedTile.coord };
        actor.col = landedTile.col;
        actor.row = landedTile.row;
        this.animQueue.push({ type: 'move', unitId: actor.id, fromCol: startCol, fromRow: startRow, toCol: landedTile.col, toRow: landedTile.row });
      }
      if (hitFoes.length === 0 && target.id !== '__ground_anchor__' && target.alive && target.faction !== actor.faction && hexDistance(actor.coord, target.coord) <= 1) {
        hitFoes.push(target);
      }
      for (const hf of hitFoes) {
        this.executeAttack(actor, hf, { ...skill, ap: 0, mp: 0, cd: 0, knockback: 0 }, true);
        if (hf.alive && !skill.crushBreakthrough) {
          this.applyKnockback(hf, dirIdx, 1 + (skill.knockback || 0), actor);
        }
      }
      if (!skill.crushBreakthrough) {
        actor.stance = 'guard';
        actor.guardCounterStoreActive = !!skill.guardCounterStore;
        actor.guardCounterStored = 0;
        this.addPopup(actor, skill.guardCounterStore ? '🛡️反震堅守!' : '🛡️堅守!', '#f97316');
      }
      this.log(`⚔️ ${actor.name} 施展【無畏突進】${skill.crushBreakthrough ? '碾壓開陣' : '突進撞擊並進入《堅守》'}（命中 ${hitFoes.length} 名敵軍）！`);
      return;
    }

    // 417【審判衝鋒】: 衝鋒貼臉至目標旁＋重擊＋【暈眩】1 輪（質變【天罰降臨】1 環重甲衝擊波＋破甲失衡；強化【紮根蓄勁】【陷陣之志】）
    if (!isAoeSplash && skill.id === 'sk_417_4' && actor.alive && target.id !== '__ground_anchor__') {
      let stepDmgMult = 1.0;
      if (skill.rootStepsForShieldDmg) {
        const remSteps = Math.max(0, Math.min(6, (actor.derived?.move_points || 6) - (actor.stepsMovedThisTurn || 0)));
        if (remSteps > 0) {
          const conVal = actor.effectiveStats?.CON || actor.baseStats?.CON || 40;
          const sh = Math.round(remSteps * conVal * 1.1);
          actor.shield = Math.max(actor.shield, sh);
          stepDmgMult = 1 + remSteps * 0.05;
          this.addPopup(actor, `紮根 盾+${sh} +${remSteps * 5}%傷`, '#eab308');
        }
      }
      const startCol = actor.col, startRow = actor.row;
      const occ = this.getOccupiedKeys(actor.id);
      let chargeTile = null;
      if (hexDistance(actor.coord, target.coord) > 1) {
        const approachDir = hexDirectionIndex(target.coord, actor.coord);
        const dirsOrder = [approachDir, (approachDir + 1) % 6, (approachDir + 5) % 6, (approachDir + 2) % 6, (approachDir + 4) % 6, (approachDir + 3) % 6];
        for (const di of dirsOrder) {
          const d = HEX_DIRS[di];
          const c = { q: target.coord.q + d.q, r: target.coord.r + d.r, s: target.coord.s + d.s };
          const ct = this.map.tiles.get(coordKey(c));
          if (ct && ct.terrain !== 'wall' && !occ.has(coordKey(c))) { chargeTile = ct; break; }
        }
      }
      if (chargeTile) {
        actor.coord = { ...chargeTile.coord };
        actor.col = chargeTile.col;
        actor.row = chargeTile.row;
        this.animQueue.push({ type: 'move', unitId: actor.id, fromCol: startCol, fromRow: startRow, toCol: chargeTile.col, toRow: chargeTile.row });
      }
      const effMult = (skill.divineShockwave ? 1.70 : (skill.mult || 2.2)) * stepDmgMult;
      this.executeAttack(actor, target, { ...skill, ap: 0, mp: 0, cd: 0, mult: effMult, divineShockwave: false }, true);
      if (target.alive) {
        if (this.applyHardControl(actor, target, 'phys', 'stun', 1)) {
          this.addPopup(target, '⚖️審判暈眩 1輪!', '#eab308');
        }
      }
      if (skill.divineShockwave) {
        const waveDmg = Math.max(30, Math.round((actor.derived?.phys_def || 100) * 0.80));
        const ringFoes = this.units.filter(f => f.alive && f.faction !== actor.faction && hexDistance(target.coord, f.coord) <= 1);
        for (const rf of ringFoes) {
          this.applyRawDamage(rf, waveDmg, `⚖️天罰衝擊 -${waveDmg}`, '#facc15', actor);
          rf.armorBreak = Math.max(rf.armorBreak || 0, 2);
          this.addStagger(rf, 100, actor);
        }
        this.animQueue.push({ type: 'vfx', shape: 'shockwave', fromCol: target.col, fromRow: target.row, toCol: target.col, toRow: target.row, color: '#eab308', color2: '#ffffff', size: 1.55, duration: 22 });
      }
      if (skill.vanguardWillBuff) {
        const nearCnt = this.units.filter(f => f.alive && f.faction !== actor.faction && hexDistance(actor.coord, f.coord) <= 2).length;
        if (nearCnt >= 3) {
          actor.vanguardWillTurns = 2;
          this.addPopup(actor, '🛡️陷陣之志 2輪!', '#facc15');
        }
      }
      this.log(`⚖️ ${actor.name} 發動【審判衝鋒】長驅直入重擊 ${target.name}${skill.divineShockwave ? '並引爆天罰重甲衝擊波' : ''}！`);
      return;
    }

    // 416【雲手牽引】質變【雙人舞】: 對相鄰友軍施放時不換位，雙方同時進入《太極架式》
    if (!isAoeSplash && skill.id === 'sk_416_2' && skill.taijiPartnerDance && target.faction === actor.faction && target.id !== actor.id) {
      actor.stance = 'taiji';
      target.stance = 'taiji';
      this.addPopup(actor, '☯️太極架式!', '#94a3b8');
      this.addPopup(target, '☯️太極架式!', '#94a3b8');
      this.log(`☯️ ${actor.name} 與 ${target.name} 施展【雲手牽引・雙人舞】，雙方同時進入《太極架式》！`);
      return;
    }

    // 416【梯雲蹤】: 高空輕功躍起落於空地或敵人身旁（質變【連環踏空】自動免費連踩最多 3 敵；強化【落地化勁】進太極架式；【側襲穿甲】下招無視 20% 物防）
    if (!isAoeSplash && skill.id === 'sk_416_3' && actor.alive) {
      const startCol = actor.col, startRow = actor.row;
      const isEmptyClick = target.id === '__ground_anchor__';
      const occ = this.getOccupiedKeys(actor.id);
      let landTile = null;
      if (isEmptyClick) {
        const dt = this.map.tiles.get(coordKey(target.coord));
        if (dt && dt.terrain !== 'wall' && !occ.has(coordKey(dt.coord))) landTile = dt;
      } else {
        const behindDir = hexDirectionIndex(actor.coord, target.coord);
        const bd = HEX_DIRS[behindDir];
        const bCoord = { q: target.coord.q + bd.q, r: target.coord.r + bd.r, s: target.coord.s + bd.s };
        const bt = this.map.tiles.get(coordKey(bCoord));
        if (bt && bt.terrain !== 'wall' && !occ.has(coordKey(bt.coord))) {
          landTile = bt;
        } else {
          for (const d of HEX_DIRS) {
            const alt = { q: target.coord.q + d.q, r: target.coord.r + d.r, s: target.coord.s + d.s };
            const at = this.map.tiles.get(coordKey(alt));
            if (at && at.terrain !== 'wall' && !occ.has(coordKey(at.coord))) { landTile = at; break; }
          }
        }
      }
      if (landTile) {
        actor.coord = { ...landTile.coord };
        actor.col = landTile.col;
        actor.row = landTile.row;
        this.animQueue.push({
          type: 'aerial_jump',
          unitId: actor.id,
          fromCol: startCol, fromRow: startRow,
          toCol: landTile.col, toRow: landTile.row,
          duration: 28,
        });
        this.animQueue.push({
          type: 'vfx',
          shape: 'sky_vault',
          fromCol: startCol, fromRow: startRow,
          toCol: landTile.col, toRow: landTile.row,
          color: '#e2e8f0', color2: '#38bdf8', size: 1.05, duration: 28,
          subShape: 'dust_puff', subSize: 0.9,
        });
      }
      if (!isEmptyClick && target.alive) {
        this.executeAttack(actor, target, { ...skill, ap: 0, mp: 0, cd: 0 }, true);
        if (target.alive) this.addStagger(target, 80, actor);
        if (skill.chainCloudStep) {
          const hopped = new Set([target.id]);
          let hops = 1;
          let anchorCoord = target.coord;
          while (hops < 3) {
            const nextFoe = this.units
              .filter(f => f.alive && f.faction !== actor.faction && !hopped.has(f.id) && hexDistance(anchorCoord, f.coord) <= 2)
              .sort((a, b) => hexDistance(anchorCoord, a.coord) - hexDistance(anchorCoord, b.coord))[0];
            if (!nextFoe) break;
            hopped.add(nextFoe.id);
            hops++;
            anchorCoord = nextFoe.coord;
            this.executeAttack(actor, nextFoe, { ...skill, ap: 0, mp: 0, cd: 0, mult: 0.75 }, true);
            if (nextFoe.alive) this.addStagger(nextFoe, 80, actor);
          }
          actor.cloudStepBackstabBonus = Math.min(0.45, hops * 0.15);
          this.addPopup(actor, `連環踏空 +${Math.round(actor.cloudStepBackstabBonus * 100)}%背擊!`, '#38bdf8');
        }
        if (skill.rearLandArmorPen > 0) {
          actor.nextAttackArmorPen = Math.max(actor.nextAttackArmorPen || 0, skill.rearLandArmorPen);
          this.addPopup(actor, `側襲穿甲 -${Math.round(skill.rearLandArmorPen * 100)}%防`, '#e2e8f0');
        }
      }
      if (skill.landTaijiStance) {
        actor.stance = 'taiji';
        this.addPopup(actor, '☯️落地化勁!', '#94a3b8');
      }
      this.log(`☁️ ${actor.name} 施展【梯雲蹤】高空躍落至 (${actor.col},${actor.row})${!isEmptyClick ? ` 並踏擊 ${target.name}` : ''}！`);
      return;
    }

    // 415【鏡花水月】質變【幻霧反噬】: Enemy attacking/casting inside backlash mirage_mist takes mind magic backlash + 1-turn Vulnerable
    if (!isAoeSplash && !skill.isCounter && (skill.kind === 'attack_skill' || skill.kind === 'offensive_spell')) {
      const blMist = this.groundZones.find(z => z.kind === 'mirage_mist' && z.backlash && z.faction !== actor.faction && hexDistance(actor.coord, z.centerCoord) <= z.radius);
      if (blMist && actor.alive) {
        const blDmg = Math.max(20, Math.round((blMist.backlashPower || 100) * 0.50 * (100 / (100 + (actor.derived?.mag_def || 50)))));
        const owner = this.getUnit(blMist.ownerId);
        this.applyRawDamage(actor, blDmg, `幻霧反噬 -${blDmg}`, '#c084fc', owner);
        actor.vulnerable = Math.max(actor.vulnerable || 0, 1);
        actor.vulnPct = Math.max(actor.vulnPct || 0, 20);
        this.log(`🌫️ ${actor.name} 在【幻霧反噬】內出手，承受 ${blDmg} 心靈反噬魔傷並附加【易傷】1 輪！`);
        if (!actor.alive) return;
      }
    }

    // 415【淨水潮汐】: 1 環內敵人水系魔傷＋驅散 1-2 增益；友軍淨化 1 異常＋CHA 治療（質變【因果反噬】追加魔傷失衡／護盾拉條）
    if (!isAoeSplash && skill.id === 'sk_415_2' && actor.alive) {
      const rad = skill.aoe_radius || 1;
      const chaVal = actor.effectiveStats?.CHA || actor.baseStats?.CHA || 30;
      const healBase = Math.round((45 + chaVal * 1.25) * ((actor.derived?.heal_shield_pct || 100) / 100));
      const foesIn = this.units.filter(u => u.alive && u.faction !== actor.faction && hexDistance(target.coord, u.coord) <= rad);
      for (const f of foesIn) {
        this.executeAttack(actor, f, { ...skill, ap: 0, mp: 0, cd: 0, aoe_radius: 0 }, true);
        if (f.alive) {
          const cnt = this.dispelEnemyBuffs(actor, f, 2);
          if (cnt > 0 && skill.karmaBacklash) {
            const kDmg = Math.max(20, Math.round((actor.derived?.mag_atk || 100) * 0.55 * (100 / (100 + (f.derived?.mag_def || 50)))));
            this.applyRawDamage(f, kDmg, `因果反噬 -${kDmg}`, '#38bdf8', actor);
            this.addStagger(f, 100);
          }
        }
      }
      const alliesIn = this.units.filter(u => u.alive && u.faction === actor.faction && hexDistance(target.coord, u.coord) <= rad);
      for (const al of alliesIn) {
        const cleaned = this.executePurify(actor, al);
        const lowMult = (skill.lowHpHealBonus > 0 && al.hp / Math.max(1, al.maxHp) <= 0.40) ? (1 + skill.lowHpHealBonus) : 1.0;
        const hAmt = Math.min(al.maxHp - al.hp, Math.round(healBase * lowMult));
        if (hAmt > 0) {
          al.hp += hAmt;
          actor.stats.healDone += hAmt;
          this.addPopup(al, `💧潮汐 +${hAmt}`, '#4ade80');
        }
        if (cleaned > 0 && skill.karmaBacklash) {
          const sh = Math.round(healBase * 0.9);
          al.shield = Math.max(al.shield, sh);
          al.ctb = Math.max(0, al.ctb - 80);
          actor.stats.shieldDone += sh;
          this.addPopup(al, `因果盾+${sh} -80條`, '#91d5ff');
        }
      }
      this.log(`💧 ${actor.name} 降下【淨水潮汐】，沖刷 ${foesIn.length} 名敵軍並淨化治療 ${alliesIn.length} 名友軍！`);
      return;
    }

    // 415【厄語蝕心】: 空地施放直接命中 1 環全部敵人
    if (!isAoeSplash && skill.id === 'sk_415_3' && target.id === '__ground_anchor__' && actor.alive) {
      const foesIn = this.units.filter(u => u.alive && u.faction !== actor.faction && hexDistance(target.coord, u.coord) <= (skill.aoe_radius || 1));
      for (const f of foesIn) {
        this.executeAttack(actor, f, { ...skill, ap: 0, mp: 0, cd: 0, aoe_radius: 0 }, true);
      }
      this.log(`🔮 ${actor.name} 施展【厄語蝕心】，心靈詛咒覆蓋 ${foesIn.length} 名敵軍！`);
      return;
    }

    // 415【深海歸墟】: 半徑 2 環敵人高額魔傷＋朝中心拉拽 1 格＋驅散 1 增益；友軍治療 OR 質變【深淵漩渦】留下 2 輪漩渦地面
    if (!isAoeSplash && skill.id === 'sk_415_4' && actor.alive) {
      const rad = skill.aoe_radius || 2;
      const foesIn = this.units.filter(u => u.alive && u.faction !== actor.faction && hexDistance(target.coord, u.coord) <= rad);
      for (const f of foesIn) {
        this.executeAttack(actor, f, { ...skill, ap: 0, mp: 0, cd: 0, aoe_radius: 0 }, true);
        if (f.alive) {
          if (hexDistance(f.coord, target.coord) >= 1) {
            this.applyKnockback(f, hexDirectionIndex(f.coord, target.coord), 1, actor, true);
          }
          this.dispelEnemyBuffs(actor, f, 1);
        }
      }
      if (skill.abyssVortex) {
        this.placeGroundZone(actor, 'abyss_vortex', target.coord, rad, 2, 1);
        this.addPopup(target, '🌊深淵漩渦 2輪!', '#1d4ed8');
        this.log(`🌊 ${actor.name} 發動【深海歸墟・深淵漩渦】捲起 2 環漩渦（命中 ${foesIn.length} 敵，每輪再拉拽＋每步多耗 2 步數）！`);
      } else {
        const chaVal = actor.effectiveStats?.CHA || actor.baseStats?.CHA || 30;
        const healAmt = Math.round((75 + chaVal * 1.8) * ((actor.derived?.heal_shield_pct || 100) / 100));
        const alliesIn = this.units.filter(u => u.alive && u.faction === actor.faction && hexDistance(target.coord, u.coord) <= rad);
        for (const al of alliesIn) {
          const h = Math.min(al.maxHp - al.hp, healAmt);
          if (h > 0) {
            al.hp += h;
            actor.stats.healDone += h;
            this.addPopup(al, `🌊歸墟 +${h}`, '#4ade80');
          }
        }
        this.log(`🌊 ${actor.name} 降下【深海歸墟】重創並拉拽 ${foesIn.length} 名敵軍，同時治療 ${alliesIn.length} 名友軍！`);
      }
      return;
    }

    // 414【束縛箭】質變【擴散繩網】: 在指定格佈置 1 環 7 格感應之【束縛陷阱】（限移動／位移／擊退觸發，傳送不觸發）
    if (!isAoeSplash && skill.id === 'sk_414_1' && skill.snareTrapZone && actor.alive) {
      const tile = this.map.tiles.get(coordKey(target.coord));
      if (tile && tile.terrain !== 'wall') {
        this.groundObjects.push({
          kind: 'trap',
          ownerId: actor.id,
          faction: actor.faction,
          coord: { ...tile.coord },
          col: tile.col,
          row: tile.row,
          radius: 1,
          power: actor.derived.phys_atk,
          rootCritVuln: skill.rootCritVuln || 0,
        });
        this.addPopup(target, '🪤束縛繩網!', '#f59e0b');
        this.log(`🪤 ${actor.name} 於 (${tile.col},${tile.row}) 佈置【擴散繩網】束縛陷阱（1 環 7 格感應，敵人位移進入即引爆）！`);
      }
      return;
    }

    // 413【暴風雪】: 空地施放直接覆蓋半徑 1 環敵人並可留下冰霜地面
    if (!isAoeSplash && skill.id === 'sk_413_3' && actor.alive) {
      if (skill.leaveFrostGround > 0) {
        this.placeGroundZone(actor, 'frost_ground', target.coord, Math.max(1, skill.aoe_radius || 1), skill.leaveFrostGround, 1);
        this.log(`❄️ ${actor.name}【暴風雪・冰霜地面】凍結落點周圍 1 環（持續 ${skill.leaveFrostGround} 輪）！`);
      }
      if (target.id === '__ground_anchor__') {
        const bFoes = this.units.filter(u => u.alive && u.faction !== actor.faction && hexDistance(target.coord, u.coord) <= (skill.aoe_radius || 0));
        for (const bf of bFoes) {
          this.executeAttack(actor, bf, { ...skill, ap: 0, mp: 0, cd: 0, aoe_radius: 0, leaveFrostGround: 0 }, true);
        }
        return;
      }
    }
    // 413【滅殺炮】: 全圖無限直線貫穿（無視障礙與潛行，引爆己方法陣 +25%）OR 質變【軌道轟炸】（全圖指定格 1 環天基光柱＋高度 -1）
    if (!isAoeSplash && skill.id === 'sk_413_4' && actor.alive) {
      const extraAp = Math.max(0, actor.ap);
      actor.ap = 0;
      const apMult = 1 + extraAp * 0.35;
      const hasZone = this.groundZones.some(z => z.faction === actor.faction);
      const zoneMult = hasZone ? 1.25 : 1.0;
      const effMult = (skill.mult || 1.61) * apMult * zoneMult;
      this.addPopup(actor, skill.orbitalStrike ? `🛰️軌道轟炸 (${extraAp + (skill.ap || 2)} AP)!` : `💥滅殺炮 (${extraAp + (skill.ap || 2)} AP)!`, '#06b6d4');
      if (skill.orbitalStrike) {
        this.animQueue.push({ type: 'vfx', shape: 'orbital_cannon', fromCol: target.col, fromRow: target.row, toCol: target.col, toRow: target.row, color: '#06b6d4', color2: '#ffffff', size: 1.45, duration: 38, subShape: 'shockwave', subSize: 1.55 });
        for (const tile of this.map.tiles.values()) {
          if (tile.terrain === 'wall') continue;
          if (hexDistance(target.coord, tile.coord) <= 1 && (tile.height || 0) > -3) {
            tile.height = Math.max(-3, (tile.height || 0) - 1);
            const v = this.getUnitAt(coordKey(tile.coord));
            if (v && v.alive && v.faction !== actor.faction) this.applyGroundCollapseFall(v, 1, actor);
          }
        }
        const oFoes = this.units.filter(u => u.alive && u.faction !== actor.faction && hexDistance(target.coord, u.coord) <= 1);
        for (const ofoe of oFoes) {
          this.executeAttack(actor, ofoe, { ...skill, ap: 0, mp: 0, cd: 0, aoe_radius: 0, mult: effMult, orbitalStrike: false }, true);
        }
        this.log(`🛰️ ${actor.name} 發動【滅殺炮・軌道轟炸】轟擊 (${target.col},${target.row}) 7 格並壓陷高度 -1（命中 ${oFoes.length} 名敵人）！`);
        return;
      }
      // Full-map continuous true-ray piercing beam locked through target to map edge (ignores walls & stealth)
      const ray = this.getRayTiles(actor.coord, target.coord, { maxDist: 99, halfWidth: 0.88, stopAtWall: false });
      ray.tileKeys.add(coordKey(target.coord));
      if (ray.farTile) {
        this.animQueue.push({ type: 'vfx', shape: 'beam_laser', fromCol: actor.col, fromRow: actor.row, toCol: ray.farTile.col, toRow: ray.farTile.row, color: '#06b6d4', color2: '#ffffff', size: 1.75, duration: 28, subShape: 'shockwave', subSize: 1.35 });
      }
      const lineFoes = this.units.filter(u => u.alive && u.faction !== actor.faction && ray.tileKeys.has(coordKey(u.coord)));
      for (const lf of lineFoes) {
        this.executeAttack(actor, lf, { ...skill, ap: 0, mp: 0, cd: 0, aoe_radius: 0, mult: effMult }, true);
      }
      this.log(`💥 ${actor.name} 鎖定 ${target.name} 發射全圖貫穿【滅殺炮】${hasZone ? '（引爆法陣 +25%）' : ''}，光束貫穿命中 ${lineFoes.length} 名敵軍！`);
      return;
    }
    // 412【狂風大作】: Handles BOTH empty-tile & enemy aim cleanly (never fizzles on __ground_anchor__!)
    if (!isAoeSplash && skill.id === 'sk_412_1' && actor.alive) {
      const isTornado = Array.isArray(actor.skillBranches?.sk_412_1) && actor.skillBranches.sk_412_1.includes('sk_412_1_b1');
      const windDir = hexDirectionIndex(actor.coord, target.coord);
      const wDur = 2 + (skill.zoneDurBonus || 0);
      if (isTornado) {
        const ring2Foes = this.units.filter(f => f.alive && f.faction !== actor.faction && hexDistance(target.coord, f.coord) === 2);
        for (const rf of ring2Foes) {
          this.applyKnockback(rf, hexDirectionIndex(rf.coord, target.coord), 1, actor);
        }
        const ring1Foes = this.units.filter(f => f.alive && f.faction !== actor.faction && hexDistance(target.coord, f.coord) <= 1);
        for (const f1 of ring1Foes) {
          this.executeAttack(actor, f1, { ...skill, ap: 0, mp: 0, cd: 0, aoe_radius: 0, knockback: 0 }, true);
          if (f1.alive) this.addStagger(f1, 60);
        }
        this.placeGroundZone(actor, 'tornado', target.coord, 1, wDur, actor.derived.mag_atk);
        this.addPopup(target, '🌪️龍捲聚風!', '#87e8de');
        this.log(`🌪️ ${actor.name} 施展【狂風大作・龍捲聚風】，於指定位置捲起龍捲風（${wDur} 輪）拉拽 2 環敵人並附加失衡！`);
      } else {
        const kbDist = skill.knockback || 1;
        const windFoes = this.units.filter(f => f.alive && f.faction !== actor.faction && hexDistance(target.coord, f.coord) <= 1);
        for (const wf of windFoes) {
          this.executeAttack(actor, wf, { ...skill, ap: 0, mp: 0, cd: 0, aoe_radius: 0, knockback: 0 }, true);
          if (wf.alive) this.applyKnockback(wf, windDir, kbDist, actor);
        }
        this.placeGroundZone(actor, 'wind_field', target.coord, 1, wDur, actor.derived.mag_atk);
        const wz = this.groundZones[this.groundZones.length - 1];
        if (wz && wz.kind === 'wind_field') wz.dirIdx = windDir;
        this.addPopup(target, `💨狂風場 ${wDur}輪!`, '#b5f5ec');
        this.log(`💨 ${actor.name} 施展【狂風大作】，展開 ${wDur} 輪定向狂風場並擊退敵人 ${kbDist} 格！`);
      }
      return;
    }
    // 412【疾風踏歌】: High-speed active dash to empty tile -> radius-1 wind dmg + 2-turn Weaken (or 質變【風影換位】swap back!)
    if (!isAoeSplash && skill.id === 'sk_412_2' && actor.alive) {
      if (skill.lightRecovery) actor.lightRecoveryThisTurn = true;
      if (skill.windShadowSwap && actor.windShadowCoord && this.cycleNum <= (actor.windShadowExpires || 0)) {
        const sc = actor.windShadowCoord;
        const st = this.map.tiles.get(coordKey(sc));
        actor.windShadowCoord = null;
        if (st && st.terrain !== 'wall' && !this.getUnitAt(coordKey(sc))) {
          const fc = actor.col, fr = actor.row;
          actor.coord = { ...sc }; actor.col = st.col; actor.row = st.row;
          this.animQueue.push({ type: 'vfx', shape: 'shadow_dash', fromCol: fc, fromRow: fr, toCol: st.col, toRow: st.row, color: '#5eead4', color2: '#fef08a', size: 1.2, duration: 15 });
          this.addPopup(actor, '💨風影換位!', '#5eead4');
          this.log(`💨 ${actor.name} 觸發【風影換位】瞬回原起點 (${st.col},${st.row})！`);
          return;
        }
      }
      const startCoord = { ...actor.coord };
      const occ = this.getOccupiedKeys(actor.id);
      let destTile = this.map.tiles.get(coordKey(target.coord));
      if (!destTile || destTile.terrain === 'wall' || occ.has(coordKey(target.coord))) {
        let bestD = Infinity;
        destTile = null;
        for (const d of HEX_DIRS) {
          const nc = { q: target.coord.q + d.q, r: target.coord.r + d.r, s: target.coord.s + d.s };
          const nk = coordKey(nc);
          const nt = this.map.tiles.get(nk);
          if (nt && nt.terrain !== 'wall' && !occ.has(nk) && hexDistance(actor.coord, nc) < bestD) {
            bestD = hexDistance(actor.coord, nc);
            destTile = nt;
          }
        }
      }
      if (destTile && coordKey(destTile.coord) !== coordKey(actor.coord)) {
        if (skill.windShadowSwap) {
          actor.windShadowCoord = startCoord;
          actor.windShadowExpires = this.cycleNum + 2;
        }
        this.moveUnit(actor, destTile.coord, occ, false);
      }
      const wTurns = 2 + (skill.weakenExtraTurns || 0);
      const nearFoes = this.units.filter(f => f.alive && f.faction !== actor.faction && hexDistance(actor.coord, f.coord) <= 1);
      for (const nf of nearFoes) {
        this.executeAttack(actor, nf, { ...skill, ap: 0, mp: 0, cd: 0, aoe_radius: 0, windShadowSwap: false }, true);
        if (nf.alive) {
          nf.weaken = Math.max(nf.weaken || 0, wTurns);
          this.addPopup(nf, `虛弱 ${wTurns}輪!`, '#5eead4');
        }
      }
      this.log(`🍃 ${actor.name} 施展【疾風踏歌】切入 (${actor.col},${actor.row})，魅惑周圍 ${nearFoes.length} 名敵軍陷入 ${wTurns} 輪【虛弱】！`);
      return;
    }
    // 410【凌空射擊】: 3-step Aerial Vault (① Start->Midpoint P at H_P+2 -> ② Volley up to 3 foes in radius 2 around P -> ③ Glide to symmetric End = 2P - Start)
    if (!isAoeSplash && skill.id === 'sk_410_4' && actor.alive) {
      const startCoord = { ...actor.coord };
      const startCol = actor.col, startRow = actor.row;
      const pCoord = { ...target.coord };
      const pTile = this.map.tiles.get(coordKey(pCoord)) || this.map.tiles.get(coordKey(startCoord));
      const symEnd = {
        q: 2 * pCoord.q - startCoord.q,
        r: 2 * pCoord.r - startCoord.r,
        s: 2 * pCoord.s - startCoord.s,
      };
      const occ = this.getOccupiedKeys(actor.id);
      let endTile = this.map.tiles.get(coordKey(symEnd));
      if (!endTile || endTile.terrain === 'wall' || occ.has(coordKey(symEnd))) {
        // Fallback to closest valid open tile near symmetric End
        let bestD = Infinity;
        endTile = null;
        for (const t of this.map.tiles.values()) {
          const tk = coordKey(t.coord);
          if (t.terrain === 'wall' || occ.has(tk)) continue;
          const d = hexDistance(symEnd, t.coord);
          if (d < bestD && hexDistance(pCoord, t.coord) <= 3) {
            bestD = d;
            endTile = t;
          }
        }
      }
      const landCol = endTile ? endTile.col : startCol;
      const landRow = endTile ? endTile.row : startRow;

      // Beat 1: Actual unit sprite vaults high into the air + clean sky_vault wind ribbon (54 frames)
      this.animQueue.push({
        type: 'aerial_jump',
        unitId: actor.id,
        fromCol: startCol, fromRow: startRow,
        toCol: landCol, toRow: landRow,
        duration: 54,
      });
      this.animQueue.push({
        type: 'vfx',
        shape: 'sky_vault',
        fromCol: startCol, fromRow: startRow,
        toCol: landCol, toRow: landRow,
        color: '#0ea5e9', color2: '#fef08a', size: 1.25, duration: 54,
      });

      // Beat 2: High-altitude volley from P (H_凌空 = H_P + 2) onto up to 3 foes within radius 2 of P
      const aerialH = (pTile?.height || 0) + 2;
      const candFoes = this.units
        .filter(u => u.alive && u.faction !== actor.faction && hexDistance(pCoord, u.coord) <= 2)
        .sort((a, b) => (a.hp / Math.max(1, a.maxHp)) - (b.hp / Math.max(1, b.maxHp)));
      const shotTargets = [];
      if (skill.hawkTripleBarrage) {
        const focus = (target.id !== '__ground_anchor__' && target.alive) ? target : candFoes[0];
        if (focus) shotTargets.push(focus, focus, focus);
      } else {
        if (target.id !== '__ground_anchor__' && target.alive && !candFoes.includes(target)) candFoes.unshift(target);
        shotTargets.push(...candFoes.slice(0, 3));
      }
      for (let idx = 0; idx < shotTargets.length; idx++) {
        const foe = shotTargets[idx];
        if (!foe || !foe.alive) continue;
        this.animQueue.push({
          type: 'vfx',
          shape: 'sky_arrow',
          fromCol: pTile.col, fromRow: pTile.row, fromYOffset: -80,
          toCol: foe.col, toRow: foe.row,
          color: '#0ea5e9', color2: '#fef08a', size: 1.35, duration: 22,
          delay: 16 + idx * 7,
          subShape: 'target_reticle', subSize: 1.0,
        });
        this.executeAttack(actor, foe, { ...skill, ap: 0, mp: 0, cd: 0, _aerialHeight: aerialH, hawkTripleBarrage: false, vanishOnLand: false }, true);
      }

      // Beat 3: Symmetric glide landing at End (ignores mid-air traps & Guard; only triggers End tile effects)
      if (endTile) {
        actor.coord = { ...endTile.coord };
        actor.col = endTile.col;
        actor.row = endTile.row;
        this.animQueue.push({
          type: 'vfx',
          shape: 'dust_puff',
          fromCol: endTile.col, fromRow: endTile.row,
          toCol: endTile.col, toRow: endTile.row,
          color: skill.vanishOnLand ? '#cbd5e1' : '#38bdf8',
          color2: '#ffffff', size: 1.3, duration: 20, delay: 44,
        });
      }
      if (skill.vanishOnLand) {
        actor.stealth = Math.max(actor.stealth || 0, 1);
        if ((pTile?.height || 0) >= 1) {
          actor.movePoints = (actor.movePoints || 0) + 2;
          this.addPopup(actor, '銷聲匿跡 潛行+2步!', '#0ea5e9');
        } else {
          this.addPopup(actor, '銷聲匿跡 潛行!', '#0ea5e9');
        }
      }
      this.log(`🦅 ${actor.name} 施展【凌空射擊】借力 (${pTile.col},${pTile.row}) 騰空至 H+${aerialH}，俯射 ${shotTargets.length} 箭並滑翔落於 (${landCol},${landRow})！`);
      return;
    }
    // 410【疾風後跳射】點選空地時：往指定地板射箭並直接後跳 2 格（不對假錨點扣血）
    if (!isAoeSplash && skill.id === 'sk_410_3' && target.id === '__ground_anchor__' && actor.alive) {
      if (skill.lightRecovery) actor.lightRecoveryThisTurn = true;
      if (skill.dodgeBuffPct > 0) {
        actor.tempDodgeBonus = Math.max(actor.tempDodgeBonus || 0, skill.dodgeBuffPct);
        this.addPopup(actor, `疾風閃身 +${skill.dodgeBuffPct}%閃避`, '#2dd4bf');
      }
      const backDir = (hexDirectionIndex(actor.coord, target.coord) + 3) % 6;
      this.applyKnockback(actor, backDir, 2, actor, true);
      this.log(`🏹 ${actor.name} 朝 (${target.col},${target.row}) 射出【疾風後跳射】並向後撤退 2 格！`);
      return;
    }
    // 408【一方通行】: 3-lane 6-hex straight earth-pulse (handles both empty-tile aim & enemy aim cleanly!)
    if (!isAoeSplash && skill.id === 'sk_408_4' && actor.alive) {
      const dirIdx = hexDirectionIndex(actor.coord, target.coord);
      const dir = HEX_DIRS[dirIdx];
      const flankL = HEX_DIRS[(dirIdx + 5) % 6];
      const flankR = HEX_DIRS[(dirIdx + 1) % 6];
      const isCanyon = Array.isArray(actor.skillBranches?.sk_408_4) && actor.skillBranches.sk_408_4.includes('sk_408_4_b1');
      const centerKeys = new Set();
      const centerCoords = [];
      let cur = { ...actor.coord };
      let lastTile = null;
      for (let step = 1; step <= 6; step++) {
        cur = { q: cur.q + dir.q, r: cur.r + dir.r, s: cur.s + dir.s };
        const tile = this.map.tiles.get(coordKey(cur));
        if (!tile || tile.terrain === 'wall') break;
        centerKeys.add(coordKey(cur));
        centerCoords.push({ ...cur });
        lastTile = tile;
      }
      let alteredTiles = 0;
      for (let idx = 0; idx < centerCoords.length; idx++) {
        const c = centerCoords[idx];
        const k = coordKey(c);
        const tile = this.map.tiles.get(k);
        const prevH = tile.height || 0;
        const nextH = isCanyon ? -2 : 1;
        this.animQueue.push({
          type: 'vfx',
          shape: 'earth_spikes',
          fromCol: tile.col, fromRow: tile.row,
          toCol: tile.col, toRow: tile.row,
          color: isCanyon ? '#6b21a8' : '#b45309',
          color2: isCanyon ? '#e9d5ff' : '#fde047',
          size: 1.15 + idx * 0.06,
          duration: 20,
          delay: idx * 3,
          subShape: idx === centerCoords.length - 1 ? 'shockwave' : null,
          subSize: 1.25,
        });
        if (prevH !== nextH || tile.terrain !== (isCanyon ? 'canyon' : 'hill')) {
          tile.height = nextH;
          tile.terrain = isCanyon ? 'canyon' : 'hill';
          alteredTiles++;
          this.animQueue.push({ type: 'popup', col: tile.col, row: tile.row, text: isCanyon ? 'H-2 裂谷!' : 'H+1 隆起!', color: isCanyon ? '#d3adf7' : '#ffd666' });
          if (prevH - nextH >= 1) {
            const stood = this.getUnitAt(k);
            if (stood && stood.faction !== actor.faction) this.applyGroundCollapseFall(stood, prevH - nextH, actor);
          }
        }
        const lineFoe = this.units.find(f => f.alive && f.faction !== actor.faction && coordKey(f.coord) === k);
        if (lineFoe) {
          const lDmg = Math.max(15, Math.round(actor.derived.mag_atk * (skill.mult || 1.85) * (100 / (100 + lineFoe.derived.mag_def))));
          this.applyRawDamage(lineFoe, lDmg, `一方通行 -${lDmg}`, '#b37feb', actor);
          if (isCanyon && lineFoe.alive) lineFoe.ctb += 80;
        }
      }
      if (centerKeys.size > 0 && lastTile) {
        const trailDur = 3 + (skill.vectorTrailExtend || 0);
        this.placeGroundZone(actor, 'haste_trail', lastTile.coord, 6, trailDur, 1);
        const hz = this.groundZones[this.groundZones.length - 1];
        if (hz && hz.kind === 'haste_trail') {
          hz.tileKeys = Array.from(centerKeys);
          hz.dirIdx = dirIdx;
        }
      }
      const flankSeen = new Set();
      for (const c of centerCoords) {
        for (const fDir of [flankL, flankR]) {
          const fc = { q: c.q + fDir.q, r: c.r + fDir.r, s: c.s + fDir.s };
          const fk = coordKey(fc);
          if (centerKeys.has(fk) || flankSeen.has(fk)) continue;
          flankSeen.add(fk);
          const ft = this.map.tiles.get(fk);
          if (!ft || ft.terrain === 'wall') continue;
          const curH = ft.height || 0;
          if (!isCanyon) {
            if (curH !== 0 || ft.terrain === 'hill' || ft.terrain === 'canyon' || ft.terrain === 'fragile') {
              ft.height = 0;
              if (ft.terrain !== 'water' && ft.terrain !== 'bush') ft.terrain = 'plain';
              alteredTiles++;
              if (curH >= 1) {
                const stood = this.getUnitAt(fk);
                if (stood && stood.faction !== actor.faction) this.applyGroundCollapseFall(stood, curH, actor);
              }
            }
          } else if (curH < 0) {
            ft.height = 0;
            if (ft.terrain === 'canyon') ft.terrain = 'plain';
            alteredTiles++;
          }
        }
      }
      this.log(`🌍 ${actor.name} 施展【一方通行${isCanyon ? '・裂谷斷崖' : ''}】重塑 ${alteredTiles} 格地脈並留下 ${3 + (skill.vectorTrailExtend || 0)} 輪順向加速道！`);
      return;
    }
    // 408【隕星】: 指定地點砸落半徑 1 環（7 格）壓陷地形 -1（質變【雙星連墜】中心單格連砸 2 顆壓降 -2）
    if (!isAoeSplash && skill.id === 'sk_408_2' && actor.alive) {
      const mCenter = { ...target.coord };
      const dropDepth = skill.twinMeteor ? 2 : 1;
      const depRadius = skill.twinMeteor ? 0 : (skill.aoe_radius || 1);
      let depCnt = 0;
      for (const tile of this.map.tiles.values()) {
        if (tile.terrain === 'wall') continue;
        if (hexDistance(mCenter, tile.coord) <= depRadius) {
          if (tile.terrain === 'fragile') {
            tile.durability = Math.max(0, (tile.durability ?? 3) - dropDepth);
            if (tile.durability <= 0) {
              const prevH = Math.max(1, tile.height || 1);
              tile.terrain = 'plain'; tile.height = 0; depCnt++;
              this.animQueue.push({ type: 'popup', col: tile.col, row: tile.row, text: '💥隕星震塌!', color: '#ff7875' });
              const v = this.getUnitAt(coordKey(tile.coord));
              if (v && v.alive) this.applyGroundCollapseFall(v, prevH, actor);
            }
          } else if ((tile.height || 0) > -3) {
            const actualDrop = Math.min(dropDepth, (tile.height || 0) - (-3));
            tile.height = Math.max(-3, (tile.height || 0) - dropDepth);
            depCnt++;
            const v = this.getUnitAt(coordKey(tile.coord));
            if (v && v.alive && actualDrop > 0) this.applyGroundCollapseFall(v, actualDrop, actor);
          }
        }
      }
      if (depCnt > 0) this.log(`☄️ ${actor.name}【${skill.twinMeteor ? '雙星連墜' : '隕星'}】砸陷 ${depCnt} 處地格（高度 -${dropDepth}）！`);
      if (target.id === '__ground_anchor__') {
        const foes = this.units.filter(u => u.alive && u.faction !== actor.faction && hexDistance(mCenter, u.coord) <= depRadius);
        for (const f of foes) {
          this.executeAttack(actor, f, { ...skill, ap: 0, mp: 0, cd: 0, aoe_radius: 0, meteor_depress: false, twinMeteor: false }, true);
          if (skill.twinMeteor && f.alive) {
            this.executeAttack(actor, f, { ...skill, ap: 0, mp: 0, cd: 0, aoe_radius: 0, meteor_depress: false, twinMeteor: false }, true);
          }
        }
        return;
      }
    }
    // 405【裂隙風暴】: 指定地點半徑 1 環（7 格）AOE + X 技能全耗剩餘 AP（本體每多 1 AP +30%；質變【多段裂隙衝擊】改為多段範圍轟炸）
    if (!isAoeSplash && skill.id === 'sk_405_5') {
      const extraAp = Math.max(0, actor.ap);
      actor.ap = 0;
      const stormCenter = { ...target.coord };
      if (!skill.stormMultiPulse) {
        mult *= (1 + extraAp * 0.30);
      }
      skill = { ...skill, _stormExtraAp: extraAp, _stormCenter: stormCenter };
      this.addPopup(actor, skill.stormMultiPulse ? `🌀多段裂隙 (${2 + extraAp}段)!` : `🌀裂隙風暴 (${extraAp + (skill.ap || 2)} AP)!`, '#c084fc');
      if (target.id === '__ground_anchor__') {
        const stormFoes = this.units.filter(u => u.alive && u.faction !== actor.faction && hexDistance(stormCenter, u.coord) <= (skill.aoe_radius || 1));
        const baseSkill = { ...skill, ap: 0, mp: 0, cd: 0, aoe_radius: 0, mult: skill.stormMultiPulse ? 0.85 : (skill.mult * (1 + extraAp * 0.30)) };
        for (const sf of stormFoes) {
          this.executeAttack(actor, sf, baseSkill, true);
        }
        if (skill.stormMultiPulse) {
          const pulseCount = 1 + extraAp;
          for (let pIdx = 0; pIdx < pulseCount; pIdx++) {
            const aliveFoes = this.units.filter(u => u.alive && u.faction !== actor.faction && hexDistance(stormCenter, u.coord) <= (skill.aoe_radius || 1));
            for (const sf of aliveFoes) {
              this.executeAttack(actor, sf, { ...skill, ap: 0, mp: 0, cd: 0, aoe_radius: 0, mult: 0.65, stun_turns: 0, stormMultiPulse: false }, true);
            }
          }
        }
        return;
      }
    }
    // 404【弱點穿甲狙擊】: X-skill consume all remaining AP (+35% per extra AP)
    if (!isAoeSplash && skill.id === 'sk_404_5') {
      const extraAp = Math.max(0, actor.ap);
      actor.ap = 0;
      mult *= (1 + extraAp * 0.35);
      skill = { ...skill, _snipeExtraAp: extraAp, _spentSnipeAp: extraAp + (skill.ap || 2) };
      this.addPopup(actor, `🎯 穿甲狙擊 (${extraAp + (skill.ap || 2)} AP)!`, '#ffd666');
    }
    // 412【乘勢而為】強化【蓄勢增傷】: Bonus damage from pulled CTB
    if ((actor.pullDmgBonus || 0) > 0) {
      mult *= (1 + actor.pullDmgBonus);
      actor.pullDmgBonus = 0;
    }
    // 412【馭風凌空】強化【高地專精】: Hovering ranged attacks gain extra +15% dmg
    if (isRanged && actor.flying && (actor.hoverHighGroundBonus || 0) > 0) {
      mult *= (1 + actor.hoverHighGroundBonus);
    }
    // 406【靈魂連結】強化【靈魂增傷】: Both linked units deal +10% damage
    const actorLink = (this.soulLinks || []).find(lk => (lk.casterId === actor.id || lk.targetId === actor.id) && (lk.dmgBonus || 0) > 0);
    if (actorLink) mult *= (1 + actorLink.dmgBonus);
    // 405【奧術增幅陣】: Allies standing inside gain +25% spell damage
    if (isSpell && this.groundZones.some(z => z.kind === 'arcane_amp' && z.faction === actor.faction && hexDistance(actor.coord, z.centerCoord) <= z.radius)) {
      mult *= 1.25;
    }
    // 420【全軍出擊】rally +15%
    if (actor.rallyTurns > 0) mult *= 1.15;
    // 423【奧術超載】for offensive spells
    if (isSpell && (skill.mp || 0) > 0 && this.hasKeystone(actor, 'ks_mag') && actor.curMp >= actor.maxMp * 0.5) {
      const extraMp = Math.round((skill.mp || 0) * 0.25);
      if (actor.curMp >= extraMp) {
        actor.curMp -= extraMp;
        mult *= 1.20;
      }
    }
    // 423【枕戈待旦】: Off-turn counter attacks deal +20% damage
    if (skill.isCounter && this.hasKeystone(actor, 'ks_con_per')) mult *= 1.20;
    if (skill.bleed_bonus_mult && target.bleed > 0) mult = skill.bleed_bonus_mult;
    if (this.hasPersonality(actor, '莽撞')) mult *= 1.12;
    if (this.hasPersonality(actor, '嗜血好戰') && (target.bleed > 0 || target.hp / target.maxHp < 0.5)) mult *= 1.12;
    if (this.hasPersonality(actor, '孤注一擲') && actor.hp / actor.maxHp < 0.5) mult *= 1.18;
    if (this.hasPersonality(actor, '精明幹練') && (target.charging || target.stance)) {
      mult *= 1.15;
      target.ctb += 50;
    }
    // 04.【帝王引擎】Weaken debuff (-15% dmg)
    if (actor.weaken > 0) mult *= 0.85;
    // 07.【獨行俠】: +15% dmg if no ally within 2 hexes; -10% if adj ally within 1 hex
    if (this.hasPersonality(actor, '獨行俠')) {
      const hasNear2 = this.units.some(a => a.alive && a.faction === actor.faction && a.id !== actor.id && hexDistance(a.coord, actor.coord) <= 2);
      const hasAdj1 = this.units.some(a => a.alive && a.faction === actor.faction && a.id !== actor.id && hexDistance(a.coord, actor.coord) <= 1);
      if (!hasNear2) mult *= 1.15;
      else if (hasAdj1) mult *= 0.90;
    }
    // 08.【越戰越勇】: +4% dmg per cycle (cap +20% at cycle 5)
    if (this.hasPersonality(actor, '越戰越勇')) mult *= (1 + Math.min(0.20, (this.cycleNum || 1) * 0.04));
    // 09.【一招鮮】 & 37.【喜新厭舊】: consecutive same vs different damaging skill
    const dmgSkillKey = skill.id || skill.name;
    if (!isAoeSplash && !skill.isCounter) {
      if (actor.lastDmgSkillId === dmgSkillKey) {
        actor.sameSkillStreak = Math.min(3, (actor.sameSkillStreak || 0) + 1);
        if (this.hasPersonality(actor, '一招鮮')) mult *= (1 + actor.sameSkillStreak * 0.10);
        if (this.hasPersonality(actor, '喜新厭舊')) mult *= 0.88;
      } else {
        if (actor.lastDmgSkillId && this.hasPersonality(actor, '喜新厭舊')) mult *= 1.08;
        actor.lastDmgSkillId = dmgSkillKey;
        actor.sameSkillStreak = 0;
      }
    }
    // 11.【刀尖舔血】: +20% dmg dealt
    if (this.hasPersonality(actor, '刀尖舔血')) mult *= 1.20;
    // 14.【哀兵必勝】: +10% dmg per fallen ally
    if ((actor.avengingStacks || 0) > 0) mult *= (1 + actor.avengingStacks * 0.10);
    // 16.【伺機而動】: Off-turn/counter attack +8% dmg
    if (skill.isCounter && this.hasPersonality(actor, '伺機而動')) mult *= 1.08;
    // 17.【完美主義】: >=90% HP +12%, <70% HP -10%
    if (this.hasPersonality(actor, '完美主義')) {
      const hpR = actor.hp / Math.max(1, actor.maxHp);
      if (hpR >= 0.90) mult *= 1.12;
      else if (hpR < 0.70) mult *= 0.90;
    }
    // 21.【嗜血成性】: +1% dmg per debuffed enemy (cap +5%)
    if (this.hasPersonality(actor, '嗜血成性')) {
      const debuffedCnt = this.units.filter(f => f.alive && f.faction !== actor.faction && this.hasAnyAilment(f)).length;
      if (debuffedCnt > 0) mult *= (1 + Math.min(0.05, debuffedCnt * 0.01));
    }
    // 26.【短兵相接】: dist == 1 -> +15%, dist >= 3 -> -15%
    const atkDist = hexDistance(actor.coord, target.coord);
    if (this.hasPersonality(actor, '短兵相接')) {
      if (atkDist <= 1) mult *= 1.15;
      else if (atkDist >= 3) mult *= 0.85;
    }
    // 28.【死盯不放】: consecutive same target +8% (cap +16%), switching target -10%
    if (!isAoeSplash && !skill.isCounter && this.hasPersonality(actor, '死盯不放')) {
      if (actor.tunnelTargetId === target.id) {
        actor.tunnelStreak = Math.min(2, (actor.tunnelStreak || 0) + 1);
        mult *= (1 + actor.tunnelStreak * 0.08);
      } else {
        if (actor.tunnelTargetId) mult *= 0.90;
        actor.tunnelTargetId = target.id;
        actor.tunnelStreak = 0;
      }
    }
    // 32.【大基本功】: basic attack +25% dmg, active skill -15% dmg
    if (this.hasPersonality(actor, '大基本功')) {
      mult *= isBasicAtk ? 1.25 : 0.85;
    }
    // 34.【以小博大】: target maxHp > 1.5x my maxHp -> +15% dmg
    if (target.maxHp > actor.maxHp * 1.5 && this.hasPersonality(actor, '以小博大')) mult *= 1.15;
    // 35.【見義勇為】: next attack +10% dmg after ally CC
    if (actor.righteousFuryNext) {
      actor.righteousFuryNext = false;
      mult *= 1.10;
    }
    // 36.【奔襲蓄勢】: +4% dmg per step moved this turn (cap +16%) on first attack
    if (!actor.chargeBonusUsedThisTurn && (actor.stepsMovedThisTurn || 0) > 0 && this.hasPersonality(actor, '奔襲蓄勢')) {
      actor.chargeBonusUsedThisTurn = true;
      mult *= (1 + Math.min(0.16, actor.stepsMovedThisTurn * 0.04));
    }
    // 39.【恃強凌弱】: target HP% < my HP% -> +15%, > my HP% -> -10%
    if (this.hasPersonality(actor, '恃強凌弱')) {
      const myR = actor.hp / Math.max(1, actor.maxHp);
      const tgR = target.hp / Math.max(1, target.maxHp);
      if (tgR < myR) mult *= 1.15;
      else if (tgR > myR) mult *= 0.90;
    }
    for (const ef of actorKs) {
      if (!isSpell && ef.physDmgMult) mult *= ef.physDmgMult;
      if (isSpell && ef.magDmgMult) mult *= ef.magDmgMult;
      if (ef.vsBleedMult && target.bleed > 0) mult *= ef.vsBleedMult;
      if (ef.alternateMult && actor.lastActionKind && actor.lastActionKind !== (isSpell ? 'spell' : 'phys')) mult *= ef.alternateMult;
      if (ef.counterEmpower && actor.counterEmpowered) mult *= ef.counterEmpower;
    }
    actor.counterEmpowered = false;
    actor.lastActionKind = isSpell ? 'spell' : 'phys';

    let rawAtk = Math.round(this.getFatiguedStat(actor, isSpell ? 'mag_atk' : 'phys_atk', 0.95));
    // 402【泰山壓頂】: 純粹吃 CON 係數重壓物攻
    if (skill.use_con_atk) {
      const conVal = (actor.effectiveStats?.CON || actor.baseStats?.CON || 20);
      rawAtk = Math.max(30, Math.round(conVal * 4.2));
    }
    // 406【聖光治癒】強化【聖光審判】: 對敵方造成 CHA 係數神聖魔傷
    if (skill.id === 'sk_406_1' && skill.holyJudgment) {
      const chaVal = (actor.effectiveStats?.CHA || actor.baseStats?.CHA || 20);
      rawAtk = Math.max(30, Math.round(chaVal * 3.8));
    }
    // 419【烈火焚心】: 不降物攻，魔攻 30% 加至物攻、物攻 30% 加至魔攻，並以目標物防／魔防較低者結算減傷
    if (actor.fireHeartTurns > 0) {
      const physBase = Math.round(this.getFatiguedStat(actor, 'phys_atk', 0.95));
      const magBase = Math.round(this.getFatiguedStat(actor, 'mag_atk', 0.95));
      rawAtk = isSpell
        ? Math.round(rawAtk + physBase * 0.30)
        : Math.round(rawAtk + magBase * 0.30);
    }
    const wasArmorBroken = (target.armorBreak || 0) > 0;
    const wasPoisonedBeforeHit = (target.poison || 0) > 0;
    let def;
    if (actor.fireHeartTurns > 0) {
      let pDef = Math.round(this.getFatiguedStat(target, 'phys_def', 0.82));
      if (target.armorBreak > 0) pDef = Math.round(pDef * (1 - (target.armorBreakPct || 25) / 100));
      if (target.shatterArmorTurns > 0) pDef = Math.round(pDef * 0.50);
      let mDef = Math.round(this.getFatiguedStat(target, 'mag_def', 0.82));
      if (target.magDefBreak > 0) mDef = Math.round(mDef * 0.75);
      def = Math.min(pDef, mDef);
    } else {
      def = Math.round(this.getFatiguedStat(target, isSpell ? 'mag_def' : 'phys_def', 0.82));
      if (!isSpell && target.armorBreak > 0) def = Math.round(def * (1 - (target.armorBreakPct || 25) / 100));
      if (!isSpell && target.shatterArmorTurns > 0) def = Math.round(def * 0.50);
      if (isSpell && target.magDefBreak > 0) def = Math.round(def * 0.75);
    }
    // 405【奧術逆轉陣】: Enemies inside lose 15% both defenses
    if (this.groundZones.some(z => z.kind === 'arcane_reverse' && z.faction !== target.faction && hexDistance(target.coord, z.centerCoord) <= z.radius)) {
      def = Math.round(def * 0.85);
    }
    // Rare gear penetration (phys_pen_pct / mag_pen_pct from weapons & accessories, cap 60%)
    const gearPen = isSpell ? (actor.derived?.mag_pen_pct || 0) : (actor.derived?.phys_pen_pct || 0);
    if (gearPen > 0) def = Math.round(def * (1 - Math.min(0.60, gearPen / 100)));
    // 404【弱點穿甲狙擊】: Base 30% phys_def armor penetration; 421【懲戒射擊】: 25% phys_def penetration
    if (!isSpell && skill.id === 'sk_404_5') {
      def = Math.round(def * 0.70);
    } else if (!isSpell && skill.id === 'sk_421_4') {
      def = Math.round(def * 0.75);
    }
    // 407【穿甲破陣箭】: STR-scaled armor pen up to 45%
    if (skill.id === 'sk_407_2') {
      const pen = Math.min(0.45, 0.15 + (actor.baseStats?.STR || 15) * 0.003);
      def = Math.round(def * (1 - pen));
    }
    // 407【滅龍弩】: Base 35% phys_def pen (doubled to 70% vs giants/BOSS with 巨人殺手)
    if (skill.id === 'sk_407_4') {
      const pen = (skill.giantSlayer && isGiantTarget) ? 0.70 : 0.35;
      def = Math.round(def * (1 - pen));
    }
    // 407【重座砲台】: Ranged physical attacks ignore 30% phys_def while in turret stance
    if (!isSpell && isRanged && actor.stance === 'turret') {
      def = Math.round(def * 0.70);
    }
    // Generic skill physPenPct / magPenPct (e.g. 407【重弩穿甲】20%, 413【元素穿透】15%)
    if (!isSpell && skill.physPenPct > 0) {
      def = Math.round(def * (1 - Math.min(0.60, skill.physPenPct)));
    }
    if (isSpell && skill.magPenPct > 0) {
      def = Math.round(def * (1 - Math.min(0.60, skill.magPenPct)));
    }
    // Affix【鐵履紮根】: Stationary melee ignores 20% phys_def
    if (!isSpell && !isRanged && !actor.movedThisTurn && this.hasAffix(actor, 'aff_iron_root_boots')) {
      def = Math.round(def * 0.80);
    }
    for (const ef of actorKs) {
      if (!isSpell && ef.physPen) def = Math.round(def * (1 - ef.physPen));
    }

    const actorWeapon = this.getUnitWeaponType(actor);
    let fMult = facingMultiplier(actor.coord, target.coord, target.facing);
    // Weapon Passive【背刺穿隙】(dagger): Upgrade flank (1.3x) to full rear backstab (1.5x)
    if (fMult >= 1.3 && actorWeapon === 'dagger') fMult = 1.5;
    if (skill.id === 'sk_410_4') fMult = Math.max(fMult, 1.5); // 【凌空射擊】強制判定為正後 1.5x
    if (fMult >= 1.3 && (actor.vaultBackstabBonus || 0) > 0) {
      mult *= (1 + actor.vaultBackstabBonus);
      actor.vaultBackstabBonus = 0;
    }
    const resolvedDirMult = fMult;
    // 38.【只顧眼前】: Flank/rear incoming facing mult +0.2x
    if (fMult >= 1.3 && this.hasPersonality(target, '只顧眼前')) fMult = Number((fMult + 0.2).toFixed(1));
    const actorHeight = skill._aerialHeight !== undefined ? skill._aerialHeight : ((actor.flying && (actor.stance === 'hover' || actor.stance === 'cruise')) ? 7 : (aTile ? aTile.height : 0));
    const hDiff = actorHeight - (tTile ? tTile.height : 0);
    // Ranged keeps full ±8%/level (-15%..+20%); melee height bonus/penalty halved to ±4%/level (-8%..+10%)
    const hMult = isRanged
      ? 1 + Math.max(-0.15, Math.min(0.20, hDiff * 0.08))
      : 1 + Math.max(-0.08, Math.min(0.10, hDiff * 0.04));

    // 404【瞄準】強化【高地專精】 / 407【穿甲破陣箭】強化【高地專精】
    if (isRanged && actor.stance === 'aim' && hDiff > 0 && (actor.aimHighGroundBonus || 0) > 0) {
      mult *= (1 + actor.aimHighGroundBonus);
    }
    if (hDiff > 0 && (skill.highGroundDmgBonus || 0) > 0) {
      mult *= (1 + skill.highGroundDmgBonus);
    }
    let extraCrit = 0;
    for (const ef of actorKs) {
      if (ef.critBonus) extraCrit += ef.critBonus;
      if (ef.flankCritBonus && fMult >= 1.3) extraCrit += ef.flankCritBonus;
    }
    if (this.hasPersonality(actor, '神出鬼沒') && fMult >= 1.3) extraCrit += 10;
    if (skill.isCounter && this.hasPersonality(actor, '伺機而動')) extraCrit += 10;
    if (actor.hp / Math.max(1, actor.maxHp) >= 0.90 && this.hasPersonality(actor, '完美主義')) extraCrit += 6;
    if (target.maxHp > actor.maxHp * 1.5 && this.hasPersonality(actor, '以小博大')) extraCrit += 8;
    // Affix【毒蝕追擊】: +25% crit rate vs poisoned target without consuming poison stacks
    if (target.poison > 0 && this.hasAffix(actor, 'aff_toxic_crit')) extraCrit += 25;
    if (target.root > 0 && target.rootCritVuln > 0) extraCrit += target.rootCritVuln;
    const insightCrit = actor.insightTargetId === target.id;
    if (insightCrit) actor.insightTargetId = null;
    const rushCrit = !isAoeSplash && !skill.isCounter && (skill.kind === 'attack_skill' || skill.kind === 'offensive_spell') && !!actor.guaranteedNextSkillCrit;
    if (rushCrit) actor.guaranteedNextSkillCrit = false;
    const crit = skill.noCritDmgBonus > 0
      ? false
      : (insightCrit || rushCrit || (skill.guaranteed_crit_stealth_or_rear && (actor.stealth > 0 || fMult >= 1.5)) || this.rollChance(actor.derived.crit_rate + extraCrit, actor, true));
    if (skill.noCritDmgBonus > 0) {
      mult *= (1 + skill.noCritDmgBonus);
    }
    // Affix【鷹眼貫空】: Ranged physical attack from high ground (hDiff > 0) or dist >= 6 ignores 20% phys_def
    if (isRanged && !isSpell && (hDiff > 0 || hexDistance(actor.coord, target.coord) >= 6) && this.hasAffix(actor, 'aff_eagle_pierce')) {
      def = Math.round(def * 0.80);
    }
    // Weapon Passive【強弓勁弩】(bow): All-range physical attacks ignore flat phys_def (10 + 0.30 * PER)
    if (!isSpell && actorWeapon === 'bow') {
      const flatBowPen = Math.round(10 + (actor.effectiveStats?.PER || actor.baseStats?.PER || 20) * 0.30);
      def = Math.max(0, def - flatBowPen);
    }
    // Weapon Passive【戰鬥狂熱】(greatsword): Up to 2 stacks × 12% phys_def pen on same target (resets on target switch)
    if (!isSpell && actorWeapon === 'greatsword' && actor._frenzyTargetId === target.id && (actor._frenzyStacks || 0) > 0) {
      def = Math.round(def * (1 - 0.12 * Math.min(2, actor._frenzyStacks)));
    }
    // Weapon Passive【背刺穿隙】(dagger): Physical damage scales inversely with target effective phys_def (swapped from bow)
    if (!isSpell && actorWeapon === 'dagger') {
      const lowDefRatio = 100 / (100 + Math.max(0, def));
      mult *= (1 + 0.45 * lowDefRatio * lowDefRatio);
    }
    if (fMult >= 1.3 && !isSpell && stalkFlankPenActive > 0) {
      def = Math.round(def * (1 - stalkFlankPenActive));
    }
    if (fMult >= 1.3 && isSpell && (skill.flankMagPen || 0) > 0) {
      def = Math.round(def * (1 - skill.flankMagPen));
    }
    const wideSwingCrit = this.hasPersonality(actor, '大開大合') ? 20 : 0;
    let usedStealthAmbush = false;
    if (!isAoeSplash && !skill.isCounter && actor.stealth > 0 && actor.stealthAmbushReady) {
      usedStealthAmbush = true;
      actor.stealthAmbushReady = false;
    }
    const snipeCritBonus = (skill.snipeExtraApCritDmg > 0 && skill._snipeExtraAp > 0) ? Math.min(60, skill._snipeExtraAp * skill.snipeExtraApCritDmg) : 0;
    const extraCritDmg = (actor.derived?.crit_dmg || 0) + (actor.derived?.universal_crit_dmg || 0) + wideSwingCrit + (usedStealthAmbush ? 35 : 0) + snipeCritBonus;
    let critMult = crit
      ? (((isSpell ? actor.derived.mag_crit_dmg : actor.derived.phys_crit_dmg) + extraCritDmg) / 100)
      : (this.hasPersonality(actor, '大開大合') ? 0.88 : 1.0);

    let drMult = 1 - target.derived.toughness_pct / 100;
    // 03.【陣線核心】: +5% mult DR per adj ally within 1 hex (cap 3)
    if (this.hasPersonality(target, '陣線核心')) {
      const adjAllies = Math.min(3, this.units.filter(a => a.alive && a.faction === target.faction && a.id !== target.id && hexDistance(a.coord, target.coord) <= 1).length);
      if (adjAllies > 0) drMult *= Math.pow(0.95, adjAllies);
    }
    // 11.【刀尖舔血】: +10% dmg taken
    if (this.hasPersonality(target, '刀尖舔血')) drMult *= 1.10;
    // 12.【元素親和】: +8% DR in any ground zone
    if (this.hasPersonality(target, '元素親和') && this.groundZones.some(z => hexDistance(target.coord, z.centerCoord) <= z.radius)) drMult *= 0.92;
    // 18.【步履沉重】: +10% DR
    if (this.hasPersonality(target, '步履沉重')) drMult *= 0.90;
    // 33.【臨危不亂】: +8% DR if >= 2 adj enemies
    if (targetAdjEnemies >= 2 && this.hasPersonality(target, '臨危不亂')) drMult *= 0.92;
    // 38.【只顧眼前】: +10% DR from front hits
    if (fMult <= 1.0 && this.hasPersonality(target, '只顧眼前')) drMult *= 0.90;
    // Rare Derived【★減傷%】(dmg_red_pct): Unconditional final damage reduction (cap 35%)
    if ((target.derived?.dmg_red_pct || 0) > 0) {
      drMult *= (1 - Math.min(0.35, target.derived.dmg_red_pct / 100));
    }
    // Rare Derived【★破盾%】(shield_break_pct): Bonus damage against active shields
    if (target.shield > 0 && (actor.derived?.shield_break_pct || 0) > 0) {
      drMult *= (1 + actor.derived.shield_break_pct / 100);
    }
    // Rare Derived【★處決%】(execute_dmg_pct): Bonus damage vs enemies below 50% HP
    if (target.hp / target.maxHp < 0.50 && (actor.derived?.execute_dmg_pct || 0) > 0) {
      drMult *= (1 + actor.derived.execute_dmg_pct / 100);
    }
    // Physical Block check (shield/heavy armor block_pct)
    let physBlocked = false;
    const effBlockPct = this.getFatiguedStat(target, 'block_pct', 0.82);
    if (!isSpell && !sureHit && effBlockPct > 0 && this.rollChance(effBlockPct, target, true)) {
      physBlocked = true;
      drMult *= 0.70;
      this.addPopup(target, '🛡️格擋!', '#91d5ff');
      // 409【庇護法陣】強化【堅守回氣】: 施法者自身在法陣內物理格擋回復 +1 AP（每輪限 1 次）
      if (!target.sanctuaryGuardApUsed && this.groundZones.some(z => z.kind === 'sanctuary' && z.ownerId === target.id && z.selfGuardAp && hexDistance(target.coord, z.centerCoord) <= z.radius)) {
        target.sanctuaryGuardApUsed = true;
        target.ap = Math.min(8, (target.ap || 0) + 1);
        this.addPopup(target, '堅守回氣 +1AP!', '#ffd666');
      }
      // Weapon Passive【持盾守勢】(shield_sword): Recover 3% missing HP on successful block
      if (this.getUnitWeaponType(target) === 'shield_sword' && target.hp < target.maxHp) {
        const recHp = Math.max(1, Math.round((target.maxHp - target.hp) * 0.03));
        target.hp = Math.min(target.maxHp, target.hp + recHp);
        this.addPopup(target, `持盾 +${recHp}`, '#73d13d');
      }
    }
    // 419【裂焰重斬】/ 戰刃破陣重擊已整合為純粹【戰鬥狂熱】18% 續戰物穿 + 8% 吸血
    // Floor 2 Race Traits & Monster Variant Offensive Hooks
    if (actor.race_trait === '狂躁傳染' && actor.hp / actor.maxHp < 0.50) mult *= 1.20;
    if (actor.race_trait === '厚皮衝擊' && !isSpell && (actor.turnMoveSpent || 0) >= 4) mult *= 1.15;
    const ave = actor.variant?.effect;
    if (ave === 'low_hp_dmg_15' && actor.hp / actor.maxHp < 0.50) mult *= 1.15;
    if (ave === 'exec_40_20' && target.hp / target.maxHp < 0.40) mult *= 1.20;
    if (ave === 'spell_dmg_12' && isSpell) mult *= 1.12;
    if (ave === 'high_bonus_10' && hMult > 1.0) mult *= 1.10;
    if ((ave === 'basic_pen_15' && skill.kind === 'basic_attack') || (ave === 'long_pen_15' && dist >= 4)) {
      def = Math.round(def * 0.85);
    }
    // Elite Signature【利剪修枝】: Ignore 20% phys_def vs Bleeding or no-stance targets; first counter/cycle -60 CTB
    if (actor.race_trait === '利剪修枝' && !isSpell && (target.bleed > 0 || !target.stance)) {
      def = Math.round(def * 0.80);
    }
    if (skill.isCounter && actor.race_trait === '利剪修枝' && actor.scissorsPullCycle !== this.cycleNum) {
      actor.scissorsPullCycle = this.cycleNum;
      actor.ctb = Math.max(0, actor.ctb - 60);
    }

    // Floor 2 Elite【五條狗】無下限犬壁: -35% all direct damage while stance active
    if (target.stance === 'gojo_wall') drMult *= 0.65;
    if ((actor.race_trait === '破盾利爪' || actor.race_trait === '熾鱗龍威') && target.shield > 0) drMult *= 1.30;
    if (target.race_trait === '魔抗鱗甲') drMult *= (isSpell ? 0.80 : 1.10);
    if (target.variant?.effect === 'sig_crit_halve' && critMult > 1.0) {
      critMult = 1 + (critMult - 1) * 0.5;
    }
    // Floor 2 Boss【豬公爵】貴族威壓: 8% multiplicative DR per alive minion
    if (target.id.includes('boss_pig_duke')) {
      const aliveMinions = this.units.filter(u => u.alive && u.faction === target.faction && u.id !== target.id).length;
      if (aliveMinions > 0) drMult *= Math.pow(0.92, aliveMinions);
    }
    if (actor.dukeRageTurns > 0) {
      mult *= 1.10;
      actor.dukeRageTurns--;
    }
    if (!isSpell && target.stance === 'guard') drMult *= 0.75;
    if (!isSpell && target.stance === 'shield_brace') drMult *= 0.75;
    if (skill.isCounter && this.hasAffix(target, 'aff_graceful_step')) drMult *= 0.70;
    // 406【靈魂連結】: Linked target gains -15% DR (plus 遠距牽絆 bonus)
    const activeTargetLink = (this.soulLinks || []).find(lk => lk.targetId === target.id);
    if (activeTargetLink) {
      const lkCaster = this.getUnit(activeTargetLink.casterId);
      if (lkCaster && lkCaster.alive) {
        const distB = activeTargetLink.longRange ? Math.min(0.16, hexDistance(target.coord, lkCaster.coord) * 0.02) : 0;
        drMult *= (1 - Math.min(0.35, 0.15 + distB));
      }
    }
    // 405【奧術逆轉陣】: Enemies inside take +20% spell damage
    if (isSpell && this.groundZones.some(z => z.kind === 'arcane_reverse' && z.faction !== target.faction && hexDistance(target.coord, z.centerCoord) <= z.radius)) {
      drMult *= 1.20;
    }
    // 405【結晶壁壘】強化【結晶掩體】: Allies adjacent to allied crystal_wall gain -15% damage taken
    const coverWall = (this.groundObjects || []).find(o => o.kind === 'crystal_wall' && o.faction === target.faction && (o.coverDr || 0) > 0 && hexDistance(target.coord, o.coord) <= 1);
    if (coverWall) {
      drMult *= (1 - coverWall.coverDr);
    }
    // 418【裂脈斷生斬】/ 420【斬將奪旗】強化【弱點乘勝】(+20% vs >=2 debuffs) & 質變【血燃狂奔】(+15% per stack melee ramp)
    if ((skill.id === 'sk_418_3' || skill.id === 'sk_420_2') && skill.vsMultiDebuffBonus > 0) {
      let dCnt = 0;
      if (target.poison > 0) dCnt++;
      if (target.bleed > 0) dCnt++;
      if (target.burn > 0) dCnt++;
      if (target.frost > 0) dCnt++;
      if (target.armorBreak > 0) dCnt++;
      if (target.magDefBreakTurns > 0) dCnt++;
      if (target.vulnerable > 0) dCnt++;
      if (target.weaken > 0) dCnt++;
      if (target.grievous > 0) dCnt++;
      if (dCnt >= 2) mult *= (1 + skill.vsMultiDebuffBonus);
    }
    if (!isRanged && !isSpell && (actor.bloodRushStacks || 0) > 0) {
      mult *= (1 + Math.min(5, actor.bloodRushStacks) * 0.15);
      actor.bloodRushStacks = 0;
    }

    // 417【心眼】強化【騎士榮譽】: 連結期間打非指定目標傷害歸 0，對指定目標 +15%
    if (actor.mindEyeKnightHonor && (actor.mindEyeTurns || 0) > 0 && actor.mindEyeTargetId) {
      if (target.id === actor.mindEyeTargetId) mult *= 1.15;
      else mult = 0;
    }
    // 417【審判衝鋒】強化【陷陣之志】: +15% 傷害 / -20% 受擊
    if ((actor.vanguardWillTurns || 0) > 0) mult *= 1.15;
    if ((target.vanguardWillTurns || 0) > 0) drMult *= 0.80;
    // 417【心眼】質變【決鬥邀約】: 鎖定目標打施法者以外的我方時傷害 -25%，施法者自拉 -100 CTB
    const duelCaster = this.units.find(u => u.alive && u.faction === target.faction && u.id !== target.id && u.mindEyeDuelContract && (u.mindEyeTurns || 0) > 0 && u.mindEyeTargetId === actor.id);
    if (duelCaster && !isAoeSplash) {
      drMult *= 0.75;
      duelCaster.ctb = Math.max(0, (duelCaster.ctb || 0) - 100);
      this.addPopup(duelCaster, '決鬥援護 -100條!', '#38bdf8');
    }
    // 417【審判衝鋒】強化【騎士決鬥】: 蓄力期間承受非宣告目標傷害 -30%
    if (target.charging?.skill?.chargeNonTargetDr > 0 && target.charging.targetId && target.charging.targetId !== actor.id) {
      drMult *= (1 - target.charging.skill.chargeNonTargetDr);
    }

    // 416【梯雲蹤】連環踏空背擊增傷 & 側襲穿甲
    if (!isAoeSplash && (actor.cloudStepBackstabBonus || 0) > 0 && fMult >= 1.5) {
      mult *= (1 + actor.cloudStepBackstabBonus);
      actor.cloudStepBackstabBonus = 0;
    }
    if (!isSpell && (actor.nextAttackArmorPen || 0) > 0) {
      def = Math.round(def * (1 - actor.nextAttackArmorPen));
      actor.nextAttackArmorPen = 0;
    }

    // 416【八卦陣・起勢】每層 -2.5% 受擊減傷 & 【太極架式】受擊減傷 30%
    if (target.baguaQiShiMode && (target.qiShiStacks || 0) > 0) {
      drMult *= Math.max(0.75, 1 - target.qiShiStacks * 0.025);
    }
    if (!skill.isCounter && target.stance === 'taiji') {
      drMult *= 0.70;
    }

    // 415【厄語蝕心】質變【萬咒歸心】: +25% dmg per distinct debuff on target (cap +75%)
    if (skill.id === 'sk_415_3' && skill.curseStackDmgBonus > 0) {
      let debuffKinds = 0;
      if (target.poison > 0) debuffKinds++;
      if (target.bleed > 0) debuffKinds++;
      if (target.burn > 0) debuffKinds++;
      if (target.frost > 0) debuffKinds++;
      if (target.armorBreak > 0) debuffKinds++;
      if (target.magDefBreakTurns > 0) debuffKinds++;
      if (target.vulnerable > 0) debuffKinds++;
      if (target.weaken > 0) debuffKinds++;
      if (target.resShred > 0) debuffKinds++;
      const bonus = Math.min(0.75, debuffKinds * skill.curseStackDmgBonus);
      if (bonus > 0) mult *= (1 + bonus);
    }

    // 415【鏡花水月】: Allies inside mirage mist take -15% damage (disabled under 幻霧反噬)
    if (this.groundZones.some(z => z.kind === 'mirage_mist' && !z.backlash && z.faction === target.faction && hexDistance(target.coord, z.centerCoord) <= z.radius)) {
      drMult *= 0.85;
    }
    // 402【雄心重盾】強化【背水一戰】: HP <= 50% taking redirected shield-wall damage gets extra -15% DR
    if (skill._redirectedByShieldWall && target.desperateGuardActive && target.hp / Math.max(1, target.maxHp) <= 0.50) {
      drMult *= 0.85;
    }
    if (target.stance === 'punish_stance') drMult *= 0.80;
    // 402【卸力】: 25% damage reduction on direct hits (強化【背水一戰】: HP <= 50% extra -25% DR)
    if (target.stance === 'deflect') {
      drMult *= 0.75;
      if (target.deflectDesperate && target.hp / Math.max(1, target.maxHp) <= 0.50) {
        drMult *= 0.75;
      }
    }
    // 407【穿甲破陣箭】/ 417【十字連斬】/ 分支破盾倍傷: Bonus damage against active shield
    if (skill.id === 'sk_407_2' && target.shield > 0) drMult *= 2.0;
    if (skill.id === 'sk_417_3' && target.shield > 0) drMult *= (skill.shieldShatterCleave ? 3.0 : (!isAoeSplash ? 2.0 : 1.0));
    if ((skill.shieldBreakMult || 1) > 1 && target.shield > 0) drMult *= skill.shieldBreakMult;
    if (target.vulnerable > 0) drMult *= (1 + (target.vulnPct || 15) / 100);
    if (this.hasPersonality(target, '孤注一擲') && target.hp / target.maxHp < 0.5) drMult *= 1.10;
    for (const ef of targetKs) {
      if (ef.drMult) drMult *= ef.drMult;
      if (ef.lowHpDr && target.hp / target.maxHp < 0.5) drMult *= ef.lowHpDr;
    }

    // Percentage defense mitigation: 100 / (100 + def), with Pure AGI Keystone【見縫插針】armor-bypass proportion p
    let defScale = 100 / (100 + Math.max(0, def));
    if (!isSpell && this.hasKeystone(actor, 'ks_agi')) {
      const effAgi = actor.effectiveStats?.AGI ?? actor.baseStats?.AGI ?? 15;
      const mDir = resolvedDirMult >= 1.5 ? 1.6 : (resolvedDirMult >= 1.3 ? 1.3 : 1.0);
      const gapP = Math.min(0.70, effAgi * 0.0025 * mDir);
      defScale = gapP + (1 - gapP) * defScale;
    }
    const mitigated = Math.max(10, rawAtk * mult * defScale);
    let finalDmg = Math.max(8, Math.round(mitigated * fMult * hMult * critMult * drMult));
    // 【危急替身】操作減 CD：自身行動輪次內命中背刺（含雙匕暗影態勢背面 3 格）或暴擊時，CD -1（每輪上限 1 次）
    if (!isAoeSplash && !skill.isCounter && (resolvedDirMult >= 1.3 || crit)) {
      this.reduceEmergencySubstituteCd(actor);
    }
    // Pure AGI Keystone【見縫插針】Branch A【借步】: First flank/rear or stealth hit per cycle restores +2 move & extra walk
    if (!isAoeSplash && !skill.isCounter && this.hasKeystone(actor, 'ks_agi') && actor.borrowStepCycle !== this.cycleNum && (resolvedDirMult >= 1.3 || actor.stealth > 0)) {
      actor.borrowStepCycle = this.cycleNum;
      actor.movePoints = (actor.movePoints || 0) + 2;
      actor.movedThisTurn = false;
      this.addPopup(actor, '借步 +2步!', '#91d5ff');
    }
    // Elite Signature【熾鱗龍威】(橘虎龍): Once per battle, first direct hit > 20% MaxHP -> 35% DR + 1-ring 2-turn Burn
    if (target.race_trait === '熾鱗龍威' && !target.dragonScaleUsed && finalDmg > target.maxHp * 0.20) {
      target.dragonScaleUsed = true;
      finalDmg = Math.max(8, Math.round(finalDmg * 0.65));
      for (const f of this.units) {
        if (f.alive && f.faction !== target.faction && hexDistance(target.coord, f.coord) <= 1) {
          f.burn = Math.max(f.burn || 0, 2);
          this.addPopup(f, '熾鱗點燃!', '#ff7a45');
        }
      }
      this.addPopup(target, '熾鱗龍威 -35%!', '#ff7a45');
      this.log(`🔥 ${target.name} 觸發【熾鱗龍威】減傷 35% 並灼燒周圍敵軍（2 輪點燃）！`);
    }

    // Track consecutive same-target hits for greatsword【戰鬥狂熱】(2 stacks × 12% phys_pen; resets on switch)
    if (actorWeapon === 'greatsword' && finalDmg > 0 && target?.id) {
      if (actor._frenzyTargetId === target.id) {
        actor._frenzyStacks = Math.min(2, (actor._frenzyStacks || 0) + 1);
      } else {
        actor._frenzyTargetId = target.id;
        actor._frenzyStacks = 1;
      }
    }
    // Weapon Passive【戰鬥狂熱】(greatsword): Melee direct attack recovers 8% of damage dealt as HP (respects fatigue & grievous)
    if (!isSpell && !isRanged && actorWeapon === 'greatsword' && finalDmg > 0 && actor.alive && actor.hp < actor.maxHp) {
      const leechMult = this.getFatigueRecvHealShieldMult() * (actor.grievous > 0 ? 0.5 : 1.0);
      const leechAmt = Math.min(actor.maxHp - actor.hp, Math.max(1, Math.round(finalDmg * 0.08 * leechMult)));
      if (leechAmt > 0) {
        actor.hp += leechAmt;
        actor.stats.healDone += leechAmt;
        this.addPopup(actor, `狂熱 +${leechAmt}`, '#73d13d');
      }
    }

    this.animQueue.push({
      type: 'hit',
      unitId: target.id,
      fromCol: actor.col,
      fromRow: actor.row,
      shake: crit,
    });

    const prevShield = target.shield || 0;
    // 406【靈魂連結】: Transfer 25% (+shareBonus) of damage from linked target to caster (is_linked = true)
    if (activeTargetLink && finalDmg > 0) {
      const lkCaster = this.getUnit(activeTargetLink.casterId);
      if (lkCaster && lkCaster.alive) {
        const transferPct = Math.min(0.50, 0.25 + (activeTargetLink.shareBonus || 0));
        const transferDmg = Math.max(1, Math.round(finalDmg * transferPct));
        finalDmg = Math.max(1, finalDmg - transferDmg);
        this.applyRawDamage(lkCaster, transferDmg, `💗分攤 -${transferDmg}`, '#f472b6', null);
      }
    }
    this.applyRawDamage(target, finalDmg, crit ? `暴擊 ${finalDmg}!` : `-${finalDmg}`, crit ? '#ffcf52' : '#ff7875', actor, false, isAoeSplash);
    // 406【聖光治癒】強化【聖光審判】: 附加 1 輪易傷
    if (skill.id === 'sk_406_1' && skill.holyJudgment && target.alive) {
      target.vulnerable = Math.max(target.vulnerable || 0, 1);
      target.vulnPct = Math.max(target.vulnPct || 0, 15);
      this.addPopup(target, '聖光易傷!', '#fef08a');
    }
    // 406【聖光治癒】質變【生命綻放】: 受敵方直傷時每輪額外觸發 1 次微量即時回血
    if (!skill.isCounter && target.alive && target.lifeBloomTurns > 0 && !target.lifeBloomHitUsedThisTurn) {
      target.lifeBloomHitUsedThisTurn = true;
      const microH = Math.min(target.maxHp - target.hp, Math.max(8, Math.round(target.maxHp * 0.04)));
      if (microH > 0) {
        target.hp += microH;
        this.addPopup(target, `🌸微療 +${microH}`, '#4ade80');
      }
    }
    // 406【守護聖盾】強化【荊棘聖盾】: 持盾期間受直接攻擊反彈 15% 原始傷害
    if (!skill.isCounter && prevShield > 0 && (target.shieldReflectPct || 0) > 0 && actor.alive) {
      const refDmg = Math.max(8, Math.round(finalDmg * target.shieldReflectPct));
      this.applyRawDamage(actor, refDmg, `🛡️荊棘 -${refDmg}`, '#fde047', target);
    }
    // 406【守護聖盾】質變【神聖過載】: 護盾遭擊破歸零時爆出半徑 1 環 50% 魔傷＋失衡 +100
    if (prevShield > 0 && (target.shield || 0) <= 0 && (target.overloadShieldMax || 0) > 0) {
      const burstDmg = Math.max(25, Math.round(target.overloadShieldMax * 0.50));
      const ovCaster = this.getUnit(target.overloadShieldCasterId) || target;
      target.overloadShieldMax = 0;
      target.overloadShieldTurns = 0;
      this.animQueue.push({ type: 'vfx', shape: 'shockwave', x1: target.col, y1: target.row, x2: target.col, y2: target.row, color: '#facc15', color2: '#ffffff', size: 1.55, duration: 24 });
      const nearFoes = this.units.filter(f => f.alive && f.faction !== target.faction && hexDistance(target.coord, f.coord) <= 1);
      for (const nf of nearFoes) {
        this.applyRawDamage(nf, burstDmg, `💥過載 -${burstDmg}`, '#facc15', ovCaster);
        if (nf.alive) this.addStagger(nf, 100);
      }
      this.log(`💥 ${target.name} 的【神聖過載】護盾碎裂，對周身 ${nearFoes.length} 名敵人爆出 ${burstDmg} 傷害並附加【失衡】！`);
    }
    if ((target.shield || 0) <= 0) target.shieldReflectPct = 0;
    // 403【毒刃】強化【蛇咬】: 命中已中毒敵人回復 25% 傷害血量
    if (skill.poisonLifestealPct > 0 && wasPoisonedBeforeHit && finalDmg > 0 && actor.alive && actor.hp < actor.maxHp) {
      const leechMult = this.getFatigueRecvHealShieldMult() * (actor.grievous > 0 ? 0.5 : 1.0);
      const biteHeal = Math.min(actor.maxHp - actor.hp, Math.max(1, Math.round(finalDmg * skill.poisonLifestealPct * leechMult)));
      if (biteHeal > 0) {
        actor.hp += biteHeal;
        actor.stats.healDone += biteHeal;
        this.addPopup(actor, `🐍蛇咬 +${biteHeal}`, '#73d13d');
      }
    }
    // 403【毒刃】強化【毒蝕回氣】: 命中已中毒目標回復 +1 AP（每輪限 1 次）
    if (skill.poisonHitApRefund > 0 && wasPoisonedBeforeHit && !actor.poisonHitApRefundUsed && actor.alive) {
      actor.poisonHitApRefundUsed = true;
      actor.ap = (actor.ap || 0) + skill.poisonHitApRefund;
      this.addPopup(actor, `毒蝕回氣 +${skill.poisonHitApRefund}AP!`, '#73d13d');
    }
    // 403【暗影潛行】質變【暗影伏殺】: 破隱首擊附加【失衡】+100
    if (usedStealthAmbush && target.alive) {
      this.addStagger(target, 100);
      this.addPopup(target, '暗影伏殺 失衡!', '#a855f7');
    }
    // 403【見血封喉】強化【擊殺潛行】: 擊殺目標立即進入潛行
    if (skill.killStealth > 0 && !target.alive && actor.alive) {
      actor.stealth = Math.max(actor.stealth || 0, skill.killStealth);
      this.addPopup(actor, `擊殺潛行 ${skill.killStealth}輪!`, '#a855f7');
      this.log(`🌑 ${actor.name}【擊殺潛行】斬殺 ${target.name} 後立即隱入暗影！`);
    }
    // 403【見血封喉】強化【影退】: 從目標正後方（1.5x 背刺角）命中時，重置移動並額外獲得 2 點移動步數
    if (skill.rearShadowStep && resolvedDirMult >= 1.5 && actor.alive) {
      actor.movePoints = (actor.movePoints || 0) + 2;
      actor.movedThisTurn = false;
      this.addPopup(actor, '影退 再動+2步!', '#91d5ff');
      this.log(`💨 ${actor.name} 自背後觸發【影退】，重置移動機會並獲得 +2 點移動步數！`);
    }

    // 404【信號箭】: 強化【照明信號】破隱 + 主目標掛信號標記或質變【集火信標】
    if (skill.id === 'sk_404_2') {
      if (skill.flareRevealStealth && target.stealth > 0) {
        target.stealth = 0;
        this.addPopup(target, '照明破隱!', '#fef08a');
      }
      if (!isAoeSplash && target.alive && target.id !== '__ground_anchor__') {
        if (skill.flareFocusBeacon) {
          for (const u of this.units) { if (u.flareBeaconBy === actor.id) u.flareBeaconBy = null; }
          target.flareBeaconBy = actor.id;
          this.addPopup(target, '🎯集火信標!', '#f43f5e');
          this.log(`🎯 ${actor.name}【集火信標】鎖定 ${target.name}（全隊遠程對其 +15% 傷害）！`);
        } else {
          actor.pendingFlareTargetId = target.id;
          actor.pendingFlareReveal = !!skill.flareRevealStealth;
          this.addPopup(target, '🎯信號標記!', '#f43f5e');
          this.log(`🎯 ${actor.name}【信號箭】標記 ${target.name}，將於下次自身輪次開始落下二段追蹤箭雨！`);
        }
      }
    }
    // 404【瞄準】質變【雙重連發】: 遠程普攻自動額外連射 0.55x 1 箭（每輪限 1 次）
    if (!isAoeSplash && !skill.isCounter && skill.id === 'basic_attack' && isRanged && actor.stance === 'aim' && actor.aimDoubleShotReady && !actor.aimDoubleShotUsedThisTurn && target.alive) {
      actor.aimDoubleShotUsedThisTurn = true;
      this.log(`🏹 ${actor.name} 觸發【雙重連發】，順勢補射 1 箭！`);
      this.executeAttack(actor, target, { id: 'aim_double_shot', name: '雙重連發', kind: 'basic_attack', ap: 0, mp: 0, cd: 0, range: 99, mult: 0.55, isCounter: true }, true);
    }
    // 404【獵人印記】質變【連環狩獵】: 標記者陣亡時自動跳轉至半徑 3 環內血量%最低敵人並回復獵人 +1 AP
    if (!target.alive && target.hunterMarkBy && target.hunterChainHunt) {
      const hunter = this.getUnit(target.hunterMarkBy);
      const nextPrey = this.units
        .filter(u => u.alive && u.faction === target.faction && u.id !== target.id && hexDistance(target.coord, u.coord) <= 3)
        .sort((a, b) => (a.hp / Math.max(1, a.maxHp)) - (b.hp / Math.max(1, b.maxHp)))[0];
      if (nextPrey && hunter) {
        nextPrey.stealth = 0;
        nextPrey.vulnerable = Math.max(nextPrey.vulnerable || 0, 2);
        nextPrey.vulnPct = Math.max(nextPrey.vulnPct || 0, 20);
        nextPrey.hunterMarkBy = hunter.id;
        nextPrey.hunterChainHunt = true;
        this.addPopup(nextPrey, '🎯連環狩獵!', '#ff7875');
        if (hunter.alive && hunter.chainHuntCycle !== this.cycleNum) {
          hunter.chainHuntCycle = this.cycleNum;
          hunter.ap = (hunter.ap || 0) + 1;
          this.addPopup(hunter, '連環狩獵 +1AP!', '#73d13d');
        }
        this.log(`🎯 ${hunter.name}【連環狩獵】印記跳轉至 ${nextPrey.name} 並回復 1 AP！`);
      }
    }
    // 404【弱點穿甲狙擊】強化【獵殺回氣】: 擊殺目標退還一半消耗 AP（至少 1 AP）
    if (skill.snipeKillRefundAp && !target.alive && actor.alive) {
      const refAp = Math.max(1, Math.floor((skill._spentSnipeAp || 2) / 2));
      actor.ap = (actor.ap || 0) + refAp;
      this.addPopup(actor, `獵殺回氣 +${refAp}AP!`, '#73d13d');
      this.log(`🎯 ${actor.name}【獵殺回氣】擊殺 ${target.name}，退還 +${refAp} AP！`);
    }
    // 404【弱點穿甲狙擊】質變【貫穿狙殺】: 沿真實連續射線貫穿路徑上所有敵人（遇實心牆停止）
    if (!isAoeSplash && skill.snipePierceLine && actor.alive) {
      const ray = this.getRayTiles(actor.coord, target.coord, { maxDist: Math.max(skill.range || 7, 7), halfWidth: 0.88, stopAtWall: true });
      for (const foeOnLine of this.units) {
        if (foeOnLine.alive && foeOnLine.faction !== actor.faction && foeOnLine.id !== target.id && ray.tileKeys.has(coordKey(foeOnLine.coord))) {
          this.executeAttack(actor, foeOnLine, { ...skill, ap: 0, mp: 0, cd: 0, aoe_radius: 0, snipePierceLine: false }, true);
        }
      }
    }

    // 407【穿甲破陣箭】: 附加 2 輪【碎盾】 + 強化【破盾裂傷】（擊碎護盾或成功破勢時施加流血）
    const hadStanceBeforeHit = !!target.stance;
    if (skill.shield_break_turns > 0 && target.alive) {
      target.shieldBreakTurns = Math.max(target.shieldBreakTurns || 0, skill.shield_break_turns);
      this.addPopup(target, '碎盾 2輪!', '#ffa940');
    }
    if (skill.breakBleedTurns > 0 && target.alive && ((prevShield > 0 && (target.shield || 0) <= 0) || (hadStanceBeforeHit && skill.stance_break))) {
      target.bleed = Math.max(target.bleed || 0, skill.breakBleedTurns);
      target.bleedPower = Math.max(target.bleedPower || 0, actor.derived.phys_atk);
      this.addPopup(target, '破盾裂傷!', '#ff4d4f');
    }
    // 407【破陣弩】質變【重錨鎖區】: 在命中格建立 2 輪半徑 1 環封鎖區
    if (!isAoeSplash && skill.anchorLockZone > 0 && target.id !== '__ground_anchor__') {
      this.placeGroundZone(actor, 'anchor_zone', target.coord, 1, skill.anchorLockZone, 1);
      this.addPopup(target, '⚓重錨鎖區 2輪!', '#94a3b8');
      this.log(`⚓ ${actor.name}【重錨鎖區】封鎖 (${target.col},${target.row}) 周圍 1 環（持續 ${skill.anchorLockZone} 輪）！`);
    }
    // 407【破陣弩】質變【穿心】: 攜帶目標沿射線推擠至撞牆／撞人，施加 2 輪定身
    if (!isAoeSplash && skill.impalePin && target.alive) {
      const dirIdx = hexDirectionIndex(actor.coord, target.coord);
      const d = HEX_DIRS[dirIdx];
      let cur = { ...target.coord };
      let hitObs = null;
      for (let s = 1; s <= 3; s++) {
        const nxt = { q: cur.q + d.q, r: cur.r + d.r, s: cur.s + d.s };
        const nk = coordKey(nxt);
        const nt = this.map.tiles.get(nk);
        const blk = this.getUnitAt(nk);
        if (!nt || nt.terrain === 'wall') { hitObs = 'wall'; break; }
        if (blk && blk.id !== target.id) { hitObs = blk; break; }
        cur = nxt;
      }
      if (coordKey(cur) !== coordKey(target.coord)) {
        const landT = this.map.tiles.get(coordKey(cur));
        const fromC = target.col, fromR = target.row;
        target.coord = { ...cur }; target.col = landT.col; target.row = landT.row;
        this.animQueue.push({ type: 'knockback', unitId: target.id, fromCol: fromC, fromRow: fromR, toCol: landT.col, toRow: landT.row, collided: !!hitObs });
      }
      if (hitObs) {
        this.applyHardControl(actor, target, 'phys', 'root', 2);
        this.addPopup(target, '穿心定身 2輪!', '#f97316');
        if (hitObs !== 'wall' && hitObs.alive) {
          this.applyHardControl(actor, hitObs, 'phys', 'root', 2);
          this.addPopup(hitObs, '遭穿定身 2輪!', '#f97316');
        }
        this.log(`🏹 ${actor.name}【穿心】將 ${target.name} 釘死在障礙前（定身 2 輪）！`);
      }
    }
    // 407【破陣弩】質變【串燒拖行】: 沿真實連續射線穿透所有敵人並串燒拖行至終點
    if (!isAoeSplash && skill.skewerDrag && actor.alive) {
      const ray = this.getRayTiles(actor.coord, target.coord, { maxDist: skill.range || 4, halfWidth: 0.88, stopAtWall: true });
      const lineFoes = [target];
      const hitWall = ray.hitWall;
      const freeLine = ray.centerTiles;
      for (const ct of freeLine) {
        const ck = coordKey(ct.coord);
        const f = this.units.find(u => u.alive && u.faction !== actor.faction && u.id !== target.id && coordKey(u.coord) === ck);
        if (f) {
          lineFoes.push(f);
          this.executeAttack(actor, f, { ...skill, ap: 0, mp: 0, cd: 0, skewerDrag: false }, true);
        }
      }
      // Pull skewered foes forward along the ray
      for (let i = lineFoes.length - 1; i >= 0; i--) {
        const f = lineFoes[i];
        const destT = freeLine[Math.max(0, freeLine.length - 1 - (lineFoes.length - 1 - i))];
        if (f.alive && destT && coordKey(destT.coord) !== coordKey(f.coord) && !this.getUnitAt(coordKey(destT.coord))) {
          const stepsDragged = hexDistance(f.coord, destT.coord);
          const fc = f.col, fr = f.row;
          f.coord = { ...destT.coord }; f.col = destT.col; f.row = destT.row;
          this.animQueue.push({ type: 'knockback', unitId: f.id, fromCol: fc, fromRow: fr, toCol: destT.col, toRow: destT.row, collided: hitWall });
          if (f.bleed > 0 && stepsDragged > 0) {
            const bDmg = Math.max(8, Math.round((f.bleedPower || 60) * 0.25 * stepsDragged));
            this.applyRawDamage(f, bDmg, `串燒流血 -${bDmg}`, '#ff4d4f', actor);
          }
          if (hitWall && f.alive) {
            const wDmg = Math.max(20, Math.round((actor.derived?.phys_atk || 100) * 0.35));
            this.applyRawDamage(f, wDmg, `撞牆 -${wDmg}`, '#ff7875', actor);
            this.addStagger(f, 100 + (skill.collisionStaggerBonus || 0));
          }
        }
      }
      this.log(`🏹 ${actor.name}【串燒拖行】穿透並拖行 ${lineFoes.length} 名敵軍${hitWall ? '重砸牆壁' : ''}！`);
    }
    // 407【重座砲台】: 砲台態勢遠程攻擊自動附帶擊退（1 格，強力推擠為 2 格）
    if (!isAoeSplash && !skill.isCounter && !isSpell && isRanged && actor.stance === 'turret' && target.alive && !(skill.knockback > 0) && !skill.skewerDrag && !skill.impalePin && !skill.anchorLockZone) {
      this.applyKnockback(target, hexDirectionIndex(actor.coord, target.coord), actor.turretKbDist || 1, actor);
    }
    // 407【滅龍弩】: 沿真實連續射線貫穿全部敵人（質變【攻城轟炸】擴為等寬 3 格毀滅走廊＋震塌脆弱平台＋碎裂地面）
    if (!isAoeSplash && skill.id === 'sk_407_4' && actor.alive) {
      const ray = this.getRayTiles(actor.coord, target.coord, {
        maxDist: skill.range || 8,
        halfWidth: skill.siegeCorridor ? 2.15 : 0.88,
        stopAtWall: true,
      });
      const hitKeys = ray.tileKeys;
      hitKeys.add(coordKey(target.coord));
      if (skill.siegeCorridor && hitKeys.size > 0) {
        for (const k of hitKeys) {
          const ft = this.map.tiles.get(k);
          if (ft && ft.terrain === 'fragile') {
            const prevH = Math.max(1, ft.height || 1);
            ft.terrain = 'plain'; ft.height = 0; ft.durability = 0;
            this.animQueue.push({ type: 'popup', col: ft.col, row: ft.row, text: '💥攻城崩塌!', color: '#ff7875' });
            const v = this.getUnitAt(k);
            if (v && v.alive) this.applyGroundCollapseFall(v, prevH, actor);
          }
        }
        this.placeGroundZone(actor, 'cracked', target.coord, 8, 3, 1);
        const cz = this.groundZones[this.groundZones.length - 1];
        if (cz && cz.kind === 'cracked') cz.tileKeys = Array.from(hitKeys);
        this.log(`🐉 ${actor.name}【滅龍弩・攻城轟炸】轟出 3 格寬毀滅走廊並犁出碎裂地面！`);
      }
      for (const f of this.units) {
        if (f.alive && f.faction !== actor.faction && f.id !== target.id && hitKeys.has(coordKey(f.coord))) {
          this.executeAttack(actor, f, { ...skill, ap: 0, mp: 0, cd: 0, dragon_pierce: false, siegeCorridor: false }, true);
        }
      }
    }

    // Rare Derived【★減療%】(anti_heal_pct): Inflict 1-turn anti-heal on hit
    if (target.alive && (actor.derived?.anti_heal_pct || 0) > 0) {
      target.equipAntiHealPct = Math.max(target.equipAntiHealPct || 0, actor.derived.anti_heal_pct);
      target.equipAntiHealTurns = Math.max(target.equipAntiHealTurns || 0, 1);
    }
    // Rare Derived【★壓制退條】(hit_stagger): Active skill hit pushes target CTB once per cycle per target
    if (target.alive && !skill.isCounter && skill.kind !== 'basic_attack' && (actor.derived?.hit_stagger || 0) > 0 && target.equipStaggerCycle !== this.cycleNum) {
      target.equipStaggerCycle = this.cycleNum;
      this.applyStagger(target, Math.round(actor.derived.hit_stagger), `壓制 +${Math.round(actor.derived.hit_stagger)}`);
    }
    this.log(`${isSpell ? '🔮' : '⚔️'} ${actor.name} 以【${skill.name}】命中 ${target.name}（${fMult.toFixed(1)}×）造成 ${finalDmg} 傷害${crit ? '（暴擊！）' : ''}${physBlocked ? '（格擋）' : ''}！`);
    // Weapon Passive【魔導共鳴】(staff): Basic attack hit recovers 3% missing MP (min +1)
    if (skill.kind === 'basic_attack' && !skill.isCounter && actorWeapon === 'staff' && actor.alive && actor.curMp < actor.maxMp) {
      const recMp = Math.max(1, Math.round((actor.maxMp - actor.curMp) * 0.03));
      actor.curMp = Math.min(actor.maxMp, actor.curMp + recMp);
      this.addPopup(actor, `共鳴 +${recMp}MP`, '#69c0ff');
    }

    // 27.【性情急躁】: Taking direct enemy hit adds +40 CTB (once per action)
    if (target.alive && !isAoeSplash && this.hasPersonality(target, '性情急躁')) {
      target.ctb += 40;
    }
    // 400 Rule: Casting hit setback (+80 CTB, halved to +40 by【處變不驚】, -25% by【巋然不動】)
    if (target.shield <= 0) target.crystalArmorShield = false;
    if (target.alive && target.casting) {
      const shieldBlocked = (prevShield > 0 && target.shield > 0 && (target.crystalArmorShield || targetKs.some(ef => ef.shieldCcImmune))) || target.stance === 'gojo_wall';
      if (!shieldBlocked) {
        let setback = (this.hasAffix(target, 'aff_steady_focus') || target.casting.skill?.steadyCastPushback || target.casting.skill?.steadyCastHalvePushback) ? 40 : 80;
        if (this.hasPersonality(target, '巋然不動')) setback = Math.round(setback * 0.75);
        target.ctb += setback;
        const isTgtSpell = target.casting.skill?.kind === 'offensive_spell' || target.casting.skill?.kind === 'utility_spell';
        this.addPopup(target, `${isTgtSpell ? '詠唱' : '蓄力'}退條 +${setback}`, '#ffa940');
      }
    }

    // Affix【盾反架勢】: On successful physical block, counter-attack melee attacker for 60% phys_atk
    if (physBlocked && !isRanged && !skill.isCounter && target.alive && actor.alive && this.hasAffix(target, 'aff_block_counter')) {
      const cntDmg = Math.max(10, Math.round(target.derived.phys_atk * 0.60 * (100 / (100 + Math.max(0, actor.derived.phys_def)))));
      this.applyRawDamage(actor, cntDmg, `盾反 -${cntDmg}`, '#ffd666', target);
      this.log(`🛡️ ${target.name} 格擋成功並觸發【盾反架勢】，反擊 ${actor.name} 造成 ${cntDmg} 物理傷害！`);
    }

    // Affix【磐石護勢】: Immune to next stance_break effect (4-cycle CD)
    if (target.alive && target.stance && skill.stance_break) {
      if (this.hasAffix(target, 'aff_stance_aegis') && (target.stanceAegisReadyCycle || 0) <= this.cycleNum) {
        target.stanceAegisReadyCycle = this.cycleNum + 4;
        this.addPopup(target, '磐石護勢!', '#91d5ff');
        this.log(`🛡️ ${target.name} 觸發【磐石護勢】免疫本次【破勢】拆勢（冷卻 4 輪）！`);
      } else {
        target.stance = null;
        this.addPopup(target, '破勢!', '#ffa940');
      }
    }

    // 423【迅猛連擊】: Melee crit or kill removes CTB AP backswing
    if (!isRanged && (crit || !target.alive) && this.hasKeystone(actor, 'ks_str_agi')) {
      actor.quickExitReady = true;
    }

    // 423【殉道聖光】: Store 25% of direct damage taken into martyrPool (cap 30% maxHp)
    if (target.alive && this.hasKeystone(target, 'ks_con_cha')) {
      target.martyrPool = Math.min(Math.round(target.maxHp * 0.30), (target.martyrPool || 0) + Math.round(finalDmg * 0.25));
    }

    // Post-hit keystone & affix triggers
    for (const ef of actorKs) {
      if (isSpell && ef.spellPull) actor.ctb = Math.max(0, actor.ctb - ef.spellPull);
      if (ef.critPull && (crit || !target.alive)) actor.ctb = Math.max(0, actor.ctb - ef.critPull);
    }
    for (const ef of targetKs) {
      if (target.alive && ef.hitPull && target.hitPullAccum < 240) {
        target.ctb = Math.max(0, target.ctb - ef.hitPull);
        target.hitPullAccum += ef.hitPull;
        target.counterEmpowered = true;
      }
    }

    if (target.alive) {
      // Affix【勢大力沉】: Hitting charging/casting foe applies tempo_broken (-25% speed for 2 actions)
      if ((target.charging || target.casting) && this.hasAffix(actor, 'aff_tempo_breaker')) {
        target.tempoBroken = 2;
        this.addPopup(target, '氣機受挫!', '#ffa940');
      }
      // Affix【破影一擊】: Flank/rear hit adds +100 stagger
      if (fMult >= 1.3 && this.hasAffix(actor, 'aff_shadow_break')) {
        target.ctb += 100;
        this.addPopup(target, '破影失衡!', '#ffa940');
      }
      // 423【寒冬】: Hitting frosted enemy triggers Freeze via deterministic cc_adapt
      if (target.frost > 0 && this.hasKeystone(actor, 'ks_per_mag')) {
        if (this.applyHardControl(actor, target, 'magic', 'freeze', 1)) {
          this.addPopup(target, '寒冬冰凍!', '#91d5ff');
          this.log(`🧊 ${actor.name} 觸發【寒冬】將 ${target.name} 凍結！`);
        }
      }
      if (skill.stun_turns > 0 && target.alive) {
        if (this.applyHardControl(actor, target, isSpell ? 'magic' : 'phys', 'stun', skill.stun_turns, !!skill.use_con_apply)) {
          this.addPopup(target, `暈眩 ${skill.stun_turns}輪!`, '#ffd666');
          this.log(`💫 ${actor.name}【${skill.name}】震暈了 ${target.name}（${skill.stun_turns} 輪）！`);
        }
      }
      if (skill.heavyFrostSlow && target.alive) {
        target.slowTurns = Math.max(target.slowTurns || 0, 2);
        target.slowPct = Math.max(target.slowPct || 0, 50);
        this.addPopup(target, '寒足封步 -50%!', '#38bdf8');
      }
      // 409【代罪羔羊】質變【萬罪承身】: 全隊友軍負面異常 100% 轉移給施法者承擔
      const sinBearer = this.units.find(g => g.alive && g.faction === target.faction && g.id !== target.id && g.scapegoatActive && g.scapegoatTakeAilments);
      const ailTgt = sinBearer || target;
      if (sinBearer && (skill.frost_turns || skill.burn_turns || skill.bleed_turns || skill.poison_stacks)) {
        this.addPopup(sinBearer, '萬罪承身!', '#f59e0b');
      }
      if (!(ailTgt.ailmentImmuneTurns > 0)) {
        if (skill.frost_turns) {
          ailTgt.frost = Math.max(ailTgt.frost, skill.frost_turns);
        }
        if (skill.burn_turns) {
          ailTgt.burn = Math.max(ailTgt.burn, skill.burn_turns);
          this.animQueue.push({ type: 'vfx', shape: 'impact_drop', fromCol: ailTgt.col, fromRow: ailTgt.row, toCol: ailTgt.col, toRow: ailTgt.row, color: '#ff7a45', size: 0.9 });
        }
        if (skill.bleed_turns || (skill.flank_bleed_turns && fMult >= 1.3)) {
          ailTgt.bleed = Math.max(ailTgt.bleed, skill.bleed_turns || skill.flank_bleed_turns);
          ailTgt.bleedPower = Math.max(ailTgt.bleedPower || 0, actor.derived.phys_atk);
        }
        if (skill.poison_stacks) {
          const unitDmg = 6 + Math.round(Math.max(actor.baseStats.AGI || 0, actor.baseStats.MAG || 0) * 0.15);
          const flankBonus = (skill.id === 'sk_403_1' && fMult >= 1.3) ? 1 : 0;
          ailTgt.poison = Math.min(10, ailTgt.poison + skill.poison_stacks + flankBonus);
          ailTgt.poisonUnitDmg = Math.max(ailTgt.poisonUnitDmg || 0, unitDmg);
          this.animQueue.push({ type: 'vfx', shape: 'curse_sigil', fromCol: ailTgt.col, fromRow: ailTgt.row, toCol: ailTgt.col, toRow: ailTgt.row, color: '#b37feb', size: 1.0 });
        }
      }
      const formExt = this.hasAffix(actor, 'aff_formation_extend') ? 1 : 0;
      if (skill.armorBreakSelfPullCtb > 0 && wasArmorBroken && actor.alive) {
        actor.ctb = Math.max(0, actor.ctb - skill.armorBreakSelfPullCtb);
        this.addPopup(actor, `破甲追擊 -${skill.armorBreakSelfPullCtb}!`, '#ffd666');
      }
      if (skill.armor_break_turns) {
        target.armorBreak = Math.max(target.armorBreak, skill.armor_break_turns + formExt);
        target.armorBreakPct = Math.max(target.armorBreakPct || 25, skill.armorBreakPct || 25);
      }
      if (skill.grievous_turns) {
        target.grievous = Math.max(target.grievous || 0, skill.grievous_turns);
        this.addPopup(target, '重傷 -50%療!', '#cf1322');
      }
      if (skill.mag_def_break_turns) {
        target.magDefBreak = Math.max(target.magDefBreak || 0, skill.mag_def_break_turns + formExt);
        this.addPopup(target, '蝕抗 -25%魔防!', '#b37feb');
      }
      if (skill.slow_pct) { target.slowPct = skill.slow_pct; target.slowTurns = (skill.slow_turns || 2) + formExt; }
      if (skill.stagger || (skill.bleed_stagger && target.bleed > 0)) {
        const stg = skill.stagger || skill.bleed_stagger;
        this.applyStagger(target, stg, '失衡!');
        if (this.hasKeystone(actor, 'ks_con_agi') && actor.absorbPullAccum < 400) {
          actor.ctb = Math.max(0, actor.ctb - 100);
          actor.absorbPullAccum += 100;
        }
        this.triggerMomentumWave(actor, target);
      }
      target.hitCycle = this.cycleNum;
      // 419【炎鎧魔劍】melee burn
      if (!isRanged && actor.flameBladeTurns > 0) target.burn = Math.max(target.burn || 0, 2);
      // Race Traits【狂躁傳染】(basic -> Grievous 1t) &【干擾魔頻】(hit casting -> +60 CTB)
      if (actor.race_trait === '狂躁傳染' && skill.kind === 'basic_attack' && target.alive) {
        target.grievous = Math.max(target.grievous || 0, 1);
      }
      if (actor.race_trait === '干擾魔頻' && target.alive && target.casting) {
        target.ctb += 60;
        this.addPopup(target, '干擾魔頻 +60!', '#ff7875');
      }
      // Elite Signature【六眼術式感知】(五條狗): Hit charging/casting -> +60 CTB & recover +10 MP
      if (actor.race_trait === '六眼術式感知' && target.alive && (target.casting || target.charging)) {
        target.ctb += 60;
        actor.curMp = Math.min(actor.maxMp || actor.derived?.max_mp || 200, (actor.curMp || 0) + 10);
        this.addPopup(target, '六眼干擾 +60!', '#91d5ff');
      }
      // Monster Variant Hit Hooks (Thorns, Leech, Poison, Stagger, Nervous Pull, Scream)
      const aveHit = actor.variant?.effect;
      const tveHit = target.variant?.effect;
      if (aveHit === 'melee_leech_12' && !isRanged && finalDmg > 0 && actor.alive) {
        const leech = Math.max(1, Math.round(finalDmg * 0.12));
        actor.hp = Math.min(actor.maxHp, actor.hp + leech);
      }
      if (aveHit === 'basic_poison' && skill.kind === 'basic_attack' && target.alive) {
        target.poison = Math.min(3, (target.poison || 0) + 1);
      }
      if (aveHit === 'ranged_stagger_40' && isRanged && target.alive) {
        target.ctb += 40;
      }
      if (aveHit === 'sig_flank_grievous' && fMult >= 1.3 && target.alive) {
        target.grievous = Math.max(target.grievous || 0, 1);
      }
      if (tveHit === 'thorn_12' && !isRanged && finalDmg > 0 && actor.alive) {
        const refDmg = Math.max(4, Math.round(finalDmg * 0.12));
        this.applyRawDamage(actor, refDmg, `荊棘 -${refDmg}`, '#faad14', target);
      }
      if (tveHit === 'sig_hit_pull_40' && finalDmg > 0 && target.alive) {
        target.ctb = Math.max(0, target.ctb - 40);
      }
      if (tveHit === 'sig_scream_stagger' && !isRanged && actor.alive && (target.screamUsed || 0) < 2) {
        target.screamUsed = (target.screamUsed || 0) + 1;
        actor.ctb += 80;
        this.addPopup(actor, '尖叫失衡 +80!', '#ff7875');
      }
      // 411【磁極雙星】: Bind target (Pole A) + nearest second foe within 3 hexes (Pole B)
      if (!isAoeSplash && skill.id === 'sk_411_4' && target.alive) {
        const poleB = this.units
          .filter(f => f.alive && f.faction !== actor.faction && f.id !== target.id && hexDistance(target.coord, f.coord) <= 3)
          .sort((a, b) => hexDistance(target.coord, a.coord) - hexDistance(target.coord, b.coord))[0];
        if (poleB) {
          actor.magneticLink = { aId: target.id, bId: poleB.id, expiresCycle: this.cycleNum + 2, repel: !!skill.magneticRepel };
          this.addPopup(target, skill.magneticRepel ? '🧲 同極A!' : '🧲 A極!', '#38bdf8');
          this.addPopup(poleB, skill.magneticRepel ? '🧲 同極B!' : '🧲 B極!', '#ec4899');
          this.log(`🧲 ${actor.name} 以【磁極雙星${skill.magneticRepel ? '・同極互斥' : ''}】將 ${target.name} 與 ${poleB.name} 綁定磁力連結（2 輪）！`);
        }
      }
      // 414【先知溯時】when triggered via offensive fallback: anchor lowest-HP ally
      if (!isAoeSplash && skill.id === 'sk_414_4') {
        const ally = this.units.filter(a => a.alive && a.faction === actor.faction).sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
        if (ally) {
          actor.timeAnchor = { targetId: ally.id, coord: ally.coord, col: ally.col, row: ally.row, hp: ally.hp, mp: ally.curMp };
          this.addPopup(ally, '⏳ 時間錨點!', '#87e8de');
        }
      }
      // 403【追殺印記】& 411【奔雷閃】: delayed teleport mark (or 質變【閃雷】instant blink behind/adjacent to target + radius-1 thunder blast + CD reset on kill!)
      if (!isAoeSplash && skill.id === 'sk_411_1' && skill.instantThunderBlink && actor.alive) {
        const behindDir = ((target.facing ?? 0) + 3) % 6;
        const candDirs = [behindDir, (behindDir + 1) % 6, (behindDir + 5) % 6, (behindDir + 2) % 6, (behindDir + 4) % 6, (behindDir + 3) % 6];
        const occ = this.getOccupiedKeys(actor.id);
        let landTile = null;
        for (const di of candDirs) {
          const d = HEX_DIRS[di];
          const bCoord = { q: target.coord.q + d.q, r: target.coord.r + d.r, s: target.coord.s + d.s };
          const bk = coordKey(bCoord);
          const bt = this.map.tiles.get(bk);
          if (bt && bt.terrain !== 'wall' && !occ.has(bk)) { landTile = bt; break; }
        }
        if (landTile) {
          const fc = actor.col, fr = actor.row;
          actor.coord = { ...landTile.coord }; actor.col = landTile.col; actor.row = landTile.row;
          this.animQueue.push({ type: 'vfx', shape: 'shadow_dash', fromCol: fc, fromRow: fr, toCol: landTile.col, toRow: landTile.row, color: '#38bdf8', color2: '#fef08a', size: 1.25, duration: 14 });
          this.animQueue.push({ type: 'vfx', shape: 'lightning_bolt', fromCol: landTile.col, fromRow: landTile.row, toCol: target.col, toRow: target.row, color: '#0284c7', color2: '#fef9c3', size: 1.35, duration: 16 });
        }
        if (!target.alive) {
          actor.cds['sk_411_1'] = 0;
          this.addPopup(actor, '⚡閃雷重置CD!', '#fde047');
        }
      } else if (!isAoeSplash && (skill.id === 'sk_403_2' || skill.id === 'sk_411_1') && target.alive) {
        actor.pendingTeleport = { kind: skill.id === 'sk_411_1' ? 'thunder' : 'stalk', targetId: target.id };
        this.addPopup(target, skill.id === 'sk_411_1' ? '⚡ 雷印!' : '🎯 追殺印記!', '#b37feb');
      }
      // 408【大地抓握】: apply 2 turns Root via deterministic applyHardControl (+ 質變【地脈汲取】)
      if (skill.id === 'sk_408_3' && target.alive) {
        if (this.applyHardControl(actor, target, 'magic', 'root', 2)) {
          target.earthGraspTurns = 2;
          if (skill.earthDrainLink) {
            target.earthDrainBy = actor.id;
            this.addPopup(target, '🪨地脈汲取 定身2輪!', '#fbbf24');
          } else {
            this.addPopup(target, '🪨 定身 2 輪!', '#d48806');
          }
        }
      }
      // 408【隕星】質變【雙星連墜】: 第二顆高密度隕星補砸
      if (!isAoeSplash && skill.id === 'sk_408_2' && skill.twinMeteor && target.alive) {
        this.executeAttack(actor, target, { ...skill, ap: 0, mp: 0, cd: 0, aoe_radius: 0, meteor_depress: false, twinMeteor: false }, true);
      }
      // 416【梯雲蹤】: leap to open tile adjacent to target & stagger nearby foes
      if (!isAoeSplash && skill.id === 'sk_416_3' && actor.alive) {
        const occ = this.getOccupiedKeys(actor.id);
        let land = null;
        for (const d of HEX_DIRS) {
          const alt = { q: target.coord.q + d.q, r: target.coord.r + d.r, s: target.coord.s + d.s };
          const at = this.map.tiles.get(coordKey(alt));
          if (at && at.terrain !== 'wall' && !occ.has(coordKey(alt))) { land = alt; break; }
        }
        if (land) this.moveUnit(actor, land, occ);
        for (const nf of this.units.filter(f => f.alive && f.faction !== actor.faction && hexDistance(actor.coord, f.coord) <= 1)) {
          nf.ctb += 60;
        }
      }
      // 415【厄語蝕心】: 施加【蝕抗】【虛弱】【破魔】（+異常延時），基礎延長既有異常 +1 輪，強化【威懾斷詠】依魅力差打斷詠唱
      if (skill.id === 'sk_415_3' && target.alive) {
        const dDur = 2 + (skill.debuffDurBonus || 0);
        target.weaken = Math.max(target.weaken || 0, dDur);
        target.resShred = Math.max(target.resShred || 0, dDur);
        target.magDefBreakTurns = Math.max(target.magDefBreakTurns || 0, dDur);
        if (!skill.curseStackDmgBonus) {
          if (target.poison > 0) target.poison++;
          if (target.bleed > 0) target.bleed++;
          if (target.burn > 0) target.burn++;
          if (target.frost > 0) target.frost++;
          if (target.armorBreak > 0) target.armorBreak++;
          if (target.vulnerable > 0) target.vulnerable++;
        }
        this.addPopup(target, `蝕抗/虛弱 ${dDur}輪!`, '#c084fc');
        if (skill.chaInterruptCast && target.casting) {
          const dCha = (actor.effectiveStats?.CHA || actor.baseStats?.CHA || 30) - (target.effectiveStats?.CHA || target.baseStats?.CHA || 30);
          const pct = Math.max(0, Math.min(100, dCha * 2.5));
          if (pct >= 100 || this.rollChance(pct, actor, true)) {
            target.casting = null;
            this.addStagger(target, 100);
            this.addPopup(target, '🔮威懾斷詠!', '#f472b6');
            this.log(`🔮 ${actor.name}【威懾斷詠】強制打斷 ${target.name} 的詠唱並附加【失衡 +100】！`);
          }
        }
      }
      // 418【裂脈斷生斬】: 2(+1) turns Grievous (-50% heal) + 3(+1) turns Bleed + 質變【血燃狂奔】
      if (skill.id === 'sk_418_3') {
        const gDur = 2 + (skill.debuffDurBonus || 0);
        const bDur = 3 + (skill.debuffDurBonus || 0);
        target.grievous = Math.max(target.grievous || 0, gDur);
        target.grievousLeechBy = actor.id;
        target.bleed = Math.max(target.bleed || 0, bDur);
        target.bleedPower = Math.max(target.bleedPower || 0, actor.derived.phys_atk);
        this.addPopup(target, `重傷${gDur}輪/流血${bDur}輪!`, '#cf1322');
        if (skill.bloodRushFrenzy && actor.alive) {
          actor.bloodRushTurns = 2;
          actor.bloodRushStacks = Math.min(5, (actor.bloodRushStacks || 0) + 2);
          this.addPopup(actor, `🔥血燃狂奔 +${actor.bloodRushStacks * 15}%近傷!`, '#ef4444');
        }
      }
      // 404【獵人印記】: reveal stealth & apply Vulnerable (+20% dmg taken, 2 turns)
      if (skill.id === 'sk_404_3') {
        target.stealth = 0;
        target.vulnerable = Math.max(target.vulnerable || 0, 2);
        target.vulnPct = Math.max(target.vulnPct || 0, 20);
        this.addPopup(target, '獵人印記 +20%易傷!', '#ff7875');
      }
      // 410【疾風後跳射】: 預設後撤 2 格；質變【翻越突襲】翻越至目標正背後 1 格＋下次背擊 +20%；強化【疾風閃身】閃避 +20%；【輕盈收招】後搖減半
      if (!isAoeSplash && skill.id === 'sk_410_3' && actor.alive) {
        if (skill.lightRecovery) actor.lightRecoveryThisTurn = true;
        if (skill.dodgeBuffPct > 0) {
          actor.tempDodgeBonus = Math.max(actor.tempDodgeBonus || 0, skill.dodgeBuffPct);
          this.addPopup(actor, `疾風閃身 +${skill.dodgeBuffPct}%閃避`, '#2dd4bf');
        }
        if (skill.vaultBehindBackstab) {
          const dirIdx = hexDirectionIndex(actor.coord, target.coord);
          const d = HEX_DIRS[dirIdx];
          const behind = { q: target.coord.q + d.q, r: target.coord.r + d.r, s: target.coord.s + d.s };
          const bt = this.map.tiles.get(coordKey(behind));
          if (bt && bt.terrain !== 'wall' && !this.getUnitAt(coordKey(behind))) {
            const fc = actor.col, fr = actor.row;
            actor.coord = { ...behind }; actor.col = bt.col; actor.row = bt.row;
            this.animQueue.push({ type: 'vfx', shape: 'shadow_dash', fromCol: fc, fromRow: fr, toCol: bt.col, toRow: bt.row, color: '#2dd4bf', color2: '#ccfbf1', size: 1.15, duration: 15 });
            actor.vaultBackstabBonus = 0.20;
            this.addPopup(actor, '翻越突襲 背擊+20%!', '#2dd4bf');
          }
        } else {
          const backDir = (hexDirectionIndex(actor.coord, target.coord) + 3) % 6;
          this.applyKnockback(actor, backDir, 2, actor, true);
        }
      }
      // 410【凌空射擊】: 質變【蒼鷹鎖殺】連射 2 發 0.65x（合計 3 發 1.95x）；質變【銷聲匿跡】落地潛行 1 輪＋高台 +2 步；強化【斬殺激勵】擊殺拉條 -100
      if (!isAoeSplash && skill.id === 'sk_410_4' && actor.alive) {
        if (skill.hawkTripleBarrage && target.alive) {
          for (let h = 0; h < 2; h++) {
            if (!target.alive) break;
            this.executeAttack(actor, target, { ...skill, ap: 0, mp: 0, cd: 0, hawkTripleBarrage: false, isCounter: true }, true);
          }
        }
        if (skill.vanishOnLand) {
          actor.stealth = Math.max(actor.stealth || 0, 1);
          const curT = this.map.tiles.get(coordKey(actor.coord));
          if (curT && (curT.height || 0) >= 1) {
            actor.movePoints = (actor.movePoints || 0) + 2;
            this.addPopup(actor, '銷聲匿跡 潛行+2步!', '#0ea5e9');
          } else {
            this.addPopup(actor, '銷聲匿跡 潛行!', '#0ea5e9');
          }
        }
      }
      if (skill.killPullCtb > 0 && !target.alive && actor.alive && !actor.killPullUsedThisTurn) {
        actor.killPullUsedThisTurn = true;
        actor.ctb = Math.max(0, actor.ctb - skill.killPullCtb);
        this.addPopup(actor, `斬殺激勵 -${skill.killPullCtb}!`, '#ffd666');
      }
      // 416【過肩摔】: throw adjacent foe to 1 hex behind caster (or 質變【人肉拋射】3 hexes forward + 1-ring AoE) with wall/unit collision & bleed displacement
      if (skill.id === 'sk_416_1' && actor.alive) {
        if (skill.lightRecovery) actor.lightRecoveryThisTurn = true;
        const stagAmt = 100 + (skill.heavyStaggerBonus || 0);
        if (hexDistance(actor.coord, target.coord) <= 1 && this.applyDisplacementControl(actor, target, 'phys')) {
          if (skill.humanProjectile) {
            const fwdDir = hexDirectionIndex(actor.coord, target.coord);
            const d = HEX_DIRS[fwdDir];
            let landCoord = target.coord;
            let landTile = this.map.tiles.get(coordKey(landCoord));
            for (let s = 1; s <= 3; s++) {
              const nxt = { q: target.coord.q + d.q * s, r: target.coord.r + d.r * s, s: target.coord.s + d.s * s };
              const nt = this.map.tiles.get(coordKey(nxt));
              if (!nt || nt.terrain === 'wall') break;
              if (!this.getUnitAt(coordKey(nxt))) { landCoord = nxt; landTile = nt; }
            }
            if (landTile) {
              const fc = target.col, fr = target.row;
              target.coord = { ...landCoord }; target.col = landTile.col; target.row = landTile.row;
              this.animQueue.push({ type: 'knockback', unitId: target.id, fromCol: fc, fromRow: fr, toCol: landTile.col, toRow: landTile.row, collided: true });
              this.animQueue.push({ type: 'vfx', shape: 'impact_drop', fromCol: fc, fromRow: fr, toCol: landTile.col, toRow: landTile.row, color: '#d97706', color2: '#fef3c7', size: 1.35, duration: 20, subShape: 'shockwave', subSize: 1.1 });
            }
            const colDmg = Math.max(20, Math.round((actor.derived?.phys_atk || 100) * 0.45));
            const aoeFoes = this.units.filter(f => f.alive && f.faction !== actor.faction && hexDistance(target.coord, f.coord) <= 1);
            for (const af of aoeFoes) {
              this.applyRawDamage(af, colDmg, `人肉拋砸 -${colDmg}`, '#f59e0b', actor);
              this.addStagger(af, stagAmt, actor);
            }
            this.log(`🤼 ${actor.name}【過肩摔・人肉拋射】將 ${target.name} 拋砸落點，波及 ${aoeFoes.length} 名敵軍並附加【失衡 +${stagAmt}】！`);
          } else {
            const behindDir = (hexDirectionIndex(actor.coord, target.coord) + 3) % 6;
            const d = HEX_DIRS[behindDir];
            const dst = { q: actor.coord.q + d.q, r: actor.coord.r + d.r, s: actor.coord.s + d.s };
            const dt = this.map.tiles.get(coordKey(dst));
            const blk = dt ? this.getUnitAt(coordKey(dst)) : null;
            if (dt && dt.terrain !== 'wall' && !blk) {
              const fc = target.col, fr = target.row;
              target.coord = dst; target.col = dt.col; target.row = dt.row;
              this.animQueue.push({ type: 'knockback', unitId: target.id, fromCol: fc, fromRow: fr, toCol: dt.col, toRow: dt.row, collided: false });
              this.addPopup(target, '過肩摔!', '#ffa940');
            } else {
              const colDmg = Math.max(20, Math.round((actor.derived?.phys_atk || 100) * 0.40));
              this.applyRawDamage(target, colDmg, blk ? `摔撞 -${colDmg}` : `摔牆 -${colDmg}`, '#ff7875', actor);
              this.addStagger(target, stagAmt, actor);
              if (blk && blk.alive && blk.faction !== actor.faction) {
                const bDmg = Math.max(15, Math.round((actor.derived?.phys_atk || 100) * 0.30));
                this.applyRawDamage(blk, bDmg, `遭摔撞 -${bDmg}`, '#ff7875', actor);
                this.addStagger(blk, stagAmt, actor);
              }
              this.log(`🤼 ${actor.name}【過肩摔】將 ${target.name} 狠砸${blk ? `向 ${blk.name}` : '在牆壁上'}，附加【失衡 +${stagAmt}】！`);
            }
            if (target.alive && target.bleed > 0) {
              const bDmg = Math.max(8, Math.round((target.bleedPower || 60) * 0.25));
              this.applyRawDamage(target, bDmg, `摔落流血 -${bDmg}`, '#ff4d4f', actor);
            }
          }
        }
      }
      // 416【雲手牽引】: swap coordinates with adjacent foe + stagger + enter《太極架式》
      if (skill.id === 'sk_416_2' && hexDistance(actor.coord, target.coord) <= 1 && actor.alive) {
        const stagAmt = 100 + (skill.heavyStaggerBonus || 0);
        if (this.applyDisplacementControl(actor, target, 'phys')) {
          const ac = actor.coord, acol = actor.col, arow = actor.row;
          actor.coord = target.coord; actor.col = target.col; actor.row = target.row;
          target.coord = ac; target.col = acol; target.row = arow;
          if (target.bleed > 0) {
            const bDmg = Math.max(8, Math.round((target.bleedPower || 60) * 0.25));
            this.applyRawDamage(target, bDmg, `換位流血 -${bDmg}`, '#ff4d4f', actor);
          }
        }
        this.addStagger(target, stagAmt, actor);
        this.addPopup(target, `陰陽失衡 +${stagAmt}!`, '#94a3b8');
        actor.stance = 'taiji';
        this.addPopup(actor, '☯️太極架式!', '#94a3b8');
      }
      // 419【炎鎧魔劍】質變【炎鎧震爆】: Shield broken -> 1-ring fire blast
      if (target.flameArmorBurstActive && prevShield > 0 && (target.shield || 0) <= 0 && target.alive) {
        target.flameArmorBurstActive = false;
        const bDmg = Math.max(25, Math.round((target.derived?.mag_atk || 100) * 0.85));
        this.animQueue.push({ type: 'vfx', shape: 'fire_bloom', fromCol: target.col, fromRow: target.row, toCol: target.col, toRow: target.row, color: '#ea580c', color2: '#fef08a', size: 1.4, duration: 20 });
        for (const nf of this.units.filter(f => f.alive && f.faction !== target.faction && hexDistance(target.coord, f.coord) <= 1)) {
          this.applyRawDamage(nf, bDmg, `🔥炎鎧震爆 -${bDmg}`, '#ea580c', target);
        }
        this.log(`🔥 ${target.name} 炎鎧護盾碎裂，觸發【炎鎧震爆】震傷周圍 1 環敵軍！`);
      }
      // 417【無畏突進】強化【反震】: 堅守期間記錄受擊傷；下次主動攻擊命中附加 30% 反震真傷
      if (!skill.isCounter && target.alive && target.stance === 'guard' && target.guardCounterStoreActive && finalDmg > 0) {
        const cap = Math.round((target.maxHp || 1000) * 0.40);
        target.guardCounterStored = Math.min(cap, (target.guardCounterStored || 0) + finalDmg);
      }
      if (!isAoeSplash && !skill.isCounter && actor.alive && (actor.guardCounterStored || 0) > 0 && target.alive) {
        const bonusTrue = Math.max(10, Math.round(actor.guardCounterStored * 0.30));
        actor.guardCounterStored = 0;
        actor.guardCounterStoreActive = false;
        this.applyRawDamage(target, bonusTrue, `🛡️反震真傷 -${bonusTrue}`, '#f97316', actor);
      }
      // 417【十字連斬】: 基礎兩段連斬（第二段殘血處決）；質變【斷盾重劈】碎盾暈眩 1 輪；強化【處決回氣】擊殺回 +1 AP
      if (skill.id === 'sk_417_3') {
        if (skill.shieldShatterCleave && prevShield > 0 && (target.shield || 0) <= 0 && target.alive) {
          if (this.applyHardControl(actor, target, 'phys', 'stun', 1)) {
            this.addPopup(target, '🛡️斷盾暈眩 1輪!', '#fb923c');
          }
        }
        if (!isAoeSplash && !skill.shieldShatterCleave && target.alive && actor.alive) {
          this.executeAttack(actor, target, { ...skill, ap: 0, mp: 0, cd: 0 }, true);
        }
        if (!target.alive && skill.killRefundAp > 0 && actor.alive) {
          actor.ap = Math.min(8, (actor.ap || 0) + skill.killRefundAp);
          this.addPopup(actor, `處決回氣 +${skill.killRefundAp}AP!`, '#ffd666');
        }
      }
      // 416【太極架式】受擊化勁反施【失衡 +100】後解除 & 【八卦陣・肉身反震】依起勢層數常駐反傷
      if (!skill.isCounter && target.alive && target.stance === 'taiji') {
        target.stance = null;
        this.addStagger(actor, 100, target);
        this.addPopup(actor, '☯️太極化勁 失衡+100!', '#94a3b8');
        this.log(`☯️ ${target.name}《太極架式》化勁卸傷 30%，反震 ${actor.name}【失衡 +100】！`);
      }
      if (!skill.isCounter && target.alive && target.baguaFleshReflectMode && (target.qiShiStacks || 0) > 0 && finalDmg > 0) {
        const refPct = Math.min(0.80, target.qiShiStacks * 0.08);
        const refDmg = Math.max(10, Math.round(finalDmg * refPct));
        this.applyRawDamage(actor, refDmg, `☯️肉身反震 -${refDmg}`, '#facc15', target);
        this.log(`☯️ ${target.name}【肉身反震】(${target.qiShiStacks}層) 返還 ${refDmg} 傷害給 ${actor.name}！`);
      }
      // 418【鉤索鎖鏈】: STR >= target STR pulls foe adjacent; STR < target STR (or immovable) zips actor adjacent to foe!
      if (skill.id === 'sk_418_1' && hexDistance(actor.coord, target.coord) > 1 && actor.alive && target.alive) {
        const aStr = actor.effectiveStats?.STR || actor.baseStats?.STR || 50;
        const tStr = target.effectiveStats?.STR || target.baseStats?.STR || 50;
        if (aStr >= tStr && this.applyDisplacementControl(actor, target, 'phys')) {
          const pullDir = hexDirectionIndex(target.coord, actor.coord);
          this.applyKnockback(target, pullDir, hexDistance(actor.coord, target.coord) - 1, actor, true);
          this.addPopup(target, '⛓️鉤索拉近!', '#ffa940');
        } else {
          const occ = this.getOccupiedKeys(actor.id);
          const approachDir = hexDirectionIndex(target.coord, actor.coord);
          const dirs = [approachDir, (approachDir + 1) % 6, (approachDir + 5) % 6, (approachDir + 2) % 6, (approachDir + 4) % 6, (approachDir + 3) % 6];
          for (const di of dirs) {
            const d = HEX_DIRS[di];
            const c = { q: target.coord.q + d.q, r: target.coord.r + d.r, s: target.coord.s + d.s };
            const ct = this.map.tiles.get(coordKey(c));
            if (ct && ct.terrain !== 'wall' && !occ.has(coordKey(c))) {
              const fc = actor.col, fr = actor.row;
              actor.coord = { ...ct.coord }; actor.col = ct.col; actor.row = ct.row;
              this.animQueue.push({ type: 'move', unitId: actor.id, fromCol: fc, fromRow: fr, toCol: ct.col, toRow: ct.row });
              this.addPopup(actor, '⛓️反向飛撲!', '#f97316');
              break;
            }
          }
        }
      }
      // 402【卸力】: 質變【蓄勢震波】取消單體反擊並蓄存未減傷前之原始受擊傷害；一般版反擊近身敵人（背水一戰半血以下反擊 +25%）
      if (!skill.isCounter && target.alive && target.stance === 'deflect') {
        if (target.deflectShockwave) {
          const isDesp = target.deflectDesperate && target.hp / Math.max(1, target.maxHp) <= 0.50;
          const deflectRatio = isDesp ? (0.75 * 0.75) : 0.75;
          const rawStored = Math.round(finalDmg / deflectRatio);
          target.deflectStoredDmg = (target.deflectStoredDmg || 0) + rawStored;
          this.addPopup(target, `蓄勢 +${rawStored}`, '#fadb14');
        } else {
          const nearFoe = hexDistance(target.coord, actor.coord) <= 1
            ? actor
            : this.units.find(f => f.alive && f.faction !== target.faction && hexDistance(target.coord, f.coord) <= 1);
          if (nearFoe) {
            const isDesp = target.deflectDesperate && target.hp / Math.max(1, target.maxHp) <= 0.50;
            const counterMult = isDesp ? 1.125 : 0.9;
            this.log(`🛡️ ${target.name}【卸力】${isDesp ? '（背水一戰）' : ''}順勢反擊 ${nearFoe.name}！`);
            this.executeAttack(target, nearFoe, { id: 'deflect_counter', name: '卸力反擊', kind: 'basic_attack', ap: 0, mp: 0, cd: 0, range: 1, mult: counterMult, isCounter: true }, true);
          }
        }
      }
      // Floor 2 Monster Signature Mechanics: m_gojo_blue (pull 1-ring), m_gojo_red (4-hex true-ray pierce), m_ltail_bind (root 1t)
      if (!isAoeSplash && skill.id === 'm_gojo_blue' && actor.alive) {
        for (const pf of this.units.filter(f => f.alive && f.faction !== actor.faction && f.id !== target.id && hexDistance(target.coord, f.coord) <= 1)) {
          this.applyKnockback(pf, hexDirectionIndex(pf.coord, target.coord), 1, actor, true);
        }
      }
      if (!isAoeSplash && skill.id === 'm_gojo_red' && actor.alive) {
        const ray = this.getRayTiles(actor.coord, target.coord, { maxDist: 4, halfWidth: 0.88, stopAtWall: true });
        for (const lf of this.units.filter(f => f.alive && f.faction !== actor.faction && f.id !== target.id && ray.tileKeys.has(coordKey(f.coord)))) {
          this.executeAttack(actor, lf, { ...skill, ap: 0, mp: 0, cd: 0, line: false }, true);
        }
      }
      // 【五條狗】赫紅斥力波・鎧甲引爆: 依目標物防 ×0.9 造成額外引爆魔傷並附加 2 輪【碎鎧】(物防 -50%)
      if ((skill.id === 'm_gojo_red' || skill.armor_detonate) && target.alive) {
        const detDmg = Math.max(20, Math.round((target.derived?.phys_def || 80) * 0.90));
        target.shatterArmorTurns = Math.max(target.shatterArmorTurns || 0, 2);
        this.applyRawDamage(target, detDmg, `💥鎧甲引爆 -${detDmg}`, '#ef4444', actor, false, isAoeSplash);
        this.addPopup(target, '碎鎧 -50%物防!', '#f97316');
      }
      if (skill.root_turns > 0 && target.alive) {
        this.applyHardControl(actor, target, 'phys', 'root', skill.root_turns);
      }
      // 421【懲戒射擊】質變【即時懲戒】: 敵方對自身以外友軍造成直接傷害時反射 1.15× 必中穿透彈＋失衡 +100（上限 3 次）
      if (!isAoeSplash && !skill.isCounter && finalDmg > 0 && actor.alive) {
        const punisher = this.units.find(a =>
          a.alive && a.faction === target.faction && a.id !== target.id &&
          a.stance === 'punish_stance' && (a.punishCharges || 0) > 0 &&
          hexDistance(a.coord, actor.coord) <= 7
        );
        if (punisher) {
          punisher.punishCharges--;
          if (punisher.punishCharges <= 0) punisher.stance = null;
          this.addPopup(punisher, '🎯即時懲戒!', '#dc2626');
          this.log(`🎯 ${punisher.name} 觸發【即時懲戒】反射必中穿透彈懲罰 ${actor.name}！`);
          this.executeAttack(punisher, actor, { id: 'sk_421_4', name: '即時懲戒', kind: 'attack_skill', ap: 0, mp: 0, cd: 0, range: 7, mult: 1.15, shieldBreakMult: punisher.punishShieldBreak || 1, isCounter: true }, true);
          if (actor.alive) this.addStagger(actor, 100, punisher);
        }
      }
      // 421【援護射擊】: allies in assist_fire stance fire free follow-up arrow (default 3/turn, unlimited under 火力傾瀉)
      if (!isAoeSplash && !skill.isCounter && target.alive) {
        const assister = this.units.find(a =>
          a.alive && a.faction === actor.faction && a.id !== actor.id &&
          a.stance === 'assist_fire' && (a.assistFireCount || 0) < (a.assistFireLimit || 3) &&
          hexDistance(a.coord, target.coord) <= 5
        );
        if (assister) {
          assister.assistFireCount = (assister.assistFireCount || 0) + 1;
          this.log(`🏹 ${assister.name} 觸發【援護射擊】同步補射 ${target.name}！`);
          this.executeAttack(assister, target, { id: 'assist_shot', name: '援護射擊', kind: 'basic_attack', ap: 0, mp: 0, cd: 0, range: 5, mult: 0.75, isCounter: true }, true);
        }
      }
      // 420【合擊號令】: 相鄰友軍（質變【全軍齊射】含遠程友軍）免費追加 1 次領導力增傷普攻；強化【破敵振奮】擊殺全員回 +1 AP；【號令威壓】附加易傷
      if (!isAoeSplash && skill.id === 'sk_420_1' && actor.alive) {
        if (skill.orderVulnTurns > 0 && target.alive) {
          target.vulnerable = Math.max(target.vulnerable || 0, skill.orderVulnTurns);
          target.vulnPct = Math.max(target.vulnPct || 0, 20);
          this.addPopup(target, '🚩號令易傷!', '#f59e0b');
        }
        const chaBonus = 1 + Math.min(0.30, (actor.effectiveStats?.CHA || actor.baseStats?.CHA || 40) * 0.0025);
        const helpers = this.units.filter(a => {
          if (!a.alive || a.faction !== actor.faction || a.id === actor.id || a.stun > 0) return false;
          const dist = hexDistance(a.coord, target.coord);
          if (dist <= 1) return true;
          if (skill.fullVolleyAssist && dist <= 6) return true;
          return false;
        });
        for (const h of helpers) {
          if (!target.alive) break;
          this.addPopup(h, '🚩合擊!', '#f59e0b');
          this.executeAttack(h, target, { id: 'basic_attack', name: '合擊普攻', kind: 'basic_attack', ap: 0, mp: 0, cd: 0, range: 6, mult: chaBonus, isCounter: true, is_followup: true }, true);
        }
        if (!target.alive && skill.killTeamApRefund > 0) {
          for (const member of [actor, ...helpers]) {
            if (member.alive) {
              member.ap = Math.min(8, (member.ap || 0) + skill.killTeamApRefund);
              this.addPopup(member, `破敵振奮 +${skill.killTeamApRefund}AP!`, '#ffd666');
            }
          }
        }
        this.log(`🚩 ${actor.name} 吹響【合擊號令】，${helpers.length} 名友軍協同補刀！`);
      }
      // 420【全軍出擊】質變【急促戰鼓】& 強化【旗開得勝】
      if (!isAoeSplash && finalDmg > 0) {
        const drumCmd = this.units.find(a => a.alive && a.faction === actor.faction && a.id !== actor.id && a.casting?.skill?.warDrumChargePull > 0);
        if (drumCmd) {
          drumCmd.ctb = Math.max(0, (drumCmd.ctb || 0) - drumCmd.casting.skill.warDrumChargePull);
          this.addPopup(drumCmd, `🥁戰鼓 -${drumCmd.casting.skill.warDrumChargePull}條`, '#f59e0b');
        }
      }
      if (!target.alive) {
        const flagCmd = this.units.find(a => a.alive && a.faction === actor.faction && a.bannerKillApActive && (a.bannerKillApCount || 0) < 2);
        if (flagCmd) {
          flagCmd.bannerKillApCount = (flagCmd.bannerKillApCount || 0) + 1;
          flagCmd.ap = Math.min(8, (flagCmd.ap || 0) + 1);
          this.addPopup(flagCmd, '🚩旗開得勝 +1AP!', '#ffd666');
        }
      }
      // 420【斬將奪旗】: 擊殺激勵 4 環友軍（質變【乘勝追擊】拉條 -150；質變【戰術鼓舞】2 輪增傷含未擊殺保底；強化【疾行號令】+2 步數）
      if (skill.id === 'sk_420_2') {
        if (!target.alive) {
          const pullAmt = skill.killTeamPullCtb || 50;
          for (const m of this.units.filter(a => a.alive && a.faction === actor.faction && hexDistance(actor.coord, a.coord) <= 4)) {
            m.curMp = Math.min(m.maxMp, m.curMp + 15);
            m.ctb = Math.max(0, m.ctb - pullAmt);
            if (skill.tacticalInspire) m.rallyTurns = Math.max(m.rallyTurns || 0, 2);
            if (skill.bannerMoveBonus > 0) m.bonusMoveSteps = (m.bonusMoveSteps || 0) + skill.bannerMoveBonus;
            this.addPopup(m, skill.killTeamPullCtb ? `🚩乘勝 -${pullAmt}條!` : '🚩奪旗激勵!', '#ffd666');
          }
          this.log(`🚩 ${actor.name}【斬將奪旗】斬殺目標，激勵 4 環友軍回魔並拉條 -${pullAmt}！`);
        } else if (skill.tacticalInspire) {
          const nearAlly = this.units
            .filter(a => a.alive && a.faction === actor.faction && a.id !== actor.id && hexDistance(actor.coord, a.coord) <= 5)
            .sort((a, b) => hexDistance(actor.coord, a.coord) - hexDistance(actor.coord, b.coord))[0] || actor;
          nearAlly.rallyTurns = Math.max(nearAlly.rallyTurns || 0, 2);
          if (skill.bannerMoveBonus > 0) nearAlly.bonusMoveSteps = (nearAlly.bonusMoveSteps || 0) + skill.bannerMoveBonus;
          this.addPopup(nearAlly, '🚩戰術鼓舞 2輪!', '#ffd666');
        }
      }
      // Ground Zone & Object deployments on attack skills (403 煙霧彈, 411 雷獄, 414 束縛陷阱, 415 鏡花水月, 418 裂地飛斧, 421 火力警告)
      if (!isAoeSplash) {
        if (skill.id === 'sk_403_3') {
          this.placeGroundZone(actor, 'smoke', target.coord, 1, 2, 1);
          this.log(`💨 ${actor.name} 投擲【煙霧彈】，展開半徑 1 環煙霧區（2 輪）！`);
        } else if (skill.id === 'sk_411_3') {
          const tDur = 2 + (skill.zoneDurBonus || 0);
          this.placeGroundZone(actor, 'thunder_jail', target.coord, 2, tDur, actor.derived.mag_atk);
          const tz = this.groundZones[this.groundZones.length - 1];
          if (tz) {
            tz.paralyze = !!skill.thunderParalyzeField;
            tz.staticShock = !!skill.thunderStaticShock;
          }
          this.log(`⚡ ${actor.name} 展開【雷獄】半徑 2 環雷爆地帶（${tDur} 輪${skill.thunderParalyzeField ? '、麻痺力場' : ''}${skill.thunderStaticShock ? '、高壓磁場' : ''}）！`);
        } else if (skill.id === 'sk_405_3') {
        const zRad = 1 + (skill.zoneRadiusBonus || 0);
        const zKind = skill.arcaneReverseZone ? 'arcane_reverse' : 'arcane_amp';
        this.placeGroundZone(actor, zKind, target.coord, zRad, 2, skill.arcaneReverseZone ? 0.20 : 0.25);
        const gz = this.groundZones[this.groundZones.length - 1];
        if (gz && skill.zoneMpDiscount > 0) gz.mpDiscount = skill.zoneMpDiscount;
        this.addPopup(target, skill.arcaneReverseZone ? '🔮奧術逆轉陣!' : '🔮奧術增幅陣!', skill.arcaneReverseZone ? '#f472b6' : '#a855f7');
        this.log(`🔮 ${actor.name} 展開【${skill.arcaneReverseZone ? '奧術逆轉陣' : '奧術增幅陣'}】（半徑 ${zRad} 環）！`);
      } else if (skill.id === 'sk_405_4') {
        const tk = coordKey(target.coord);
        const existIdx = this.groundObjects.findIndex(o => o.kind === 'crystal_wall' && o.faction === actor.faction && coordKey(o.coord) === tk);
        if (existIdx >= 0) {
          const broken = this.groundObjects.splice(existIdx, 1)[0];
          if (broken.explodeBreak || skill.crystalExplodeBreak) this.detonateCrystalWall(broken);
          else this.log(`💎 ${actor.name} 主動擊碎了 (${broken.col},${broken.row}) 的結晶壁壘！`);
        } else {
          const tile = this.map.tiles.get(tk);
          const unitThere = this.getUnitAt(tk);
          if (tile && tile.terrain !== 'wall' && !unitThere) {
            const myWalls = this.groundObjects.filter(o => o.kind === 'crystal_wall' && o.ownerId === actor.id);
            if (myWalls.length >= 3) {
              const oldest = myWalls[0];
              this.groundObjects = this.groundObjects.filter(o => o !== oldest);
              if (oldest.explodeBreak) this.detonateCrystalWall(oldest);
            }
            this.groundObjects.push({
              id: `cw_${actor.id}_${this.turnCount}`,
              kind: 'crystal_wall',
              ownerId: actor.id,
              faction: actor.faction,
              coord: { ...tile.coord },
              col: tile.col,
              row: tile.row,
              expiresCycle: this.cycleNum + 3 + (this.hasAffix(actor, 'aff_formation_extend') ? 1 : 0),
              explodeBreak: !!skill.crystalExplodeBreak,
              coverDr: skill.crystalCoverDr || 0,
            });
            this.addPopup(target, '💎結晶壁壘!', '#22d3ee');
            this.log(`💎 ${actor.name} 於 (${tile.col},${tile.row}) 立起【結晶壁壘】（持續 3 輪，阻擋通行${skill.crystalExplodeBreak ? '、碎裂晶爆破甲' : ''}${skill.crystalCoverDr ? '、周圍掩體 -15% 減傷' : ''}）！`);
          }
        }
      } else if (skill.id === 'sk_411_3') {
        const tDur = 2 + (skill.zoneDurBonus || 0);
        this.placeGroundZone(actor, 'thunder_jail', target.coord, 2, tDur, actor.derived.mag_atk);
        const tz = this.groundZones[this.groundZones.length - 1];
        if (tz) {
          tz.paralyze = !!skill.thunderParalyzeField;
          tz.staticShock = !!skill.thunderStaticShock;
        }
        this.addPopup(target, `⚡雷獄 ${tDur}輪!`, '#38bdf8');
        this.log(`⚡ ${actor.name} 展開【雷獄】半徑 2 環雷爆地帶（${tDur} 輪${skill.thunderParalyzeField ? '、麻痺力場' : ''}${skill.thunderStaticShock ? '、高壓磁場' : ''}）！`);
      } else if (skill.id === 'sk_411_4') {
        const poleA = target.id !== '__ground_anchor__'
          ? target
          : this.units.filter(f => f.alive && f.faction !== actor.faction).sort((a, b) => hexDistance(target.coord, a.coord) - hexDistance(target.coord, b.coord))[0];
        if (poleA) {
          const poleB = this.units
            .filter(f => f.alive && f.faction !== actor.faction && f.id !== poleA.id && hexDistance(poleA.coord, f.coord) <= 4)
            .sort((a, b) => hexDistance(poleA.coord, a.coord) - hexDistance(poleA.coord, b.coord))[0];
          if (poleB) {
            actor.magneticLink = { aId: poleA.id, bId: poleB.id, expiresCycle: this.cycleNum + 2, repel: !!skill.magneticRepel };
            poleA.magDefBreak = Math.max(poleA.magDefBreak || 0, 2);
            poleB.magDefBreak = Math.max(poleB.magDefBreak || 0, 2);
            this.animQueue.push({ type: 'vfx', shape: 'tether_link', fromCol: poleA.col, fromRow: poleA.row, toCol: poleB.col, toRow: poleB.row, color: '#ec4899', color2: '#38bdf8', size: 1.35, duration: 24, subShape: 'vortex_ring', subSize: 1.1 });
            this.addPopup(poleA, skill.magneticRepel ? '🧲同極A 破魔!' : '🧲A極 破魔!', '#38bdf8');
            this.addPopup(poleB, skill.magneticRepel ? '🧲同極B 破魔!' : '🧲B極 破魔!', '#ec4899');
            this.log(`🧲 ${actor.name} 以【磁極雙星${skill.magneticRepel ? '・同極互斥' : ''}】綁定 ${poleA.name} 與 ${poleB.name}（2 輪＋破魔）！`);
          } else {
            this.log(`🧲 ${actor.name} 施展【磁極雙星】，但 ${poleA.name} 周圍 4 格內沒有第 2 名敵軍可配對。`);
          }
        }
      } else if (skill.id === 'sk_413_2') {
        const tk = coordKey(target.coord);
        const tile = this.map.tiles.get(tk);
        if (tile && tile.terrain !== 'wall') {
          const pDur = 2 + (skill.zoneDurBonus || 0);
          this.groundObjects = this.groundObjects.filter(o => !(o.kind === 'ice_prism' && o.ownerId === actor.id));
          this.groundObjects.push({
            id: `prism_${actor.id}_${this.turnCount}`,
            kind: 'ice_prism',
            ownerId: actor.id,
            faction: actor.faction,
            coord: { ...tile.coord },
            col: tile.col,
            row: tile.row,
            expiresCycle: this.cycleNum + pDur,
            novaAoE: !!skill.prismNovaAoE,
          });
          this.addPopup(target, '❄️寒冰稜鏡!', '#38bdf8');
          this.log(`❄️ ${actor.name} 於 (${tile.col},${tile.row}) 立起【寒冰稜鏡】（${pDur} 輪${skill.prismNovaAoE ? '、廣域冰爆' : '、六芒折射'}）！`);
        }
      } else if (skill.id === 'sk_415_1') {
          this.placeGroundZone(actor, 'mirage_mist', target.coord, 1, 2, 1);
          this.log(`🌊 ${actor.name} 展開【鏡花水月】迷幻水霧（2 輪）！`);
        } else if (skill.id === 'sk_408_4') {
          // 408【一方通行】: 3-lane 6-hex straight earth-pulse!
          // Base: center lane -> H=+1 ('hill'), both flanking lanes -> H=0 ('plain')
          // Morph b1【裂谷斷崖】: center lane -> H=-2 ('canyon'), both flanking lanes -> H >= 0 (raise if < 0, keep if >= 0)
          const dirIdx = hexDirectionIndex(actor.coord, target.coord);
          const dir = HEX_DIRS[dirIdx];
          const flankL = HEX_DIRS[(dirIdx + 5) % 6];
          const flankR = HEX_DIRS[(dirIdx + 1) % 6];
          const isCanyon = Array.isArray(actor.skillBranches?.sk_408_4) && actor.skillBranches.sk_408_4.includes('sk_408_4_b1');
          const centerKeys = new Set();
          const centerCoords = [];
          let cur = { ...actor.coord };
          let lastTile = null;
          for (let step = 1; step <= 6; step++) {
            cur = { q: cur.q + dir.q, r: cur.r + dir.r, s: cur.s + dir.s };
            const tile = this.map.tiles.get(coordKey(cur));
            if (!tile || tile.terrain === 'wall') break;
            centerKeys.add(coordKey(cur));
            centerCoords.push({ ...cur });
            lastTile = tile;
          }
          let alteredTiles = 0;
          // 1) Center lane: +1 hill (base) or -2 canyon (b1) + cascading 6-hex earth_spikes wave!
          for (let idx = 0; idx < centerCoords.length; idx++) {
            const c = centerCoords[idx];
            const k = coordKey(c);
            const tile = this.map.tiles.get(k);
            const prevH = tile.height || 0;
            const nextH = isCanyon ? -2 : 1;
            this.animQueue.push({
              type: 'vfx',
              shape: 'earth_spikes',
              fromCol: tile.col, fromRow: tile.row,
              toCol: tile.col, toRow: tile.row,
              color: isCanyon ? '#6b21a8' : '#b45309',
              color2: isCanyon ? '#e9d5ff' : '#fde047',
              size: 1.15 + idx * 0.06,
              duration: 20,
              delay: idx * 3,
              subShape: idx === centerCoords.length - 1 ? 'shockwave' : null,
              subSize: 1.25,
            });
            if (prevH !== nextH || tile.terrain !== (isCanyon ? 'canyon' : 'hill')) {
              tile.height = nextH;
              tile.terrain = isCanyon ? 'canyon' : 'hill';
              alteredTiles++;
              this.animQueue.push({ type: 'popup', col: tile.col, row: tile.row, text: isCanyon ? 'H-2 裂谷!' : 'H+1 隆起!', color: isCanyon ? '#d3adf7' : '#ffd666' });
              if (prevH - nextH >= 1) {
                const stood = this.getUnitAt(k);
                if (stood && stood.faction !== actor.faction) this.applyGroundCollapseFall(stood, prevH - nextH, actor);
              }
            }
            const lineFoe = this.units.find(f => f.alive && f.faction !== actor.faction && f.id !== target.id && coordKey(f.coord) === coordKey(c));
            if (lineFoe) {
              const lDmg = Math.max(15, Math.round(actor.derived.mag_atk * (skill.mult || 1.85) * 0.85 * (100 / (100 + lineFoe.derived.mag_def))));
              this.applyRawDamage(lineFoe, lDmg, `一方通行 -${lDmg}`, '#b37feb', actor);
              if (isCanyon && lineFoe.alive) lineFoe.ctb += 80;
            }
          }
          // 408【一方通行】: 中軸留下順向加速道（基礎 3 輪，強化【陣地延續】延長為 4 輪）
          if (centerKeys.size > 0 && lastTile) {
            const trailDur = 3 + (skill.vectorTrailExtend || 0);
            this.placeGroundZone(actor, 'haste_trail', lastTile.coord, 6, trailDur, 1);
            const hz = this.groundZones[this.groundZones.length - 1];
            if (hz && hz.kind === 'haste_trail') hz.tileKeys = Array.from(centerKeys);
          }
          // 2) Both flanking lanes: force H=0 (base) or clamp H >= 0 (b1)
          const flankSeen = new Set();
          for (const c of centerCoords) {
            for (const fDir of [flankL, flankR]) {
              const fc = { q: c.q + fDir.q, r: c.r + fDir.r, s: c.s + fDir.s };
              const fk = coordKey(fc);
              if (centerKeys.has(fk) || flankSeen.has(fk)) continue;
              flankSeen.add(fk);
              const ft = this.map.tiles.get(fk);
              if (!ft || ft.terrain === 'wall') continue;
              const curH = ft.height || 0;
              if (!isCanyon) {
                if (curH !== 0 || ft.terrain === 'hill' || ft.terrain === 'canyon' || ft.terrain === 'fragile') {
                  ft.height = 0;
                  if (ft.terrain !== 'water' && ft.terrain !== 'bush') ft.terrain = 'plain';
                  alteredTiles++;
                  if (curH >= 1) {
                    const stood = this.getUnitAt(fk);
                    if (stood && stood.faction !== actor.faction) this.applyGroundCollapseFall(stood, curH, actor);
                  }
                }
              } else if (curH < 0) {
                ft.height = 0;
                if (ft.terrain === 'canyon' || ft.terrain === 'basin') ft.terrain = 'plain';
                alteredTiles++;
              }
            }
          }
          if (lastTile) {
            this.animQueue.push({ type: 'vfx', shape: 'orb_bolt', fromCol: actor.col, fromRow: actor.row, toCol: lastTile.col, toRow: lastTile.row, color: isCanyon ? '#9254de' : '#ffd666', size: 1.5 });
          }
          if (alteredTiles > 0) {
            this.log(`🌍 ${actor.name} 施展【一方通行】重塑三排 ${alteredTiles} 格地形（${isCanyon ? '中排 H=-2 裂谷斷崖、兩側至少 H=0' : '中排隆起 H=+1 高台大道、兩側歸零 H=0'}）！`);
          }
        } else if (skill.id === 'sk_410_2') {
          // 410【散射箭雨】: b1【釘地箭雨】1-turn root + b2【棘刺箭陣】caltrops nail ground (2 turns: slow + puncture dmg)
          if (Array.isArray(actor.skillBranches?.sk_410_2) && actor.skillBranches.sk_410_2.includes('sk_410_2_b1')) {
            const rainFoes = this.units.filter(f => f.alive && f.faction !== actor.faction && hexDistance(target.coord, f.coord) <= 1);
            for (const rf of rainFoes) {
              if (this.applyHardControl(actor, rf, 'phys', 'root', 1)) {
                this.addPopup(rf, '🏹釘地定身!', '#faad14');
              }
            }
          }
          if (skill.leaveCaltrops > 0) {
            this.placeGroundZone(actor, 'caltrops', target.coord, 1, skill.leaveCaltrops, actor.derived?.phys_atk || 100);
            this.log(`📌 ${actor.name}【棘刺箭陣】在落點留下 ${skill.leaveCaltrops} 輪釘子地帶（踩上扣血＋緩速 2 輪）！`);
          }
        } else if (skill.id === 'sk_421_4') {
          // 421【懲戒射擊】: Stagger +100 on hit; b1【即時懲戒】adds instant 1.15x counter bolt on nearest other foe
          if (target.alive) {
            target.ctb += 100;
            this.addPopup(target, '懲戒失衡 +100', '#ff7875');
          }
          if (Array.isArray(actor.skillBranches?.sk_421_4) && actor.skillBranches.sk_421_4.includes('sk_421_4_b1')) {
            const other = this.units
              .filter(f => f.alive && f.faction !== actor.faction && f.id !== target.id && hexDistance(actor.coord, f.coord) <= 7)
              .sort((a, b) => hexDistance(actor.coord, a.coord) - hexDistance(actor.coord, b.coord))[0];
            if (other) {
              this.executeAttack(actor, other, { id: 'punish_counter', name: '即時懲戒', kind: 'basic_attack', ap: 0, mp: 0, cd: 0, range: 7, mult: 1.15, stagger: 80, isCounter: true }, true);
            }
          }
        } else if (skill.id === 'sk_412_1') {
          // 412【狂風大作】: Directional wind field (knockback 1 + wind_field) OR b1【龍捲聚風】(pull ring 2 -> center + tornado)
          const isTornado = Array.isArray(actor.skillBranches?.sk_412_1) && actor.skillBranches.sk_412_1.includes('sk_412_1_b1');
          const windDir = hexDirectionIndex(actor.coord, target.coord);
          if (isTornado) {
            // Pull ring-2 foes 1 hex toward target center
            const ring2Foes = this.units.filter(f => f.alive && f.faction !== actor.faction && hexDistance(target.coord, f.coord) === 2);
            for (const rf of ring2Foes) {
              this.applyKnockback(rf, hexDirectionIndex(rf.coord, target.coord), 1, actor);
            }
            // Wind dmg + stagger to ring-1 foes (excluding primary target already hit)
            const ring1Foes = this.units.filter(f => f.alive && f.faction !== actor.faction && hexDistance(target.coord, f.coord) <= 1);
            for (const f1 of ring1Foes) {
              if (f1.id !== target.id) {
                const wDmg = Math.max(12, Math.round(actor.derived.mag_atk * (skill.mult || 1.1) * 0.85 * (100 / (100 + f1.derived.mag_def))));
                this.applyRawDamage(f1, wDmg, `🌪️龍捲 -${wDmg}`, '#87e8de', actor);
              }
              if (f1.alive) f1.ctb += 60;
            }
            const wDur = 2 + (skill.zoneDurBonus || 0);
            this.placeGroundZone(actor, 'tornado', target.coord, 1, wDur, actor.derived.mag_atk);
            this.addPopup(target, '🌪️龍捲聚風!', '#87e8de');
            this.log(`🌪️ ${actor.name} 施展【狂風大作・龍捲聚風】，於指定位置捲起龍捲風（${wDur} 輪）拉拽 2 環敵人並附加失衡！`);
          } else {
            const wDur = 2 + (skill.zoneDurBonus || 0);
            const kbDist = skill.knockback || 1;
            const windFoes = this.units.filter(f => f.alive && f.faction !== actor.faction && hexDistance(target.coord, f.coord) <= 1);
            for (const wf of windFoes) {
              if (wf.id !== target.id) {
                const wDmg = Math.max(12, Math.round(actor.derived.mag_atk * (skill.mult || 1.1) * 0.85 * (100 / (100 + wf.derived.mag_def))));
                this.applyRawDamage(wf, wDmg, `💨狂風 -${wDmg}`, '#b5f5ec', actor);
              }
              if (wf.alive) this.applyKnockback(wf, windDir, kbDist, actor);
            }
            this.placeGroundZone(actor, 'wind_field', target.coord, 1, wDur, actor.derived.mag_atk);
            const wz = this.groundZones[this.groundZones.length - 1];
            if (wz && wz.kind === 'wind_field') wz.dirIdx = windDir;
            this.addPopup(target, '💨狂風場!', '#b5f5ec');
            this.log(`💨 ${actor.name} 施展【狂風大作】，捲起定向狂風將區內敵人擊退 1 格並留下 2 輪狂風場！`);
          }
        } else if (skill.id === 'sk_414_1') {
          // 414【束縛箭】: Direct physical root arrow (2 turns, cc_adapt compliant) + optional rootCritVuln
          if (target.alive && this.applyHardControl(actor, target, 'phys', 'root', 2)) {
            if (skill.rootCritVuln > 0) {
              target.rootCritVuln = Math.max(target.rootCritVuln || 0, skill.rootCritVuln);
              target.rootCritVulnTurns = 2;
            }
            this.addPopup(target, skill.rootCritVuln > 0 ? '🏹 定身＋破綻!' : '🏹 定身 2 輪!', '#faad14');
            this.log(`🏹 ${actor.name} 的【束縛箭】精準釘住 ${target.name}，附加【定身】2 輪${skill.rootCritVuln > 0 ? `（受暴率 +${skill.rootCritVuln}%）` : ''}！`);
          }
        } else if (skill.id === 'sk_418_2') {
          // 418【裂地飛斧】: Knock back enemies within 1 hex of impact & plant recoverable 🪓 battle-axe!
          const around = this.units.filter(f => f.alive && f.faction !== actor.faction && f.id !== target.id && hexDistance(target.coord, f.coord) <= 1);
          for (const foe of around) {
            this.applyKnockback(foe, hexDirectionIndex(target.coord, foe.coord), 1, actor);
          }
          const tObj = this.map.tiles.get(coordKey(target.coord));
          if (tObj && tObj.terrain !== 'wall') {
            this.groundObjects = this.groundObjects.filter(o => !(o.kind === 'axe' && o.ownerId === actor.id));
            this.groundObjects.push({
              id: `axe_${actor.id}_${this.turnCount}`,
              kind: 'axe',
              ownerId: actor.id,
              faction: actor.faction,
              coord: tObj.coord,
              col: tObj.col,
              row: tObj.row,
              expiresCycle: this.cycleNum + 2,
              power: actor.derived.phys_atk,
            });
            this.log(`🪓 ${actor.name} 的重斧深深插在地上（下輪可二段撲擊回收）！`);
          }
        }
      }
      if (skill.pullRing2 && stompDist >= 2 && target.alive && this.applyDisplacementControl(actor, target, 'phys')) {
        const pullDir = hexDirectionIndex(target.coord, actor.coord);
        this.applyKnockback(target, pullDir, 1, actor, true);
        this.addPopup(target, '聚敵拉拽!', '#ffa940');
      }
      if (skill.knockback) {
        const kbDir = hexDirectionIndex(actor.coord, target.coord);
        this.applyKnockback(target, kbDir, skill.knockback, actor, false, { collisionArmorBreak: skill.collisionArmorBreak || 0 });
        // 401【鐵山靠】質變【閃擊】: 擊退後免費沿原方向主動位移緊貼目標身前，補出 1 次 0.85x 近戰肘擊＋【失衡】
        if (skill.followUpDash && actor.alive && target.alive) {
          const oppDir = HEX_DIRS[(kbDir + 3) % 6];
          const preferred = { q: target.coord.q + oppDir.q, r: target.coord.r + oppDir.r, s: target.coord.s + oppDir.s };
          const occ = this.getOccupiedKeys(actor.id);
          let land = null;
          const pt = this.map.tiles.get(coordKey(preferred));
          if (pt && pt.terrain !== 'wall' && !occ.has(coordKey(preferred))) {
            land = preferred;
          } else {
            let bestD = Infinity;
            for (const d of HEX_DIRS) {
              const cand = { q: target.coord.q + d.q, r: target.coord.r + d.r, s: target.coord.s + d.s };
              const ct = this.map.tiles.get(coordKey(cand));
              if (!ct || ct.terrain === 'wall' || occ.has(coordKey(cand))) continue;
              const dd = hexDistance(actor.coord, cand);
              if (dd < bestD) { bestD = dd; land = cand; }
            }
          }
          if (land && coordKey(land) !== coordKey(actor.coord)) {
            const lt = this.map.tiles.get(coordKey(land));
            this.animQueue.push({ type: 'move', unitId: actor.id, path: [{ col: actor.col, row: actor.row }, { col: lt.col, row: lt.row }] });
            actor.coord = land;
            actor.col = lt.col;
            actor.row = lt.row;
            this.addPopup(actor, '⚡閃擊追身!', '#ffd666');
          }
          if (hexDistance(actor.coord, target.coord) <= 1) {
            this.executeAttack(actor, target, {
              id: 'sk_401_2_followup',
              name: '閃擊肘擊',
              kind: 'attack_skill',
              ap: 0,
              mp: 0,
              cd: 0,
              range: 1,
              mult: skill.followUpMult || 0.85,
              stagger: skill.followUpStagger || 100,
              isCounter: true,
            }, true);
          }
        }
      }
    }

    // 401【躍擊】完整三步結算（即使落地擊殺目標或點空地皆照常執行）：
    // ① 躍落指定格（站有敵人則先試著沿跳躍方向擊退 1 格並佔領該格，未讓位則落回前一格）
    // ② 距離落點第 2 格之外環（12 格）敵人往外擊退 1 格（或質變【困獸鐵籠】全部往內拉拽 1 格聚攏）
    // ③ 外環 12 格所有空位升起人造障礙牆（持續 2 戰場輪次）
    if (!isAoeSplash && skill.id === 'sk_401_5' && actor.alive) {
      const jumpDir = hexDirectionIndex(actor.coord, target.coord);
      const landCoord = { ...target.coord };
      const landKey = coordKey(landCoord);
      if (target && target.alive && target.id !== '__ground_anchor__') {
        this.applyKnockback(target, jumpDir, 1, actor);
      }
      const occAfter = this.getOccupiedKeys(actor.id);
      const landTile = this.map.tiles.get(landKey);
      let finalLand = null;
      if (landTile && landTile.terrain !== 'wall' && !occAfter.has(landKey)) {
        finalLand = landCoord;
      } else {
        const backDir = HEX_DIRS[(jumpDir + 3) % 6];
        const backCoord = { q: landCoord.q + backDir.q, r: landCoord.r + backDir.r, s: landCoord.s + backDir.s };
        const bt = this.map.tiles.get(coordKey(backCoord));
        if (bt && bt.terrain !== 'wall' && !occAfter.has(coordKey(backCoord))) {
          finalLand = backCoord;
        } else {
          for (const d of HEX_DIRS) {
            const alt = { q: landCoord.q + d.q, r: landCoord.r + d.r, s: landCoord.s + d.s };
            const at = this.map.tiles.get(coordKey(alt));
            if (at && at.terrain !== 'wall' && !occAfter.has(coordKey(alt))) { finalLand = alt; break; }
          }
        }
      }
      if (finalLand) {
        const ft = this.map.tiles.get(coordKey(finalLand));
        this.animQueue.push({ type: 'move', unitId: actor.id, path: [{ col: actor.col, row: actor.row }, { col: ft.col, row: ft.row }] });
        actor.coord = finalLand;
        actor.col = ft.col;
        actor.row = ft.row;
      }
      // Step 2: Inner 7 hexes (dist <= 1) smashed down to height <= 0 (if > 0 -> 0; if <= 0 unchanged)
      for (const [tk, tile] of this.map.tiles.entries()) {
        if (hexDistance(actor.coord, tile.coord) <= 1 && tile.terrain !== 'wall' && (tile.height || 0) > 0) {
          const prevH = tile.height;
          tile._origTerrain = tile._origTerrain ?? tile.terrain;
          tile._origHeight = tile._origHeight ?? tile.height;
          tile.height = 0;
          if (tile.terrain === 'hill' || tile.terrain === 'fragile') tile.terrain = 'plain';
          tile._tempWallExpires = (this.cycleNum || 1) + 2;
          const stood = this.getUnitAt(tk);
          if (stood && stood.faction !== actor.faction) {
            this.applyGroundCollapseFall(stood, prevH, actor);
          }
        }
      }
      // Step 3: Outer ring-2 (12 hexes) shockwave knockback outward +【困獸鐵籠】inner-ring slow
      const ring2Foes = this.units.filter(
        f => f.alive && f.faction !== actor.faction && hexDistance(actor.coord, f.coord) === 2
      );
      for (const rf of ring2Foes) {
        this.applyKnockback(rf, hexDirectionIndex(actor.coord, rf.coord), 1, actor);
      }
      if (skill.ironCage) {
        const nearFoes = this.units.filter(
          f => f.alive && f.faction !== actor.faction && hexDistance(actor.coord, f.coord) <= 1
        );
        for (const nf of nearFoes) {
          nf.slowPct = Math.max(nf.slowPct || 0, 0.25);
          nf.slowTurns = Math.max(nf.slowTurns || 0, 2);
          nf.movePenalty = Math.max(nf.movePenalty || 0, 2);
          this.addPopup(nf, '緩速 (-2步/-25%速)!', '#91d5ff');
        }
      }
      // Step 4: Raise temporary platforms on all non-wall outer ring-2 hexes (units standing there—such as 不動如山—are lifted right onto the platform!)
      const raiseH = skill.ironCage ? 2 : 1;
      let raised = 0;
      for (const tile of this.map.tiles.values()) {
        if (hexDistance(actor.coord, tile.coord) !== 2) continue;
        if (tile.terrain === 'wall') continue;
        tile._origTerrain = tile._origTerrain ?? tile.terrain;
        tile._origHeight = tile._origHeight ?? (tile.height || 0);
        tile.terrain = 'hill';
        tile.height = raiseH;
        tile._tempWallExpires = (this.cycleNum || 1) + 2;
        raised++;
      }
      if (raised > 0) {
        this.addPopup(actor, skill.ironCage ? `⛓️困獸鐵籠 (H+2 / ${raised}格)!` : `🪨外環升台 H+1 (${raised}格)!`, '#ffd666');
        this.log(`🪨 ${actor.name}【躍擊${skill.ironCage ? '・困獸鐵籠' : ''}】落於 (${actor.col},${actor.row})，內圈 7 格震平至 H≤0、外環升起 ${raised} 格 H+${raiseH} 高台（持續 2 輪）${skill.ironCage ? '並對身邊敵人施加【緩速】' : ''}！`);
      }
    }

    // 405【裂隙奧彈】強化【連發數增加】: 施放時額外射出 1 枚 0.11x 魔攻追蹤小奧彈（不耗 AP/MP；若原目標已倒下自動轉鎖射程內最近敵軍）
    if (!isAoeSplash && skill.id === 'sk_405_1' && skill.extraBoltMult > 0 && actor.alive) {
      const boltRange = skill.range || 5;
      const boltTarget = (target && target.alive)
        ? target
        : this.units
          .filter(u => u.alive && u.faction !== actor.faction && u.stealth === 0 && hexDistance(actor.coord, u.coord) <= boltRange)
          .sort((a, b) => hexDistance(actor.coord, a.coord) - hexDistance(actor.coord, b.coord))[0];
      if (boltTarget) {
        this.animQueue.push({
          type: 'vfx',
          shape: 'orb_bolt',
          fromCol: actor.col,
          fromRow: actor.row,
          toCol: boltTarget.col,
          toRow: boltTarget.row,
          color: '#b37feb',
          size: 0.72,
        });
        this.executeAttack(actor, boltTarget, {
          id: 'sk_405_1_extra',
          name: '追蹤小奧彈',
          kind: 'offensive_spell',
          ap: 0,
          mp: 0,
          cd: 0,
          range: boltRange,
          mult: skill.extraBoltMult,
          isCounter: true,
        }, true);
      }
    }

    // 401【新月斬】質變【分裂月牙】: 命中首名目標後消失，於該處分裂出 2 道一半傷害的小新月斬（單體）追蹤最近 2 名敵人
    if (!isAoeSplash && skill.id === 'sk_401_3' && skill.crescentSplit && actor.alive) {
      const splitCnt = skill.splitCount || 2;
      const splitMult = Number(((skill.mult || 1.35) * (skill.splitMultRatio ?? 0.5)).toFixed(3));
      const candidates = this.units
        .filter(u => u.alive && u.faction !== actor.faction && u.id !== target.id && u.stealth === 0 && hexDistance(target.coord, u.coord) <= 5)
        .sort((a, b) => hexDistance(target.coord, a.coord) - hexDistance(target.coord, b.coord))
        .slice(0, splitCnt);
      for (const ct of candidates) {
        this.animQueue.push({
          type: 'vfx',
          shape: 'crescent_wave',
          fromCol: target.col,
          fromRow: target.row,
          toCol: ct.col,
          toRow: ct.row,
          color: '#fb923c',
          color2: '#fef08a',
          size: 0.72,
          duration: 16,
        });
        this.executeAttack(actor, ct, {
          id: 'sk_401_3_split',
          name: '分裂小月牙',
          kind: 'attack_skill',
          ap: 0,
          mp: 0,
          cd: 0,
          range: 5,
          mult: splitMult,
          shieldBreakMult: skill.shieldBreakMult || 1,
          isCounter: true,
        }, true);
      }
      if (candidates.length > 0) {
        this.log(`🌙 ${actor.name} 的【分裂月牙】於首擊處裂解，追蹤斬向 ${candidates.map(c => c.name).join('、')}！`);
      }
    } else if (!isAoeSplash && skill.id === 'sk_401_3') {
      // 401【新月斬】本體：面向前方 3 格寬月牙波（深 range 格，含【劍氣延伸】+1 格）
      const dirIdx = hexDirectionIndex(actor.coord, target.coord);
      const waveKeys = this.getCrescentWaveKeys(actor.coord, dirIdx, skill.range || 2);
      const waveFoes = this.units.filter(
        u => u.alive && u.faction !== actor.faction && u.id !== target.id && waveKeys.has(coordKey(u.coord))
      );
      for (const wf of waveFoes) {
        this.executeAttack(actor, wf, { ...skill, ap: 0, mp: 0, cd: 0, aoe_radius: 0, crescentSplit: false }, true);
      }
    } else if (!isAoeSplash && skill.id === 'sk_402_2' && skill.stompFan) {
      // 402【重踏】質變【震盪扇擊】: 面向前方 2 排扇形衝擊波，保留【失衡】＋沿面向方向【擊退】1 格
      const dirIdx = hexDirectionIndex(actor.coord, target.coord);
      const fanKeys = this.getCrescentWaveKeys(actor.coord, dirIdx, 2);
      if (skill.leaveCrackedGround) {
        this.placeGroundZone(actor, 'cracked', actor.coord, 2, 3, 1);
        const cz = this.groundZones[this.groundZones.length - 1];
        if (cz && cz.kind === 'cracked') cz.tileKeys = Array.from(fanKeys);
        this.log(`🪨 ${actor.name}【碎裂震地】將前方扇形地面震成碎裂地（持續 3 輪，踏入額外消耗 2 步移動力）！`);
      }
      const fanFoes = this.units.filter(
        u => u.alive && u.faction !== actor.faction && u.id !== target.id && fanKeys.has(coordKey(u.coord))
      );
      for (const ff of fanFoes) {
        this.executeAttack(actor, ff, { ...skill, ap: 0, mp: 0, cd: 0, aoe_radius: 0, stompFan: false, leaveCrackedGround: false }, true);
      }
    } else if (!isAoeSplash && skill.id === 'sk_401_4') {
      // 401【橫掃千軍】: 本體前方 3 格弧形橫掃；質變【周身橫掃】擴大為 360° 半徑 1 環 6 格
      const dirIdx = hexDirectionIndex(actor.coord, target.coord);
      const sweepKeys = this.getSweepArcKeys(actor.coord, dirIdx, !!skill.sweep360);
      // 強化【摧枯拉朽】: 命中一次即直接震毀覆蓋之脆弱平台（歸零為平地 H=0，上方單位失足墜落）
      if (skill.fragileInstantBreak || skill.fragileBonusDmg > 0) {
        for (const k of sweepKeys) {
          const ft = this.map.tiles.get(k);
          if (ft && ft.terrain === 'fragile') {
            ft.durability = skill.fragileInstantBreak ? 0 : Math.max(0, (ft.durability ?? 3) - (1 + skill.fragileBonusDmg));
            if (ft.durability <= 0) {
              const prevH = Math.max(1, ft.height || 1);
              ft.terrain = 'plain';
              ft.height = 0;
              this.animQueue.push({ type: 'popup', col: ft.col, row: ft.row, text: '💥平台崩塌 (H=0)!', color: '#ff7875' });
              const victim = this.getUnitAt(k);
              if (victim && victim.alive) {
                this.applyGroundCollapseFall(victim, prevH, actor);
              }
              this.log(`💥 ${actor.name}【摧枯拉朽】一擊震碎了 (${ft.col},${ft.row}) 的脆弱平台（回歸平地 H=0）！`);
            } else {
              this.animQueue.push({ type: 'popup', col: ft.col, row: ft.row, text: `平台耐久 ${ft.durability}`, color: '#faad14' });
            }
          }
        }
      }
      const extraFoes = this.units.filter(
        u => u.alive && u.faction !== actor.faction && u.id !== target.id && sweepKeys.has(coordKey(u.coord))
      );
      const hitFoes = [];
      if (target && target.id !== '__ground_anchor__') hitFoes.push(target);
      for (const ef of extraFoes) {
        this.executeAttack(actor, ef, { ...skill, ap: 0, mp: 0, cd: 0, aoe_radius: 0, bloodDuel: false, apOnHit: 0 }, true);
        hitFoes.push(ef);
      }
      // 強化【以戰養戰】: 每命中 1 名敵人回復 1 AP（單次上限 4 AP）
      if (skill.apOnHit > 0 && hitFoes.length > 0 && actor.alive) {
        const gained = Math.min(skill.apOnHitCap || 4, hitFoes.length * skill.apOnHit);
        actor.ap = (actor.ap || 0) + gained;
        this.addPopup(actor, `以戰養戰 +${gained} AP!`, '#73d13d');
        this.log(`⚡ ${actor.name}【以戰養戰】命中 ${hitFoes.length} 名敵人，回復 +${gained} AP！`);
      }
      // 質變【血戰邀約】: 移除擊退，與範圍內所有存活敵人各強制互換 1 次普攻
      if (skill.bloodDuel && actor.alive) {
        for (const duelFoe of hitFoes) {
          if (!actor.alive || !duelFoe.alive) break;
          this.log(`⚔️ ${actor.name} 發動【血戰邀約】，與 ${duelFoe.name} 強制互換普攻！`);
          this.executeAttack(actor, duelFoe, { id: 'blood_duel_ally', name: '血戰普攻', kind: 'basic_attack', ap: 0, mp: 0, cd: 0, range: 1, mult: 1.0, isCounter: true }, true);
          if (actor.alive && duelFoe.alive && !(duelFoe.stun > 0) && !(duelFoe.freeze > 0)) {
            this.executeAttack(duelFoe, actor, { id: 'blood_duel_foe', name: '血戰回敬', kind: 'basic_attack', ap: 0, mp: 0, cd: 0, range: 1, mult: 1.0, isCounter: true }, true);
          }
        }
      }
    } else if (!isAoeSplash && skill.aoe_radius > 0) {
      // True Multi-Target AoE splash: hit all other alive foes inside skill.aoe_radius
      const center = skill.aoe_center_self ? actor.coord : target.coord;
      if (skill.id === 'sk_402_2' && skill.leaveCrackedGround) {
        this.placeGroundZone(actor, 'cracked', center, skill.aoe_radius, 3, 1);
        this.log(`🪨 ${actor.name}【碎裂震地】將半徑 ${skill.aoe_radius} 格震成碎裂地（持續 3 輪，踏入額外消耗 2 步移動力）！`);
      }
      // 402【泰山壓頂】質變【地動山搖】: 將自身半徑 1 環非 ∞ 格高度壓降 -1（最低 -3，脆弱平台耐久 -1），被壓低之敵方承受塌陷跌落傷
      if (skill.quakeDepress) {
        let depressedCnt = 0;
        for (const tile of this.map.tiles.values()) {
          if (tile.terrain === 'wall') continue;
          if (hexDistance(center, tile.coord) <= skill.aoe_radius) {
            if (tile.terrain === 'fragile') {
              tile.durability = Math.max(0, (tile.durability ?? 3) - 1);
              if (tile.durability <= 0) {
                const prevH = Math.max(1, tile.height || 1);
                tile.terrain = 'plain';
                tile.height = 0;
                depressedCnt++;
                this.animQueue.push({ type: 'popup', col: tile.col, row: tile.row, text: '💥平台崩塌!', color: '#ff7875' });
                const v = this.getUnitAt(coordKey(tile.coord));
                if (v && v.alive && v.id !== actor.id) this.applyGroundCollapseFall(v, prevH, actor);
              } else {
                this.animQueue.push({ type: 'popup', col: tile.col, row: tile.row, text: `平台耐久 ${tile.durability}`, color: '#faad14' });
              }
            } else if ((tile.height || 0) > -3) {
              tile.height = Math.max(-3, (tile.height || 0) - 1);
              depressedCnt++;
              const v = this.getUnitAt(coordKey(tile.coord));
              if (v && v.alive && v.id !== actor.id) this.applyGroundCollapseFall(v, 1, actor);
            }
          }
        }
        if (depressedCnt > 0) {
          this.animQueue.push({ type: 'vfx', shape: 'shockwave', x1: actor.col, y1: actor.row, x2: actor.col, y2: actor.row, color: '#92400e', color2: '#fcd34d', size: 1.65, duration: 24 });
          this.log(`🌋 ${actor.name}【地動山搖】重壓周身，將 ${depressedCnt} 處地格高度壓降 -1（最低 -3）！`);
        }
      }
      const others = this.units.filter(
        u => u.alive && u.faction !== actor.faction && u.id !== target.id && hexDistance(center, u.coord) <= skill.aoe_radius
      );
      for (const other of others) {
        this.executeAttack(actor, other, { ...skill, ap: 0, mp: 0, cd: 0, aoe_radius: 0, leaveCrackedGround: false, quakeDepress: false, stormMultiPulse: false }, true);
      }
      // 405【裂隙風暴】質變【多段裂隙衝擊】: 額外連降 (1 + extraAp) 段 0.65x 範圍轟炸
      if (skill.id === 'sk_405_5' && skill.stormMultiPulse) {
        const pulseCount = 1 + (skill._stormExtraAp || 0);
        for (let pIdx = 0; pIdx < pulseCount; pIdx++) {
          const aliveFoes = this.units.filter(u => u.alive && u.faction !== actor.faction && hexDistance(center, u.coord) <= skill.aoe_radius);
          for (const sf of aliveFoes) {
            this.executeAttack(actor, sf, { ...skill, ap: 0, mp: 0, cd: 0, aoe_radius: 0, mult: 0.65, stun_turns: 0, stormMultiPulse: false }, true);
          }
        }
      }
    }
  }

  executeBossChargeRelease(boss, ch) {
    const dir = HEX_DIRS[ch.dirIdx];
    let hitWall = false;
    let cur = boss.coord;
    const path = [{ col: boss.col, row: boss.row }];
    for (let step = 1; step <= 4; step++) {
      const nxt = { q: cur.q + dir.q, r: cur.r + dir.r, s: cur.s + dir.s };
      const nt = this.map.tiles.get(coordKey(nxt));
      if (!nt || nt.terrain === 'wall') {
        hitWall = true;
        break;
      }
      const victim = this.getUnitAt(coordKey(nxt));
      if (victim && victim.faction !== boss.faction) {
        const dmg = Math.max(30, Math.round(boss.derived.phys_atk * 1.5 - victim.derived.phys_def * 0.4));
        this.applyRawDamage(victim, dmg, `重撞 -${dmg}`, '#ff4d4f', boss);
        this.applyKnockback(victim, ch.dirIdx, 2, boss);
      }
      if (!this.getUnitAt(coordKey(nxt))) {
        cur = nxt;
        path.push({ col: nt.col, row: nt.row });
      }
    }
    const endTile = this.map.tiles.get(coordKey(cur));
    if (path.length >= 2) this.animQueue.push({ type: 'move', unitId: boss.id, path });
    if (endTile) {
      boss.coord = cur;
      boss.col = endTile.col;
      boss.row = endTile.row;
    }
    if (hitWall) {
      const selfDmg = Math.round(boss.maxHp * 0.08);
      this.animQueue.push({ type: 'hit', unitId: boss.id, fromCol: boss.col, fromRow: boss.row, shake: true });
      this.applyRawDamage(boss, selfDmg, `撞柱自暈! -${selfDmg}`, '#ffd666', null);
      boss.stun = 1;
      this.log(`💥 ${boss.name}【誓木衝鋒】一頭撞上古木巨柱，自損 ${selfDmg} HP 並陷入【暈眩】！`);
    } else {
      this.log(`🐺 ${boss.name} 完成【誓木衝鋒】橫掃路徑！`);
    }
  }

  /** Unified ground-collapse fall damage when a skill violently lowers a tile's height (ΔH >= 1). */
  applyGroundCollapseFall(victim, dropH, source) {
    if (!victim || !victim.alive || victim.flying || dropH < 1) return;
    if (source && victim.id === source.id) return; // Caster never self-falls from own slam
    const baseFall = (25 + (victim.maxHp || 300) * 0.04) * dropH;
    const fallDmg = Math.max(15, Math.round(baseFall * (1 - (victim.derived?.toughness_pct || 0) / 100)));
    const stg = 60 * dropH;
    this.applyRawDamage(victim, fallDmg, `塌陷跌落(H-${dropH}) -${fallDmg}`, '#ffa940', source);
    victim.ctb += stg;
    this.log(`📉 ${victim.name} 腳下地形驟降 ${dropH} 層，重摔承受 ${fallDmg} 跌落傷並【失衡 +${stg}】！`);
  }

  applyKnockback(target, dirIdx, dist, source, reflected = false, kbOpts = {}) {
    if (target.timeStasisTurns > 0) {
      this.addPopup(target, '⏳ 凝滯免位移!', '#d3adf7');
      return;
    }
    // 423【引力】: Rewrite enemy knockback into 1-hex pull toward caster + dual slow (-2 move, -20% speed, 1 turn)
    if (!reflected && source && this.hasKeystone(source, 'ks_str')) {
      target.movePenalty = Math.max(target.movePenalty || 0, 2);
      target.slowPct = Math.max(target.slowPct || 0, 0.20);
      target.slowTurns = Math.max(target.slowTurns || 0, 1);
      if (hexDistance(source.coord, target.coord) > 1 && !this.hasKeystone(target, 'ks_con')) {
        const pullDir = hexDirectionIndex(target.coord, source.coord);
        const d = HEX_DIRS[pullDir];
        const nxt = { q: target.coord.q + d.q, r: target.coord.r + d.r, s: target.coord.s + d.s };
        const nt = this.map.tiles.get(coordKey(nxt));
        if (nt && nt.terrain !== 'wall' && !this.getUnitAt(coordKey(nxt))) {
          const fc = target.col, fr = target.row;
          target.coord = nxt; target.col = nt.col; target.row = nt.row;
          this.animQueue.push({ type: 'knockback', unitId: target.id, fromCol: fc, fromRow: fr, toCol: nt.col, toRow: nt.row, collided: false });
        }
      }
      this.addPopup(target, '引力拉拽!', '#b37feb');
      this.log(`🌀 ${source.name} 發動【引力】將 ${target.name} 拉近並施加雙重緩速！`);
      return;
    }

    // Boss【霸主威嚴】: Immune to forced displacement (no melee reflect)
    if (target.boss || target.areaBoss) {
      this.addPopup(target, '霸主威嚴!', '#ffd666');
      return;
    }

    // 423【不動如山】(Pure CON Keystone), 407【重座砲台】 or 402【鐵壁孤城】: Immune to knockback/pull
    if (this.hasKeystone(target, 'ks_con') || target.stance === 'turret' || target.ironFortressActive) {
      this.addPopup(target, '不動如山!', '#91d5ff');
      if (!reflected && source && this.hasKeystone(target, 'ks_con') && hexDistance(source.coord, target.coord) <= 1) {
        this.applyKnockback(source, (dirIdx + 3) % 6, dist, target, true);
      }
      return;
    }

    // 423【魔鎧霸體】or【六眼術式感知】immunity while shield > 0
    if (target.shield > 0 && (this.hasKeystone(target, 'ks_con_mag') || target.race_trait === '六眼術式感知')) {
      this.addPopup(target, target.race_trait === '六眼術式感知' ? '六眼盾免擊退!' : '霸體免疫擊退!', '#91d5ff');
      return;
    }

    if (target.storedApNextTurn > 0) target.storedApInterrupted = true;
    // Standard forced knockback checks deterministic ccAdapt (+20 on hit) when non-reflected & enemy-sourced
    if (!reflected && source && source.id !== target.id && source.faction !== target.faction) {
      if (!this.applyDisplacementControl(source, target, 'phys')) return;
    }

    // Affix【鐵履紮根】: Reduce incoming knockback distance by 1
    let effDist = dist;
    if (this.hasAffix(target, 'aff_iron_root_boots')) effDist = Math.max(0, effDist - 1);
    if (effDist <= 0) return;

    const dir = HEX_DIRS[dirIdx];
    const startCol = target.col;
    const startRow = target.row;
    const startH = this.map.tiles.get(coordKey(target.coord))?.height || 0;
    let collided = false;
    for (let i = 0; i < effDist; i++) {
      const nxt = { q: target.coord.q + dir.q, r: target.coord.r + dir.r, s: target.coord.s + dir.s };
      const nt = this.map.tiles.get(coordKey(nxt));
      const blocker = this.getUnitAt(coordKey(nxt));
      if (!nt || nt.terrain === 'wall' || blocker) {
        collided = true;
        const hasHeavyImpact = this.hasAffix(source, 'aff_heavy_impact');
        const hasColMaster = source && this.hasPersonality(source, '碰撞大師');
        const ironChargeMult = (hasHeavyImpact ? 1.35 : 1.0) * (hasColMaster ? 1.35 : 1.0);
        const baseCol = 20 + (source.baseStats?.STR || 15) * 0.8 + (source.baseStats?.CON || 15) * 0.4;
        const colDmg = Math.max(10, Math.round(baseCol * ironChargeMult * (1 - (target.derived?.toughness_pct || 0) / 100)));
        const isWallHit = !nt || nt.terrain === 'wall';
        this.applyRawDamage(target, colDmg, isWallHit ? `撞牆 -${colDmg}` : `撞人 -${colDmg}`, '#ffa940', source);
        target.ctb += 100 + (hasColMaster ? 50 : 0);
        const colBreakTurns = Math.max(kbOpts.collisionArmorBreak || 0, (hasHeavyImpact && isWallHit) ? 1 : 0);
        if (colBreakTurns > 0 && target.alive) {
          target.armorBreak = Math.max(target.armorBreak || 0, colBreakTurns);
          target.armorBreakPct = Math.max(target.armorBreakPct || 25, 25);
          this.addPopup(target, isWallHit ? '撞牆破甲!' : '衝撞破甲!', '#ff7875');
        }
        // 人撞人：後方被撞到的單位 (blocker) 同步承受碰撞傷與【失衡】
        if (blocker && blocker.alive) {
          const blkDmg = Math.max(10, Math.round(baseCol * ironChargeMult * (1 - (blocker.derived?.toughness_pct || 0) / 100)));
          this.applyRawDamage(blocker, blkDmg, `遭撞 -${blkDmg}`, '#ffa940', source);
          blocker.ctb += 100 + (hasColMaster ? 50 : 0);
          if ((kbOpts.collisionArmorBreak || 0) > 0 && blocker.alive) {
            blocker.armorBreak = Math.max(blocker.armorBreak || 0, kbOpts.collisionArmorBreak);
            blocker.armorBreakPct = Math.max(blocker.armorBreakPct || 25, 25);
            this.addPopup(blocker, '衝撞破甲!', '#ff7875');
          }
          this.log(`💥 ${target.name} 遭擊退撞上 ${blocker.name}，雙方分別承受 ${colDmg}／${blkDmg} 碰撞傷並【失衡】！`);
        } else {
          this.log(`💥 ${target.name} 遭擊退撞牆，承受 ${colDmg} 碰撞傷並【失衡】！`);
        }
        this.triggerMomentumWave(source, target);
        break;
      }
      target.coord = nxt;
      target.col = nt.col;
      target.row = nt.row;
      if (this.checkSnareTrapTrigger(target, nxt)) {
        break;
      }
      // Floor 2 Boss【巨浪巨熊】潮濕霸主: knocking enemy into shallow basin inflicts 1 turn Frost
      if (source && source.id && source.id.includes('boss_wave_bear') && nt.terrain === 'basin') {
        target.frost = Math.max(target.frost || 0, 1);
        this.addPopup(target, '淺水結霜!', '#91d5ff');
      }
    }
    if (!collided) this.triggerMomentumWave(source, target);
    // 強制推落高台跌落結算 (ΔH_跌落 = startH - endH >= 1，飛行單位豁免)
    const endH = this.map.tiles.get(coordKey(target.coord))?.height || 0;
    const dropH = startH - endH;
    if (dropH >= 1 && target.alive && !target.flying && (target.col !== startCol || target.row !== startRow)) {
      const hasColMaster = source && this.hasPersonality(source, '碰撞大師');
      const colMult = hasColMaster ? 1.35 : 1.0;
      const baseFall = 25 + dropH * 35 + (target.maxHp || 300) * 0.04 * dropH;
      const fallDmg = Math.max(15, Math.round(baseFall * colMult * (1 - (target.derived?.toughness_pct || 0) / 100)));
      this.applyRawDamage(target, fallDmg, `跌落(H-${dropH}) -${fallDmg}`, '#ffa940', source);
      target.ctb += 100;
      this.log(`📉 ${target.name} 自高處被推落（落差 ${dropH} 層），承受 ${fallDmg} 跌落傷並【失衡】！`);
    }
    if (target.col !== startCol || target.row !== startRow || collided) {
      this.animQueue.push({
        type: 'knockback',
        unitId: target.id,
        fromCol: startCol,
        fromRow: startRow,
        toCol: target.col,
        toRow: target.row,
        collided,
      });
    }
  }

  applyRawDamage(target, dmg, label, color, source = null, isLinked = false, isAoe = false) {
    if (target.timeStasisTurns > 0) {
      this.addPopup(target, '⏳ 凝滯免疫!', '#d3adf7');
      return 0;
    }
    // 409【代罪羔羊】: Redirect 70% of direct damage on allies to active scapegoat caster
    if (!isLinked && source && dmg > 0) {
      const guardian = this.units.find(a => a.alive && a.faction === target.faction && a.id !== target.id && a.scapegoatActive);
      if (guardian) {
        const transferred = Math.round(dmg * 0.70);
        dmg = Math.max(1, dmg - transferred);
        this.applyRawDamage(guardian, transferred, `代罪 -${transferred}`, '#ffd666', source, true);
      }
      // Floor 2 Boss【豬公爵】貴族護短: Absorb 80% single-target / 35% AoE direct damage taken by minions
      const duke = this.units.find(a => a.alive && a.faction === target.faction && a.id !== target.id && a.id.includes('boss_pig_duke'));
      if (duke) {
        const pct = isAoe ? 0.35 : 0.80;
        const absorbed = Math.round(dmg * pct);
        dmg = Math.max(1, dmg - absorbed);
        this.applyRawDamage(duke, absorbed, `👑護短 -${absorbed}`, '#ffd666', source, true);
      }
    }
    let rem = dmg;
    let shieldAbsorbed = 0;
    if (target.shield > 0 && rem > 0) {
      shieldAbsorbed = Math.min(target.shield, rem);
      target.shield -= shieldAbsorbed;
      rem -= shieldAbsorbed;
    }
    const prevHp = target.hp;
    target.hp = Math.max(0, target.hp - rem);
    const actualHpLost = Math.max(0, prevHp - target.hp);
    const effectiveDmg = shieldAbsorbed + actualHpLost;
    // Gold 20.【不屈之魂】: Once per battle survive fatal hit at 1 HP + 15% MaxHP shield + purify 1 + -150 CTB
    if (target.hp <= 0 && target.alive && !target.undyingSoulUsed && this.hasPersonality(target, '不屈之魂')) {
      target.undyingSoulUsed = true;
      target.hp = 1;
      const sh = Math.round(target.maxHp * 0.15);
      target.shield = Math.max(target.shield, sh);
      this.executePurify(target, target);
      target.ctb = Math.max(0, target.ctb - 150);
      this.addPopup(target, `🔥不屈之魂 盾+${sh}!`, '#ffd666');
      this.log(`🔥 ${target.name} 觸發金色個性【不屈之魂】保留 1 HP、展開 ${sh} 護盾並大幅拉條！`);
    }
    // Affix【絕境擦邊】: 25% chance to survive lethal hit with 1 HP (once per battle)
    if (target.hp <= 0 && target.alive && !target.luckyGrazeUsed && this.hasAffix(target, 'aff_lucky_graze') && this.rand() < 0.25) {
      target.luckyGrazeUsed = true;
      target.hp = 1;
      this.addPopup(target, '絕境擦邊 1 HP!', '#ffd666');
      this.log(`✨ ${target.name} 觸發【絕境擦邊】驚險保留 1 HP！`);
    }
    // Gold 40.【破釜沉舟】: Once per battle when HP first drops < 15% -> reset all skill CDs & -200 CTB
    if (target.alive && target.hp > 0 && target.hp / target.maxHp < 0.15 && !target.lastStandUsed && this.hasPersonality(target, '破釜沉舟')) {
      target.lastStandUsed = true;
      target.cds = {};
      target.ctb = Math.max(0, target.ctb - 200);
      this.addPopup(target, '🔥破釜沉舟 CD歸零!', '#ff7875');
      this.log(`🔥 ${target.name} 血量跌破 15%，觸發金色個性【破釜沉舟】全技能冷卻歸零並拉條 -200！`);
    }
    // Gold 19.【單騎救主】: When an ally within 2 hexes drops < 35% HP -> rescuer -100 CTB (1/ally, max 3/battle)
    if (target.alive && target.hp > 0 && target.hp / target.maxHp < 0.35 && actualHpLost > 0) {
      for (const mate of this.units) {
        if (!mate.alive || mate.faction !== target.faction || mate.id === target.id) continue;
        if (!this.hasPersonality(mate, '單騎救主')) continue;
        if (!mate.rescuedAllyIds) mate.rescuedAllyIds = new Set();
        if (mate.rescuedAllyIds.size < 3 && !mate.rescuedAllyIds.has(target.id) && hexDistance(mate.coord, target.coord) <= 2) {
          mate.rescuedAllyIds.add(target.id);
          mate.ctb = Math.max(0, mate.ctb - 100);
          this.addPopup(mate, '🏇單騎救主 -100!', '#ffd666');
          this.log(`🏇 ${mate.name} 見 ${target.name} 危急，觸發【單騎救主】自拉 CTB -100！`);
        }
      }
    }
    target.stats.dmgTaken += effectiveDmg;
    if (source) {
      source.dealtDmgThisTurn = true;
      source.stats.dmgDealt += effectiveDmg;
      if (source.isSummon && source.ownerId) {
        const owner = this.getUnit(source.ownerId);
        if (owner) owner.stats.dmgDealt += effectiveDmg;
      }
    }
    this.addPopup(target, label, color);
    if (target.hp <= 0 && target.alive) {
      // 414 Rule: When owner falls, their summoned companion immediately departs
      for (const s of this.units) {
        if (s.alive && s.isSummon && s.ownerId === target.id) {
          s.alive = false;
          s.hp = 0;
          this.animQueue.push({ type: 'hp_sync', unitId: s.id, hp: 0, alive: false });
          this.log(`💨 隨 ${target.name} 倒下，【${s.name}】同步退場！`);
        }
      }
      target.alive = false;
      target.charging = null;
      target.casting = null;
      this.log(`☠️ ${target.name} 倒下了！`);
      if (source) {
        source.stats.kills++;
        // 403【追殺印記】質變【懸賞】: Caster kills marked target -> AP +2 & +1 extra move step
        if (source.alive && target.stalkBountyBy === source.id) {
          target.stalkBountyBy = null;
          target.stalkMarkBy = null;
          source.ap = Math.min(6, (source.ap || 0) + 2);
          source.movePoints = (source.movePoints || 0) + 2;
          source.movedThisTurn = false;
          this.addPopup(source, '💰懸賞 AP+2/再動!', '#ffd666');
          this.log(`💰 ${source.name} 觸發【追殺印記・懸賞】擊殺標記目標，立即獲得 AP +2 並可再移動一步！`);
        }
        // 05.【乘勝追擊】: On kill -> -120 CTB & heal 8% MaxHP (max 2/battle)
        if (source.alive && this.hasPersonality(source, '乘勝追擊') && (source.momentumKillCount || 0) < 2) {
          source.momentumKillCount = (source.momentumKillCount || 0) + 1;
          source.ctb = Math.max(0, source.ctb - 120);
          const rec = Math.round(source.maxHp * 0.08);
          source.hp = Math.min(source.maxHp, source.hp + rec);
          this.addPopup(source, `乘勝 -120/+${rec}HP`, '#ffd666');
        }
      }
      // 14.【哀兵必勝】: Ally death -> surviving teammates with 哀兵必勝 get -100 CTB & +10% dmg stack
      for (const mate of this.units) {
        if (mate.alive && mate.faction === target.faction && mate.id !== target.id && this.hasPersonality(mate, '哀兵必勝')) {
          mate.avengingStacks = (mate.avengingStacks || 0) + 1;
          mate.ctb = Math.max(0, mate.ctb - 100);
          this.addPopup(mate, `哀兵 +${mate.avengingStacks * 10}%!`, '#ff9c6e');
        }
      }
      // Floor 2 Boss【豬公爵】貴族威壓: minion death pulls Duke -80 CTB & grants +10% dmg for 1 turn
      const duke = this.units.find(u => u.alive && u.faction === target.faction && u.id !== target.id && u.id.includes('boss_pig_duke'));
      if (duke) {
        duke.ctb = Math.max(0, duke.ctb - 80);
        duke.dukeRageTurns = 1;
        this.addPopup(duke, '貴族威壓 -80!', '#ffd666');
        this.log(`👑 隨從陣亡激怒了【${duke.name}】，發動【貴族威壓】自拉條 -80 並提升攻擊！`);
      }
    }
    this.animQueue.push({ type: 'hp_sync', unitId: target.id, hp: target.hp, alive: target.alive });
  }

  getBattleReport() {
    const packUnit = (u, isAlly) => ({
      id: u.id,
      faction: u.faction,
      isSummon: !!u.isSummon,
      name: u.name,
      boss: !!u.boss,
      potentialGrade: isAlly ? (u.potentialGrade?.grade || '') : '',
      hpEnd: u.hp,
      maxHp: u.maxHp,
      mpEnd: u.curMp,
      maxMp: u.maxMp,
      alive: u.alive,
      behaviorMode: u.behaviorMode || '',
      weaponType: u.weaponType || u.equipment?.weapon?.weaponType || '',
      armorClass: u.armorClass || u.equipment?.armor?.armorClass || '',
      sprite: u.sprite || null,
      appearance: u.appearance || null,
      baseStats: u.baseStats ? { ...u.baseStats } : {},
      effectiveStats: u.effectiveStats ? { ...u.effectiveStats } : (u.baseStats ? { ...u.baseStats } : {}),
      derived: u.derived ? {
        phys_atk: u.derived.phys_atk,
        mag_atk: u.derived.mag_atk,
        phys_def: u.derived.phys_def,
        mag_def: u.derived.mag_def,
        ctb_speed: u.derived.ctb_speed,
        crit_rate: u.derived.crit_rate,
        dodge_pct: u.derived.dodge_pct,
        block_pct: u.derived.block_pct,
      } : null,
      keystones: [...(u.keystones || [])],
      personalities: (u.personalities || []).map(p => (typeof p === 'string' ? p : p?.name)).filter(Boolean),
      skills: (u.skills || []).map(s => ({
        id: s.id,
        name: s.name,
        branches: Array.isArray(u.skillBranches?.[s.id]) ? [...u.skillBranches[s.id]] : [],
      })),
      gambits: (u.gambits || []).map(g => ({
        skillId: g.skillId,
        condition: g.condition || 'always',
        target: g.target || 'nearest_enemy',
        enabled: g.enabled !== false,
      })),
      equipment: u.equipment
        ? Object.fromEntries(
            Object.entries(u.equipment)
              .filter(([, v]) => v)
              .map(([slot, v]) => [slot, { name: v.name || v.subtypeLabel || v.subtype || slot, tier: v.tier ?? 0, rarity: v.rarity || '' }])
          )
        : {},
      ...u.stats,
    });
    return {
      stage: this.options.stageLabel || '',
      nodeType: this.options.nodeType || 'battle',
      winner: this.winner,
      cycles: this.cycleNum || 1,
      turns: this.turnCount,
      cycleLogs: this.cycleLogs,
      allies: this.units.filter(u => u.faction === 'ally').map(u => packUnit(u, true)),
      enemies: this.units.filter(u => u.faction === 'enemy').map(u => packUnit(u, false)),
    };
  }
}
