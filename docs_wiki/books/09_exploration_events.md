# 09 探索事件總表與詳細文本（16 個現行實裝事件）

## 探索事件系統總則（3 層事件池與執行紅線）

- **3 層事件池架構**：
  1. **全區共通事件池（`global`）**：7 大區皆可能遭遇的基礎探索奇遇（現行實裝 **7 個**）。
  2. **大區共通事件池（`zone_X`）**：該大區 1–4 層皆可能觸發之生態主題事件（第 1 區現行實裝 **4 個**）。
  3. **樓層專屬事件池（`zone_X_fY`）**：僅於特定樓層出現之劇情與高張力抉擇事件（F1 現行 **2 個**、F2 現行 **3 個**）。
- **0-Token 與公平性紅線**：
  - 所有事件皆為純確定性 JSON 驅動（存放於 `web/data/events/`，由 `manifest.json` 統一索引）。
  - 所有事件賦予之「PvE 專用消耗品（如【洞察之眼】【工地爆破包】【假人誘餌】）」與「開局事件狀態（如【易傷】【流血】【中毒】）」**僅限 PvE 戰鬥生效**，遇野生幽靈玩家隊伍時無效且不消耗，確保離線 PvP 公平性。

## 全區共通事件池（global｜7 個）

### 【結晶蛙】（`evt_global_crystal_frog`）
- **基本參數**：事件池 `global` ｜ 權重 `10` ｜ 無單輪次數上限 ｜ 資料檔 `web/data/events/global/evt_global_crystal_frog.json`
- **事件圖示**：`assets/monsters/enemies/forest_intruders/gift_frog.png`
- **事件劇情原文**：
  > 一隻背脊嵌滿高純度界門結晶的肥大青蛙正蹲在路中央吞吐微光。察覺到小隊腳步聲的瞬間，牠鼓起腮幫，眼看就要朝裂隙深處竄逃！
- **選項與結果明細**：
  1. **【立刻展開包圍攔截】**（`intercept`）
     - 選項說明：嘗試在牠逃入裂隙深處前將其攔下，若能擊敗或許能收穫大量界門材料。
     - 確定性效果：`start_battle`：encounter_id="enc_crystal_frog"、turn_limit=4、reward_tier="large_materials" ； 成功擊殺時標記 `frogKingRevenge = true`，於本層第 16 階頭目戰加入【晶背巨蛙王】復仇助陣（擊敗額外獎勵材料 `+30` ＋ 界門靈果 `× 1`）
  2. **【按兵不動，放牠離開】**（`ignore`）
     - 選項說明：不冒險追擊，繼續前進。
     - 確定性效果：無（安全離開／無事發生）

### 【高台營地】（`evt_global_highground_camp`）
- **基本參數**：事件池 `global` ｜ 權重 `10` ｜ 無單輪次數上限 ｜ 資料檔 `web/data/events/global/evt_global_highground_camp.json`
- **事件劇情原文**：
  > 你們在一處視野開闊的岩台上發現了前人遺留的臨時營地，石塊下壓著一張用木炭畫出的藏寶記號，營火餘燼尚溫，四周暫無魔物蹤跡。
- **選項與結果明細**：
  1. **【循線索前往藏寶點】**（`follow_clue`）
     - 選項說明：循著木炭記號摸往藏寶處——可能滿載而歸，也可能撞見不速之客。
     - 確定性效果：`weighted_branch`：branches=[{"prob": 0.3, "result_text": "藏寶點早有另一支冒險小隊蹲守！", "action": {"type": "start_ghost_battle", "reward_tier": "medium_materials"}}, {"prob": 0.4, "result_text": "一群被結晶微光吸引的魔物盤踞在寶箱旁！", "action": {"type": "start_battle", "encounter_kind": "normal", "reward_tier": "medium_materials"}}, {"prob": 0.3, "result_text": "四下無人，你們順利搬空了石縫裡的界門材料！", "action": {"type": "gain_materials", "tier": "medium"}}]
  2. **【放棄線索，留在高台休整】**（`rest_safe`）
     - 選項說明：留在視野良好的高台安靜休整，全隊回復 25% 生命與 30% 遠征精力。
     - 確定性效果：`heal_party`：hp_pct=0.25、stamina_pct=0.3

