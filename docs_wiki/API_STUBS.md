# API 簽章地圖（API_STUBS｜常駐白名單直讀）

> 由 `python tools/gen_api_stubs.py` 自動產生。跨層開發時優先查閱本表，避免全文讀取下層實作。

## `web/js/hex_engine.js`（20）
- `const MAP_COLS` (L6)
- `const MAP_ROWS` (L7)
- `const WALL_HEIGHT` (L8)
- `const HEX_DIRS` (L11)
- `const FACING_MULT` (L20)
- `function coordKey(c)` (L22)
- `function offsetToCube(col, row)` (L26)
- `function cubeToOffset(c)` (L33)
- `function hexDistance(a, b)` (L39)
- `function distance3D(a, hA, b, hB)` (L43)
- `function effectiveRange(baseRange, hSrc, hDst)` (L47)
- `function hexNeighbors(c)` (L51)
- `function hexDirectionIndex(src, dst)` (L55)
- `function facingMultiplier(attacker, target, targetFacing, shadowStance = false)` (L77)
- `function hexLine(a, b)` (L101) — 100% Symmetric Cube Lerp Line
- `function buildHexMap(jsonData)` (L122)
- `function mutateHexMap(baseMap, seed)` (L154)
- `function hasDirectLoS(hmap, src, dst, occupiedKeys = new Set()` (L186)
- `function stepMoveCost(hmap, cur, nxt, opts = {})` (L205)
- `function findReachableTiles(hmap, start, movePoints, occupiedKeys = new Set()` (L218)

