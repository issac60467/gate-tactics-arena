# 《界門裂隙：戰棋遠征 × 即時競技場》（Gate Tactics Arena｜5v5 獨立專案）

## 專案隔離與開發鐵律
1. **嚴格隔離**：本專案獨立於 `d:\Gate_Tactics_Arena\`，與 `d:\My_Story_Engine_Gate\` 及其他工作區完全分離，**未經使用者明確指示禁止跨專案修改**。
2. **100% 程式優先（0-Token / Code-First）**：
   - **六邊形（Hex）立體戰棋戰鬥引擎**（立方座標 `q + r + s = 0`）、CTB 時間軸、AP 經濟、五階／人造 `-3` 高低差、自動【攀爬】、五圖層持續效果、蓄力／詠唱跑條、雙軌驅散淨化、雙軌異常抗性、城鎮酒館招募、冒險者公會構築、魔導鍛造作坊、界門爬塔節點、非同步幽靈隊匹配與即時連線 PvP 同步，**一律由確定性程式（Python / JS / WebSocket）0-Token 執行**。
   - 競技場 PvP 採 **0-AI 純手動確定性博弈**；爬塔 PvE 敵方 AI 優先採 0-Token 評分型戰術規則樹（結合純戰鬥個性權重）。
3. **規格書純淨現狀與即時同步鐵律（不可違背）**：
   - `docs_wiki/books/`（以及 `docs/`）為本專案最高規格 Single Source of Truth，一律以現行運作方式撰寫，嚴禁殘留歷史演進字眼；未定案處僅標註 `[待定]`／`[待填]`／`[待討論]`。
   - **「改一點就即時同步」強制鐵律**：**凡修改任何遊戲數值、武器／防具被動、詞條、技能效果、怪物特性、Gambit 選項、或重跑競技場／火堆幽靈隊資料，必須在同一次回覆內「立即同步更新」對應的 `docs_wiki/books/*.md` 分冊（含重跑 `node tools/sync_squads_to_wiki.mjs` 更新第 10 冊）**，絕對不可等到使用者提醒或累積多筆才補寫，杜絕新舊資料衝突。
4. **嚴格對照規格與更新紀錄鐵律（不可違背）**：
   - 凡新增或修改任何功能，**必須先比對 `docs/` 對應規格書與 `實作確認書.txt`**，**嚴禁自行發揮、杜撰名稱或擅改規則**；遇 `[待定]`／`[待填]` 須先與使用者確認並回寫 `docs/` 後才動工。
   - 每次更新完成後，**必須同步更新 `實作確認書.txt` 燈號，並於 `UPDATE/` 資料夾新增本次版本專屬紀錄檔（如 `UPDATE/0.6.5.txt`）**（含日期、版本、Commit、對照規格、變更明細、檔案與驗證結果）。
5. **平衡診斷與模擬驗證鐵律**：
   - **墊底技能／低勝率流派必先查 Gambit 可選項與 AI 使用時機**：凡體檢報表出現墊底技能或弱勢流派，**嚴禁直接盲目調高數值**；必須優先檢查 ① Gambit 戰術規則下拉選單（條件／目標）是否缺少讓該技能發揮最大價值的可選項、② `buildDefaultGambits` 與 `combat_engine.js` 的 AI 施放順序／目標選擇是否失當、③ RL 演化腳本是否出現亂配招污染，確認排除配置與 AI 瓶頸後才動基礎數值。
   - **PvE 難度模擬標準模板**：所有樓層難度與日後探索派遣勝率模擬，一律採 **「7 次小怪 ➔ 1 次隨機菁英 ➔ 1 次層主（跨關繼承血魔＋中途火堆休整）」** 之連續爬塔模板（參考 `tools/sim_floor2_gauntlet.mjs`），不單以滿血 1v1 單場結果作為唯一依據。

## 核心規格速查
- **編制**：5v5（場上共 10 單位）；每名角色限帶 **`5` 個主動技能槽**。
- **CTB 節奏**：基準軌距 `1000`，`ctb_speed = 100 + AGI×3 + PER×1.5`；他方單位行動結束時，其餘單位保底拉動 **`8%`（`-80` 軌距/人）**。
- **素質與潛力**：純六維單項裸體硬上限 `100`（僅特殊個性可破百）；酒館招募總潛力區間 `200–365`（S/A/B/C/D 分級），爬塔結算自動分配成長（觸頂溢出轉移至未滿屬性）。
- **出戰配重上限與自由分支（5–6 選 2，質變限一）**：裸體六維素質達標之招式皆收入個人技能書；上場 `5` 格主動技能槽之「本體點數 ＋ 模組點數」總和受 **出戰配重上限** 限制（裸體六維總和每 **`10`** 給 `1` 點，於總和 `300` 達滿額 **`30` 點**；本體 `1–4` 點｜強化模組 `1` 點｜質變模組 `2` 點；單招最多裝 `2` 模組且質變 `<= 1`）。
- **核心天賦點**：裸體六維總和達 **`80 / 170 / 260`** 各給 `1` 點（上限 **`3` 顆**）。
- **雙層戰備切換**：冒險者公會可免費重配模組、核心天賦與 `5` 格出戰槽；爬塔休息處（火堆）不可改模組，但可在不超過當前出戰配重上限前提下，免費從個人技能書切換 `5` 個主動技能槽。
- **目錄結構**：
  - `docs/00_總設計規格書_5v5爬塔與即時競技場.txt`：總設計規格
  - `docs/01_純戰鬥個性與0Token戰術AI基準.txt`：純戰鬥個性字典與評分基準
  - `docs/02_專案分層架構與分批糾錯SOP.txt`：L0–L4 分層架構與 Audit Zones SOP
  - `docs/03_Gambit戰術腳本與行為模式規格.txt`：8 槽 Gambit 條件表、6 大戰術行為模式與離線 PvP 隊伍藍圖
  - `docs/04_待作擴充_線上即時天下第一武鬥大會.txt`：`[待作擴充]` 帶 7 選 5 BO3 線上即時錦標賽規格
  - `docs/formulas/`：六維素質、18 項戰鬥衍生公式與魔導鍛造規則
  - `docs/skills/`：`400`–`423` 完整通用底層、招式表與核心天賦盤
  - `engine/`：Python 0-Token 核心引擎（待建置）
  - `web/`：六邊形（Hex）戰棋與城鎮前端介面（待建置）
  - `data/`：JSON 資料表與存檔（待建置）
  - `tests/`：確定性自動測試

---

## 代理邊界與「圖書館員（Librarian）」三分區使用規範（強制遵守）

### 1. 常駐白名單（免借閱、永遠可直讀）
- 設計對齊基準：`docs_wiki/books/00_system_overview.md`、`docs_wiki/CATALOG.md`、`docs_wiki/API_STUBS.md`
- 程式契約與每日交接基準：L0 契約層（`engine/schemas.py`、`engine/constants.py`）、`audit_zones.json`、`DAILY_BRIEFING_LATEST.md`
- 規定：體積小且屬跨區基準，可直接讀取，不走借閱流程。

### 2. 館藏區（強制走 `tools/librarian.py`，嚴禁直接全文讀寫）
- 適用路徑：`docs_wiki/books/01–10_*.md`、`web/data/skills/*.json`、`web/data/monsters/*.json`、`web/data/events/**/*.json`、`web/data/ghosts/*.json`、`web/data/arena/*.json`
- 操作規定：
  1. 查詢或修改前，先查 `docs_wiki/CATALOG.md` 或執行 `python tools/librarian.py search <關鍵字>` 取得命中 ID 清單（僅回傳 ID 與標題，不吐全文）。
  2. 一律呼叫 `python tools/librarian.py borrow <ID>` 取得目標片段與 16 碼 `HASH`；嚴禁直接全文讀取館藏檔。
  3. 修改一律呼叫 `python tools/librarian.py update <ID> --hash <HASH> --file <PATCH>`（或 `--stdin`）寫回；嚴禁使用原生編輯工具直接覆寫館藏檔。
  4. 物理防呆鎖：`librarian.py` 僅允許 `.md / .txt / .json` 且限白名單目錄（硬拒 `.py / .js / .html`）；每次 `update` 成功後自動觸發 `audit_tracker.py` 將受影響下游分區標記為 `DIRTY`。

### 3. 開發重構區（直接使用原生程式碼工具，不進圖書館員）
- 適用路徑：`web/js/*.js`、`web/index.html`、`web/sandbox.html`、`engine/*.py`（L0 除外）、`tools/*.py`、`tools/*.mjs`、`scripts/*.mjs`、`tests/**`
- 操作規定：
  1. 邏輯開發、修 Bug、跨檔重構與單元測試直接使用原生搜尋與局部編輯工具。
  2. 嚴守單區鎖定：執行前確認 `python tools/audit_tracker.py --status` 鎖定單一目標分區，完成驗證後執行 `python tools/audit_tracker.py --verify <ZONE_ID>` 更新雜湊鎖定。

### 4. 一次性批次腳本（跨檔重構／大量規則清理）
- 牽涉數十條館藏或跨多檔確定性異動時，可撰寫暫存批次腳本執行，跑完依第 9 條驗收並刪除暫存腳本，最後執行 `python tools/librarian.py reindex`。

### 5. 跨層呼叫：優先讀 API 簽章地圖（Stub），禁讀下層完整實作
- 上層開發需呼叫下層模組時，僅限讀取 L0 契約層與 `docs_wiki/API_STUBS.md`（由 `python tools/gen_api_stubs.py` 生成）；除非明確接獲除錯指令並鎖定特定函式，否則禁止全文讀取下層實作原始碼。

### 6. 驗證與除錯：0-Token 靜態檢查優先 ＋ 精簡測試回報
- 改完立即跑本地檢查：`node --check <js>`、`python -m json.tool <json>`、`pytest -q --tb=short`（或對應精簡驗證腳本），禁止人工肉眼檢查格式。
- 測試通過僅回報結果；失敗時僅讀取報錯 Traceback 區段定點修復，禁止將長篇戰鬥 Log 或完整測試檔納入上下文。

### 7. 輸出節流：強制局部替換，禁吐未改程式碼
- 編輯程式碼一律採局部搜尋替換（Search & Replace）；對話回覆嚴禁輸出未修改的完整檔案或冗長程式碼區塊，僅簡述「異動檔案／函式、修正原因與測試狀態」。

### 8. 任務收尾與極簡交接
- 每完成一個單區鎖定任務（或收到交接指令）時，主動產出 **10 行以內** 精簡交接摘要，僅列四項：**異動檔案／ID**、**驗證狀態（PASS/FAIL）**、**未解阻塞點**、**建議下一步**。

### 9. 修改驗收與濃縮差異（Before / After）三段式規範
- 執行順序：修改完成 ➔ 先跑 0-Token 格式檢查與單元測試 ➔ 通過後才視需要複查；若測試失敗，僅依 Traceback 定點修復，不產出差異檔。
- 免複查條件：純結構欄位改名、補預設值或常數調整，只要測試全過即直接結案並 `librarian.py reindex`，不進行 AI 差異比對。
- 濃縮複查禁令：牽涉語意或跨系統規則需複查時，嚴禁輸出或讀取完整 Before / After 全文；批次腳本僅限查看「異動統計 ＋ 3–5 筆代表性前後對照」，程式碼僅限查看 `git diff -U2` 局部差異。

### 10. 線上 NotebookLM（A/B 雙向協力）與 Google 文件分工規範
- **固定 5 份 Google 文件 ID**：
  - 總百科母本：`1XNZpwFijx4mFGiDhEBB5qa5Hjbr3xZqrWCRQH3HL5_I`（我負責清空＋產出本地檔；使用者負責貼上）
- **雲端精簡固定 2 份 Google 文件（共享 NotebookLM 母本 ➔ 複製副本開聊 ➔ 結果貼回母本）**：
  - 總百科母本：`1XNZpwFijx4mFGiDhEBB5qa5Hjbr3xZqrWCRQH3HL5_I`（極大檔：僅於使用者指示時一鍵清空，由使用者貼上最新版 `upload_box/01_總百科母本_merged_all_books.md`）
  - 當前提案：`1dgouqJm3G4kCWE3jMdhgTnCxmLnic0ZU0XDdTWCQVSM`（我負責更新）
  - ※ 原《協力指南》《補充檔 A》《補充檔 B》已退場，下次同步更新時順手清理本地與提醒使用者移除來源。
- **固定分工（雲端操作鐵律：可主動提議同步，但未經使用者明確同意前，嚴禁自主更新或清空任何 Google 文件！）**：
  - **Antigravity 負責**：僅在**使用者明確指示**時，才透過 `gdocs` 更新《當前提案》或一鍵清空《總百科母本》；平時只維護本地檔案與 `upload_box/`。
  - **使用者負責**：將 `upload_box/01_總百科母本_merged_all_books.md` 以 `Ctrl + Shift + V` 貼回已清空的總百科母本 Google 文件，並在共享母本 NotebookLM 點「同步」。

### 11. 新聊天室／每日 07:00 後首輪自動接手簡報鐵律（強制自動執行）
- **首輪強制自讀（免使用者提醒）**：凡開啟新聊天室（或每日早上 `07:00` 後的第一次對話），Antigravity 在處理使用者第一句指令的**同一輪工具呼叫中，必須自動主動讀取 `DAILY_BRIEFING_LATEST.md`**（無須等使用者開口要求讀簡報）。
- **過期自動 0-Token 補刷新**：若讀取時發現 `DAILY_BRIEFING_LATEST.md` 的生成時間早於當日 `07:00`（或晚於最新 `UPDATE/*.txt`），須順手先執行 `python tools/gen_daily_briefing.py` 更新後再接手，與 Windows 工作排程器 `\GateTactics_DailyBriefing`（每日 `07:00` ＋ 開機錯過補跑）形成雙重保險。
