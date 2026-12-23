/**
 * Gate Tactics Arena — Local Skill & Dummy Sandbox UI Module
 * Extracted from app.js (Batch D modularization).
 */
import { offsetToCube } from './hex_engine.js';
import {
  PERSONALITIES,
  STAT_KEYS,
  buildBehaviorPresetGambits,
  refreshHeroStats,
} from './formulas.js';
import { SKILL_LIBRARY, CORE_KEYSTONES, applySkillBranches } from './skills_talents.js';
import { forgeEquipment, makeStarterEquipment } from './forge_engine.js';
import { generateHumanAppearance, renderPaperDollDataUrl } from './paperdoll.js';

export const SANDBOX_DUMMY_PRESETS = {
  standard: { label: '🪵 標準木樁', wt: 'shield_sword', ac: 'leather', hp: 2000, stats: { STR: 20, AGI: 15, CON: 60, PER: 15, MAG: 15, CHA: 15 }, skills: [], keystones: [], passive: true, castLoop: false },
  heavy:    { label: '🛡️ 重甲鐵人', wt: 'shield_sword', ac: 'plate',   hp: 2200, stats: { STR: 25, AGI: 10, CON: 100, PER: 12, MAG: 10, CHA: 25 }, skills: [], keystones: ['ks_con'], passive: true, castLoop: false },
  robe:     { label: '🧙 布甲法偶', wt: 'staff',        ac: 'robe',    hp: 1800, stats: { STR: 10, AGI: 12, CON: 25, PER: 15, MAG: 80, CHA: 30 }, skills: [], keystones: [], passive: true, castLoop: false },
  assassin: { label: '🥷 高閃刺客', wt: 'dagger',       ac: 'leather', hp: 1800, stats: { STR: 20, AGI: 95, CON: 25, PER: 40, MAG: 10, CHA: 15 }, skills: ['sk_410_1'], skillBranches: { sk_410_1: ['sk_410_1_b2'] }, keystones: [], passive: true, castLoop: false },
  caster:   { label: '🔮 詠唱靶機', wt: 'staff',        ac: 'robe',    hp: 1800, stats: { STR: 10, AGI: 20, CON: 35, PER: 20, MAG: 70, CHA: 20 }, skills: [], keystones: [], passive: false, castLoop: true },
};