## `web/js/formulas.js`（68）
- `const STAT_KEYS` (L16)
- `const STAT_CAP_BOOST_NAMES` (L18)
- `const PERSONALITY_TIER_COLORS` (L27)
- `function instantiateCapBoostPersonality(tpl, targetStat)` (L35)
- `const PERSONALITIES` (L52)
- `const BEHAVIOR_LABELS` (L109)
- `const BEHAVIOR_DESCS` (L118)
- `const SQUAD_POLICIES` (L128)
- `const SQUAD_POLICY2_OPTIONS` (L135)
- `const SQUAD_TEMPOS` (L140)
- `const MOVE_PREF_OPTIONS` (L146)
- `const PERSONAL_TEMPLATE_LABELS` (L177)
- `const SURVIVAL_DISCIPLINES` (L186)
- `const IDLE_ACTIONS` (L192)
- `const TACTIC_FLAGS` (L198)
- `const MODE_DEFAULT_TACTICS` (L207)
- `function getDefaultUnitTactics(behaviorMode = 'vanguard')` (L252)
- `function isHeroTacticsCustomized(h)` (L263)
- `function isXCostSkill(sk)` (L283)
- `function getReserveApConditionsForSkill(sk)` (L287)
- `function getReserveApTarget(cond, sk)` (L302)
- `const RISK_LEVEL_OPTIONS` (L310)
- `const ALLY_RISK_LEVEL_OPTIONS` (L318)
- `const GAMBIT_COND_CATALOG` (L324)
- `const GAMBIT_TGT_CATALOG` (L449)
- `function normalizeGambitRule(rule)` (L506) — Normalize legacy Gambit rules (self_ap_ge_3/4/5, aoe_enemies_ge_2/3, first_turn, ally_risk_level)
- `const ENEMY_GAMBIT_CONDITIONS` (L539)
- `const ALLY_GAMBIT_CONDITIONS` (L548)
- `const ENEMY_GAMBIT_TARGETS` (L553)
- `const ALLY_GAMBIT_TARGETS` (L560)
- `const PULL_GAMBIT_TARGETS` (L565)
- `const SELF_GAMBIT_CONDITIONS` (L572)
- `const SELF_GAMBIT_TARGETS` (L577)
- `const SKILL_GAMBIT_PROFILES` (L582)
- `function getSkillAwareGambitPools(sk, hero = null)` (L1649) — v2 Skill-aware Gambit 2.0 pool filter with data-driven 401-406 profiles, dynamic bounds & ⭐ sorting
- `function isSelfBuffSkill(sk)` (L1744)
- `function isPullCtbSkill(sk)` (L1748)
- `function isAllySupportSkill(sk)` (L1752)
- `function buildDefaultGambits(skills, hero = null)` (L1756)
- `function buildBehaviorPresetGambits(skills, mode)` (L1820) — docs/03 Sec 7: 1-Click Behavior Preset Gambit Sorter
- `const HERO_STARTER_SKILLS` (L1844)
- `const SKILL_CATEGORIES` (L1846)
- `function isSkillUsableWithWeapon(sk, weaponType)` (L1848)
- `function formatSkillTooltip(sk)` (L1855)
- `function gradeStat(capVal)` (L1896)
- `function gradeTotalPotential(totalCap)` (L1904)
- `function computeSpecialApStats(nakedStats)` (L1913) — v2: Naked-only 6-stat Special AP orbs (Scheme 1: a>=85, a+0.8b>=166, a+0.8b+0.7c>=224 & c>=60).
- `function computeInnatePoiseMax(effStats)` (L1933) — v2: Innate Poise Bar max (50 + top1 * 1.1 + top2 * 0.6 over {CON, STR, MAG}; applies to all units incl. summons).
- `function computeApplyPower(effStats, track = 'magic', useConApply = false)` (L1940) — v2: Unified 0.7 / 0.3 dual-core apply_power for Soft CC, Curses, Hard CC, Displacement, Buffs, Dispel, Purify.
- `function computeResistPower(effStats, track = 'magic')` (L1953) — v2: Unified top-2-of-3 average resist_power for Soft CC, Curses, Hard CC, Displacement.
- `function computeCombatStats(s)` (L1962)
- `const WEAPON_PASSIVES` (L2001)
- `function meetsSkillReq(stats, sk, inheritedSkillId = null)` (L2028)
- `function getAvailableWeaponSkills(stats, weaponType, inheritedSkillId = null)` (L2054)
- `function unlockWeaponSkills(stats, weaponType)` (L2067)
- `const GUILD_REP_CURVES` (L2089)
- `function generateTavernHero(uid, usedNames = new Set()` (L2099)
- `function generateTavernBatch(count = 5, usedNames = new Set()` (L2265)
- `function refreshHeroStats(h, syncSkills = false)` (L2281) — Recompute derived stats (equipped gear, zero armor AGI penalty) and sync paper-doll & weapon skills.
- `function getFloorNakedCap(area = 1, floor = 1)` (L2374)
- `function getHeroGrowthSum(h)` (L2379)
- `function applyGrowthPoints(h, points, maxNakedSum = 365)` (L2384)
- `function syncHeroGuildFreePoints(h, guildFreePtsTotal = 0, maxNakedSum = 365)` (L2425)
- `function allocateEvPoint(h, statKey, maxNakedSum = 365)` (L2442)
- `function autoAllocateFreePoints(h, maxNakedSum = 365)` (L2457)
- `const MONSTER_COMMON_VARIANTS` (L2491)
- `const MONSTER_SIGNATURE_VARIANTS` (L2530)
- `function rollAndApplyMonsterVariant(baseStats, monsterId, behaviorMode = 'vanguard', floor = 1, isBoss = false)` (L2553)

## `web/js/forge_engine.js`（22）
- `const EQUIP_SLOTS` (L8)
- `const WEAPON_TYPES` (L16)
- `const ARMOR_CLASSES` (L25)
- `const FORGE_TIERS` (L31)
- `function getEquipReqNakedSum(eq)` (L41)
- `const SPECIAL_AFFIXES` (L47)
- `const DERIVED_POOL` (L77)
- `const WEAPON_SUBTYPES` (L112)
- `const ARMOR_SUBTYPES` (L153)
- `const ACCESSORY_SUBTYPES` (L217)
- `const GATE_CRYSTAL_ENERGY` (L246)
- `function normalizeCrystalWallet(wallet = {})` (L257)
- `function calcCrystalWalletEnergy(wallet = {}, minTier = 1)` (L267)
- `function planCrystalPayment(wallet = {}, requiredEnergy = 0, minTier = 1, preferLuxury = false)` (L280) — and energy-conserving greedy change (change denominations strictly <= minTier and < highest spent tier).
- `function executeCrystalPayment(wallet = {}, plan)` (L375)
- `function calcDismantleCrystalReturn(equipTier = 1, baseForgeCrystals = 25)` (L388) — Dismantle anti-arbitrage lock: strictly returns 30% of same-tier crystals (base 25 -> 7).
- `function calcBlacksmithBonus(blacksmith = null)` (L405) — Blacksmith resident bonus: forge_score = eff_STR + eff_CON + min(20, forge_prof).
- `function rollAffixTier(equipTier = 1, forgeProf = 0)` (L420) — Roll random affix tier within [max(1, tier - 2), tier] (white innate stats stay locked at full tier).
- `function forgeEquipment({ slot, tier = 1, weaponType = 'greatsword', armorClass = 'leather', subtypeId = null, luxuryLevel = 0, forgeProf = 0 })` (L432)
- `function makeStarterEquipment(weaponType = 'greatsword', armorClass = 'leather')` (L563)
- `function sanitizeEquipment(eq)` (L615) — Auto-migrate legacy saved gear safely while preserving all 67 new subtype rolls.
- `function formatEquipSummary(eq, nakedStats = null)` (L665)

