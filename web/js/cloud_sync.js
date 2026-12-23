/**
 * Gate Tactics Arena — 0-Token Supabase Cloud Telemetry & Cross-Player Ghost Sync
 * Pure browser fetch REST client (zero external dependencies, silent offline fallback).
 */

const SUPABASE_REST_URL = 'https://tyrjnggvyeerzgoupgrn.supabase.co/rest/v1';
const SUPABASE_ANON_KEY = 'sb_publishable_TO_Ss_-y2mT2GenjGxLXSw_-FGzS7T2';
const CLIENT_ID_KEY = 'gta_anon_client_id_v1';
const MY_GHOST_SIGS_KEY = 'gta_my_uploaded_ghost_sigs_v1';
export const CLOUD_GAME_VERSION = 'v0.9.58';
export const CLOUD_SCHEMA_VER = 4;

const STAT_KEYS = ['STR', 'AGI', 'CON', 'PER', 'MAG', 'CHA'];

export function computeGhostSquadSignature(members = [], squadPolicy = 'focus_dps', squadTempo = 'steady') {
  const parts = (Array.isArray(members) ? members : []).map(m => {
    const st = STAT_KEYS.map(k => Math.round(m?.stats?.[k] ?? 15)).join(',');
    const sk = (Array.isArray(m?.skillIds) ? m.skillIds : []).slice(0, 5).join(',');
    return `${m?.weaponType || 'gs'}|${m?.armorClass || 'l'}|${st}|${sk}`;
  });
  return `${squadPolicy || 'focus_dps'}:${squadTempo || 'steady'}::${parts.join(';')}`;
}

function getMyUploadedGhostSigs() {
  try {
    const raw = localStorage.getItem(MY_GHOST_SIGS_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(arr) ? arr : []);
  } catch {
    return new Set();
  }
}

function rememberUploadedGhostSig(sig) {
  if (!sig) return;
  try {
    const set = getMyUploadedGhostSigs();
    set.add(sig);
    const trimmed = [...set].slice(-40);
    localStorage.setItem(MY_GHOST_SIGS_KEY, JSON.stringify(trimmed));
  } catch { /* ignore storage errors */ }
}

export function isSelfUploadedGhost(ghost) {
  if (!ghost || !ghost.isCloud) return false;
  if (ghost.isSelf) return true;
  const myCid = getAnonClientId();
  if (ghost.clientId && ghost.clientId === myCid) return true;
  const sig = computeGhostSquadSignature(ghost.members, ghost.squadPolicy, ghost.squadTempo);
  return getMyUploadedGhostSigs().has(sig);
}

