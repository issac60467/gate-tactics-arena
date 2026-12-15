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
    this.groundObjects = []; // { id, kind: 'axe'|'trap', ownerId, faction, coord, col, row, expiresCycle, power }
    this.groundZones = [];   // { id, kind, ownerId, faction, centerCoord, col, row, radius, expiresCycle, power, reflectUsed, shotsCycle, shotsCount }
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
  applyHardControl(caster, target, track, statusKey, turns = 1) {
    if (!target.alive) return false;
    if (statusKey === 'stun' && target.shield > 0 && this.getKeystoneEffects(target).some(ef => ef.shieldCcImmune)) {
      this.addPopup(target, '霸體免疫暈眩!', '#91d5ff');
      return false;
    }
    const { apply, resist } = this.getTrackPowers(caster || { baseStats: { STR: 20, MAG: 20, CHA: 20 } }, target, track);
    const adjCoreBonus = this.units.some(a => a.alive && a.faction === target.faction && a.id !== target.id && hexDistance(a.coord, target.coord) <= 1 && this.hasPersonality(a, '陣線核心')) ? 10 : 0;
    const persCcMod = (this.hasPersonality(target, '步履沉重') ? 15 : 0) - (this.hasPersonality(target, '刀尖舔血') ? 25 : 0) + adjCoreBonus;
    const tierRes = this.getTierCcResistBonus(target) + (target.derived?.cc_resist || 0) + persCcMod;
    const effResist = resist + tierRes;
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

  addPopup(u, text, color = '#ffe58f') {
    this.animQueue.push({ type: 'popup', col: u.col, row: u.row, text, color });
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

    // Floor 2 Boss【巨浪巨熊】潮濕霸主: Heal 5% maxHp at turn start when standing in shallow basin
    const curTileBear = this.map.tiles.get(coordKey(actor.coord));
    if (actor.id.includes('boss_wave_bear') && curTileBear && curTileBear.terrain === 'basin' && actor.hp < actor.maxHp) {
      const bHeal = Math.max(10, Math.round(actor.maxHp * 0.05));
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
    if (!this.hasAffix(actor, 'aff_stance_extend')) actor.stance = null;
    actor.highgroundUsedThisTurn = false;
    actor.insightBlockCharges = 2;
    actor.blockedSkillsThisTurn = new Set();
    actor.chosenUsedThisTurn = false;
    actor.movedThisTurn = false;
    actor.aimBonusRange = 0;
    actor.benleiCount = 0;
    actor.assistFireCount = 0;
    actor.scapegoatActive = false;
    if (actor.fireHeartTurns > 0) actor.fireHeartTurns--;
    if (actor.flameBladeTurns > 0) actor.flameBladeTurns--;
    if (actor.rallyTurns > 0) actor.rallyTurns--;
    if (actor.grievous > 0) actor.grievous--;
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
    // Expire outdated ground objects & formations
    this.groundObjects = this.groundObjects.filter(o => this.cycleNum <= o.expiresCycle);
    this.groundZones = this.groundZones.filter(z => this.cycleNum <= z.expiresCycle);
    if (actor.root > 0) actor.root--;
    if (actor.mindEyeTurns > 0) {
      actor.mindEyeTurns--;
      if (actor.mindEyeTurns === 0) actor.mindEyeTargetId = null;
    }
    if (actor.hoverTurns > 0) {
      actor.hoverTurns--;
      if (actor.hoverTurns === 0 && !actor.isSummon) {
        actor.flying = false;
        if (actor.stance === 'hover') actor.stance = null;
        this.log(`🍃 ${actor.name} 結束【馭風凌空】安全降落地面。`);
      }
    }

    // 411【磁極雙星】: Start-of-turn magnetic attraction & collision blast
    if (actor.magneticLink && this.cycleNum <= actor.magneticLink.expiresCycle) {
      const ml = actor.magneticLink;
      const ua = this.getUnit(ml.aId);
      const ub = this.getUnit(ml.bId);
      if (ua && ua.alive && ub && ub.alive) {
        if (hexDistance(ua.coord, ub.coord) > 1) {
          this.applyKnockback(ua, hexDirectionIndex(ua.coord, ub.coord), 1, actor, true);
          this.applyKnockback(ub, hexDirectionIndex(ub.coord, ua.coord), 1, actor, true);
        }
        if (hexDistance(ua.coord, ub.coord) <= 1) {
          const bDmg = Math.max(20, Math.round(actor.derived.mag_atk * 0.9 * (100 / (100 + ua.derived.mag_def))));
          this.applyRawDamage(ua, bDmg, `磁爆 -${bDmg}`, '#91d5ff', actor);
          this.applyRawDamage(ub, bDmg, `磁爆 -${bDmg}`, '#91d5ff', actor);
          ua.ctb += 100; ub.ctb += 100;
          actor.magneticLink = null;
          this.log(`🧲 ${ua.name} 與 ${ub.name} 遭【磁極雙星】吸撞引爆，各承受 ${bDmg} 雷傷並【失衡】！`);
        }
      } else {
        actor.magneticLink = null;
      }
    }

    // 414【先知溯時】: Start-of-turn 0-AP tactical rewind if anchored ally lost >= 15% HP
    if (actor.timeAnchor) {
      const anc = actor.timeAnchor;
      actor.timeAnchor = null;
      const t = this.getUnit(anc.targetId);
      if (t && t.alive && t.hp < anc.hp - Math.round(t.maxHp * 0.15)) {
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
        const restored = Math.max(0, anc.hp - t.hp);
        t.hp = Math.min(t.maxHp, anc.hp);
        t.curMp = Math.min(t.maxMp, anc.mp);
        actor.stats.healDone += restored;
        this.animQueue.push({ type: 'vfx', shape: 'heal_pillar', fromCol: t.col, fromRow: t.row, toCol: t.col, toRow: t.row, color: '#87e8de', size: 1.3 });
        this.addPopup(t, `⏳ 溯時 +${restored}`, '#87e8de');
        this.log(`⏳ ${actor.name} 觸發【先知溯時】將 ${t.name} 倒帶回快照位置並復原 ${restored} HP！`);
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
      } else if (z.kind === 'mirage_mist' && actor.faction === z.faction) {
        triggeredZoneKinds.add('mirage_mist');
        const hAmt = Math.min(actor.maxHp - actor.hp, Math.round(actor.maxHp * 0.06));
        if (hAmt > 0) {
          actor.hp += hAmt;
          this.addPopup(actor, `水霧 +${hAmt}`, '#87e8de');
        }
      } else if (z.kind === 'thunder_jail' && actor.faction !== z.faction && !actor.flying && !this.hasAffix(actor, 'aff_levitate_boots')) {
        triggeredZoneKinds.add('thunder_jail');
        const lDmg = Math.max(12, Math.round((z.power || 60) * 0.45 * (100 / (100 + actor.derived.mag_def))));
        const owner = this.getUnit(z.ownerId);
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
          .filter(u => u.alive && u.faction !== actor.faction && u.stealth === 0 && hexDistance(actor.coord, u.coord) <= maxR)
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
    if ((actor.derived?.mp_regen || 0) > 0 && actor.curMp < actor.maxMp) {
      actor.curMp = Math.min(actor.maxMp, actor.curMp + Math.round(actor.derived.mp_regen));
    }
    if (actor.equipAntiHealTurns > 0) {
      actor.equipAntiHealTurns--;
      if (actor.equipAntiHealTurns === 0) actor.equipAntiHealPct = 0;
    }
    actor.usedSelfBuffsThisTurn = new Set();
    if (actor.meditateTurns > 0) {
      actor.meditateTurns--;
      actor.ap = Math.min(6, actor.ap + 2);
      this.addPopup(actor, '冥想 +2 AP!', '#69c0ff');
    }
    if (actor.storedApNextTurn > 0) {
      const bonusAp = actor.storedApNextTurn;
      actor.storedApNextTurn = 0;
      actor.ap = Math.min(6, actor.ap + bonusAp);
      this.addPopup(actor, `養精蓄銳 +${bonusAp} AP!`, '#95de64');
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
      if (actor.mindEyeTurns === 0) actor.mindEyeTargetId = null;
    }
    if (actor.hoverTurns > 0) {
      actor.hoverTurns--;
      if (actor.hoverTurns === 0 && !actor.isSummon) {
        actor.flying = false;
        if (actor.stance === 'hover') actor.stance = null;
        this.log(`🍃 ${actor.name} 結束【馭風凌空】安全降落地面。`);
      }
    }

    // 411【磁極雙星】: Start-of-turn magnetic attraction & collision blast
    if (actor.magneticLink && this.cycleNum <= actor.magneticLink.expiresCycle) {
      const ml = actor.magneticLink;
      const ua = this.getUnit(ml.aId);
      const ub = this.getUnit(ml.bId);
      if (ua && ua.alive && ub && ub.alive) {
        if (hexDistance(ua.coord, ub.coord) > 1) {
          this.applyKnockback(ua, hexDirectionIndex(ua.coord, ub.coord), 1, actor, true);
          this.applyKnockback(ub, hexDirectionIndex(ub.coord, ua.coord), 1, actor, true);
        }
        if (hexDistance(ua.coord, ub.coord) <= 1) {
          const bDmg = Math.max(20, Math.round(actor.derived.mag_atk * 0.9 * (100 / (100 + ua.derived.mag_def))));
          this.applyRawDamage(ua, bDmg, `磁爆 -${bDmg}`, '#91d5ff', actor);
          this.applyRawDamage(ub, bDmg, `磁爆 -${bDmg}`, '#91d5ff', actor);
          ua.ctb += 100; ub.ctb += 100;
          actor.magneticLink = null;
          this.log(`🧲 ${ua.name} 與 ${ub.name} 遭【磁極雙星】吸撞引爆，各承受 ${bDmg} 雷傷並【失衡】！`);
        }
      } else {
        actor.magneticLink = null;
      }
    }

    // 414【先知溯時】: Start-of-turn 0-AP tactical rewind if anchored ally lost >= 15% HP
    if (actor.timeAnchor) {
      const anc = actor.timeAnchor;
      actor.timeAnchor = null;
      const t = this.getUnit(anc.targetId);
      if (t && t.alive && t.hp < anc.hp - Math.round(t.maxHp * 0.15)) {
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
        const restored = Math.max(0, anc.hp - t.hp);
        t.hp = Math.min(t.maxHp, anc.hp);
        t.curMp = Math.min(t.maxMp, anc.mp);
        actor.stats.healDone += restored;
        this.animQueue.push({ type: 'vfx', shape: 'heal_pillar', fromCol: t.col, fromRow: t.row, toCol: t.col, toRow: t.row, color: '#87e8de', size: 1.3 });
        this.addPopup(t, `⏳ 溯時 +${restored}`, '#87e8de');
        this.log(`⏳ ${actor.name} 觸發【先知溯時】將 ${t.name} 倒帶回快照位置並復原 ${restored} HP！`);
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
      // 06.【沉著待機】: Mark bonus for next turn if no damage was dealt this turn
      if (!actor.dealtDmgThisTurn && this.hasPersonality(actor, '沉著待機')) {
        actor.calmWaitBonusPending = true;
      }
      // 423【迅猛連擊】 / 22.【先聲奪人】: Exempt AP backswing penalty
      const effectiveApBackswing = Math.max(0, spentAp + (actor.didFreeBasicThisTurn ? 1 : 0) - (actor.firstStrikeExemptAp || 0));
      let backswing = actor.quickExitReady ? 0 : effectiveApBackswing * 120;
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
    const isFalcon = kind === 'falcon';
    const maxHp = isBear
      ? Math.round(180 + (per + cha) * 3.2)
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
      phys_def: isBear ? Math.round(55 + per * 1.1) : Math.round(actor.derived.phys_def * 0.7),
      mag_def: isBear ? Math.round(40 + cha * 0.9) : Math.round(actor.derived.mag_def * 0.7),
      dodge_pct: isFalcon ? 28 : (isBear ? 4 : actor.derived.dodge_pct),
      ctb_speed: isFalcon ? 240 : (isBear ? 145 : actor.derived.ctb_speed),
      move_points: isFalcon ? 10 : (isBear ? 6 : actor.derived.move_points),
    };
    const summonSkills = isBear
      ? [{ id: 'bear_swipe', name: '熊掌猛拍', kind: 'attack_skill', ap: 1, mp: 0, cd: 1, range: 1, mult: 1.0, knockback: 1 }]
      : isFalcon
        ? [{ id: 'falcon_dive', name: '高空俯衝', kind: 'attack_skill', ap: 1, mp: 0, cd: 0, range: 1, mult: 1.05 }]
        : [{ id: 'clone_strike', name: '影襲', kind: 'attack_skill', ap: 1, mp: 0, cd: 0, range: 1, mult: 0.95 }];

    const unit = {
      id: `sum_${actor.id}_${kind}_${this.turnCount}`,
      name: isBear ? `${actor.name}的戰熊` : isFalcon ? `${actor.name}的獵鷹` : `${actor.name}的分身`,
      faction: actor.faction,
      isSummon: true,
      ownerId: actor.id,
      summonKind: kind,
      flying: isFalcon,
      sprite: kind === 'shadow_clone' ? actor.sprite : this.makeSummonSprite(kind),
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
      keystones: [],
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
    this.animQueue.push({ type: 'vfx', shape: 'heal_pillar', fromCol: spawnTile.col, fromRow: spawnTile.row, toCol: spawnTile.col, toRow: spawnTile.row, color: '#ffd666', size: 1.15 });
    this.addPopup(unit, isBear ? '🐻 戰熊登場!' : isFalcon ? '🦅 獵鷹升空!' : '🥷 影分身!', '#ffd666');
    this.log(`✨ ${actor.name} 召喚了【${unit.name}】（HP ${maxHp}）加入戰場！`);
    return true;
  }

  castSelfBuff(actor, sk) {
    if (actor.didFreeBasicThisTurn) return false; // 0-AP free basic locks out active skills for the rest of the turn
    if (this.tryInsightSkillBlock(actor, sk)) return false;
    if (!this.payFreezeBreakIfNeeded(actor, sk.ap)) return false;
    actor.ap = Math.max(0, actor.ap - sk.ap);
    actor.curMp = Math.max(0, actor.curMp - (sk.mp || 0));
    actor.skillsCastThisTurn = (actor.skillsCastThisTurn || 0) + 1;
    if (sk.cd > 0) actor.cds[sk.id] = sk.cd;
    actor.stats.skillsUsed[sk.name] = (actor.stats.skillsUsed[sk.name] || 0) + 1;
    if (sk.id === 'sk_410_1' && this.hasEmergencySubstitute(actor)) return false; // 純被動【危急替身】不可主動施放
    if (sk.summon_kind) {
      return this.summonCompanion(actor, sk);
    }
    let note = `施展【${sk.name}】進入增益態勢！`;
    if (sk.id === 'sk_404_1' || sk.id === 'sk_407_3') {
      actor.aimBonusRange = 1;
      actor.stance = sk.id === 'sk_404_1' ? 'aim' : 'turret';
      note = `進入【${sk.name}】態勢（射程 +1${sk.id === 'sk_407_3' ? '、免疫擊退拉拽' : ''}）！`;
    } else if (sk.id === 'sk_402_1') {
      actor.stance = 'deflect';
      note = `展開【卸力】態勢（減傷 25% 並反擊近身敵人）！`;
    } else if (sk.id === 'sk_403_4') {
      actor.stealth = 2;
      this.reduceEmergencySubstituteCd(actor);
      note = `施展【暗影潛行】隱匿身形（2 輪）！`;
    } else if (sk.id === 'sk_408_1' || sk.id === 'sk_409_4' || sk.id === 'sk_419_2') {
      const sh = sk.id === 'sk_409_4'
        ? Math.round((actor.baseStats?.CON || 20) * 6 * (1 + (actor.derived?.heal_shield_pct || 0) / 100))
        : Math.round(actor.maxHp * 0.22);
      actor.shield = Math.max(actor.shield, sh);
      actor.stats.shieldDone += sh;
      if (sk.id === 'sk_409_4') {
        actor.scapegoatActive = true;
        note = `展開【代罪羔羊】獲得 ${sh} 護盾並建立全隊 70% 轉傷連結！`;
      } else if (sk.id === 'sk_419_2') {
        actor.flameBladeTurns = 2;
        note = `展開【炎鎧魔劍】獲得 ${sh} 護盾與 2 輪烈焰附魔！`;
      } else {
        note = `展開【${sk.name}】獲得 ${sh} 點護盾！`;
      }
    } else if (sk.id === 'sk_419_3') {
      actor.fireHeartTurns = 2;
      note = `施展【烈火焚心】物攻 -25%、魔攻大幅轉化（2 輪）！`;
    } else if (sk.id === 'sk_411_2') {
      actor.stance = 'benlei';
      note = `進入【奔雷態勢】移動即劈落雷擊（單輪上限 3 次）！`;
    } else if (sk.id === 'sk_421_1') {
      actor.stance = 'assist_fire';
      note = `進入【援護射擊】態勢，友軍出手時同步補射！`;
    } else if (sk.id === 'sk_421_3') {
      actor.stance = 'overwatch';
      note = `進入【戒備射擊】態勢，敵方放招時搶先斷法射擊！`;
    } else if (sk.id === 'sk_405_2') {
      actor.meditateTurns = 2;
      note = `進入【冥想】凝神聚氣（下 2 輪開局各額外 +2 AP）！`;
    } else if (sk.id === 'sk_404_4') {
      const stored = actor.ap;
      actor.ap = 0;
      actor.storedApNextTurn = Math.min(6, (actor.storedApNextTurn || 0) + stored);
      note = `施展【養精蓄銳】蓄存 ${stored} 點 AP 留待下輪爆發！`;
    } else if (sk.id === 'sk_405_3') {
      this.placeGroundZone(actor, 'arcane_amp', actor.coord, 1, 2, 0.25);
      note = `展開【奧術增幅陣】（半徑 1 環友軍法傷 +25%）！`;
    } else if (sk.id === 'sk_413_2') {
      this.placeGroundZone(actor, 'arcane_amp', actor.coord, 1, 2, 0.2);
      note = `立起【寒冰稜鏡】（折射增幅半徑 1 環友軍魔傷 +20%）！`;
    } else if (sk.id === 'sk_412_3') {
      actor.flying = true;
      actor.stance = 'hover';
      actor.hoverTurns = 2;
      note = `施展【馭風凌空】升空懸浮（2 輪，免疫純近戰主動攻擊）！`;
    } else if (sk.id === 'sk_417_2') {
      const visibleFoes = this.units.filter(f => f.alive && f.faction !== actor.faction && f.stealth === 0);
      const inRange = visibleFoes.filter(f => hexDistance(actor.coord, f.coord) <= 5);
      const targetFoe = (inRange.length ? inRange : visibleFoes).sort((a, b) => hexDistance(actor.coord, a.coord) - hexDistance(actor.coord, b.coord))[0];
      if (targetFoe) {
        actor.mindEyeTargetId = targetFoe.id;
        actor.mindEyeTurns = 2; // Lasts through this turn + next turn (does NOT overwrite actor.stance)
      }
      note = `瞬發開啟【心眼】，鎖定 ${targetFoe ? targetFoe.name : '目標'}（攻擊必中且無視格擋，不覆寫態勢）！`;
    } else if (sk.id === 'sk_416_4') {
      this.placeGroundZone(actor, 'bagua', actor.coord, 1, 2, 1);
      note = `展開【八卦陣】（反彈首發敵方遠程投射物）！`;
    } else {
      actor.stance = sk.id;
    }
    this.animQueue.push({ type: 'vfx', shape: 'shield_dome', fromCol: actor.col, fromRow: actor.row, toCol: actor.col, toRow: actor.row, color: '#ffd666', size: 1.05 });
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
            if ((sk.id === 'sk_404_1' && actor.stance === 'aim') || (sk.id === 'sk_407_3' && actor.stance === 'turret') || actor.stance === sk.id) {
              continue; // Already in this stance -> skip redundant recast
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

  moveUnit(u, newCoord, occ = null, isForced = false) {
    if (!isForced && (u.stance === 'turret' || u.stance === 'hover' || u.root > 0)) return; // 407【重座砲台】/ 412【馭風凌空】/【定身】
    if (coordKey(u.coord) === coordKey(newCoord)) return;
    const endT = this.map.tiles.get(coordKey(newCoord));
    if (!endT) return;
    const rawPath = this.findPath(u.coord, newCoord, occ);
    if (rawPath.length < 2) return;

    const finalPath = [rawPath[0]];
    let prevTile = this.getTileByColRow(rawPath[0].col, rawPath[0].row);
    let interceptedBy = null;
    let climbed = false;

    for (let i = 1; i < rawPath.length; i++) {
      const step = rawPath[i];
      const stepTile = this.getTileByColRow(step.col, step.row);
      if (!stepTile) break;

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
      const trapIdx = this.groundObjects.findIndex(o => o.kind === 'trap' && o.faction !== u.faction && coordKey(o.coord) === stepKey);
      if (trapIdx >= 0 && !u.flying && !this.hasAffix(u, 'aff_levitate_boots')) {
        const trap = this.groundObjects.splice(trapIdx, 1)[0];
        const owner = this.getUnit(trap.ownerId);
        const tDmg = Math.max(15, Math.round((trap.power || 60) * 0.75 * (100 / (100 + u.derived.phys_def))));
        const rooted = this.applyHardControl(owner, u, 'phys', 'root', 2);
        this.applyRawDamage(u, tDmg, `🪤 束縛 -${tDmg}`, '#ff7875', owner);
        this.log(`🪤 ${u.name} 誤踩【束縛陷阱】，承受 ${tDmg} 傷害${rooted ? '並陷入【定身】2 輪' : '（免疫定身）'}！`);
        break;
      }

      // Ground Zones trigger on entry (thunder_jail step dmg, fire_warn suppressive shot)
      for (const z of this.groundZones) {
        if (z.faction === u.faction) continue;
        if (z.kind === 'thunder_jail' && !u.flying && !this.hasAffix(u, 'aff_levitate_boots') && hexDistance(stepTile.coord, z.centerCoord) <= z.radius) {
          const lDmg = Math.max(10, Math.round((z.power || 60) * 0.35 * (100 / (100 + u.derived.mag_def))));
          this.applyRawDamage(u, lDmg, `雷獄 -${lDmg}`, '#91d5ff', this.getUnit(z.ownerId));
          if (!u.alive) break;
        }
        if (z.kind === 'fire_warn' && hexDistance(stepTile.coord, z.centerCoord) <= z.radius) {
          if (z.shotsCycle !== this.cycleNum) { z.shotsCycle = this.cycleNum; z.shotsCount = 0; }
          const owner = this.getUnit(z.ownerId);
          if (owner && owner.alive && z.shotsCount < 2) {
            z.shotsCount++;
            this.log(`🎯 ${u.name} 踏入【火力警告】警戒區，遭到 ${owner.name} 壓制射擊！`);
            this.executeAttack(owner, u, { id: 'fire_warn_shot', name: '火力警告', kind: 'basic_attack', ap: 0, mp: 0, cd: 0, range: 6, mult: 0.80, isCounter: true }, true);
            if (!u.alive) break;
          }
        }
      }
      if (!u.alive) break;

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
      // 409【誓約壁壘】: Guard intercept counter-attack also heals lowest-HP ally within radius 1
      if (interceptedBy.alive && interceptedBy.oathWallActive) {
        const healTgt = this.units
          .filter(a => a.alive && a.faction === interceptedBy.faction && hexDistance(interceptedBy.coord, a.coord) <= 1)
          .sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
        if (healTgt) {
          const hAmt = Math.round(healTgt.maxHp * 0.08);
          healTgt.hp = Math.min(healTgt.maxHp, healTgt.hp + hAmt);
          interceptedBy.stats.healDone += hAmt;
          this.addPopup(healTgt, `誓約 +${hAmt}`, '#73d13d');
        }
      }
    }
    // 411【奔雷】: Moving/displacing in benlei stance strikes random enemy with lightning (max 3/turn)
    if (u.alive && u.stance === 'benlei' && (u.benleiCount || 0) < 3) {
      const foes = this.units.filter(f => f.alive && f.faction !== u.faction && f.stealth === 0);
      if (foes.length > 0) {
        u.benleiCount = (u.benleiCount || 0) + 1;
        const foe = foes[Math.floor(this.rand() * foes.length)];
        const lDmg = Math.max(12, Math.round(u.derived.mag_atk * 0.55 - foe.derived.mag_def * 0.25));
        this.animQueue.push({ type: 'vfx', shape: 'orb_bolt', fromCol: u.col, fromRow: u.row, toCol: foe.col, toRow: foe.row, color: '#91d5ff', size: 1.0 });
        this.applyRawDamage(foe, lDmg, `奔雷 -${lDmg}`, '#91d5ff', u);
        this.log(`⚡ ${u.name}【奔雷】劈落雷擊，對 ${foe.name} 造成 ${lDmg} 傷害！`);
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

    if (skill.shield_max_hp_pct) {
      const shAmt = Math.max(0, Math.round(target.maxHp * skill.shield_max_hp_pct * (effHealShieldPct / 100) * healKsMult * fatigueRecvMult));
      target.shield = Math.max(target.shield, shAmt);
      actor.stats.shieldDone += shAmt;
      if (skill.id === 'sk_408_1') {
        target.crystalArmorShield = true;
      }
      if (skill.id === 'sk_409_2') {
        this.placeGroundZone(actor, 'sanctuary', target.coord, 1, 2, (actor.derived.heal_shield_pct || 100) / 100);
      }
      if (skill.id === 'sk_409_3') { actor.stance = 'guard'; actor.oathWallActive = true; }
      if (skill.id === 'sk_402_4') target.stance = 'guard';
      if (skill.id === 'm_gojo_wall') actor.stance = 'gojo_wall';
      this.animQueue.push({ type: 'vfx', shape: 'shield_dome', fromCol: actor.col, fromRow: actor.row, toCol: target.col, toRow: target.row, color: '#91d5ff', size: 1.15 });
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
        m.rallyTurns = Math.max(m.rallyTurns || 0, 1);
        this.addPopup(m, '🎺全軍出擊!', '#ffd666');
      }
      this.animQueue.push({ type: 'vfx', shape: 'shockwave', fromCol: actor.col, fromRow: actor.row, toCol: actor.col, toRow: actor.row, color: '#ffd666', size: 1.6 });
      this.log(`🎺 ${actor.name} 吹響【全軍出擊】！半徑 5 環內我軍淨化、拉條 -120 並獲得 +15% 激勵！`);
      return;
    }

    if (skill.purify) {
      const cnt = this.executePurify(actor, target);
      this.animQueue.push({ type: 'vfx', shape: 'heal_pillar', fromCol: actor.col, fromRow: actor.row, toCol: target.col, toRow: target.row, color: '#91d5ff', size: 1.1 });
      this.addPopup(target, cnt > 0 ? `淨化 ${cnt} 項!` : '淨化', '#91d5ff');
      this.log(`✨ ${actor.name} 施放【${skill.name}】為 ${target.name} 淨化了 ${cnt} 項異常！`);
      if (!skill.heal_base_mult && !skill.heal_max_hp_pct && skill.id !== 'sk_420_4') return;
    }

    if (skill.pull_ctb) {
      target.ctb = Math.max(0, target.ctb - skill.pull_ctb);
      if (this.hasAffix(actor, 'aff_edict_relay')) {
        const nearAlly = this.units.filter(a => a.alive && a.faction === actor.faction && a.id !== target.id && hexDistance(target.coord, a.coord) <= 2)[0];
        if (nearAlly) nearAlly.ctb = Math.max(0, nearAlly.ctb - Math.round(skill.pull_ctb * 0.5));
      }
      this.animQueue.push({ type: 'vfx', shape: 'shockwave', fromCol: actor.col, fromRow: actor.row, toCol: target.col, toRow: target.row, color: '#ffd666', size: 1.2 });
      this.addPopup(target, `拉條 -${skill.pull_ctb}!`, '#ffd666');
      this.log(`🎺 ${actor.name} 施放【${skill.name}】，大幅推進 ${target.name} 的行動條！`);
      return;
    }

    // 414【先知溯時】: Snapshot anchor on target ally (or lowest-HP ally)
    if (skill.id === 'sk_414_4') {
      actor.timeAnchor = { targetId: target.id, coord: target.coord, col: target.col, row: target.row, hp: target.hp, mp: target.curMp };
      this.addPopup(target, '⏳ 時間錨點!', '#87e8de');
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
      this.animQueue.push({ type: 'vfx', shape: 'shockwave', fromCol: actor.col, fromRow: actor.row, toCol: actor.col, toRow: actor.row, color: '#ffd666', size: 1.6 });
      this.log(`🎺 ${actor.name} 吹響【全軍出擊】！半徑 4 環內我軍大幅拉條並獲得 +15% 激勵！`);
      return;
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
      const amt = Math.max(0, Math.round(ht.maxHp * basePct * (effHealShieldPct / 100) * healKsMult * effPenalty * fatigueRecvMult));
      const actual = Math.min(ht.maxHp - ht.hp, amt);
      const overflow = Math.max(0, amt - actual);
      ht.hp += actual;
      actor.stats.healDone += actual;
      totalHealed += actual;
      if (ht.id !== target.id && actual > 0) this.addPopup(ht, `+${actual}`, '#73d13d');
      if (overflow > 0 && this.hasAffix(actor, 'aff_field_med')) {
        const addedSh = Math.min(Math.round(ht.maxHp * 0.30) - (ht.shield || 0), overflow);
        if (addedSh > 0) {
          ht.shield = (ht.shield || 0) + addedSh;
          actor.stats.shieldDone += addedSh;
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
    this.animQueue.push({
      type: 'vfx',
      shape: 'heal_pillar',
      fromCol: actor.col,
      fromRow: actor.row,
      toCol: target.col,
      toRow: target.row,
      color: '#73d13d',
      size: 1.1,
    });
    this.addPopup(target, `+${amt}`, '#73d13d');
    this.log(`✨ ${actor.name} 施放【${skill.name}】為 ${target.name} 回復 ${amt} HP！`);
  }

  executeAttack(actor, target, skill, isAoeSplash = false) {
    // Ironclad anti-friendly-fire guard: attack skills NEVER target self or allies!
    if (!target || !target.alive || target.faction === actor.faction) return;
    // Handle dash_to_target melee charges (e.g. Wild Boar headbutt) so the attacker physically dashes adjacent first!
    if (!isAoeSplash && skill.dash_to_target && hexDistance(actor.coord, target.coord) > 1) {
      const occ = this.getOccupiedKeys(actor.id);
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
      if (bestAdj) {
        this.moveUnit(actor, bestAdj, occ);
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

      // Pick VFX template (including flying crescent sword-aura for 新月斬/橫掃千軍/裂焰重斬)
      let vfxShape = 'slash';
      let vfxColor = '#fff3c4';
      if (skill.id === 'sk_401_3' || skill.id === 'sk_401_4' || skill.id === 'sk_418_3') {
        vfxShape = 'crescent_wave'; vfxColor = '#ffd666';
      } else if (skill.id === 'sk_419_1') {
        vfxShape = 'crescent_wave'; vfxColor = '#ff7a45';
      } else if (skill.id === 'sk_418_2') {
        vfxShape = 'impact_drop'; vfxColor = '#ff9c6e';
      } else if (skill.aoe_radius > 0 || skill.stagger || skill.radius) { vfxShape = 'shockwave'; vfxColor = isSpell ? '#ff7a45' : '#ffa940'; }
      else if (skill.arc || (isRanged && !isSpell)) { vfxShape = 'arrow_arc'; vfxColor = isSpell ? '#95de64' : '#ffd666'; }
      else if (isSpell) { vfxShape = 'orb_bolt'; vfxColor = '#91d5ff'; }
      else if (skill.poison_stacks) { vfxShape = 'thrust'; vfxColor = '#b37feb'; }
      else if (skill.id === 'e_scissor_cross') { vfxShape = 'cross_slash'; vfxColor = '#ff7875'; }
      this.animQueue.push({
        type: 'vfx',
        shape: vfxShape,
        fromCol: actor.col,
        fromRow: actor.row,
        toCol: skill.aoe_center_self ? actor.col : target.col,
        toRow: skill.aoe_center_self ? actor.row : target.row,
        color: vfxColor,
        size: skill.aoe_radius >= 2 ? 1.65 : (skill.aoe_radius === 1 ? 1.3 : 1.0),
      });
    }

    // Pure non-damage tactical skills (marks, smoke, zones, time anchor): apply effects without dealing weapon/spell damage
    if (!isAoeSplash && (skill.non_damage || skill.mult === 0 || ['sk_404_3', 'sk_403_2', 'sk_403_3', 'sk_415_1', 'sk_414_4', 'sk_421_2'].includes(skill.id))) {
      if (skill.id === 'sk_404_3') {
        target.stealth = 0;
        target.vulnerable = Math.max(target.vulnerable || 0, 2);
        target.vulnPct = Math.max(target.vulnPct || 0, 20);
        this.addPopup(target, '🎯獵人印記 +20%易傷!', '#ff7875');
        this.log(`🎯 ${actor.name} 對 ${target.name} 施展【獵人印記】（破隱＋2 輪易傷 +20%）！`);
      } else if (skill.id === 'sk_403_3') {
        this.placeGroundZone(actor, 'smoke', target.coord, 1, 2, 1);
        this.addPopup(target, '💨煙霧展開!', '#bfbfbf');
        this.log(`💨 ${actor.name} 投擲【煙霧彈】，於目標區域展開 2 輪濃煙（區內閃避 +25%）！`);
      } else if (skill.id === 'sk_403_2') {
        // 403【追殺印記】: Infinite duration, purifiable, max 1 active mark per caster, does NOT break stealth
        for (const u of this.units) {
          if (u.stalkMarkBy === actor.id) u.stalkMarkBy = null;
          if (u.stalkBountyBy === actor.id) u.stalkBountyBy = null;
        }
        const brs = actor.skillBranches?.sk_403_2 || [];
        const hasSnipe = brs.includes('sk_403_2_b1');
        const hasBounty = brs.includes('sk_403_2_b4');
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
      } else if (skill.id === 'sk_415_1') {
        this.placeGroundZone(actor, 'mirage_mist', target.coord, 1, 2, 1);
        this.addPopup(target, '🌫️鏡花水月!', '#87e8de');
        this.log(`🌫️ ${actor.name} 展開【鏡花水月】迷幻水霧（2 輪，敵方受干擾、友軍減傷回血）！`);
      } else if (skill.id === 'sk_414_4') {
        target.timeAnchor = { coord: { ...target.coord }, col: target.col, row: target.row, hp: target.hp, curMp: target.curMp, turnsLeft: 2 };
        this.addPopup(target, '⏳時間錨點!', '#d3adf7');
        this.log(`⏳ ${actor.name} 在 ${target.name} 身上打下【先知溯時】時間錨點（2 輪）！`);
      } else if (skill.id === 'sk_421_2') {
        this.placeGroundZone(actor, 'fire_warn', target.coord, 2, 2, actor.derived.phys_atk);
        this.addPopup(target, '🎯火力警告區!', '#faad14');
        this.log(`🎯 ${actor.name} 標記【火力警告】半徑 2 環警戒區（2 輪，敵方踏入觸發壓制射擊）！`);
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
    // 416【八卦陣】: Reflect first enemy ranged projectile targeting an ally inside bagua zone (max 1 global reflection)
    if (isRanged && !skill.isReflected && !isAoeSplash) {
      const bagua = this.groundZones.find(z => z.kind === 'bagua' && z.faction === target.faction && !z.reflectUsed && hexDistance(target.coord, z.centerCoord) <= z.radius);
      if (bagua) {
        bagua.reflectUsed = true;
        this.addPopup(target, '☯️ 八卦反彈!', '#87e8de');
        this.log(`☯️ ${actor.name} 的遠程【${skill.name}】被【八卦陣】原路反彈！`);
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
    const dodgeSureHit = sureHit || skill.id === 'sk_404_5' || skill.id === 'sk_421_4';
    const rawDodge = this.getFatiguedStat(target, 'dodge_pct', 0.82) + bushBonus + extraDodge - (actor.derived.accuracy_pct + actorAccBonus - actorAccPenalty) * 0.5;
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
      this.addPopup(target, '閃避!', '#91d5ff');
      this.log(`💨 ${actor.name} 的【${skill.name}】被 ${target.name} 靈巧閃避！`);
      return;
    }

    // 【危急替身】純被動反應：即將承受敵方單次直接傷害前自動觸發（不含 DOT／營火／疲勞；硬控期間禁用）
    if (target.alive && target.faction !== actor.faction && this.isEmergencySubstituteReady(target)) {
      this.triggerEmergencySubstitute(target, actor);
      return;
    }

    // 421【戒備射擊】: Enemy overwatch preemptively interrupts enemy attack skills once
    if (!isAoeSplash && !skill.isCounter && (skill.kind === 'attack_skill' || skill.kind === 'offensive_spell')) {
      const watcher = this.units.find(f =>
        f.alive && f.faction !== actor.faction && f.stance === 'overwatch' &&
        hexDistance(f.coord, actor.coord) <= 5
      );
      if (watcher) {
        watcher.stance = null;
        this.addPopup(watcher, '戒備斷招!', '#ffe58f');
        this.log(`🎯 ${watcher.name} 觸發【戒備射擊】搶先狙擊 ${actor.name}！`);
        this.executeAttack(watcher, actor, { id: 'overwatch_shot', name: '戒備射擊', kind: 'basic_attack', ap: 0, mp: 0, cd: 0, range: 5, mult: 0.85, stagger: 80, isCounter: true }, true);
        if (!actor.alive) return;
      }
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
    // 403【追殺印記】二段增傷 (+20% 或【狙殺】3D 距離增傷)
    if (skill.kind === 'attack_skill' && actor.stalkBonusTargetId === target.id) {
      mult *= (1 + (actor.stalkSnipeBonus || 0.20));
      actor.stalkBonusTargetId = null;
      actor.stalkSnipeBonus = 0;
      if (target.stalkMarkBy === actor.id && !target.stalkBountyBy) target.stalkMarkBy = null;
    }
    // 404【瞄準】stance: stationary ranged attacks gain +25% damage
    if (isRanged && actor.stance === 'aim' && !actor.movedThisTurn) {
      mult *= 1.25;
    }
    // 417【十字連斬】: stationary +25% + execute bonus up to +50%
    if (skill.id === 'sk_417_3') {
      if (!actor.movedThisTurn) mult *= 1.25;
      mult *= 1 + Math.min(0.50, (1 - target.hp / target.maxHp) * 0.65);
    }
    // 419【炎鎧魔劍】: melee attacks gain +20% fire dmg & apply burn
    if (!isRanged && actor.flameBladeTurns > 0) mult *= 1.20;
    // 419【紅蓮煉獄】: detonate existing burn for +35% burst
    if (skill.id === 'sk_419_4' && target.burn > 0) {
      mult *= 1.35;
      target.burn = 0;
      this.addPopup(target, '煉獄引爆!', '#ff4d4f');
    }
    // 420【斬將奪旗】: +35% if target already took ally damage this cycle
    if (skill.id === 'sk_420_2' && target.hitCycle === this.cycleNum) mult *= 1.35;
    // 404【弱點穿甲狙擊】: X-skill consume all remaining AP (+35% per extra AP)
    if (!isAoeSplash && skill.id === 'sk_404_5') {
      const extraAp = Math.max(0, actor.ap);
      actor.ap = 0;
      mult *= (1 + extraAp * 0.35);
      this.addPopup(actor, `🎯 穿甲狙擊 (${extraAp + (skill.ap || 2)} AP)!`, '#ffd666');
    }
    // 413【滅殺炮】: Consume all remaining AP (+35% per extra AP) & +25% if allied formation exists
    if (!isAoeSplash && skill.id === 'sk_413_4') {
      const extraAp = Math.max(0, actor.ap);
      actor.ap = 0;
      mult *= (1 + extraAp * 0.35);
      if (this.groundZones.some(z => z.faction === actor.faction)) mult *= 1.25;
      this.addPopup(actor, `💥 滅殺炮 (${extraAp + (skill.ap || 1)} AP)!`, '#ff4d4f');
    }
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
    // 419【烈火焚心】: phys_atk -25%, mag_atk +STR * 1.8
    if (actor.fireHeartTurns > 0) {
      rawAtk = isSpell
        ? Math.round(rawAtk + (actor.baseStats?.STR || 15) * 1.8)
        : Math.round(rawAtk * 0.75);
    }
    let def = Math.round(this.getFatiguedStat(target, isSpell ? 'mag_def' : 'phys_def', 0.82));
    if (!isSpell && target.armorBreak > 0) def = Math.round(def * 0.75);
    if (isSpell && target.magDefBreak > 0) def = Math.round(def * 0.75);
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
    // Affix【鐵履紮根】: Stationary melee ignores 20% phys_def
    if (!isSpell && !isRanged && !actor.movedThisTurn && this.hasAffix(actor, 'aff_iron_root_boots')) {
      def = Math.round(def * 0.80);
    }
    for (const ef of actorKs) {
      if (!isSpell && ef.physPen) def = Math.round(def * (1 - ef.physPen));
    }

    const actorWeapon = this.getUnitWeaponType(actor);
    let fMult = facingMultiplier(actor.coord, target.coord, target.facing);
    // Weapon Passive【暗影態勢】(dagger): Upgrade flank (1.3x) to full rear backstab (1.5x) on all attacks/skills
    if (fMult >= 1.3 && actorWeapon === 'dagger') fMult = 1.5;
    if (skill.id === 'sk_410_4') fMult = Math.max(fMult, 1.5); // 【凌空射擊】強制判定為正後 1.5x
    const resolvedDirMult = fMult;
    // 38.【只顧眼前】: Flank/rear incoming facing mult +0.2x
    if (fMult >= 1.3 && this.hasPersonality(target, '只顧眼前')) fMult = Number((fMult + 0.2).toFixed(1));
    const hDiff = (aTile ? aTile.height : 0) - (tTile ? tTile.height : 0);
    // Ranged keeps full ±8%/level (-15%..+20%); melee height bonus/penalty halved to ±4%/level (-8%..+10%)
    const hMult = isRanged
      ? 1 + Math.max(-0.15, Math.min(0.20, hDiff * 0.08))
      : 1 + Math.max(-0.08, Math.min(0.10, hDiff * 0.04));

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
    const insightCrit = actor.insightTargetId === target.id;
    if (insightCrit) actor.insightTargetId = null;
    const crit = insightCrit || (skill.guaranteed_crit_stealth_or_rear && (actor.stealth > 0 || fMult >= 1.5)) || this.rollChance(actor.derived.crit_rate + extraCrit, actor, true);
    // Affix【鷹眼貫空】: Ranged physical attack from high ground (hDiff > 0) or dist >= 6 ignores 20% phys_def
    if (isRanged && !isSpell && (hDiff > 0 || hexDistance(actor.coord, target.coord) >= 6) && this.hasAffix(actor, 'aff_eagle_pierce')) {
      def = Math.round(def * 0.80);
    }
    // Weapon Passive【強弓勁弩】(bow): All-range physical damage scales inversely with target effective phys_def
    if (!isSpell && actorWeapon === 'bow') {
      const lowDefRatio = 100 / (100 + Math.max(0, def));
      mult *= (1 + 0.45 * lowDefRatio * lowDefRatio);
    }
    const wideSwingCrit = this.hasPersonality(actor, '大開大合') ? 20 : 0;
    const extraCritDmg = (actor.derived?.crit_dmg || 0) + (actor.derived?.universal_crit_dmg || 0) + wideSwingCrit;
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
      // Weapon Passive【持盾守勢】(shield_sword): Recover 3% missing HP on successful block
      if (this.getUnitWeaponType(target) === 'shield_sword' && target.hp < target.maxHp) {
        const recHp = Math.max(1, Math.round((target.maxHp - target.hp) * 0.03));
        target.hp = Math.min(target.maxHp, target.hp + recHp);
        this.addPopup(target, `持盾 +${recHp}`, '#73d13d');
      }
    }
    // Weapon Passive【重刃破盾】(greatsword): +35% dmg vs shield, +10% dmg vs active stance
    if (!isSpell && actorWeapon === 'greatsword' && (skill.kind === 'basic_attack' || skill.category === '武器戰技')) {
      if (target.shield > 0) drMult *= 1.35;
      if (target.stance) drMult *= 1.10;
    }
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
    // 415【鏡花水月】: Allies inside mirage mist take -15% damage
    if (this.groundZones.some(z => z.kind === 'mirage_mist' && z.faction === target.faction && hexDistance(target.coord, z.centerCoord) <= z.radius)) {
      drMult *= 0.85;
    }
    // 402【卸力】: 25% damage reduction on direct hits
    if (target.stance === 'deflect') drMult *= 0.75;
    // 407【穿甲破陣箭】: 2.0x damage against active shield
    if (skill.id === 'sk_407_2' && target.shield > 0) drMult *= 2.0;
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
    this.applyRawDamage(target, finalDmg, crit ? `暴擊 ${finalDmg}!` : `-${finalDmg}`, crit ? '#ffcf52' : '#ff7875', actor);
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
    this.log(`${isSpell ? '🔮' : '⚔️'} ${actor.name} 以【${skill.name}】命中 ${target.name}（${fMult.toFixed(1)}×）造成 ${finalDmg} 傷害${crit ? '（暴擊！）' : ''}！`);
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
        let setback = this.hasAffix(target, 'aff_steady_focus') ? 40 : 80;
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
      if (skill.frost_turns) {
        target.frost = Math.max(target.frost, skill.frost_turns);
      }
      if (skill.burn_turns) {
        target.burn = Math.max(target.burn, skill.burn_turns);
        this.animQueue.push({ type: 'vfx', shape: 'impact_drop', fromCol: target.col, fromRow: target.row, toCol: target.col, toRow: target.row, color: '#ff7a45', size: 0.9 });
      }
      if (skill.bleed_turns || (skill.flank_bleed_turns && fMult >= 1.3)) {
        target.bleed = Math.max(target.bleed, skill.bleed_turns || skill.flank_bleed_turns);
        target.bleedPower = Math.max(target.bleedPower || 0, actor.derived.phys_atk);
      }
      if (skill.poison_stacks) {
        const unitDmg = 6 + Math.round(Math.max(actor.baseStats.AGI || 0, actor.baseStats.MAG || 0) * 0.15);
        const flankBonus = (skill.id === 'sk_403_1' && fMult >= 1.3) ? 1 : 0;
        target.poison = Math.min(10, target.poison + skill.poison_stacks + flankBonus);
        target.poisonUnitDmg = Math.max(target.poisonUnitDmg || 0, unitDmg);
        this.animQueue.push({ type: 'vfx', shape: 'curse_sigil', fromCol: target.col, fromRow: target.row, toCol: target.col, toRow: target.row, color: '#b37feb', size: 1.0 });
      }
      const formExt = this.hasAffix(actor, 'aff_formation_extend') ? 1 : 0;
      if (skill.armor_break_turns) target.armorBreak = Math.max(target.armorBreak, skill.armor_break_turns + formExt);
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
          actor.magneticLink = { aId: target.id, bId: poleB.id, expiresCycle: this.cycleNum + 2 };
          this.addPopup(target, '🧲 A極!', '#91d5ff');
          this.addPopup(poleB, '🧲 B極!', '#ff7875');
          this.log(`🧲 ${actor.name} 以【磁極雙星】將 ${target.name} 與 ${poleB.name} 綁定磁力連結（2 輪）！`);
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
      // 403【追殺印記】& 411【奔雷閃】: plant delayed 0-AP teleport mark
      if (!isAoeSplash && (skill.id === 'sk_403_2' || skill.id === 'sk_411_1') && target.alive) {
        actor.pendingTeleport = { kind: skill.id === 'sk_411_1' ? 'thunder' : 'stalk', targetId: target.id };
        this.addPopup(target, skill.id === 'sk_411_1' ? '⚡ 雷印!' : '🎯 追殺印記!', '#b37feb');
      }
      // 408【大地抓握】: apply 2 turns Root via deterministic applyHardControl
      if (skill.id === 'sk_408_3' && target.alive) {
        if (this.applyHardControl(actor, target, 'magic', 'root', 2)) {
          this.addPopup(target, '🪨 定身 2 輪!', '#d48806');
        }
      }
      // 401【躍擊】& 416【梯雲蹤】: leap to open tile adjacent to target & stagger nearby foes
      if (!isAoeSplash && (skill.id === 'sk_401_5' || skill.id === 'sk_416_3') && actor.alive) {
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
      // 415【深海歸墟】: pull all foes inside radius 2 toward center by 1 hex
      if (!isAoeSplash && skill.id === 'sk_415_4') {
        const pulled = this.units.filter(f => f.alive && f.faction !== actor.faction && f.id !== target.id && hexDistance(target.coord, f.coord) <= 2);
        for (const pf of pulled) {
          this.applyKnockback(pf, hexDirectionIndex(pf.coord, target.coord), 1, actor, true);
        }
        this.log(`🌊 ${actor.name}【深海歸墟】降下潮汐，將範圍內敵軍全體拉向中心！`);
      }
      // 418【裂脈斷生斬】: 2 turns Grievous (-50% heal) + 3 turns Bleed
      if (skill.id === 'sk_418_3') {
        target.grievous = Math.max(target.grievous || 0, 2);
        target.bleed = Math.max(target.bleed || 0, 3);
        target.bleedPower = Math.max(target.bleedPower || 0, actor.derived.phys_atk);
        this.addPopup(target, '重傷 -50%療!', '#cf1322');
      }
      // 404【獵人印記】: reveal stealth & apply Vulnerable (+20% dmg taken, 2 turns)
      if (skill.id === 'sk_404_3') {
        target.stealth = 0;
        target.vulnerable = Math.max(target.vulnerable || 0, 2);
        target.vulnPct = Math.max(target.vulnPct || 0, 20);
        this.addPopup(target, '獵人印記 +20%易傷!', '#ff7875');
      }
      // 410【疾風後跳射】: jump 2 hexes away from target
      if (skill.id === 'sk_410_3' && actor.alive) {
        const backDir = (hexDirectionIndex(actor.coord, target.coord) + 3) % 6;
        this.applyKnockback(actor, backDir, 2, actor, true);
      }
      // 416【過肩摔】: throw adjacent foe to 1 hex behind caster (respects displacement immunity & ccAdapt)
      if (skill.id === 'sk_416_1' && hexDistance(actor.coord, target.coord) <= 1 && this.applyDisplacementControl(actor, target, 'phys')) {
        const behindDir = (hexDirectionIndex(actor.coord, target.coord) + 3) % 6;
        const d = HEX_DIRS[behindDir];
        const dst = { q: actor.coord.q + d.q, r: actor.coord.r + d.r, s: actor.coord.s + d.s };
        const dt = this.map.tiles.get(coordKey(dst));
        if (dt && dt.terrain !== 'wall' && !this.getUnitAt(coordKey(dst))) {
          const fc = target.col, fr = target.row;
          target.coord = dst; target.col = dt.col; target.row = dt.row;
          this.animQueue.push({ type: 'knockback', unitId: target.id, fromCol: fc, fromRow: fr, toCol: dt.col, toRow: dt.row, collided: false });
          this.addPopup(target, '過肩摔!', '#ffa940');
        }
      }
      // 416【雲手牽引】: swap coordinates with adjacent foe + stagger +100 (respects displacement immunity & ccAdapt)
      if (skill.id === 'sk_416_2' && hexDistance(actor.coord, target.coord) <= 1 && this.applyDisplacementControl(actor, target, 'phys')) {
        const ac = actor.coord, acol = actor.col, arow = actor.row;
        actor.coord = target.coord; actor.col = target.col; actor.row = target.row;
        target.coord = ac; target.col = acol; target.row = arow;
        this.applyStagger(target, 100, '陰陽換位!');
      }
      // 418【鉤索鎖鏈】: pull foe adjacent (respects displacement immunity & ccAdapt)
      if (skill.id === 'sk_418_1' && hexDistance(actor.coord, target.coord) > 1 && this.applyDisplacementControl(actor, target, 'phys')) {
        const pullDir = hexDirectionIndex(target.coord, actor.coord);
        this.applyKnockback(target, pullDir, hexDistance(actor.coord, target.coord) - 1, actor, true);
        this.addPopup(target, '鉤索拉近!', '#ffa940');
      }
      // 402【卸力】: counter-attack nearest foe within radius 1 on direct hit
      if (!skill.isCounter && target.alive && target.stance === 'deflect') {
        const nearFoe = hexDistance(target.coord, actor.coord) <= 1
          ? actor
          : this.units.find(f => f.alive && f.faction !== target.faction && hexDistance(target.coord, f.coord) <= 1);
        if (nearFoe) {
          this.log(`🛡️ ${target.name}【卸力】順勢反擊 ${nearFoe.name}！`);
          this.executeAttack(target, nearFoe, { id: 'deflect_counter', name: '卸力反擊', kind: 'basic_attack', ap: 0, mp: 0, cd: 0, range: 1, mult: 0.9, isCounter: true }, true);
        }
      }
      // 421【援護射擊】: allies in assist_fire stance fire free follow-up arrow (max 2/turn)
      if (!isAoeSplash && !skill.isCounter && target.alive) {
        const assister = this.units.find(a =>
          a.alive && a.faction === actor.faction && a.id !== actor.id &&
          a.stance === 'assist_fire' && (a.assistFireCount || 0) < 2 &&
          hexDistance(a.coord, target.coord) <= 5
        );
        if (assister) {
          assister.assistFireCount = (assister.assistFireCount || 0) + 1;
          this.log(`🏹 ${assister.name} 觸發【援護射擊】同步補射 ${target.name}！`);
          this.executeAttack(assister, target, { id: 'assist_shot', name: '援護射擊', kind: 'basic_attack', ap: 0, mp: 0, cd: 0, range: 5, mult: 0.75, isCounter: true }, true);
        }
      }
      // 420【斬將奪旗】: kill grants radius-4 allies +15 MP & -50 CTB
      if (skill.id === 'sk_420_2' && !target.alive) {
        for (const m of this.units.filter(a => a.alive && a.faction === actor.faction && hexDistance(actor.coord, a.coord) <= 4)) {
          m.curMp = Math.min(m.maxMp, m.curMp + 15);
          m.ctb = Math.max(0, m.ctb - 50);
        }
        this.log(`🚩 ${actor.name}【斬將奪旗】斬殺目標，激勵友軍回魔並拉條！`);
      }
      // Ground Zone & Object deployments on attack skills (403 煙霧彈, 411 雷獄, 414 束縛陷阱, 415 鏡花水月, 418 裂地飛斧, 421 火力警告)
      if (!isAoeSplash) {
        if (skill.id === 'sk_403_3') {
          this.placeGroundZone(actor, 'smoke', target.coord, 1, 2, 1);
          this.log(`💨 ${actor.name} 投擲【煙霧彈】，展開半徑 1 環煙霧區（2 輪）！`);
        } else if (skill.id === 'sk_411_3') {
          this.placeGroundZone(actor, 'thunder_jail', target.coord, 2, 2, actor.derived.mag_atk);
          this.log(`⚡ ${actor.name} 展開【雷獄】半徑 2 環雷爆地帶（2 輪）！`);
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
          // 1) Center lane: +1 hill (base) or -2 canyon (b1)
          for (const c of centerCoords) {
            const tile = this.map.tiles.get(coordKey(c));
            const nextH = isCanyon ? -2 : 1;
            if ((tile.height || 0) !== nextH || tile.terrain !== (isCanyon ? 'canyon' : 'hill')) {
              tile.height = nextH;
              tile.terrain = isCanyon ? 'canyon' : 'hill';
              alteredTiles++;
              this.animQueue.push({ type: 'popup', col: tile.col, row: tile.row, text: isCanyon ? 'H-2 裂谷!' : 'H+1 隆起!', color: isCanyon ? '#d3adf7' : '#ffd666' });
            }
            const lineFoe = this.units.find(f => f.alive && f.faction !== actor.faction && f.id !== target.id && coordKey(f.coord) === coordKey(c));
            if (lineFoe) {
              const lDmg = Math.max(15, Math.round(actor.derived.mag_atk * (skill.mult || 1.85) * 0.85 * (100 / (100 + lineFoe.derived.mag_def))));
              this.applyRawDamage(lineFoe, lDmg, `一方通行 -${lDmg}`, '#b37feb', actor);
              if (isCanyon && lineFoe.alive) lineFoe.ctb += 80;
            }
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
          // 410【散射箭雨】: b1【釘地箭雨】applies 1-turn root to all enemies in radius 1
          if (Array.isArray(actor.skillBranches?.sk_410_2) && actor.skillBranches.sk_410_2.includes('sk_410_2_b1')) {
            const rainFoes = this.units.filter(f => f.alive && f.faction !== actor.faction && hexDistance(target.coord, f.coord) <= 1);
            for (const rf of rainFoes) {
              if (this.applyHardControl(actor, rf, 'phys', 'root', 1)) {
                this.addPopup(rf, '🏹釘地定身!', '#faad14');
              }
            }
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
            this.placeGroundZone(actor, 'tornado', target.coord, 1, 2, actor.derived.mag_atk);
            this.addPopup(target, '🌪️龍捲聚風!', '#87e8de');
            this.log(`🌪️ ${actor.name} 施展【狂風大作・龍捲聚風】，於指定位置捲起龍捲風拉拽 2 環敵人並附加失衡！`);
          } else {
            const windFoes = this.units.filter(f => f.alive && f.faction !== actor.faction && hexDistance(target.coord, f.coord) <= 1);
            for (const wf of windFoes) {
              if (wf.id !== target.id) {
                const wDmg = Math.max(12, Math.round(actor.derived.mag_atk * (skill.mult || 1.1) * 0.85 * (100 / (100 + wf.derived.mag_def))));
                this.applyRawDamage(wf, wDmg, `💨狂風 -${wDmg}`, '#b5f5ec', actor);
              }
              if (wf.alive) this.applyKnockback(wf, windDir, 1, actor);
            }
            this.placeGroundZone(actor, 'wind_field', target.coord, 1, 2, actor.derived.mag_atk);
            const wz = this.groundZones[this.groundZones.length - 1];
            if (wz && wz.kind === 'wind_field') wz.dirIdx = windDir;
            this.addPopup(target, '💨狂風場!', '#b5f5ec');
            this.log(`💨 ${actor.name} 施展【狂風大作】，捲起定向狂風將區內敵人擊退 1 格並留下 2 輪狂風場！`);
          }
        } else if (skill.id === 'sk_414_1') {
          // 414【束縛箭】: Direct physical root arrow (2 turns, cc_adapt compliant; b1 expands to 1-ring AoE)
          const hasAoeRoot = Array.isArray(actor.skillBranches?.sk_414_1) && actor.skillBranches.sk_414_1.includes('sk_414_1_b1');
          const rootTargets = hasAoeRoot
            ? this.units.filter(f => f.alive && f.faction !== actor.faction && hexDistance(target.coord, f.coord) <= 1)
            : (target.alive ? [target] : []);
          let rootedCnt = 0;
          for (const rt of rootTargets) {
            if (this.applyHardControl(actor, rt, 'phys', 'root', 2)) {
              rootedCnt++;
              this.addPopup(rt, '🏹 定身 2 輪!', '#faad14');
            }
          }
          if (rootedCnt > 0) {
            this.log(`🏹 ${actor.name} 的【束縛箭】精準釘住 ${rootedCnt} 名敵人，附加【定身】2 輪！`);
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
        this.applyKnockback(target, hexDirectionIndex(actor.coord, target.coord), skill.knockback, actor);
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

    // True Multi-Target AoE splash: hit all other alive foes inside skill.aoe_radius
    if (!isAoeSplash && skill.aoe_radius > 0) {
      const center = skill.aoe_center_self ? actor.coord : target.coord;
      const others = this.units.filter(
        u => u.alive && u.faction !== actor.faction && u.id !== target.id && hexDistance(center, u.coord) <= skill.aoe_radius
      );
      for (const other of others) {
        this.executeAttack(actor, other, { ...skill, ap: 0, mp: 0, cd: 0, aoe_radius: 0 }, true);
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

  applyKnockback(target, dirIdx, dist, source, reflected = false) {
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

    // 423【不動如山】(Pure CON Keystone) or 407【重座砲台】: Immune to knockback/pull
    if (this.hasKeystone(target, 'ks_con') || target.stance === 'turret') {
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
        this.applyRawDamage(target, colDmg, `撞牆 -${colDmg}`, '#ffa940', source);
        target.ctb += 100 + (hasColMaster ? 50 : 0);
        if (hasHeavyImpact && (!nt || nt.terrain === 'wall')) {
          target.armorBreak = Math.max(target.armorBreak || 0, 1);
          this.addPopup(target, '撞牆破甲!', '#ff7875');
        }
        this.triggerMomentumWave(source, target);
        this.log(`💥 ${target.name} 遭擊退撞擊，承受 ${colDmg} 碰撞傷並【失衡】！`);
        break;
      }
      target.coord = nxt;
      target.col = nt.col;
      target.row = nt.row;
      // Floor 2 Boss【巨浪巨熊】潮濕霸主: knocking enemy into shallow basin inflicts 1 turn Frost
      if (source && source.id && source.id.includes('boss_wave_bear') && nt.terrain === 'basin') {
        target.frost = Math.max(target.frost || 0, 1);
        this.addPopup(target, '淺水結霜!', '#91d5ff');
      }
    }
    if (!collided) this.triggerMomentumWave(source, target);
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

  applyRawDamage(target, dmg, label, color, source = null, isLinked = false) {
    // 409【代罪羔羊】: Redirect 70% of direct damage on allies to active scapegoat caster
    if (!isLinked && source && dmg > 0) {
      const guardian = this.units.find(a => a.alive && a.faction === target.faction && a.id !== target.id && a.scapegoatActive);
      if (guardian) {
        const transferred = Math.round(dmg * 0.70);
        dmg = Math.max(1, dmg - transferred);
        this.applyRawDamage(guardian, transferred, `代罪 -${transferred}`, '#ffd666', source, true);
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