## `web/js/skills_talents.js`（17）
- `const SKILL_LIBRARY` (L7)
- `const CORE_KEYSTONES` (L45)
- `const UNIVERSAL_422_MODULES` (L73)
- `const STANCE_SKILL_IDS` (L94)
- `const STANCE_SELF_DECAY_IDS` (L97)
- `const HEAVY_IMPACT_SPELL_IDS` (L100)
- `function getSkillSupportTags(sk)` (L102)
- `function getEligibleUniversalModules(sk)` (L131)
- `function getAllSkillModules(sk)` (L137)
- `function loadAll90Skills(jsonSkills)` (L142)
- `function applySkillBranches(skill, selectedBranchIds = [])` (L148) — Apply selected [質變]/[強化] branches (incl. 422 universal modules) onto a skill copy deterministically.
- `const MILESTONE_THRESHOLDS` (L448)
- `function getHeroNakedSum(h)` (L450)
- `function getUnlockedKeystoneSlots(h)` (L455)
- `function getMaxSkillWeight(h)` (L460)
- `function checkKeystoneRequirement(h, ks)` (L464)
- `function getSurfacedKeystones(h)` (L475) — Return keystones relevant to hero's top 3 stats (with met/unmet threshold status).

## `web/js/player_legality.js`（20）
- `const VALID_SQUAD_POLICIES` (L9)
- `const VALID_SQUAD_TEMPOS` (L10)
- `const TIER_REQ_NAKED_SUM` (L12)
- `const MELEE_WEAPONS` (L23)
- `const EXCLUSIVE_WEAPON_SKILLS` (L26)
- `function getNakedStats(member)` (L34)
- `function getNakedSum(nakedStats)` (L44)
- `function getLoadoutCap(nakedSum)` (L48)
- `function getKeystoneSlotCap(nakedSum)` (L52)
- `function getMaxGearTierForFloor(floor = 1)` (L59)
- `function getSkillReqThreshold(sk)` (L69) — (Dual-stat ultimates sk_4XX_4 strictly require dual sum >= 155 per Wiki Book 06)
- `function getReducedSkillReqThreshold(sk)` (L86)
- `function meetsStrictSkillReq(nakedStats, sk, inheritedSkillId = null)` (L97)
- `function isStrictSkillWeaponCompatible(sk, weaponType)` (L108)
- `function getLegalSkillPool(nakedStats, weaponType, skillLib = SKILL_LIBRARY)` (L126)
- `function getLegalKeystonePool(nakedStats, effStats = null)` (L132)
- `function pickLegalSkillLoadout(nakedStats, weaponType, skillLib = SKILL_LIBRARY, options = {})` (L152) — <= loadout_cap, <= 2 modules/skill, and <= 1 core ('質變') module/skill.
- `function sanitizeEquipmentAffixes(equipment, nakedStats)` (L235) — - 1:1 naked stat load (strong=60, weak=45; sum per stat <= nakedStats[stat])
- `function validatePlayerLegality(squad, floor = 2, options = {})` (L263) — or a decoded share-code object.
- `function assertPlayerLegality(squad, floor = 2, options = {})` (L490)