### 【界門傳送信標】（`evt_global_portal_beacon`）
- **基本參數**：事件池 `global` ｜ 權重 `4` ｜ 單輪最多 1 次 ｜ 資料檔 `web/data/events/global/evt_global_portal_beacon.json`
- **事件劇情原文**：
  > 路旁半埋著一座仍有殘餘魔力的單向界門信標，晶核微微震動，足以支撐一次單向物資傳送回主城。
- **選項與結果明細**：
  1. **【啟動信標，將 40% 材料安全寄回主城】**（`activate_beacon`）
     - 選項說明：將戰利品袋中 40% 的現有界門材料直接安全寄回主城，就算後續落敗也不會遺失。
     - 確定性效果：`bank_materials_pct`：pct=0.4
  2. **【拆解信標核心】**（`dismantle_core`）
     - 選項說明：現場拆下信標核心，獲得少量界門材料。
     - 確定性效果：`gain_materials`：tier="small"

### 【落單的受傷冒險者】（`evt_global_lost_adventurer`）
- **基本參數**：事件池 `global` ｜ 權重 `10` ｜ 無單輪次數上限 ｜ 資料檔 `web/data/events/global/evt_global_lost_adventurer.json`
- **事件劇情原文**：
  > 一名與隊伍走散的負傷冒險者靠在岩壁旁喘息，腰間鼓脹的戰利品袋隱約透出結晶光澤，而他手中正緊握著一枚未激發的求救訊號晶。
- **選項與結果明細**：
  1. **【趁機處理並搜刮物資】**（`loot`）
     - 選項說明：搜刮他身上的戰利品袋，能拿到多少全憑運氣——但他手中正緊握著訊號晶…
     - 確定性效果：`gain_materials_blindbox`：weights={"tiny": 0.15, "small": 0.25, "medium": 0.3, "large": 0.2, "huge": 0.1} ； `chance_flag`：prob=0.55、flag="revenge_squad_pending"、value=true、within_floors=3
  2. **【包紮並幫助他】**（`help`）
     - 選項說明：分出少許精力替他包紮（全隊消耗 10% 當前生命），換取他分享的一處隱密營地位置。
     - 確定性效果：`damage_party_current_hp`：pct=0.1、alt_stamina_pct=0.15 ； `set_flag`：flag="next_campfire_safe"、value=true
  3. **【轉身離開】**（`leave`）
     - 選項說明：不插手此事，轉身離開。
     - 確定性效果：無（安全離開／無事發生）

### 【不穩定的結晶礦脈】（`evt_global_crystal_vein`）
- **基本參數**：事件池 `global` ｜ 權重 `10` ｜ 無單輪次數上限 ｜ 資料檔 `web/data/events/global/evt_global_crystal_vein.json`
- **事件劇情原文**：
  > 岩壁裂縫裡嵌滿了成簇發光的界門結晶，但頂部鬆動的岩層正不斷往下掉著碎石。每多敲一鎬，整片岩頂崩塌的風險都在急劇攀升。
- **選項與結果明細**：
  1. **【繼續開採（最多 4 次）】**（`mine_step`）
     - 選項說明：揮鎬敲下發光結晶；越往深處挖收穫越豐厚，但頂部岩層崩塌的危險也越來越高。
     - 確定性效果：`push_your_luck_mine`：steps=[{"fail_prob": 0.0, "reward_tier": "small"}, {"fail_prob": 0.25, "reward_tier": "small"}, {"fail_prob": 0.5, "reward_tier": "medium"}, {"fail_prob": 0.75, "reward_tier": "large"}]、fail_effect={"type": "damage_party_current_hp", "pct": 0.2}
  2. **【見好就收，離開礦脈】**（`stop`）
     - 選項說明：見好就收，安全離開礦脈。
     - 確定性效果：無（安全離開／無事發生）

### 【古代魔導封印箱】（`evt_global_arcane_box`）
- **基本參數**：事件池 `global` ｜ 權重 `8` ｜ 無單輪次數上限 ｜ 資料檔 `web/data/events/global/evt_global_arcane_box.json`
- **事件劇情原文**：
  > 一座布滿符文的古舊魔導箱靜靜躺在路側，箱蓋上刻著兩道截然不同的共鳴鎖印——只要隊伍中有人能與其素質共鳴，就能無傷取出裡頭珍藏的【界門靈果】。
