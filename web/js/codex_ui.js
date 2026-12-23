/**
 * Gate Tactics Arena — In-Game Codex UI Module (Extracted from app.js)
 * Pure-AP updated player handbook covering Stats, Combat, Status, 90 Skills, 21 Keystones, Forge, and Tower.
 */

export const CODEX_PAGES = {
  stats: `
    <div class="codex-section">
      <h4>六大基礎素質說明</h4>
      <b>STR（力量）</b>：<b>物理攻擊唯一素質來源（×2.6）</b>，同時提升物理防禦、物理暴擊傷害與物理格擋率。<br/>
      <b>AGI（敏捷）</b>：大幅提升行動條跑速、移動步數與閃避率（微量暴擊 +0.08%/點，不加物攻）。<br/>
      <b>CON（體質）</b>：大幅提升最大生命值、物理防禦、受擊韌性（減傷）與異常抗性。<br/>
      <b>PER（感知）</b>：<b>暴擊率主要來源（+0.48%/點）</b>，同時提升命中率、魔法防禦與行動條跑速。<br/>
      <b>MAG（魔力）</b>：<b>魔法攻擊唯一素質來源（×2.6）</b>，同時提升法術暴擊傷害、魔法防禦與法術特供 AP 門檻。<br/>
      <b>CHA（魅力）</b>：大幅提升治療與護盾量、淨化／驅散效率與異常抗性。
    </div>
    <div class="codex-section">
      <h4>純 AP 資源與潛力等級</h4>
      每位冒險者都有天生的潛力等級（D ～ S），代表長期成長上限。戰鬥採<b>純 AP 制</b>（3 輪 FIFO 通用 AP 過期桶 ＋ 六系裸體當輪特供 AP）。<br/>
      無職業綁定：只要隊員的裸體素質達標，就能自然習得對應流派的招式並自由搭配戰術（Gambit）。
    </div>
  `,
  combat: `
    <div class="codex-section">
      <h4>動態行動跑條（CTB）</h4>
      戰場上方橫條即為即時行動順序：頭像跑到最右側「⚔️ 行動」線時輪到該單位出手。出手越耗 AP，下次輪到自己的間隔越長；每當有人行動結束，場上其餘單位都會保底往前推進 8%（-80 軌距）。
    </div>
    <div class="codex-section">
      <h4>方位背刺與高低差</h4>
      • <b>正面受擊</b>：1.0× 傷害 ｜ <b>側翼命中</b>：1.3× 傷害 ｜ <b>正背後偷襲</b>：1.5× 傷害！<br/>
      • <b>居高臨下</b>：站上高台（+1）攻擊低處敵人可獲得傷害加成與遠程射程延長（<code>floor(ΔH × 0.5)</code>）。
    </div>
    <div class="codex-section">
      <h4>六大森林地形與擊退撞牆</h4>
      • <b>草叢</b>：站在其中獲得 +10% 額外閃避。<br/>
      • <b>高台／脆弱木台</b>：提供高度優勢；脆弱木台承受重擊會崩塌。<br/>
      • <b>淺灘</b>：涉水移動消耗較多步數。<br/>
      • <b>古木巨柱</b>：完全阻擋移動與直射視線；將敵人擊退撞上巨柱（或讓衝鋒中的頭目撞柱）會造成額外碰撞傷並觸發【失衡／暈眩】！
    </div>
  `,
  status: `
    <div class="codex-section">
      <h4>三大持續傷害異常（皆受異常抗性減傷）</h4>
      • <b>🔥 點燃</b>：固定扣除目標 <b>5% 最大生命</b>（持續 3 輪），專燒高血量重裝頭目。<br/>
      • <b>🩸 流血</b>：依施加者的<b>物理攻擊</b>結算傷害（持續 3 輪）；除了輪初結算，目標每次移動或被擊退都會再觸發 1 次流血傷！<br/>
      • <b>☠️ 中毒</b>：可疊加至最高 <b>10 層</b>，依施加者的敏捷／魔力計算每層傷害；輪初結算後層數 -1（越疊越痛、先打先消）。
    </div>
    <div class="codex-section">
      <h4>常見控制與戰術狀態</h4>
      • <b>💫 失衡</b>：行動條立刻往後退 10%（+100 軌距）且當次直傷 +10%。<br/>
      • <b>💫 暈眩</b>：輪到自己時直接跳過整個回合。<br/>
      • <b>🛡️ 破甲</b>：物理防禦降低 25%（持續 2 輪）。<br/>
      • <b>🛡️ 堅守</b>：進入防禦態勢，大幅減免下次承受的物理傷害。
    </div>
  `,
};