export function initDummySandboxUI(deps) {
  const { getBattle, getActiveNode, setPaused, openTown, startNodeBattle } = deps;

  const sandboxState = {
    selectedSkills: ['sk_421_2', 'sk_404_5', 'sk_414_1'],
    selectedBranches: {},
    dummies: ['standard', 'heavy', 'robe'],
  };

  function renderSandboxSelectedSkills() {
    const el = document.getElementById('sbSelectedSkills');
    if (!el) return;
    if (sandboxState.selectedSkills.length === 0) {
      el.innerHTML = '<div style="color:#8a7355;">尚未選擇技能，請由右側技能庫點擊加入（最多 5 招）。</div>';
      return;
    }
    el.innerHTML = sandboxState.selectedSkills.map(sid => {
      const sk = SKILL_LIBRARY.find(s => s.id === sid);
      if (!sk) return '';
      const chosen = sandboxState.selectedBranches[sid] || [];
      const brHtml = (sk.branches || []).map(b => {
        const checked = chosen.includes(b.id) ? 'checked' : '';
        return `<label style="display:inline-flex;align-items:center;gap:3px;background:#efe2c4;padding:1px 5px;border-radius:4px;font-size:11px;cursor:pointer;" title="${b.desc || ''}">
          <input type="checkbox" class="sb-br-chk" data-sid="${sid}" data-bid="${b.id}" ${checked} />
          <span>[${b.kind}] ${b.name}</span>
        </label>`;
      }).join(' ');
      return `<div style="border-bottom:1px dashed #d6c3a0;padding-bottom:4px;">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <span><b>${sk.name}</b> <small style="color:#6b4e2e;">(${sk.ap ?? 0}AP / CD${sk.cd ?? 0})</small></span>
          <button class="pixel-btn sm sb-rm-sk" data-sid="${sid}" style="padding:1px 6px;font-size:10.5px;">移除</button>
        </div>
        ${brHtml ? `<div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:3px;">${brHtml}</div>` : ''}
      </div>`;
    }).join('');
    el.querySelectorAll('.sb-rm-sk').forEach(btn => {
      btn.addEventListener('click', () => {
        sandboxState.selectedSkills = sandboxState.selectedSkills.filter(id => id !== btn.dataset.sid);
        delete sandboxState.selectedBranches[btn.dataset.sid];
        renderSandboxSelectedSkills();
      });
    });
    el.querySelectorAll('.sb-br-chk').forEach(chk => {
      chk.addEventListener('change', () => {
        const sid = chk.dataset.sid, bid = chk.dataset.bid;
        const cur = new Set(sandboxState.selectedBranches[sid] || []);
        if (chk.checked) cur.add(bid); else cur.delete(bid);
        sandboxState.selectedBranches[sid] = [...cur];
      });
    });
  }

  function renderSandboxCatalog() {
    const el = document.getElementById('sbSkillCatalog');
    if (!el) return;
    const q = (document.getElementById('sbSkillSearch')?.value || '').trim().toLowerCase();
    const list = SKILL_LIBRARY.filter(s => !q || s.name.toLowerCase().includes(q) || (s.desc || '').toLowerCase().includes(q) || (s.route || '').toLowerCase().includes(q));
    el.innerHTML = list.slice(0, 95).map(s => `
      <button class="pixel-btn sm sb-add-sk" data-sid="${s.id}" style="text-align:left;padding:3px 6px;font-size:11px;display:flex;justify-content:space-between;align-items:center;">
        <span>${s.name}</span><small style="opacity:0.75;">${s.route || ''}</small>
      </button>
    `).join('');
    el.querySelectorAll('.sb-add-sk').forEach(btn => {
      btn.addEventListener('click', () => {
        const sid = btn.dataset.sid;
        if (sandboxState.selectedSkills.includes(sid)) return;
        if (sandboxState.selectedSkills.length >= 5) { alert('最多同時裝配 5 招測試技能！'); return; }
        sandboxState.selectedSkills.push(sid);
        renderSandboxSelectedSkills();
      });
    });
  }

  function renderSandboxDummies() {
    const el = document.getElementById('sbDummyList');
    if (!el) return;
    if (sandboxState.dummies.length === 0) {
      el.innerHTML = '<div style="color:#8a7355;">請至少新增 1 隻測試假人。</div>';
      return;
    }
    el.innerHTML = sandboxState.dummies.map((k, idx) => {
      const p = SANDBOX_DUMMY_PRESETS[k] || SANDBOX_DUMMY_PRESETS.standard;
      return `<div style="display:flex;justify-content:space-between;align-items:center;background:#efe2c4;padding:3px 7px;border-radius:4px;">
        <span>#${idx + 1} <b>${p.label}</b>（HP ${p.hp}）</span>
        <button class="pixel-btn sm sb-rm-dummy" data-idx="${idx}" style="padding:1px 6px;font-size:10.5px;">✕</button>
      </div>`;
    }).join('');
    el.querySelectorAll('.sb-rm-dummy').forEach(btn => {
      btn.addEventListener('click', () => {
        sandboxState.dummies.splice(Number(btn.dataset.idx), 1);
        renderSandboxDummies();
      });
    });
  }

  async function openSandboxModal() {
    const modal = document.getElementById('sandboxModal');
    if (!modal) return;
    const ksSel = document.getElementById('sbKeystone');
    if (ksSel && ksSel.options.length === 0) {
      ksSel.innerHTML = '<option value="">（無）</option>' + CORE_KEYSTONES.map(k => `<option value="${k.id}">${k.name}（${k.stats.join('+')}）</option>`).join('');
    }
    const psSel = document.getElementById('sbPersonality');
    if (psSel && psSel.options.length === 0) {
      psSel.innerHTML = '<option value="">（無）</option>' + PERSONALITIES.map(p => `<option value="${p.name}">${p.name}</option>`).join('');
    }
    renderSandboxSelectedSkills();
    renderSandboxCatalog();
    renderSandboxDummies();
    modal.classList.add('open');
    try {
      const r = await fetch('/api/sandbox/list');
      if (r.ok) {
        const d = await r.json();
        const hint = document.getElementById('sbSavedLogsHint');
        if (hint && d.files?.length) {
          hint.innerHTML = `📂 已有 <b>${d.files.length}</b> 份測試紀錄於 <code>logs/sandbox_tests/</code>（最新：<code>${d.files[0].file}</code>）`;
        }
      }
    } catch { /* ignore if offline */ }
  }

  async function saveSandboxBattleLog(reportObj = null) {
    const battle = getBattle();
    const activeNode = getActiveNode();
    if (!battle) return null;
    const rep = reportObj || battle.getBattleReport();
    const cfg = activeNode?.sandboxMeta || {};
    const tag = (cfg.skillNames || ['sandbox']).slice(0, 2).join('_') || 'sandbox';
    const lines = [
      `# 🧪 假人技能測試場戰報（${new Date().toLocaleString('zh-TW')}）`,
      `- **測試地形**：${cfg.mapName || activeNode?.mapId || '-'}`,
      `- **沙盒連測模式（滿 AP/0 CD）**：${cfg.freeMode ? '開啟' : '關閉（真實資源）'}`,
      `- **測試員配置**：${cfg.weapon || '-'}／${cfg.armor || '-'}｜六維：${JSON.stringify(cfg.stats || {})}｜天賦：${cfg.keystone || '無'}｜個性：${cfg.personality || '無'}`,
      `- **配招與分支**：${(cfg.skillDetail || []).join('；') || '基礎普攻'}`,
      `- **假人陣容**：${(cfg.dummyLabels || []).join('、')}`,
      `- **總輪次**：第 ${rep.cycles} 輪（共 ${rep.turns} 動）`,
      '',
      '## 一、雙方實戰數據',
      '| 陣營 | 名稱 | 剩餘 HP | 總輸出 | 總承傷 | 治／盾 | 擊殺 |',
      '|---|---|---:|---:|---:|---:|---:|',
      ...(rep.allies || []).map(u => `| 我方 | ${u.name} | ${u.hpEnd}/${u.maxHp} | ${u.dmgDealt || 0} | ${u.dmgTaken || 0} | ${(u.healDone || 0) + (u.shieldDone || 0)} | ${u.kills || 0} |`),
      ...(rep.enemies || []).map(u => `| 假人 | ${u.name} | ${u.hpEnd}/${u.maxHp} | ${u.dmgDealt || 0} | ${u.dmgTaken || 0} | ${(u.healDone || 0) + (u.shieldDone || 0)} | ${u.kills || 0} |`),
      '',
      '## 二、逐輪精細戰鬥日誌',
    ];
    const cycleKeys = Object.keys(rep.cycleLogs || {}).map(Number).sort((a, b) => a - b);
    for (const c of cycleKeys) {
      lines.push(`### 第 ${c} 戰場輪`);
      (rep.cycleLogs[c] || []).forEach((l, i) => lines.push(`${i + 1}. ${l}`));
      lines.push('');
    }
    try {
      const resp = await fetch('/api/sandbox/save_log', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tag, markdown: lines.join('\n') }),
      });
      if (resp.ok) return await resp.json();
    } catch { /* ignore */ }
    return null;
  }

  function launchSandboxBattle() {
    if (sandboxState.dummies.length === 0) { alert('請至少新增 1 隻測試假人！'); return; }
    const mapId = document.getElementById('sbMapSelect')?.value || 'map_campfire_rest';
    const freeMode = !!document.getElementById('sbFreeMode')?.checked;
    const passiveAll = !!document.getElementById('sbPassiveDummies')?.checked;
    const stats = {};
    for (const k of ['STR', 'AGI', 'CON', 'PER', 'MAG', 'CHA']) {
      stats[k] = Math.max(10, Math.min(150, Number(document.getElementById(`sbStat${k}`)?.value) || 100));
    }
    const wt = document.getElementById('sbWeapon')?.value || 'bow';
    const ac = document.getElementById('sbArmor')?.value || 'leather';
    const ksId = document.getElementById('sbKeystone')?.value || '';
    const persName = document.getElementById('sbPersonality')?.value || '';

    const eq = makeStarterEquipment(wt, ac);
    eq.weapon = forgeEquipment({ slot: 'weapon', tier: 2, weaponType: wt });
    eq.armor = forgeEquipment({ slot: 'armor', tier: 2, armorClass: ac });
    eq.helmet = forgeEquipment({ slot: 'helmet', tier: 2, armorClass: ac });
    eq.boots = forgeEquipment({ slot: 'boots', tier: 2, armorClass: ac });
    eq.accessory = forgeEquipment({ slot: 'accessory', tier: 2 });

    const skillBranches = JSON.parse(JSON.stringify(sandboxState.selectedBranches));
    const skills = sandboxState.selectedSkills.map(sid => {
      const base = SKILL_LIBRARY.find(s => s.id === sid);
      if (!base) return null;
      const brs = skillBranches[sid] || [];
      const applied = applySkillBranches(base, brs);
      if (wt === 'polearm' && applied.category === '武器戰技' && applied.range === 1) applied.range = 2;
      return applied;
    }).filter(Boolean);

    const heroApp = generateHumanAppearance(stats);
    heroApp.weaponType = wt;
    heroApp.armorType = ac;
    const hero = {
      id: 'sandbox_hero_1',
      name: '全滿測試員',
      faction: 'ally',
      weaponType: wt,
      armorClass: ac,
      appearance: heroApp,
      sprite: renderPaperDollDataUrl(heroApp, eq),
      baseStats: stats,
      equipment: eq,
      personalities: persName ? PERSONALITIES.filter(p => p.name === persName) : [],
      keystones: ksId ? [ksId] : [],
      skillBranches,
      behaviorMode: 'vanguard',
      idleAction: 'basic_attack',
      skills,
      gambits: buildBehaviorPresetGambits(skills, 'vanguard'),
      col: 5,
      row: 6,
      coord: offsetToCube(5, 6),
      facing: 0,
    };
    const caps = {};
    for (const k of STAT_KEYS) {
      const cur = (hero.baseStats?.[k] || 15) + (hero.evStats?.[k] || 0);
      caps[k] = Math.min(110, Math.max(30, cur, 100));
    }
    hero.statCaps = caps;
    refreshHeroStats(hero, false);
    hero.hp = hero.derived.max_hp;
    hero.maxHp = hero.derived.max_hp;
    hero.curMp = 0;
    hero.maxMp = 0;

    const dummyCoords = [[9, 6], [9, 5], [9, 7], [10, 5], [10, 7]];
    const dummies = sandboxState.dummies.map((k, idx) => {
      const p = SANDBOX_DUMMY_PRESETS[k] || SANDBOX_DUMMY_PRESETS.standard;
      const dEq = makeStarterEquipment(p.wt, p.ac);
      dEq.weapon = forgeEquipment({ slot: 'weapon', tier: 2, weaponType: p.wt });
      dEq.armor = forgeEquipment({ slot: 'armor', tier: 2, armorClass: p.ac });
      const dSkills = (p.skills || []).map(sid => SKILL_LIBRARY.find(s => s.id === sid)).filter(Boolean);
      const dApp = generateHumanAppearance(p.stats);
      dApp.weaponType = p.wt;
      dApp.armorType = p.ac;
      const [col, row] = dummyCoords[idx] || [9, 6];
      const du = {
        id: `sandbox_dummy_${idx + 1}`,
        name: `${p.label.replace(/^[^\u4e00-\u9fff]+/, '')}#${idx + 1}`,
        faction: 'enemy',
        weaponType: p.wt,
        armorClass: p.ac,
        appearance: dApp,
        sprite: renderPaperDollDataUrl(dApp, dEq),
        baseStats: { ...p.stats },
        equipment: dEq,
        personalities: [],
        keystones: [...(p.keystones || [])],
        skillBranches: p.skillBranches ? { ...p.skillBranches } : {},
        behaviorMode: 'hold_line',
        idleAction: 'guard',
        skills: dSkills,
        gambits: buildBehaviorPresetGambits(dSkills, 'hold_line'),
        dummyPassive: p.castLoop ? false : (passiveAll ? true : false),
        dummyCastLoop: !!p.castLoop,
        col,
        row,
        coord: offsetToCube(col, row),
        facing: 3,
      };
      refreshHeroStats(du, false);
      du.maxHp = Math.max(p.hp, du.derived.max_hp);
      du.hp = du.maxHp;
      du.curMp = 0;
      du.maxMp = 0;
      return du;
    });

    const skillDetail = skills.map(s => {
      const brs = (skillBranches[s.id] || []).map(bid => {
        const b = SKILL_LIBRARY.find(x => x.id === s.id)?.branches?.find(y => y.id === bid);
        return b ? `[${b.kind}]${b.name}` : bid;
      });
      return `${s.name}${brs.length ? '(' + brs.join('/') + ')' : ''}`;
    });
    const mapOptText = document.querySelector(`#sbMapSelect option[value="${mapId}"]`)?.textContent || mapId;
    document.getElementById('sandboxModal')?.classList.remove('open');
    startNodeBattle({
      id: `sandbox_${Date.now()}`,
      col: 0,
      type: 'sandbox',
      mapId,
      label: mapOptText,
      sandboxFreeMode: freeMode,
      sandboxAllies: [hero],
      sandboxEnemies: dummies,
      sandboxMeta: {
        mapName: mapOptText,
        freeMode,
        weapon: wt,
        armor: ac,
        stats,
        keystone: CORE_KEYSTONES.find(k => k.id === ksId)?.name || '無',
        personality: persName || '無',
        skillNames: skills.map(s => s.name),
        skillDetail,
        dummyLabels: dummies.map(d => d.name),
      },
    });
  }

  document.getElementById('btnOpenSandbox')?.addEventListener('click', () => {
    window.open('sandbox.html', '_blank');
  });
  document.getElementById('btnCloseSandbox')?.addEventListener('click', () => {
    document.getElementById('sandboxModal')?.classList.remove('open');
  });
  document.getElementById('sbSkillSearch')?.addEventListener('input', renderSandboxCatalog);
  document.querySelectorAll('.btn-sb-add-dummy').forEach(btn => {
    btn.addEventListener('click', () => {
      if (sandboxState.dummies.length >= 5) { alert('最多放置 5 隻測試假人！'); return; }
      sandboxState.dummies.push(btn.dataset.kind);
      renderSandboxDummies();
    });
  });
  document.getElementById('btnLaunchSandbox')?.addEventListener('click', launchSandboxBattle);
  document.getElementById('btnSandboxSaveExit')?.addEventListener('click', async () => {
    const activeNode = getActiveNode();
    const battle = getBattle();
    if (activeNode?.type !== 'sandbox' || !battle) return;
    const saved = await saveSandboxBattleLog();
    setPaused(true);
    document.getElementById('btnSandboxSaveExit').style.display = 'none';
    openTown(saved?.file ? `✅ 假人測試戰報已存檔至 logs/sandbox_tests/${saved.file}` : '🧪 已結束假人測試並返回公會大廳。');
    openSandboxModal();
  });

  return { openSandboxModal, saveSandboxBattleLog };
}