- **動態共鳴鎖池（每次隨機抽 2 道）**：STR ≥ 55 ／ AGI ≥ 55 ／ CON ≥ 55 ／ PER ≥ 55 ／ MAG ≥ 55 ／ CHA ≥ 55 ／ STR+CON ≥ 95 ／ AGI+PER ≥ 95 ／ MAG+CHA ≥ 95 ／ STR+MAG ≥ 95 ／ CON+PER ≥ 95 ／ AGI+CHA ≥ 95
- **選項與結果明細**：
  1. **【動態共鳴鎖 A（隊伍任 1 人達標）】**（`lock_a`）
     - 選項說明：以共鳴之力無傷解開機關鎖，取出箱中的【界門靈果】。
     - 確定性效果：`gain_loot_item`：item_id="item_gate_fruit"、qty=1
  2. **【動態共鳴鎖 B（隊伍任 1 人達標）】**（`lock_b`）
     - 選項說明：以共鳴之力無傷解開機關鎖，取出箱中的【界門靈果】。
     - 確定性效果：`gain_loot_item`：item_id="item_gate_fruit"、qty=1
  3. **【暴力硬撬】**（`force_open`）
     - 選項說明：硬生生撬開箱蓋（全隊承受 15% 當前生命傷害），強行取出【界門靈果】。
     - 確定性效果：`damage_party_current_hp`：pct=0.15 ； `gain_loot_item`：item_id="item_gate_fruit"、qty=1
  4. **【放棄離開】**（`leave`）
     - 選項說明：不去冒險，轉身離開。
     - 確定性效果：無（安全離開／無事發生）

### 【神祕的洞察之眼】（`evt_global_insight_eye`）
- **基本參數**：事件池 `global` ｜ 權重 `6` ｜ 單輪最多 1 次 ｜ 資料檔 `web/data/events/global/evt_global_insight_eye.json`
- **事件劇情原文**：
  > 通道中央懸浮著一顆散發幽光的魔導晶體眼球，彷彿能看透界門內所有魔物的破綻，但僅是靠近就令人精神緊繃、氣血翻湧。
- **選項與結果明細**：
  1. **【直視並強行奪取（全隊 -25% 血＋下戰易傷 2 輪 ➔ 獲【洞察之眼】）】**（`seize_eye`）
     - 選項說明：承受晶體反噬的大代價，換取一次性 PvE 道具【洞察之眼 × 1】（下場 PvE 戰前強制完全透視所有敵人！）。
     - 確定性效果：`party_hp_pct`：pct=-0.25 ； `set_flag`：flag="next_battle_ally_vulnerable"、value=2 ； `grant_satchel`：item_id="insight_eye"、qty=1
  2. **【直接打碎眼球（安全獲得中量界門材料）】**（`smash_eye`）
     - 選項說明：趁其尚未完全鎖定隊伍前擊碎晶體，安全帶走散落的魔導原石。
     - 確定性效果：`grant_materials`：amount=18

### 新增大地圖共通事件（v0.9.20｜0 殘留 MP）
- **《翻覆的商隊推車》（`evt_global_overturned_cart`）**：搬走單次帳篷×1＋提神藥水×1（吃負重）／只拿 T1 結晶×4／高 `PER ≥ 45` 識破安全全拿。
- **《疲憊的鄰會小隊》（`evt_global_weary_rival_squad`）**：贈 1 瓶藥水（該公會好感 `+12`＋標記附近富礦或狂化群）／趁虛開打 60% 殘血戰棋（奪大量結晶、好感 `-30`）／和平離去（`+2`）。
- **新增第 1 區事件**：《林間溫熱水窪》（`evt_z1_warm_spring_pool`，耗 2h 泡腳回 35% 精力降 `strain -8` 或野外降 `trauma -20`）、《前人刻痕路標》（`evt_z1f1_pioneer_signpost`，開 6 格迷霧標記公用休息處／巨型母礦或 35% 得 T1 信標）。
- **低頻暗點規則**：軌 A 每帶每日 `1` 保底＋`40%` 第 2 個（NPC 公會路過靜默消耗不通知）；軌 B 每日行軍 `22%` 偶發（專心推進減半，冷卻 `20h`）。
## 第 1 區《幽暗森林》共通事件池（zone_1｜4 個）