export function initCodexUI(deps) {
  const {
    getSkills,
    isSkillUsableWithWeapon,
    SKILL_CATEGORIES,
    WEAPON_TYPES,
    CORE_KEYSTONES,
    PERSONALITIES,
    FORGE_TIERS,
    SPECIAL_AFFIXES,
    GUILD_REP_CURVES,
  } = deps;

  function renderCodexSkillsTab() {
    const bodyEl = document.getElementById('codexBody');
    if (!bodyEl) return;
    const catOpts = `<option value="all">全部 6 大分類（90 招）</option>` +
      SKILL_CATEGORIES.map(c => `<option value="${c}">${c}</option>`).join('');
    const wpOpts = `<option value="all">全部武器（不限）</option>` +
      WEAPON_TYPES.map(w => `<option value="${w.id}">持「${w.label}」可用</option>`).join('');
    bodyEl.innerHTML = `
      <div style="font-size:11.5px;color:#5a452e;margin-bottom:8px;line-height:1.5;">
        <b>武器約束規則：</b>遠程戰技限戰弓／重弩（法杖不可）；武器戰技限近戰武器；體術戰技、傷害法術、輔助法術與通用輔助戰技<b>完全不限武器</b>；另有 5 招專武（毒刃、裂地飛斧、雄心重盾、瞄準、重座砲台）。換武器不洗技能，僅暫停不符約束之招式。
      </div>
      <div style="display:flex; gap:8px; flex-wrap:wrap; margin-bottom:10px; align-items:center;">
        <select id="codexSkCat" class="pixel-select" style="background:#f8f2e4;color:#2b2118;border-color:#9c7d54;">${catOpts}</select>
        <select id="codexSkWp" class="pixel-select" style="background:#f8f2e4;color:#2b2118;border-color:#9c7d54;">${wpOpts}</select>
        <input id="codexSkSearch" type="text" placeholder="搜尋技能名稱或關鍵字…" style="flex:1;min-width:150px;padding:5px 8px;border:1.5px solid #9c7d54;border-radius:4px;background:#f8f2e4;color:#2b2118;font-size:12px;" />
      </div>
      <div id="codexSkList" style="display:flex; flex-direction:column; gap:8px;"></div>
    `;
    const renderList = () => {
      const cat = document.getElementById('codexSkCat').value;
      const wp = document.getElementById('codexSkWp').value;
      const kw = (document.getElementById('codexSkSearch').value || '').trim();
      const allSkills = getSkills() || [];
      const list = allSkills.filter(s => {
        if (cat !== 'all' && s.category !== cat) return false;
        if (wp !== 'all' && !isSkillUsableWithWeapon(s, wp)) return false;
        if (kw && !s.name.includes(kw) && !(s.fullDesc || s.desc || '').includes(kw) && !(s.weaponRuleLabel || '').includes(kw)) return false;
        return true;
      });
      document.getElementById('codexSkList').innerHTML = list.map(s => {
        const req = s.reqStats
          ? Object.entries(s.reqStats).map(([k, v]) => `${k}≥${v}`).join(' + ')
          : (s.reqStat ? `${s.reqStat}≥${s.reqVal || 0}` : '無門檻');
        const cost = `${s.ap || 1} AP${s.cd ? ` / CD ${s.cd}` : ''}｜${s.range ? `射程 ${s.range}` : '自身'}`;
        const catTag = `<span style="background:#e7dcc6;color:#5c3a16;border:1px solid #bfa67e;border-radius:4px;padding:1px 6px;font-size:11px;font-weight:bold;">${s.category || '戰技'}｜${s.weaponRuleLabel || '不限武器'}</span>`;
        const brHtml = (s.branches || []).length > 0
          ? `<div style="margin-top:6px;padding-top:5px;border-top:1px dashed #bfa67e;font-size:11px;color:#4a3a26;">` +
            s.branches.map(b => {
              const isMorph = b.kind === '質變';
              const col = isMorph ? '#6b2fa0' : '#2d6a2e';
              return `<div>• <b style="color:${col};">[${b.kind}｜${b.cost}點] ${b.name}</b>：${b.desc || ''}</div>`;
            }).join('') +
            `</div>`
          : '';
        return `
          <div class="codex-section" style="padding:8px 10px;">
            <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:4px;align-items:center;">
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                <b style="font-size:13px;color:#5c3a16;">【${s.name}】</b>
                ${catTag}
              </div>
              <span style="font-size:11px;color:#6e522e;">${cost} ｜ 門檻：${req}</span>
            </div>
            <div style="font-size:12px;margin-top:4px;line-height:1.6;">${s.fullDesc || s.desc || ''}</div>
            ${brHtml}
          </div>
        `;
      }).join('') || '<div style="color:#6e522e;padding:10px;">找不到符合條件的技能。</div>';
    };
    document.getElementById('codexSkCat').addEventListener('change', renderList);
    document.getElementById('codexSkWp').addEventListener('change', renderList);
    document.getElementById('codexSkSearch').addEventListener('input', renderList);
    renderList();
  }

  function renderCodexDynamicTab(tab) {
    const bodyEl = document.getElementById('codexBody');
    if (!bodyEl) return;
    if (tab === 'talents') {
      const ksList = CORE_KEYSTONES.map(k => {
        const reqStr = k.reqStats
          ? Object.entries(k.reqStats).map(([s, v]) => `${s}≥${v}`).join(' + ')
          : (k.reqSum ? `${(k.stats || []).join('+')}≥${k.reqSum}` : `${(k.stats || [k.reqStat])[0]}≥${k.reqMin || k.reqVal}`);
        return `<div style="padding:5px 0;border-bottom:1px dashed #cbb692;"><b>✨ ${k.name}</b> <span style="font-size:11px;color:#6e522e;">（裸體門檻：${reqStr}）</span><br/><span style="font-size:12px;">${k.desc}</span></div>`;
      }).join('');
      const persList = PERSONALITIES.map(p =>
        `<div style="padding:4px 0;border-bottom:1px dashed #cbb692;"><b>${p.rare ? '🌟 ' : '• '}【${p.name}】</b>${p.negative ? ' <span style="color:#a82a2a;font-size:11px;">(雙面刃)</span>' : ''}：${p.desc}</div>`
      ).join('');
      bodyEl.innerHTML = `
        <div class="codex-section">
          <h4>核心天賦盤（全 21 顆｜槽位解鎖：裸體總和 150 / 250 / 330；第 3 顆為 S 級專屬終局特權）</h4>
          <div style="font-size:12px;margin-bottom:6px;">依角色裸體素質自動浮現候選天賦，可在公會免費切換。</div>
          ${ksList}
        </div>
        <div class="codex-section">
          <h4>純戰鬥個性字典（全 ${PERSONALITIES.length} 種）</h4>
          ${persList}
        </div>
      `;
      return;
    }
    if (tab === 'forge') {
      const tierRows = [
        `<tr><td><b>T0 破銅爛鐵</b></td><td>初心者自帶</td><td>無</td><td>+1</td><td>0（拆解 0）</td><td>0%</td></tr>`,
        ...FORGE_TIERS.map(t => `<tr><td><b style="color:${t.color};background:#232b24;padding:1px 5px;border-radius:3px;">${t.name}</b></td><td>Lv.${t.reqRepLv}</td><td>${t.reqNakedSum > 0 ? `≥ ${t.reqNakedSum}` : '無'}</td><td>+${t.baseRange[0]}～${t.baseRange[1]}</td><td>${t.cost} 結晶（拆解 30%）</td><td>${Math.round((t.weakChance + t.strongChance) * 100)}%</td></tr>`),
      ].join('');
      const slotLabels = { weapon: '⚔️ 武器', armor: '🛡️ 護甲', helmet: '🪖 頭盔', boots: '👢 鞋履', accessory: '💍 飾品' };
      const affList = SPECIAL_AFFIXES.map(a =>
        `<div style="padding:4px 0;border-bottom:1px dashed #cbb692;"><b>${slotLabels[a.slot] || ''}【${a.name}】</b> <span style="font-size:11px;color:${a.tier === 'strong' ? '#7a2fa0' : '#2d6a2e'};">[${a.tier === 'strong' ? '強詞' : '弱詞'}｜裸體 ${a.reqStat}≥${a.reqVal}]</span>：${a.desc}</div>`
      ).join('');
      bodyEl.innerHTML = `
        <div class="codex-section">
          <h4>T0～T7 鍛造品質階梯 × 界門結晶（T1–T8）純度與奢華鍛造</h4>
          <table style="width:100%;border-collapse:collapse;font-size:12px;margin-top:6px;">
            <thead><tr style="border-bottom:2px solid #9c7d54;text-align:left;"><th>品質</th><th>解鎖</th><th>穿戴裸體</th><th>基礎素質</th><th>界門結晶</th><th>詞綴率</th></tr></thead>
            <tbody>${tierRows}</tbody>
          </table>
          <div style="font-size:11px;color:#5a452e;margin-top:6px;">※ 打造 T_k 裝備僅接受同階或更高階界門結晶（禁低打高），高打低享能量守恆貪婪找零；100% 投入高階結晶觸發【奢華鍛造】（白字鎖後半段、稀有詞 0.55、特殊詞 +10%）。防具全 <b>0 扣敏</b>。</div>
        </div>
        <div class="codex-section">
          <h4>六大武器類型・天生被動特性（0-Token）</h4>
          <div style="font-size:12px;line-height:1.6;">
            • <b>戰刃／輕兵【破陣重擊・戰鬥狂熱】</b>：普攻與武器戰技對護盾傷害 +35%、對【態勢】目標 +10%；近戰直接傷害回復本次傷害 8% 生命。<br/>
            • <b>單手劍盾【持盾守勢】</b>：基礎格擋率 +8%，格擋成功時回復自身 3% 失去生命（保底 +1）。<br/>
            • <b>長槍／戰戟【長柄刺擊】</b>：普攻與武器戰技近戰射程 +1（共 2 格），隔格攻擊不觸發近身反擊。<br/>
            • <b>雙匕／短刃【背刺穿隙】</b>：對敵方側背／正背攻擊時，額外無視目標 15% 物理防禦。<br/>
            • <b>戰弓／輕弩【強弓勁弩】</b>：全距離物理攻擊依目標有效物防越低傷害越高，額外增傷 45% × (100 / (100 + 有效物防))²。<br/>
            • <b>法杖／魔導書【魔導共鳴】</b>：普攻為魔法傷害（不可物理格擋），並觸發法系共鳴特效。
          </div>
        </div>
        <div class="codex-section">
          <h4>5 部位特殊詞綴總表（全 20 條｜1:1 裸體承載：強詞 60 / 弱詞 45）</h4>
          ${affList}
        </div>
      `;
      return;
    }
    if (tab === 'tower') {
      const repRows = GUILD_REP_CURVES.map(c =>
        `<tr><td><b>${c.title}</b></td><td>${c.d}%</td><td>${c.c}%</td><td>${c.b}%</td><td>${c.a}%</td><td>${c.s > 0 ? c.s + '%' : '🔒未解鎖'}</td></tr>`
      ).join('');
      bodyEl.innerHTML = `
        <div class="codex-section">
          <h4>界門遠征與 5＋2 後備制</h4>
          • <b>5＋2 遠征後備制（7 選 5）</b>：出征可編入 5 名主力 ＋ 2 名後備，戰前或休息處可隨時輪換；後備優先分擔行囊負重。<br/>
          • <b>身心負荷（遠征精力 × 每場負傷度）</b>：戰鬥會累計負傷度並消耗精力；在已解鎖之公用休息處可免費雙向傳送回公會整補，野外可使用深度對應之單次帳篷（8 結晶）或傳送信標（25 結晶）。<br/>
          • <b>樓層裸體總和硬上限（防卡層農怪）</b>：達當層硬上限後該層戰鬥成長＝0（仍可帶新人練等與刷結晶）。
        </div>
        <div class="codex-section">
          <h4>邊境酒館・公會聲望招募機率表（防 F5 重刷鎖定）</h4>
          <table style="width:100%;border-collapse:collapse;font-size:12px;">
            <thead><tr style="border-bottom:2px solid #9c7d54;text-align:left;"><th>聲望等級</th><th>D 級</th><th>C 級</th><th>B 級</th><th>A 級</th><th>S 級</th></tr></thead>
            <tbody>${repRows}</tbody>
          </table>
        </div>
      `;
      return;
    }
    bodyEl.innerHTML = CODEX_PAGES[tab] || CODEX_PAGES.stats;
  }

  function openCodex(tab = 'stats') {
    if (tab === 'skills') {
      renderCodexSkillsTab();
    } else {
      renderCodexDynamicTab(tab);
    }
    document.querySelectorAll('#codexTabs .gambit-tab').forEach(b => {
      b.classList.toggle('active', b.dataset.tab === tab);
    });
    document.getElementById('codexModal')?.classList.add('open');
  }

  document.querySelectorAll('.btn-open-codex').forEach(btn => {
    btn.addEventListener('click', () => openCodex('stats'));
  });
  document.querySelectorAll('#codexTabs .gambit-tab').forEach(btn => {
    btn.addEventListener('click', () => openCodex(btn.dataset.tab));
  });
  document.getElementById('btnCloseCodex')?.addEventListener('click', () => {
    document.getElementById('codexModal')?.classList.remove('open');
  });

  return { openCodex };
}
