/**
 * Gate Tactics Arena — Pure Frontend / Node Shared Squad Share-Code Codec & Anti-Tamper Validator
 * Format: GTA2-F{floor}-{fnv1a8}:{base64url}
 * Shared 100% by RL Top 16 export (arena_top16_f{N}.json) and Player Friend Room Codes.
 */
import { STAT_KEYS, getFloorNakedCap } from './formulas.js';
import { CORE_KEYSTONES } from './skills_talents.js';
import { assertPlayerLegality } from './player_legality.js';

function fnv1aHex(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

function toBase64Url(str) {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(str, 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  return btoa(unescape(encodeURIComponent(str))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(b64u) {
  let b64 = b64u.replace(/-/g, '+').replace(/_/g, '/');
  while (b64.length % 4) b64 += '=';
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(b64, 'base64').toString('utf8');
  }
  return decodeURIComponent(escape(atob(b64)));
}

/**
 * Encode a 5-member squad into a tamper-evident share code.
 */
export function encodeArenaShareCode({ floor = 2, name = '競技場小隊', policy = 'balanced', tempo = 'steady', gearTier = 2, members = [] }) {
  const payload = {
    v: 2,
    f: floor,
    n: name,
    p: policy,
    t: tempo,
    gt: gearTier,
    m: members.slice(0, 5).map((m, idx) => ({
      nm: m.name || m.role || `選手${idx + 1}`,
      rl: m.role || '',
      wt: m.weaponType || m.wt || 'greatsword',
      sb: m.subtypeId || m.subId || null,
      ac: m.armorClass || m.ac || 'leather',
      bm: m.behaviorMode || m.bm || 'vanguard',
      st: STAT_KEYS.map(k => Math.round((m.stats?.[k] ?? m.baseStats?.[k] ?? 15))),
      eq: m.equipment || null,
      ps: (m.personalities || []).map(p => (typeof p === 'string' ? p : p.name)),
      ks: m.keystones || [],
      sk: m.skillIds || (m.skills || []).map(s => s.id),
      ih: m.inherited_skill_id || m.inheritedSkillId || undefined,
      br: m.skillBranches || {},
      gb: m.gambits || [],
    })),
  };
  const json = JSON.stringify(payload);
  const b64 = toBase64Url(json);
  const chk = fnv1aHex(`F${floor}|${b64}`);
  return `GTA2-F${floor}-${chk}:${b64}`;
}

/**
 * Decode and strictly validate a share code against floor budget, stat caps, keystone thresholds, and checksum.
 * Throws a clear Chinese error message if tampered or illegal.
 */
export function decodeAndValidateShareCode(rawCode) {
  const trimmed = String(rawCode || '').trim();
  const m = trimmed.match(/^GTA2-F(\d+)-([0-9a-f]{8}):([A-Za-z0-9_-]+)$/i);
  if (!m) {
    throw new Error('房碼格式錯誤（須為 GTA2-F{層數}-{校驗碼}:{編碼}）');
  }
  const floor = Number(m[1]);
  const chk = m[2].toLowerCase();
  const b64 = m[3];
  const expected = fnv1aHex(`F${floor}|${b64}`);
  if (chk !== expected) {
    throw new Error('房碼校驗失敗：內容已被篡改或複製不完整');
  }

  let obj;
  try {
    obj = JSON.parse(fromBase64Url(b64));
  } catch {
    throw new Error('房碼解碼失敗：JSON 結構損毀');
  }
  if (!obj || !Array.isArray(obj.m) || obj.m.length !== 5) {
    throw new Error('房碼成員數異常：必須為完整 5 人出戰陣容');
  }

  const maxNakedSum = getFloorNakedCap(1, floor);
  const maxGearTier = Math.max(1, floor);
  if ((obj.gt || 0) > maxGearTier) {
    throw new Error(`裝備階級 T${obj.gt} 超出第 ${floor} 層合法上限（T${maxGearTier}）`);
  }

  const members = obj.m.map((x, idx) => {
    const stats = {};
    let nakedSum = 0;
    const pers = Array.isArray(x.ps) ? x.ps : [];
    const hasProdigy = pers.includes('天縱奇才');
    let over100Count = 0;
    for (let i = 0; i < STAT_KEYS.length; i++) {
      const val = Number(x.st?.[i]);
      if (!Number.isFinite(val) || val < 1 || val > (hasProdigy ? 110 : 100)) {
        throw new Error(`第 ${idx + 1} 名成員 ${STAT_KEYS[i]}=${val} 超出合法裸體單項上限`);
      }
      if (val > 100) over100Count++;
      stats[STAT_KEYS[i]] = val;
      nakedSum += val;
    }
    if (over100Count > 1) {
      throw new Error(`第 ${idx + 1} 名成員超過 1 項素質破百，違反【天縱奇才】上限規則`);
    }
    if (nakedSum > maxNakedSum) {
      throw new Error(`第 ${idx + 1} 名成員裸體總和 ${nakedSum} 超出第 ${floor} 層上限（${maxNakedSum}）`);
    }
    // Validate keystone requirements
    const keystones = Array.isArray(x.ks) ? x.ks : [];
    for (const kid of keystones) {
      const kObj = CORE_KEYSTONES.find(k => k.id === kid);
      if (!kObj) throw new Error(`第 ${idx + 1} 名成員包含未知核心天賦（${kid}）`);
      if (kObj.reqMin && (stats[kObj.stats[0]] || 0) < kObj.reqMin) {
        throw new Error(`第 ${idx + 1} 名成員未達核心天賦【${kObj.name}】門檻（需 ${kObj.stats[0]} ≥ ${kObj.reqMin}）`);
      }
      if (kObj.reqSum) {
        const sSum = kObj.stats.reduce((acc, k) => acc + (stats[k] || 0), 0);
        if (sSum < kObj.reqSum) {
          throw new Error(`第 ${idx + 1} 名成員未達核心天賦【${kObj.name}】門檻（需雙屬和 ≥ ${kObj.reqSum}）`);
        }
      }
    }
    return {
      name: x.nm || `選手${idx + 1}`,
      role: x.rl || x.nm || `選手${idx + 1}`,
      weaponType: x.wt || 'greatsword',
      subtypeId: x.sb || null,
      armorClass: x.ac || 'leather',
      behaviorMode: x.bm || 'vanguard',
      stats,
      equipment: x.eq || null,
      personalities: pers,
      keystones,
      skillIds: Array.isArray(x.sk) ? x.sk : [],
      inherited_skill_id: x.ih || null,
      skillBranches: x.br && typeof x.br === 'object' ? x.br : {},
      gambits: Array.isArray(x.gb) ? x.gb : [],
    };
  });

  const decoded = {
    id: `share_${chk}`,
    floor,
    name: obj.n || '好友幽靈小隊',
    squadPolicy: obj.p || 'balanced',
    squadTempo: obj.t || 'steady',
    gearTier: obj.gt ?? floor,
    members,
  };
  assertPlayerLegality(decoded, floor);
  return decoded;
}