### 【林間雙色古泉】（`evt_z1_twin_spring`）
- **基本參數**：事件池 `zone_1` ｜ 權重 `10` ｜ 無單輪次數上限 ｜ 資料檔 `web/data/events/zone1/evt_z1_twin_spring.json`
- **事件劇情原文**：
  > 林蔭深處湧出一池奇異泉水：外圈清澈見底、散發微弱淨化氣息；內圈深處卻泛著濃稠的紫黑光澤，異界結晶氣息濃郁得令人不安。
- **選項與結果明細**：
  1. **【掬飲外圈清泉】**（`clear_water`）
     - 選項說明：全隊回復 10% 生命與 25% 遠征精力，並滌去身上殘留的旅途不適。
     - 確定性效果：`heal_party`：hp_pct=0.1、stamina_pct=0.25 ； `clear_pve_event_debuffs`
  2. **【汲取深處紫水】**（`purple_water`）
     - 選項說明：全隊大幅回復 50% 生命與 30% 遠征精力，但濃郁的紫霧恐怕會留下後遺症。
     - 確定性效果：`heal_party`：hp_pct=0.5、stamina_pct=0.3 ； `add_pve_event_debuff`：status="poison"、stacks=2、battles=2

### 【纏根的古樹空洞】（`evt_z1_hollow_tree`）
- **基本參數**：事件池 `zone_1` ｜ 權重 `10` ｜ 無單輪次數上限 ｜ 資料檔 `web/data/events/zone1/evt_z1_hollow_tree.json`
- **事件劇情原文**：
  > 一株巨大枯木的樹幹底部裂開了窄小空洞，佈滿尖銳倒刺的樹根深處隱約閃爍著能淬鍊體魄的靈光。
- **選項與結果明細**：
  1. **【指定 1 名隊員鑽入取光】**（`crawl_in`）
     - 選項說明：指派 1 名隊員忍痛鑽入尖刺樹洞淬鍊體魄（自損 20% 當前生命，並可能留下傷勢）。
     - 確定性效果：`pick_unit_growth`：points=2 ； `damage_picked_unit_current_hp`：pct=0.2 ； `add_pve_event_debuff_unit`：status="bleed"、turns=3、battles=2
  2. **【只斬下外層枯枝】**（`chop_branch`）
     - 選項說明：只砍下外圍枯枝，安全取得少量界門材料。
     - 確定性效果：`gain_materials`：tier="small"

### 【腐化毒藤採集】（`evt_z1_toxic_vine`）
- **基本參數**：事件池 `zone_1` ｜ 權重 `10` ｜ 無單輪次數上限 ｜ 資料檔 `web/data/events/zone1/evt_z1_toxic_vine.json`
- **事件劇情原文**：
  > 林道兩旁垂掛著滲出紫霧的腐化毒藤，若忍痛割下製成陷阱，足以在下一場遭遇魔物時給牠們一個措手不及。
- **選項與結果明細**：
  1. **【忍痛採集腐化毒藤】**（`harvest`）
     - 選項說明：忍痛割取毒藤製成伏擊陷阱（全隊承受 10% 當前生命傷害），讓下一場遭遇的魔物開局寸步難行。
     - 確定性效果：`damage_party_current_hp`：pct=0.1 ； `set_next_pve_enemy_debuff`：statuses=[{"id": "physical_root", "turns": 1}, {"id": "poison", "stacks": 2}]
  2. **【繞道離開】**（`leave`）
     - 選項說明：避開毒藤，繞道而行。
     - 確定性效果：無（安全離開／無事發生）

### 【林間狩獵殘局】（`evt_z1_hunting_aftermath`）
- **基本參數**：事件池 `zone_1` ｜ 權重 `8` ｜ 無單輪次數上限 ｜ 資料檔 `web/data/events/zone1/evt_z1_hunting_aftermath.json`
- **事件劇情原文**：
  > 前方空地上，兩群魔物正為了爭奪一大堆裸露的界門結晶彼此撕咬。若直接衝進去搶，牠們肯定會立刻停手聯手圍毆你們。
