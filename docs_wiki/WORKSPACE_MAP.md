# 《界門裂隙》全專案模組與掛載點總地圖（WORKSPACE_MAP）

> 用途：供借閱工作區（子體）開發前 3 秒盤點既有模組、防止重複造輪子、快速定位掛載入口。
> 跨層呼叫函式簽名請查 `API_STUBS.md`；百科與資料表切片 ID 請查 `CATALOG.md`。

| 稽核區 | 層級定位 | 實際模組檔案 | 核心職責與掛載點 | 借閱政策 |
| :--- | :--- | :--- | :--- | :--- |
| **Zone_00** | L0 契約層 | `engine/schemas.py`, `engine/constants.py` | 跨層資料結構與常數契約（Python 驗證端） | 預設唯讀；擴充須申請 `--l0`（只增不刪） |
| **Zone_01** | L1 空間數學層 | `web/js/hex_engine.js`, `engine/hex_math.py`, `engine/los_pathing.py`, `engine/map_loader.py` | 15×13 Hex 立方座標、3D 距離、直射／曲射彈道、視線與攀爬尋路 | 鎖定母體；必要時僅 `--ro` 唯讀借出 |
| **Zone_02** | L2 數值／鍛造／合法性 | `web/js/formulas.js`, `web/js/forge_engine.js`, `web/js/player_legality.js` | 六維白字衍生公式、46 條五色戰鬥個性、90 招 Gambit 2.0 Profile、T1–T7 鍛造、洗點與 60/45 防呆 | 鎖定母體；非修改戰鬥公式禁借寫入 |
| **Zone_03** | L2/L3 技能天賦資料 | `web/js/skills_talents.js`, `web/data/skills/*.json` | 90 招主動技能、分支質變／強化、核心天賦 | 鎖定母體；修招僅按單檔借出 |
| **Zone_04** | L2/L3 戰鬥引擎與 AI | `web/js/combat_engine.js` | `BattleSession`（CTB 跑條、五圖層、三消耗池、Gambit 2.0、Utility AI v1.2、戰報角色想法 `recordThought`） | **嚴格鎖定母體**；開發 L4 絕不借出寫入 |
| **Zone_05** | L3 魔物／事件／幽靈隊 | `web/data/monsters/`, `web/data/events/`, `web/data/ghosts/`, `web/data/maps/`, `web/data/arena/` | 7 大區魔物、地形主場地圖池、NPC 公會隊伍與競技場資料 | 鎖定母體；查內容請用 `CATALOG.md` 切片 |
| **Zone_06** | L4 公會營運與表現層 | **核心營運引擎**：`web/js/guild_sim_engine.js`, `web/data/guild_sim_config.json`, `web/js/overworld_engine.js`, `web/data/overworld_config.json`, `web/js/overworld_ui.js`<br>**主殼層入口**：`web/js/app.js`, `web/js/sandbox_app.js`, `web/overworld_prototype.html`<br>**視覺／輔助**：`web/js/vfx_engine.js`, `web/js/skill_vfx_map.js`, `web/js/paperdoll.js`, `web/js/arena_share.js`, `web/js/dispatch_engine.js`, `web/js/cloud_sync.js` | **主要借閱開發區**：L4 營運與大地圖探索引擎嚴格零依賴 L2（僅透過單向快照輸出）；新功能優先獨立開新檔，最後再以最少行數掛載進 `app.js` | 主要可寫借閱區（搭配對應 `tests/test_*.mjs`） |

## 新增設計 3 步防呆守則（子體必讀）
1. **先查表再動手**：先看本表 ＋ `API_STUBS.md` 確認母體無重複工具，並鎖定掛載入口。
2. **優先獨立開新檔**：新系統／新公式優先獨立建檔，避免大改舊檔；若須擴充 L0 契約，嚴守「只准新增、禁刪改舊欄位」。
3. **跨層紅線**：L4 戰後傷勢一律用 `injured / injury_days`（【負傷】），絕不觸碰或注入 L2 `grievous`（【重傷】）；所有館內人際／怪癖絕不干涉 Gambit 2.0 與 L2 走位。