export function getAnonClientId() {
  try {
    let cid = localStorage.getItem(CLIENT_ID_KEY);
    if (!cid) {
      cid = `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
      localStorage.setItem(CLIENT_ID_KEY, cid);
    }
    return cid;
  } catch {
    return `p_anon_${Math.random().toString(36).slice(2, 10)}`;
  }
}

function headers(prefer = null) {
  const h = {
    apikey: SUPABASE_ANON_KEY,
    Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
    'Content-Type': 'application/json',
  };
  if (prefer) h.Prefer = prefer;
  return h;
}

/** Silently upload anonymized battle telemetry to Supabase battle_logs. */
export async function sendCloudBattleLog(report, meta = {}) {
  try {
    if (!report) return false;
    const body = {
      version: CLOUD_GAME_VERSION,
      client_id: getAnonClientId(),
      stage_label: meta.stageLabel || '',
      node_type: meta.nodeType || 'battle',
      winner: report.winner || 'unknown',
      cycles: report.cycles || 0,
      turns: report.turns || 0,
      payload: {
        allyPolicy: meta.allyPolicy || null,
        allyTempo: meta.allyTempo || null,
        allies: (report.allies || []).map(a => ({
          alive: !!a.alive,
          hpEnd: a.hpEnd,
          maxHp: a.maxHp,
          dmgDealt: a.dmgDealt || 0,
          dmgTaken: a.dmgTaken || 0,
          healDone: a.healDone || 0,
          shieldDone: a.shieldDone || 0,
          skillsUsed: a.skillsUsed || {},
        })),
        enemies: (report.enemies || []).map(e => ({
          name: e.name,
          alive: !!e.alive,
          dmgDealt: e.dmgDealt || 0,
          dmgTaken: e.dmgTaken || 0,
        })),
      },
    };
    const res = await fetch(`${SUPABASE_REST_URL}/battle_logs`, {
      method: 'POST',
      headers: headers('return=minimal'),
      body: JSON.stringify(body),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/** Build strictly anonymized (< 2 KB) squad blueprint for cloud dispatch & deterministic replay packets. */
export function buildReplayBlueprint(squad, squadTactics = {}, floor = 1) {
  const slots = ['weapon', 'armor', 'helmet', 'boots', 'accessory'];
  let sumTotal = 0;
  let tierSum = 0;
  let tierCount = 0;
  const members = (squad || []).slice(0, 5).map(h => {
    const stats = {};
    for (const k of STAT_KEYS) {
      const val = Math.max(8, Math.min(110, Math.round((h.baseStats?.[k] ?? h.stats?.[k] ?? 15) + (h.evStats?.[k] || 0))));
      stats[k] = val;
      sumTotal += val;
    }
    const wt = h.equipment?.weapon?.weaponType || h.weaponType || h.appearance?.weaponType || 'greatsword';
    const ac = h.equipment?.armor?.armorClass || h.armorClass || h.appearance?.armorType || 'leather';
    const subId = h.equipment?.weapon?.subtypeId || h.subtypeId || null;
    const slotTiers = {};
    for (const sl of slots) {
      const t = Number(h.equipment?.[sl]?.tier || 0);
      slotTiers[sl] = t;
      tierSum += t;
      tierCount++;
    }
    return {
      name: '陌生冒險家',
      role: h.role || '冒險家',
      weaponType: wt,
      subtypeId: subId,
      armorClass: ac,
      behaviorMode: h.behaviorMode || 'vanguard',
      survivalDiscipline: h.survivalDiscipline || 'tactical',
      idleAction: h.idleAction || 'basic_attack',
      stats,
      slotTiers,
      personalities: (h.personalities || []).map(p => (typeof p === 'string' ? p : p?.name)).filter(Boolean).slice(0, 2),
      skillIds: (h.skillIds || (h.skills || []).map(s => s.id)).slice(0, 5).filter(Boolean),
      inherited_skill_id: h.inherited_skill_id || null,
      skillBranches: h.skillBranches && typeof h.skillBranches === 'object' ? h.skillBranches : {},
      keystones: Array.isArray(h.keystones) ? h.keystones.slice(0, 3) : [],
      gambits: Array.isArray(h.gambits) ? h.gambits.slice(0, 6) : [],
    };
  });
  const avgNaked = Math.round(sumTotal / Math.max(1, members.length));
  const avgGearTier = Math.round(tierSum / Math.max(1, tierCount));
  return {
    floor,
    avgNakedSum: avgNaked,
    gearTier: avgGearTier,
    squadPolicy: squadTactics.policy || squadTactics.squadPolicy || 'focus_dps',
    squadTempo: squadTactics.tempo || squadTactics.squadTempo || 'steady',
    members,
  };
}

/** Upload player's dispatched 5-hero squad to Supabase ghost_squads (unscaled true stats + doctrine + floor). */
export async function uploadCloudGhostSquad(squad, squadTactics = {}, tier = 'global', options = {}) {
  try {
    if (!Array.isArray(squad) || squad.length !== 5) return false;
    const floor = options.floor || 1;
    const doctrine = options.doctrine || 'scout';
    const guildName = (options.guildName || '').trim().slice(0, 12) || '遠方公會';
    const bp = buildReplayBlueprint(squad, squadTactics, floor);
    const body = {
      client_id: getAnonClientId(),
      tier: options.floor ? `f${floor}` : tier,
      avg_naked_sum: bp.avgNakedSum,
      squad_policy: bp.squadPolicy,
      squad_tempo: bp.squadTempo,
      payload: {
        schemaVer: CLOUD_SCHEMA_VER,
        gameVersion: CLOUD_GAME_VERSION,
        floor,
        dispatchId: options.dispatchId || null,
        guildName,
        archetype: `【${guildName}】派遣小隊`,
        doctrine,
        gearTier: bp.gearTier,
        intro_hint: `營火旁坐著一支來自「${guildName}」的五人派遣小隊，裝備磨損但陣型井然有序，似乎正駐守在此處收集情報。`,
        members: bp.members,
      },
    };
    const res = await fetch(`${SUPABASE_REST_URL}/ghost_squads`, {
      method: 'POST',
      headers: headers('return=minimal'),
      body: JSON.stringify(body),
    });
    if (res.ok) {
      rememberUploadedGhostSig(computeGhostSquadSignature(bp.members, body.squad_policy, body.squad_tempo));
    }
    return res.ok;
  } catch {
    return false;
  }
}

/** Send anonymized < 5 KB deterministic replay report packet to Supabase ghost_reports (silent offline fallback). */
export async function sendCloudGhostReport(defenderClientId, reportPacket) {
  try {
    if (!defenderClientId || !reportPacket) return false;
    const body = {
      report_id: reportPacket.report_id,
      defender_client_id: defenderClientId,
      challenger_client_id: getAnonClientId(),
      floor: reportPacket.floor || 1,
      winner: reportPacket.winner || 'peace',
      reward_materials: reportPacket.reward_materials || 0,
      payload: { ...reportPacket, schemaVer: CLOUD_SCHEMA_VER },
    };
    const res = await fetch(`${SUPABASE_REST_URL}/ghost_reports`, {
      method: 'POST',
      headers: headers('return=minimal'),
      body: JSON.stringify(body),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/** Fetch incoming mailbox replay reports for my dispatched ghost squad from Supabase ghost_reports. */
export async function fetchMyCloudGhostReports(limit = 30) {
  try {
    const myCid = getAnonClientId();
    const res = await fetch(
      `${SUPABASE_REST_URL}/ghost_reports?defender_client_id=eq.${encodeURIComponent(myCid)}&order=created_at.desc&limit=${limit}`,
      { method: 'GET', headers: headers() }
    );
    if (!res.ok) return [];
    const rows = await res.json();
    if (!Array.isArray(rows)) return [];
    return rows
      .filter(r => r && r.payload && r.payload.report_id && Number(r.payload.schemaVer || 0) >= CLOUD_SCHEMA_VER)
      .map(r => ({ ...r.payload, created_at: r.created_at || new Date().toISOString() }));
  } catch {
    return [];
  }
}

/** Fetch recent real-player ghost squads from Supabase unified pool (strictly excluding player's own uploaded squads). */
export async function fetchCloudGhostSquads(limit = 50) {
  try {
    const myCid = getAnonClientId();
    const mySigs = getMyUploadedGhostSigs();
    const res = await fetch(
      `${SUPABASE_REST_URL}/ghost_squads?client_id=neq.${encodeURIComponent(myCid)}&order=created_at.desc&limit=${limit}`,
      { method: 'GET', headers: headers() }
    );
    if (!res.ok) return [];
    const rows = await res.json();
    if (!Array.isArray(rows)) return [];
    const mapped = rows
      .filter(r =>
        r &&
        r.payload &&
        Number(r.payload.schemaVer || 0) >= CLOUD_SCHEMA_VER &&
        Array.isArray(r.payload.members) &&
        r.payload.members.length === 5
      )
      .map(r => {
        const policy = r.squad_policy || 'focus_dps';
        const tempo = r.squad_tempo || 'steady';
        const sig = computeGhostSquadSignature(r.payload.members, policy, tempo);
        return {
          id: `cloud_ghost_${r.id}`,
          isCloud: true,
          clientId: r.client_id || null,
          guildName: r.payload.guildName || '遠方公會',
          isSelf: r.client_id === myCid || mySigs.has(sig),
          avgNakedSum: r.avg_naked_sum || 140,
          archetype: r.payload.archetype || '遠方公會小隊',
          doctrine: r.payload.doctrine || 'scout',
          gearTier: r.payload.gearTier ?? 1,
          squadPolicy: policy,
          squadTempo: tempo,
          intro_hint: r.payload.intro_hint || '遠處營火旁駐紮著一支來自其他公會的五人陌生冒險小隊。',
          members: r.payload.members,
        };
      });
    // Strict self-exclusion: NEVER fall back to player's own squads (falls back to NPC ghost pool instead)
    return mapped.filter(m => !m.isSelf);
  } catch {
    return [];
  }
}