- **選項與結果明細**：
  1. **【硬衝搶奪全數結晶】**（`rush_in`）
     - 選項說明：強行衝入搶奪裸露的結晶堆，勢必會引來兩群魔物聯手圍攻，但戰利品極為豐厚。
     - 確定性效果：`start_battle`：encounter_kind="double_pack"、reward_tier="huge_materials"
  2. **【只撿外圍散落碎晶】**（`scavenge_edge`）
     - 選項說明：只撿走外圍散落的碎晶，安全離開。
     - 確定性效果：`gain_materials`：tier="small"
## 第 1 層《密林外圍》專屬事件（zone_1_f1｜2 個）

### 【草叢裡的整齊切口】（`evt_z1f1_scissor_tracks`）
- **基本參數**：事件池 `zone_1_f1` ｜ 權重 `10` ｜ 單輪最多 1 次 ｜ 資料檔 `web/data/events/zone1_f1/evt_z1f1_scissor_tracks.json`
- **事件圖示**：`assets/monsters/encounters/scissor_hand.png`
- **事件劇情原文**：
  > 濃密灌木叢中突然出現一條被修剪得像花園般筆直整齊的小徑，斷口處還滴著新鮮汁液——林間剪刀手就在不遠處。
- **選項與結果明細**：
  1. **【沿著牠修剪的秘徑推進】**（`follow_path`）
     - 選項說明：不驚動對方，沿著這條隱密小徑直接抄近路前往下一階段的任意路口。
     - 確定性效果：`set_flag`：flag="next_route_free_jump"、value=true
  2. **【反向突襲林間剪刀手】**（`ambush_scissor`）
     - 選項說明：趁其背對發起先手突襲！擊敗林間剪刀手可獲得珍貴的鍛造催化劑。
     - 確定性效果：`start_battle`：encounter_id="enc_scissor_hand"、ally_ctb_bonus=-200、reward_item={"item_id": "cat_sharp_blade", "qty": 1}
  3. **【退回原路】**（`retreat`）
     - 選項說明：悄然退回原路。
     - 確定性效果：無（安全離開／無事發生）

### 【林間舊戰場】（`evt_z1f1_old_battlefield`）
- **基本參數**：事件池 `zone_1_f1` ｜ 權重 `10` ｜ 單輪最多 1 次 ｜ 資料檔 `web/data/events/zone1_f1/evt_z1f1_old_battlefield.json`
- **事件劇情原文**：
  > 你們經過一處早已被青苔覆蓋的林間舊戰場，散落的屍骨與生鏽鎧甲顯示這裡的激戰已過去好一陣子，角落還殘留著幾個未拆封的斥候包。
- **選項與結果明細**：
  1. **【搜刮殘留裝備】**（`scavenge`）
     - 選項說明：翻找戰場殘骸，拿走還堪用的斥候誘餌與少量界門材料。
     - 確定性效果：`gain_explore_item`：item_id="item_decoy_dummy"、qty=1 ； `gain_materials`：tier="small"
  2. **【就地安葬先人遺骨】**（`bury`）
     - 選項說明：停下腳步替先人妥善安葬遺骨，願他們安息。
     - 確定性效果：`set_flag`：flag="buried_fallen_f1"、value=true
  3. **【默哀離開】**（`leave`）
     - 選項說明：默哀片刻後繼續前行。
     - 確定性效果：無（安全離開／無事發生）

## 第 2 層《密林入侵帶》專屬事件（zone_1_f2｜3 個）

### 【失控的空間裂縫】（`evt_z1f2_unstable_rift`）
- **基本參數**：事件池 `zone_1_f2` ｜ 權重 `10` ｜ 單輪最多 1 次 ｜ 資料檔 `web/data/events/zone1_f2/evt_z1f2_unstable_rift.json`
- **事件劇情原文**：
  > 林道亂石掩體後方浮現出一道扭曲的空間裂縫，裡頭隱約傳來魔力波動——往裡投入 10 份界門材料似乎能置換出意想不到的異界回饋，但裂縫邊緣正劇烈震顫，隨時可能過載坍塌（最多投入 7 次）。
