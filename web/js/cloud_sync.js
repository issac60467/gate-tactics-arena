/**
 * Gate Tactics Arena — 0-Token Supabase Cloud Telemetry & Cross-Player Ghost Sync
 * Pure browser fetch REST client (zero external dependencies, silent offline fallback).
 */

const SUPABASE_REST_URL = 'https://tyrjnggvyeerzgoupgrn.supabase.co/rest/v1';
const SUPABASE_ANON_KEY = 'sb_publishable_TO_Ss_-y2mT2GenjGxLXSw_-FGzS7T2';
const CLIENT_ID_KEY = 'gta_anon_client_id_v1';
export const CLOUD_GAME_VERSION = 'v0.9.13';

const STAT_KEYS = ['STR', 'AGI', 'CON', 'PER', 'MAG', 'CHA'];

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

/** Upload player's registered 5-hero squad to Supabase ghost_squads (unscaled true stats + real gear tier + gambits). */
export async function uploadCloudGhostSquad(squad, squadTactics = {}, tier = 'global') {
  try {
    if (!Array.isArray(squad) || squad.length !== 5) return false;
    let sumTotal = 0;
    let gearTierSum = 0;
    let gearCount = 0;
    const members = [];
    for (const h of squad) {
      const stats = {};
      let heroSum = 0;
      for (const k of STAT_KEYS) {
        const val = Math.max(8, Math.min(100, Math.round((h.baseStats?.[k] || 15) + (h.evStats?.[k] || 0))));
        stats[k] = val;
        heroSum += val;
      }
      sumTotal += heroSum;
      const wt = h.equipment?.weapon?.weaponType || h.appearance?.weaponType || 'greatsword';
      const ac = h.equipment?.armor?.armorClass || h.appearance?.armorType || 'leather';
      gearTierSum += (h.equipment?.weapon?.tier || 0) + (h.equipment?.armor?.tier || 0);
      gearCount += 2;
      members.push({
        name: '陌生冒險家',
        weaponType: wt,
        armorClass: ac,
        behaviorMode: h.behaviorMode || 'vanguard',
        survivalDiscipline: h.survivalDiscipline || 'tactical',
        idleAction: h.idleAction || 'basic_attack',
        stats,
        skillIds: (h.skills || []).slice(0, 5).map(s => s.id).filter(Boolean),
        keystones: Array.isArray(h.keystones) ? h.keystones.slice(0, 3) : [],
        gambits: Array.isArray(h.gambits) ? h.gambits.slice(0, 6) : [],
      });
    }
    const avgNaked = Math.round(sumTotal / 5);
    const avgGearTier = Math.round(gearTierSum / Math.max(1, gearCount));
    const body = {
      client_id: getAnonClientId(),
      tier,
      avg_naked_sum: avgNaked,
      squad_policy: squadTactics.policy || 'focus_dps',
      squad_tempo: squadTactics.tempo || 'steady',
      payload: {
        archetype: '遠方公會小隊',
        doctrine: 'scout',
        gearTier: avgGearTier,
        intro_hint: '營火旁坐著一支來自遠方公會的五人陌生冒險隊，裝備磨損但陣型井然有序，似乎也剛經歷過一場激戰。',
        members,
      },
    };
    const res = await fetch(`${SUPABASE_REST_URL}/ghost_squads`, {
      method: 'POST',
      headers: headers('return=minimal'),
      body: JSON.stringify(body),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/** Fetch recent real-player ghost squads from Supabase unified pool (matched client-side by stats & gear tier). */
export async function fetchCloudGhostSquads(limit = 50) {
  try {
    const res = await fetch(
      `${SUPABASE_REST_URL}/ghost_squads?order=created_at.desc&limit=${limit}`,
      { method: 'GET', headers: headers() }
    );
    if (!res.ok) return [];
    const rows = await res.json();
    if (!Array.isArray(rows)) return [];
    const myCid = getAnonClientId();
    const mapped = rows
      .filter(r => r && r.payload && Array.isArray(r.payload.members) && r.payload.members.length === 5)
      .map(r => ({
        id: `cloud_ghost_${r.id}`,
        isCloud: true,
        isSelf: r.client_id === myCid,
        avgNakedSum: r.avg_naked_sum || 140,
        archetype: r.payload.archetype || '遠方公會小隊',
        doctrine: r.payload.doctrine || 'scout',
        gearTier: r.payload.gearTier ?? 1,
        squadPolicy: r.squad_policy || 'focus_dps',
        squadTempo: r.squad_tempo || 'steady',
        intro_hint: r.payload.intro_hint || '遠處營火旁駐紮著一支來自其他公會的五人陌生冒險小隊。',
        members: r.payload.members,
      }));
    const others = mapped.filter(m => !m.isSelf);
    return others.length > 0 ? others : mapped;
  } catch {
    return [];
  }
}
