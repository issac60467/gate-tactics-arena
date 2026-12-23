/**
 * Gate Tactics Arena — Guild Arena UI Module (5 Symmetric Maps + RL Top 15 + <3KB Friend Room Code)
 * Extracted from app.js (Batch D modularization).
 */
import { encodeArenaShareCode, decodeAndValidateShareCode } from './arena_share.js';
import { STAT_KEYS } from './formulas.js';

export const ARENA_MAP_POOL = [
  'map_campfire_rest',
  'map_arena_twin_hills',
  'map_arena_pillar_ruins',
  'map_arena_shallow_bridges',
  'map_arena_central_citadel',
];

export function initArenaUI(deps) {
  const {
    getPlayerSquad,
    getGuildVault,
    getCurrentFloor,
    getSquadTacticsConfig,
    getNpcGhostSquads,
    startNodeBattle,
  } = deps;

  let arenaTop16Cache = null;

  function pickArenaMapId() {
    const sel = document.getElementById('arenaMapSelect')?.value || 'random';
    if (sel !== 'random') return sel;
    return ARENA_MAP_POOL[Math.floor(Math.random() * ARENA_MAP_POOL.length)];
  }

  function encodeMySquadRoomCode() {
    const playerSquad = getPlayerSquad() || [];
    const guildVault = getGuildVault() || {};
    const squadTacticsConfig = getSquadTacticsConfig() || { policy: 'balanced', tempo: 'steady' };
    const floor = Math.max(1, guildVault.maxUnlockedFloor || getCurrentFloor() || 2);
    const maxTier = Math.max(0, ...playerSquad.flatMap(h => Object.values(h.equipment || {}).map(e => e?.tier || 0)));
    return encodeArenaShareCode({
      floor,
      name: `${guildVault.guildName || '邊境冒險者公會'}（${playerSquad.map(h => h.name).slice(0, 2).join('、')}等）`,
      policy: squadTacticsConfig.policy,
      tempo: squadTacticsConfig.tempo,
      gearTier: maxTier,
      members: playerSquad.map(h => ({
        name: h.name,
        role: h.name,
        weaponType: h.equipment?.weapon?.weaponType || h.appearance?.weaponType || 'greatsword',
        subtypeId: h.equipment?.weapon?.subtype || null,
        armorClass: h.equipment?.armor?.armorClass || h.appearance?.armorType || 'leather',
        behaviorMode: h.behaviorMode || 'vanguard',
        stats: Object.fromEntries(STAT_KEYS.map(k => [k, (h.baseStats?.[k] || 15) + (h.evStats?.[k] || 0)])),
        equipment: h.equipment || null,
        personalities: (h.personalities || []).map(p => (typeof p === 'string' ? p : p.name)),
        keystones: h.keystones || [],
        skillIds: (h.skills || []).map(s => s.id),
        skillBranches: h.skillBranches || {},
        gambits: h.gambits || [],
      })),
    });
  }

  function launchArenaBattle(squadObj) {
    const playerSquad = getPlayerSquad() || [];
    if (playerSquad.length < 5) {
      alert('請先於公會名冊編滿 5 名出戰主力再進入競技場！');
      return;
    }
    document.getElementById('arenaModal')?.classList.remove('open');
    const mapId = pickArenaMapId();
    startNodeBattle({
      id: `arena_${Date.now()}`,
      col: 0,
      type: 'arena',
      mapId,
      label: `🏟️ 競技場・${squadObj.name}`,
      ghostSquad: squadObj,
    });
  }

  async function openArenaModal() {
    const modal = document.getElementById('arenaModal');
    if (!modal) return;
    modal.classList.add('open');
    const grid = document.getElementById('arenaTop16Grid');
    if (!arenaTop16Cache) {
      grid.innerHTML = '<div style="padding:16px;color:#5e4932;">載入競技場強隊中...</div>';
      try {
        const r = await fetch('data/arena/arena_top16_f2.json');
        arenaTop16Cache = await r.json();
      } catch (e) {
        grid.innerHTML = `<div style="padding:16px;color:#a02b2b;">讀取競技場名單失敗：${e.message}</div>`;
        return;
      }
    }
    const list = arenaTop16Cache?.squads || [];
    grid.innerHTML = list.map((sq, idx) => {
      const isSpec = !!sq.is_specialist;
      const defaultTitle = isSpec ? `${sq.specialist_map_name || ''}專精團` : `${sq.archetype}演武團`;
      const displayTitle = (sq.guildName && sq.guildName.trim()) ? sq.guildName.trim() : defaultTitle;
      const bestMapLabel = isSpec
        ? (sq.specialist_badge || `🏟️ 主場專精：${sq.specialist_map_name || ''}`)
        : (sq.best_map_name ? `主場：${sq.best_map_name}` : '');
      const compText = sq.composition || (Array.isArray(sq.roles) ? sq.roles.join(' / ') : '');
      const tierVal = sq.gearTier ?? arenaTop16Cache?.floor ?? 2;
      const cardStyle = isSpec
        ? 'background:#fbf2d8; border:1.5px solid #c9922a; border-radius:7px; padding:10px 12px; display:flex; flex-direction:column; gap:6px;'
        : 'background:#f8f0dc; border:1px solid #bba47d; border-radius:7px; padding:10px 12px; display:flex; flex-direction:column; gap:6px;';
      const badgeStyle = isSpec
        ? 'font-size:11px; color:#7c4a03; background:#f5dfa0; padding:2px 6px; border-radius:4px; font-weight:700;'
        : 'font-size:11px; color:#6b4e2e; background:#ece0c4; padding:2px 6px; border-radius:4px;';
      return `
        <div style="${cardStyle}">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:6px;">
            <b style="font-size:13px; color:#2b2118;">${isSpec ? '👑' : '🛡️'} ${displayTitle}</b>
            <span style="${badgeStyle}">${sq.archetype} ｜ T${tierVal}</span>
          </div>
          <div style="font-size:12px; color:#4a3824;">陣容：${compText}</div>
          <div style="display:flex; justify-content:space-between; align-items:center; font-size:11.5px; color:#6a543c;">
            <span>${bestMapLabel}</span>
            <button class="pixel-btn gold sm btn-challenge-top16" data-idx="${idx}">⚔️ 挑戰</button>
          </div>
        </div>
      `;
    }).join('');
    grid.querySelectorAll('.btn-challenge-top16').forEach(btn => {
      btn.addEventListener('click', () => {
        const sq = list[Number(btn.dataset.idx)];
        if (!sq?.share_code) return;
        try {
          const loaded = decodeAndValidateShareCode(sq.share_code);
          const fallbackTitle = sq.is_specialist ? `${sq.specialist_map_name || ''}專精團` : `${sq.archetype}演武團`;
          loaded.name = (sq.guildName && sq.guildName.trim()) ? sq.guildName.trim() : fallbackTitle;
          launchArenaBattle(loaded);
        } catch (err) {
          alert(`隊伍載入校驗失敗：${err.message}`);
        }
      });
    });

    const isLocalHost = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
    const specTabBtn = document.getElementById('btnArenaTabSpectate');
    if (specTabBtn) specTabBtn.style.display = isLocalHost ? 'inline-block' : 'none';
    if (isLocalHost) {
      const selL = document.getElementById('arenaSpecLeftSelect');
      const selR = document.getElementById('arenaSpecRightSelect');
      const playerSquad = getPlayerSquad() || [];
      const npcGhostSquads = getNpcGhostSquads() || [];
      if (selL && selR) {
        const opts = [];
        if (playerSquad.length === 5) opts.push({ val: 'player', label: '🛡️ 我方現行 5 人主力' });
        list.forEach((sq, idx) => {
          const nm = (sq.guildName && sq.guildName.trim())
            ? sq.guildName.trim()
            : (sq.is_specialist ? `👑 ${sq.specialist_map_name}專精團` : `${sq.archetype}演武團 #${idx + 1}`);
          const comp = sq.composition || (sq.roles || []).join('/');
          opts.push({ val: `arena:${idx}`, label: `[競技場] ${nm}（${comp}）` });
        });
        npcGhostSquads.forEach((g, idx) => {
          opts.push({ val: `ghost:${idx}`, label: `[幽靈隊] ${g.archetype || g.name}` });
        });
        const html = opts.map(o => `<option value="${o.val}">${o.label}</option>`).join('');
        const prevL = selL.value, prevR = selR.value;
        selL.innerHTML = html;
        selR.innerHTML = html;
        if (prevL && [...selL.options].some(o => o.value === prevL)) selL.value = prevL;
        else if (selL.options.length > 0) selL.selectedIndex = 0;
        if (prevR && [...selR.options].some(o => o.value === prevR)) selR.value = prevR;
        else if (selR.options.length > 1) selR.selectedIndex = 1;
      }
    }
  }

  document.getElementById('btnTownArena')?.addEventListener('click', openArenaModal);
  document.getElementById('btnCloseArena')?.addEventListener('click', () => {
    document.getElementById('arenaModal')?.classList.remove('open');
  });
  document.querySelectorAll('#arenaTabs .gambit-tab').forEach(tab => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('#arenaTabs .gambit-tab').forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
      const tName = tab.dataset.tab;
      document.getElementById('arenaTabTop16').style.display = tName === 'top16' ? 'block' : 'none';
      document.getElementById('arenaTabRoomcode').style.display = tName === 'roomcode' ? 'block' : 'none';
      const specPane = document.getElementById('arenaTabSpectate');
      if (specPane) specPane.style.display = tName === 'spectate' ? 'block' : 'none';
    });
  });
  document.getElementById('btnArenaSpecSwap')?.addEventListener('click', () => {
    const selL = document.getElementById('arenaSpecLeftSelect');
    const selR = document.getElementById('arenaSpecRightSelect');
    if (selL && selR) { const tmp = selL.value; selL.value = selR.value; selR.value = tmp; }
  });
  document.getElementById('btnStartArenaSpectate')?.addEventListener('click', () => {
    const selL = document.getElementById('arenaSpecLeftSelect')?.value;
    const selR = document.getElementById('arenaSpecRightSelect')?.value;
    const playerSquad = getPlayerSquad() || [];
    const squadTacticsConfig = getSquadTacticsConfig() || { policy: 'balanced', tempo: 'steady' };
    const npcGhostSquads = getNpcGhostSquads() || [];
    const resolveSquad = val => {
      if (!val) return null;
      if (val === 'player') {
        return {
          name: '我方現行主力',
          squadPolicy: squadTacticsConfig.policy,
          squadTempo: squadTacticsConfig.tempo,
          gearTier: getCurrentFloor(),
          members: playerSquad.map(h => ({
            name: h.name, role: h.name,
            weaponType: h.equipment?.weapon?.weaponType || 'greatsword',
            armorClass: h.equipment?.armor?.armorClass || 'leather',
            behaviorMode: h.behaviorMode || 'vanguard',
            stats: { ...h.baseStats },
            equipment: h.equipment,
            personalities: h.personalities || [],
            keystones: h.keystones || [],
            skillIds: (h.skills || []).map(s => s.id),
            skillBranches: h.skillBranches || {},
          })),
        };
      }
      if (val.startsWith('arena:')) {
        const sq = (arenaTop16Cache?.squads || [])[Number(val.slice(6))];
        if (!sq?.share_code) return null;
        const dec = decodeAndValidateShareCode(sq.share_code);
        dec.name = (sq.guildName && sq.guildName.trim()) ? sq.guildName.trim() : (sq.is_specialist ? `${sq.specialist_map_name}專精團` : `${sq.archetype}演武團`);
        return dec;
      }
      if (val.startsWith('ghost:')) {
        const g = npcGhostSquads[Number(val.slice(6))];
        if (!g) return null;
        return { ...g, name: g.archetype || g.name || '幽靈小隊' };
      }
      return null;
    };
    try {
      const leftSq = resolveSquad(selL);
      const rightSq = resolveSquad(selR);
      if (!leftSq || !rightSq) { alert('請選擇有效的左右雙方隊伍！'); return; }
      document.getElementById('arenaModal')?.classList.remove('open');
      const mapId = pickArenaMapId();
      startNodeBattle({
        id: `spectate_${Date.now()}`,
        col: 0,
        type: 'arena',
        isSpectate: true,
        mapId,
        label: `🍿 觀戰・${leftSq.name} vs ${rightSq.name}`,
        spectateLeftSquad: leftSq,
        ghostSquad: rightSq,
      });
    } catch (err) {
      alert(`觀戰載入失敗：${err.message}`);
    }
  });
  document.getElementById('btnCopyMyRoomCode')?.addEventListener('click', async () => {
    const playerSquad = getPlayerSquad() || [];
    if (playerSquad.length < 5) { alert('請先編滿 5 名主力！'); return; }
    const code = encodeMySquadRoomCode();
    const inp = document.getElementById('arenaMyRoomCode');
    if (inp) inp.value = code;
    try {
      await navigator.clipboard.writeText(code);
      document.getElementById('arenaRoomCodeMsg').textContent = '✅ 已複製你的 5 人幽靈房碼！傳給好友即可開打。';
    } catch {
      document.getElementById('arenaRoomCodeMsg').textContent = '✅ 已生成房碼，請手動複製上方文字。';
    }
  });
  document.getElementById('btnFightFriendCode')?.addEventListener('click', () => {
    const raw = document.getElementById('arenaFriendCodeInput')?.value || '';
    const msgEl = document.getElementById('arenaRoomCodeMsg');
    try {
      const squad = decodeAndValidateShareCode(raw);
      msgEl.textContent = '';
      launchArenaBattle(squad);
    } catch (e) {
      msgEl.textContent = `❌ ${e.message}`;
    }
  });

  return { openArenaModal, encodeMySquadRoomCode };
}