## `web/js/combat_engine.js`（94）
- `class BattleSession` (L36)
  * `BattleSession.constructor(hmap, units, options = {})` (L37)
  * `BattleSession.getUnit(id)` (L323)
  * `BattleSession.isPvpFatigueMode()` (L328) — 【久戰疲勞】(undispellable): 僅適用於幽靈隊／PvP／武鬥大會，避免與 PvE 層主第 8 輪軟狂暴疊加
  * `BattleSession.getFatigueStacks()` (L332)
  * `BattleSession.getFatigueRecvHealShieldMult()` (L337)
  * `BattleSession.getFatiguedStat(u, key, perStackRate)` (L342)
  * `BattleSession.getUnitAt(key)` (L351)
  * `BattleSession.getOccupiedKeys(excludeId = null)` (L355)
  * `BattleSession.hasPersonality(u, name)` (L366)
  * `BattleSession.rollChance(pct, unit, favorable = true)` (L370)
  * `BattleSession.getKeystoneEffects(u)` (L380)
  * `BattleSession.hasKeystone(u, ksId)` (L390)
  * `BattleSession.getActiveAffixes(u)` (L395) — Return Set of active special affix IDs on unit's 5 equipment slots (1:
  * `BattleSession.hasAffix(u, affId)` (L412)
  * `BattleSession.notifyTacticalTrigger(_sourceUnit)` (L417) — 423【洞察先機】(v2): On enemy active skill cast, check PER gap -> block that
  * `BattleSession.tryInsightSkillBlock(caster, sk)` (L421)
  * `BattleSession.triggerMomentumWave(actor, victim)` (L449) — 423【勢如破竹】: Pull allies within radius 2 by -50 CTB and apply CHA-scaled
  * `BattleSession.getKeepAwayTier(u)` (L464) — 423【拒敵千里】: Dynamic distance tier for AGI+PER keystone.
  * `BattleSession.effectiveSpeed(u)` (L475)
  * `BattleSession.getTrackSpeed(u)` (L488) — v0.9.66: Dual-track speed — Spell/Prayer casting uses max(MAG, CHA), c
  * `BattleSession.effectiveMovePoints(u)` (L509)
  * `BattleSession.getTrackPowers(caster, target, track = 'phys', useConApply = false)` (L518) — v2 Unified Dual-track apply/resist power (0.7/0.3 & top-2-of-3 average
  * `BattleSession.getUnitWeaponType(u)` (L527)
  * `BattleSession.getTierCcResistBonus(u)` (L531)
  * `BattleSession.applyStagger(target, amount, label = '失衡!')` (L537)
  * `BattleSession.applyHardControl(caster, target, track, statusKey, turns = 1, useConApply = false)` (L559) — Deterministic Hard CC with cc_adapt & enemy tier resistance (-25 thres
  * `BattleSession.applyDisplacementControl(caster, target, track = 'phys')` (L611) — Deterministic Displacement CC (Over-shoulder throw, Hook pull, Swap, K
  * `BattleSession.getRayTiles(fromCoord, toCoord, { maxDist = 25, halfWidth = 0.88, stopAtWall = true } = {})` (L648) — Eliminates 60-degree hex-axis snapping for all long-range piercing bea
  * `BattleSession.dispelEnemyBuffs(actor, foe, maxCount = 2)` (L696) — v2 Unified Dispel wrapper (routes legacy callers to executeDispel full
  * `BattleSession.checkSnareTrapTrigger(u, stepCoord)` (L703) — Trigger snare traps when an enemy moves or is displaced (knockback/pul
  * `BattleSession.enterChannel(unit, config)` (L734) — Supports traveledTicks (蓄勢掙脫 >= 900) and pushbackOnHit (0/40/80).
  * `BattleSession.clearChannel(unit, reason = 'cleared')` (L760)
  * `BattleSession.checkChannelBreak(unit, reason)` (L780)
  * `BattleSession.syncUnitChannel(unit)` (L796)
  * `BattleSession.addStagger(target, amount = 100, source = null)` (L845)
  * `BattleSession.addPopup(u, text, color = '#ffe58f')` (L857)
  * `BattleSession.emitSkillVfx(skill, fromUnit, toUnit, fallback)` (L861)
  * `BattleSession.log(msg)` (L907)
  * `BattleSession.recordThought(actor, reasonCode, skillName = '', detail = '')` (L919) — Throttled to at most 1 thought per actor per turn to keep battle logs 
  * `BattleSession.checkWinner()` (L955)
  * `BattleSession.hasEmergencySubstitute(u)` (L993) — 【危急替身】(morph_emergency_substitute): 純被動反應判定與減 CD
  * `BattleSession.isEmergencySubstituteReady(u)` (L1001)
  * `BattleSession.reduceEmergencySubstituteCd(actor)` (L1008)
  * `BattleSession.triggerEmergencySubstitute(target, attacker)` (L1020)
  * `BattleSession.getBasicAttackApCost(actor)` (L1072)
  * `BattleSession.isInLethalRedZone(coord, myFaction)` (L1076)
  * `BattleSession.shouldDodgeRedZone(actor, coord)` (L1086)
  * `BattleSession.isEnemyGuardAdj(coord, myFaction, myHeight = 0)` (L1114)
  * `BattleSession.hasReadyGambit(actor)` (L1124)
  * `BattleSession.stepTurn()` (L1176)
  * `BattleSession.executeActorTurn(actor)` (L1277)
  * `BattleSession.finishTurn(actor, spentAp)` (L2225)
  * `BattleSession.getSweepArcKeys(originCoord, dirIdx, is360 = false)` (L2302) — Compute 3-hex front arc keys (center + left/right 60 deg at distance 1
  * `BattleSession.getCrescentWaveKeys(originCoord, dirIdx, depth = 2)` (L2317)
  * `BattleSession.countAoeHits(centerCoord, radius, pool)` (L2332)
  * `BattleSession.buildBasicAttackSkill(actor)` (L2338)
  * `BattleSession.isReadyForBattle(u)` (L2356)
  * `BattleSession.canFollowUpBasic(actor, tgt, basicSk)` (L2362)
  * `BattleSession.getUnitIdealRange(actor)` (L2375)
  * `BattleSession.getNearestSupportAlly(actor)` (L2390) — Find nearest alive ally that has a non-self-only heal or shield skill,
  * `BattleSession.canKillFocusTargetThisTurn(actor, reach, foes)` (L2417) — Check whether actor can kill the squad's primary focus target this tur
  * `BattleSession.tryCriticalSurvivalRetreat(actor, reach, foes, occ)` (L2453) — Pure survival retreat when HP <= 20% and cannot execute primary focus 
  * `BattleSession.tryFlankRetreat(actor, foes)` (L2488) — Built-in post-attack retreat driven by squad tempo + personal behavior
  * `BattleSession.hasAnyAilment(u)` (L2544)
  * `BattleSession.hasDispellableBuff(u)` (L2548)
  * `BattleSession.hasAnyStance(u)` (L2552)
  * `BattleSession.hasPurifiableDebuff(u)` (L2556)
  * `BattleSession.evaluateGambitRuleCondition(rule, actor, target, foes, allies, sk = null)` (L2560)
  * `BattleSession.checkGambitCondition(cond, actor, target, foes, allies, sk = null, params = {})` (L2569)
  * `BattleSession.pickGambitTarget(targetRule, actor, foes, allies, sk = null)` (L2861)
  * `BattleSession.makeSummonSprite(kind)` (L3086)
  * `BattleSession.summonCompanion(actor, sk)` (L3099)
  * `BattleSession.castSelfBuff(actor, sk)` (L3216)
  * `BattleSession.runUnitAI(actor)` (L3549)
  * `BattleSession.isEnemyThunderJail(coord, myFaction)` (L4294)
  * `BattleSession.isInSmokeFor(actor, coord)` (L4301) — True if coord is inside an active smoke zone not owned by actor.
  * `BattleSession.pickBestTileInRange(actor, target, reach, baseRange, ignoreLoS, returnObj = false)` (L4308)
  * `BattleSession.findPath(startCoord, endCoord, occ)` (L4499) — Reconstruct shortest walkable hex path for smooth step-by-step walking
  * `BattleSession.getTileByColRow(col, row)` (L4535)
  * `BattleSession.shatterIcePrism(prism, shooter, baseMult = 1.15)` (L4542)
  * `BattleSession.detonateCrystalWall(obj)` (L4585)
  * `BattleSession.placeGroundZone(actor, kind, centerCoord, radius, baseCycles, power = 1)` (L4602)
  * `BattleSession.tickGroundZoneVirtualBars(minDt)` (L4634) — v0.9.66: Advance ground zone virtual CTB expiration bars by fixed abso
  * `BattleSession.getShieldWallTiles(tank)` (L4647)
  * `BattleSession.activateShieldWall(actor, targetAlly, skill, aimCoord = null)` (L4679)
  * `BattleSession.moveUnit(u, newCoord, occ = null, isForced = false)` (L4734)
  * `BattleSession.castHeal(actor, target, skill)` (L4990)
  * `BattleSession.executeAttack(actor, target, skill, isAoeSplash = false)` (L5469)
  * `BattleSession.executeBossChargeRelease(boss, ch)` (L9329)
  * `BattleSession.applyGroundCollapseFall(victim, dropH, source)` (L9371) — Unified ground-collapse fall damage when a skill violently lowers a ti
  * `BattleSession.applyKnockback(target, dirIdx, dist, source, reflected = false, kbOpts = {})` (L9382)
  * `BattleSession.applyRawDamage(target, dmg, label, color, source = null, isLinked = false, isAoe = false)` (L9524)
  * `BattleSession.getBattleReport()` (L9711)

## `web/js/vfx_engine.js`（6）
- `class VfxManager` (L16)
  * `VfxManager.constructor()` (L17)
  * `VfxManager.clear()` (L21)
  * `VfxManager.spawn(cfg)` (L25)
  * `VfxManager.updateAndDraw(ctx, speedMult = 1)` (L50)
  * `VfxManager.drawEffect(ctx, fx, p, speedMult = 1)` (L90)

## `engine/schemas.py`（8）
- `class HexCoord` (L21)
- `class HexTile` (L42)
- `class HexMap` (L69)
- `class Stats6` (L88)
- `class GambitRule` (L102)
- `class CombatEventFlags` (L116)
- `class StatusEffect` (L130)
- `class UnitState` (L145)

## `engine/constants.py`（6）
- `class StatKey(str, Enum)` (L85)
- `class TerrainType(str, Enum)` (L94)
- `class GroundLayerType(str, Enum)` (L105)
- `class StatusLayer(str, Enum)` (L115)
- `class SkillKind(str, Enum)` (L123)
- `class BehaviorMode(str, Enum)` (L131)

## `engine/hex_math.py`（15）
- `def offset_to_cube(col: int, row: int) -> HexCoord` (L21) — Convert Pointy-Top odd-r offset (col, row) to cube HexCoord (q+r+s=0).
- `def cube_to_offset(coord: HexCoord) -> tuple[int, int]` (L29) — Convert cube HexCoord to Pointy-Top odd-r offset (col, row).
- `def in_rect_bounds(coord: HexCoord, cols: int = MAP_COLS, rows: int = MAP_ROWS) -> bool` (L36)
- `def hex_distance(a: HexCoord, b: HexCoord) -> int` (L41) — 2D planar hex distance D_hex.
- `def distance_3d(a: HexCoord, h_a: int, b: HexCoord, h_b: int) -> int` (L46) — 3D tactical distance D_3D = D_hex + |ΔH|.
- `def effective_range(base_range: int, h_src: int, h_dst: int) -> int` (L51) — High-ground range adjustment: base_range + floor((h_src - h_dst) * 0.5
- `def hex_neighbors(coord: HexCoord) -> list[HexCoord]` (L56)
- `def hex_direction_index(src: HexCoord, dst: HexCoord) -> int` (L60)
- `def _cube_round(fq: float, fr: float, fs: float) -> HexCoord` (L115)
- `def hex_line(a: HexCoord, b: HexCoord) -> list[HexCoord]` (L131)
- `def hex_disk(center: HexCoord, radius: int) -> list[HexCoord]` (L153) — All hexes within planar distance <= radius (r=1 -> 7, r=2 -> 19).
- `def hex_ring(center: HexCoord, radius: int) -> list[HexCoord]` (L165) — Exact ring at planar distance == radius (r=1 -> 6, r=2 -> 12).
- `def hex_front_fan_2row(origin: HexCoord, facing: int) -> list[HexCoord]` (L172)
- `def hex_rear_fan_2row(origin: HexCoord, facing: int) -> list[HexCoord]` (L191) — Symmetric 2-row rear shield fan (opposite of facing direction).
- `def mirror_vertical(coord: HexCoord, rows: int = MAP_ROWS) -> HexCoord` (L196) — Mirror a hex vertically across the 15x13 map (row -> rows - 1 - row).

## `engine/los_pathing.py`（1）
- `def _native_base_cost(tile: HexTile) -> int` (L70)