- **特殊互動處理器**：`unstable_rift`
- **專屬互動機制（`special_handler: unstable_rift`）**：
  - **選項 1（投入 10 份界門材料進行空間置換｜可重複點擊，最多 7 次，第 7 次自然消散；材料不足反灰）**：
    - 過載爆炸檢定：第 1 次 `15%` ➔ 第 2 次 `30%` ➔ 第 3 次 `45%` ➔ 第 4 次 `60%` ➔ 第 5–7 次 `80%`；爆炸時吞噬本次投入材料、全隊承受 `10%` 當前血量傷害並強制結束事件。
    - 未爆炸空間回吐權重表：`20%` 虛空靜默（無收穫可續投）／`35%` 原礦增殖（吐出 `2×` 投入材料）／`25%` 魔力溢流（全隊回復 `20% HP / 25% MP`）／`15%` 走私暗格（吐出 `3×` 投入材料或 PvE【假人誘餌 × 1】）／`5%` 異界奇物（吐出【界門靈果 × 1】）。
  - **選項 2（見好就收／轉身離開）**：安全結束事件。

### 【豬公爵的豪華行軍帳】（`evt_z1f2_duke_pavilion`）
- **基本參數**：事件池 `zone_1_f2` ｜ 權重 `10` ｜ 單輪最多 1 次 ｜ 資料檔 `web/data/events/zone1_f2/evt_z1f2_duke_pavilion.json`
- **事件圖示**：`assets/monsters/bosses/boss_pig_duke.png`
- **事件劇情原文**：
  > 陰暗林道旁搭著一頂格格不入的紅金絲絨帳篷，裡頭擺滿了入侵部隊搜刮的界門原石，遠處已傳來菁英巡邏隊折返的腳步聲。
- **選項與結果明細**：
  1. **【伏擊巡邏隊並奪取原石（菁英戰＋先手 -200 CTB｜每 6 輪增援 2 怪）】**（`ambush_patrol`）
     - 選項說明：觸發第 2 層菁英伏擊戰（五條狗或橘虎龍領軍），第 6/12/18 輪將有巡邏援軍進場！清場獲大量界門材料（吃 1.35× 倍率）。
     - 確定性效果：`start_battle`：encounter_id="f2_duke_patrol"、ally_ctb_bonus=-200
  2. **【悄悄離開】**（`leave_quietly`）
     - 選項說明：不驚動巡邏隊，繼續推進。
     - 確定性效果：無（安全離開／無事發生）

### 【失控的違建工地】（`evt_z1f2_rogue_construction`）
- **基本參數**：事件池 `zone_1_f2` ｜ 權重 `10` ｜ 單輪最多 1 次 ｜ 資料檔 `web/data/events/zone1_f2/evt_z1f2_rogue_construction.json`
- **事件圖示**：`assets/monsters/enemies/forest_intruders/construction_axolotl.png`
- **事件劇情原文**：
  > 林道中央堆滿了半成品木柵與酒桶，工地蠑螈正和酒吧犬為了要不要把整車界門原石砌進碉堡裡大吵大鬧。
- **選項與結果明細**：
  1. **【趁亂劫走原石車（5 怪戰 ➔ 大量界門材料）】**（`raid_cart`）
     - 選項說明：觸發 5 隻第 2 層普怪戰（工地蠑螈×2＋酒吧犬×2＋長尾犬），獲勝取得大量界門材料。
     - 確定性效果：`start_battle`：encounter_id="f2_rogue_construction"
  2. **【塞點材料買通工頭（耗 15% 現有材料 ➔ 獲【工地爆破包 × 1】）】**（`bribe_foreman`）
     - 選項說明：下場 PvE 開局直接震碎場上所有脆弱平台，並使敵方全體開局【失衡】+100！
     - 確定性效果：`spend_material_pct`：pct=0.15 ； `grant_satchel`：item_id="construction_bomb"、qty=1
  3. **【繞過工地】**（`bypass_site`）
     - 選項說明：無事發生，繼續推進。
     - 確定性效果：無（安全離開／無事發生）

## 第 3～4 層專屬事件預留（zone_1_f3 / zone_1_f4）

- 第 3 層《腐化林界》專屬事件 1～2：`[待填]`
- 第 4 層《腐朽黑樹核心》專屬事件 1～2：`[待填]`
