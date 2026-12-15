/**
 * Gate Tactics Arena — 0-Token Sync: Arena (16 All-Rounders + 5 Specialists) & Floor Ghost Squads -> Wiki Book 10
 * Run: node tools/sync_squads_to_wiki.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { decodeAndValidateShareCode } from '../web/js/arena_share.js';
import { CORE_KEYSTONES, loadAll90Skills } from '../web/js/skills_talents.js';
import { assertPlayerLegality } from '../web/js/player_legality.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'web', 'data');
const WIKI_BOOK = path.join(ROOT, 'docs_wiki', 'books', '10_arena_and_ghost_roster.md');

const rawSkills = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'skills', 'all_90_skills.json'), 'utf8'));
const skillList = Array.isArray(rawSkills) ? rawSkills : rawSkills.skills;
loadAll90Skills(skillList);
const skillMap = new Map(skillList.map(s => [s.id, s.name]));
const ksMap = new Map(CORE_KEYSTONES.map(k => [k.id, k.name]));

const WT_ZH = {
  shield_sword: '劍盾',
  greatsword: '戰刃',
  polearm: '長柄',
  dagger: '雙匕',
  bow: '戰弓',
  staff: '法杖',
};
const AC_ZH = { plate: '重甲', leather: '輕甲', robe: '法袍' };

// Detect highest open floor arena_top16_f{N}.json
const arenaDir = path.join(DATA_DIR, 'arena');
const arenaFiles = fs.readdirSync(arenaDir)
  .map(f => ({ f, m: f.match(/^arena_top16_f(\d+)\.json$/) }))
  .filter(x => x.m)
  .sort((a, b) => Number(b.m[1]) - Number(a.m[1]));

if (arenaFiles.length === 0) throw new Error('No arena_top16_f{N}.json found.');
const latestFloor = Number(arenaFiles[0].m[1]);
const arenaJson = JSON.parse(fs.readFileSync(path.join(arenaDir, arenaFiles[0].f), 'utf8'));
const allArenaSquads = arenaJson.squads || [];
const specialists = allArenaSquads.filter(s => s.is_specialist);
const allRounders = allArenaSquads.filter(s => !s.is_specialist);
if (allRounders.length !== 10 || specialists.length !== 5) {
  throw new Error(`競技場隊伍筆數異常：綜合強隊=${allRounders.length}（須 10）、主場專精=${specialists.length}（須 5）`);
}
// Fail-Fast strict 6-redline player legality assertion on ALL 15 arena squads before syncing wiki
for (const sq of allArenaSquads) {
  const dec = decodeAndValidateShareCode(sq.share_code);
  assertPlayerLegality({ ...dec, id: sq.id }, latestFloor);
}

// Load NPC ghost squads & Fail-Fast validate player legality for every floor
const ghostJson = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'ghosts', 'npc_ghost_squads.json'), 'utf8'));
const ghostSquads = ghostJson.squads || [];
for (const g of ghostSquads) {
  assertPlayerLegality(g, g.floor || g.gearTier || 1);
}

function sumStats(st = {}) {
  return ['STR', 'AGI', 'CON', 'PER', 'MAG', 'CHA'].reduce((a, k) => a + (Number(st[k]) || 0), 0);
}

function fmtMemberLine(m, idx) {
  const wt = WT_ZH[m.weaponType] || m.weaponType;
  const ac = AC_ZH[m.armorClass] || m.armorClass;
  const total = sumStats(m.stats);
  const st = m.stats || {};
  const skNames = (m.skillNames && m.skillNames.length)
    ? m.skillNames
    : (m.skillIds || []).map(id => skillMap.get(id) || id);
  const ksNames = (m.keystones || []).map(id => ksMap.get(id) || id);
  const pers = (m.personalities || []).map(p => (typeof p === 'string' ? p : p.name)).filter(Boolean);
  const roleLabel = m.role || m.roleHint || m.name || `隊員${idx + 1}`;
  const extras = [];
  if (ksNames.length) extras.push(`天賦：${ksNames.join('、')}`);
  if (pers.length) extras.push(`個性：${pers.join('、')}`);
  return `  ${idx + 1}. **${roleLabel}**（${wt}／${ac}｜裸體總和 ${total}：STR ${st.STR} / AGI ${st.AGI} / CON ${st.CON} / PER ${st.PER} / MAG ${st.MAG} / CHA ${st.CHA}）｜技能：${skNames.join('、') || '基礎普攻'}${extras.length ? '｜' + extras.join('｜') : ''}`;
}

const md = [];
md.push(`# 10｜競技場霸主、綜合強隊與各層幽靈隊伍名冊`);
md.push('');
md.push(`> 本冊由本地 0-Token 腳本 \`tools/sync_squads_to_wiki.mjs\` 自動從遊戲資料同步產出。`);
md.push(`> **樓層演進維護鐵律**：`);
md.push(`> - **公會競技場（5 支主場專精霸主 ＋ 16 支綜合強隊）**：隨最新開放樓層動態更新（當前版本對應 **第 ${latestFloor} 層**，裝備 T${latestFloor}）。`);
md.push(`> - **休息處 NPC 幽靈隊**：永久駐留於對應樓層（按樓層累加，不覆寫舊層；日後開放第 3 層起僅於下方新增對應樓層分節）。`);
md.push('');

// Section 1: 5 Home-Turf Specialists
md.push(`## 一、公會競技場：5 支單圖主場專精霸主（第 ${latestFloor} 層）`);
md.push(`- 資料來源：\`web/data/arena/arena_top16_f${latestFloor}.json\`（\`is_specialist: true\`，UI 隱藏順位並預留 \`guildName\` 自訂公會名位）`);
md.push('');
md.push(`| 賽場主場 | 公會名稱（預留） | 陣容組成（5 武器） | 方針／節奏 | 主場得分率 | 客場得分率 | 主場紅利差 |`);
md.push(`|---|---|---|---|---:|---:|---:|`);
for (const sp of specialists) {
  const gName = (sp.guildName && sp.guildName.trim()) ? sp.guildName.trim() : `[待填：${sp.specialist_map_name}專精團]`;
  const roles = (sp.roles || []).join('/');
  const edge = (sp.score_rate ?? 0) - (sp.away_score_rate ?? 0);
  md.push(`| **${sp.specialist_map_name}** | ${gName} | ${roles} | ${sp.policy}/${sp.tempo} | ${sp.score_rate}% | ${sp.away_score_rate}% | ${edge >= 0 ? '+' : ''}${edge.toFixed(1)}% |`);
}
md.push('');
for (const sp of specialists) {
  const dec = decodeAndValidateShareCode(sp.share_code);
  const gName = (sp.guildName && sp.guildName.trim()) ? sp.guildName.trim() : `${sp.specialist_map_name}專精團`;
  md.push(`### ${sp.specialist_badge || sp.specialist_map_name}｜${gName}`);
  md.push(`- **ID**：\`${sp.id}\`｜**方針／節奏**：\`${sp.policy}\` / \`${sp.tempo}\`｜**主場得分率**：${sp.score_rate}%（客場 ${sp.away_score_rate}%）`);
  dec.members.forEach((m, i) => md.push(fmtMemberLine(m, i)));
  md.push('');
}

// Section 2: 16 All-Rounders
md.push(`## 二、公會競技場：16 支 5 圖綜合強隊（第 ${latestFloor} 層）`);
md.push(`- 資料來源：\`web/data/arena/arena_top16_f${latestFloor}.json\`（五流派防洗榜護欄：單流派 ≤ 4 席、五大流派各 ≥ 1 席；UI 隱藏種子順位並預留 \`guildName\`）`);
md.push('');
md.push(`| 編號 | 流派 | 公會名稱（預留） | 陣容組成 | 方針／節奏 | 5 圖得分率 | 最佳主場 |`);
md.push(`|---:|---|---|---|---|---:|---|`);
allRounders.forEach((sq, idx) => {
  const dec = decodeAndValidateShareCode(sq.share_code);
  const gName = (sq.guildName && sq.guildName.trim()) ? sq.guildName.trim() : `[待填：${sq.archetype}演武團]`;
  const comp = sq.composition || (sq.roles || []).join('/');
  const pol = sq.policy || sq.squadPolicy || dec.squadPolicy;
  const tmp = sq.tempo || sq.squadTempo || dec.squadTempo;
  const sr = sq.score_rate ?? sq.scoreRate ?? '-';
  md.push(`| ${String(idx + 1).padStart(2, '0')} | ${sq.archetype} | ${gName} | ${comp} | ${pol}/${tmp} | ${sr}% | ${sq.best_map_name || '-'} |`);
});
md.push('');
allRounders.forEach((sq, idx) => {
  const dec = decodeAndValidateShareCode(sq.share_code);
  const gName = (sq.guildName && sq.guildName.trim()) ? sq.guildName.trim() : `${sq.archetype}演武團 #${idx + 1}`;
  const pol = sq.policy || sq.squadPolicy || dec.squadPolicy;
  const tmp = sq.tempo || sq.squadTempo || dec.squadTempo;
  md.push(`### 綜合隊 ${String(idx + 1).padStart(2, '0')}｜${gName}（${sq.archetype}）`);
  md.push(`- **ID**：\`${sq.id}\`｜**方針／節奏**：\`${pol}\` / \`${tmp}\`｜**最佳主場**：${sq.best_map_name || '-'}`);
  dec.members.forEach((m, i) => md.push(fmtMemberLine(m, i)));
  md.push('');
});

// Section 3: Floor-locked NPC Ghost Squads
md.push(`## 三、休息處 NPC 幽靈隊名冊（依樓層永久駐留）`);
md.push(`- 資料來源：\`web/data/ghosts/npc_ghost_squads.json\`（爬塔休息處與雲端真人幽靈隊混抽，依隊伍裸體總和 ±10% 與裝備階級 ±1 階匹配；每層獨立留存，開放新層時僅新增分節）`);
md.push('');

// Group ghosts by floor (explicit floor/gearTier or inferred from avg naked sum)
const byFloor = new Map();
for (const g of ghostSquads) {
  const avgSum = (g.members || []).reduce((s, m) => s + sumStats(m.stats), 0) / Math.max(1, (g.members || []).length);
  const f = g.floor || g.gearTier || (avgSum >= 165 ? 2 : 1);
  if (!byFloor.has(f)) byFloor.set(f, []);
  byFloor.get(f).push({ ...g, _avgSum: Math.round(avgSum), _floor: f });
}

for (const [f, list] of [...byFloor.entries()].sort((a, b) => a[0] - b[0])) {
  md.push(`### 第 ${f} 層駐留幽靈隊（共 ${list.length} 支）`);
  md.push(`| 代號 | 流派稱號 | 方針／節奏 | 囚徒傾向 | 單人平均素質 | 隊伍簡介 |`);
  md.push(`|---|---|---|---|---:|---|`);
  for (const g of list) {
    md.push(`| \`${g.id}\` | **${g.archetype || g.name}** | ${g.squadPolicy}/${g.squadTempo} | ${g.doctrine || 'cooperate'} | ${g._avgSum} | ${g.intro_hint || '-'} |`);
  }
  md.push('');
  for (const g of list) {
    md.push(`#### 👻 ${g.archetype || g.name}（\`${g.id}\`｜第 ${f} 層）`);
    if (g.intro_hint) md.push(`- **營火遭遇描述**：${g.intro_hint}`);
    (g.members || []).forEach((m, i) => md.push(fmtMemberLine(m, i)));
    md.push('');
  }
}

fs.writeFileSync(WIKI_BOOK, md.join('\n').trimEnd() + '\n', 'utf8');
console.log(`WIKI_SQUADS_SYNCED | book=${WIKI_BOOK} | specialists=${specialists.length} | allRounders=${allRounders.length} | ghosts=${ghostSquads.length}`);
