# doc-cam 專案知識庫

> 最後壓縮日期：2026-12-25
> 本檔為 `doc-cam` 專案專屬知識（純標準 Markdown、隨專案 Git 保存，換任何 AI 皆可無痛接手；壓縮後建議 ≤ 150 行，不抄錄全域共通規範）。完整規則見 `../webapp-kit/docs/KNOWLEDGE.md`。

## ⚠️ 待裁決衝突／待確認是否過時

- （目前無）

## 🎯 第一層：願景、憲法與真人原話（神聖不可動區）

> 僅在使用者明確拍板後才可增修或廢止；壓縮時不得自動刪除或改寫。任何 AI 接手前必先完整閱讀此區。

### 專案願景與「為什麼要做」
- 為手機與平板打造一款極簡、安心、零廣告且具實體相機手感的「文件相機」，拍完即自動抓邊、校正彎曲、去陰影並直接存 JPG 進相簿。

### 🏛️ 不可動憲法原則
- **固定三步驟 KISS**：`拍照取景（含相簿／系統相機備援）` → `確認四邊（含選用四邊彎曲修正、90° 旋轉與放大鏡）` → `效果微調與存進相簿`。
- **不做多餘雜訊**：不做多頁合一、不合成 PDF、不彈確認框或檔名詢問。
- **效果與明暗防呆**：固定 3 種模式（`原圖` / `清晰文件` / `黑白`，記住上次選擇）與 1 條明暗滑桿（每次重拍或選新圖自動歸零防過曝）。
- **深色暖炭黑機身例外**：採用 `#1f1e1c` 搭配紙白強調鍵 `#eae6dc`，降低拍紙時的螢幕反光干擾；`<select id="language">` 置於「?」說明內頂部以維持觀景窗極簡。
- **分享入口歸類（R053）**：屬純個人即時工具，分享按鈕置於「?」說明頁頂端顯眼處，守住主畫面 80/20 極簡。

### 🗣️ 真人關鍵原話摘錄（原汁原味保留，公開專案不含個資）
- `2026-12-24`：確認以「文件相機／Doc Camera」命名，定位為偏行動裝置的文件拍照器；拍完一律先顯示四個角確認，弧度點平常隱藏、按「彎曲修正」才展開。
- `2026-12-25`：授權全權依最新 `webapp-kit` 規範（`d6540e5`）升級、UI 打磨、補齊 R053 分享、封存舊版、CI 與 `git & gh` 發布。

## 💡 第二層：給人看的技術真相與決策依據（消滅 AI 黑盒）

> 專門用白話記錄「AI 知道、但真人未必清楚」的平台限制、隱藏假設、技術取捨代價與未來升級選項。

- `2026-12-24`｜純網頁無法自動建立系統相簿｜改用固定檔名前綴 `doc-YYYYMMDD-HHMMSS.jpg` 與寫入 JPEG EXIF `DocCam` 標籤，讓使用者在系統照片 App 一搜就找到。
- `2026-12-24`｜`offline.html` 不內嵌 AI 模型與 WASM｜`DocAligner`（約 4.8 MB）與 `ONNX Runtime Web`（約 11.2 MB）只留在線上與 PWA 快取；單檔離線版改走純 JS 邊角偵測，維持可攜 HTML 輕巧（約 180 KB）。
- `2026-12-24`｜即時鏡頭需要 HTTPS 或 `localhost`｜單檔 `file://` 開啟無法呼叫 `getUserMedia`，自動顯示友善備援，改用選圖或系統相機。
- `2026-12-24`｜Siri 語音捷徑未附 `.shortcut` 檔｜Windows 環境無 macOS 簽署工具；首版先提供 18 語系 3 步手動教學與 `webapp://peterkuo.github.io/doc-cam/` 複製按鈕，待有 macOS 簽署環境再補簽署檔。
- `2026-12-25`｜歷史版本隔離限制 `localStorage` 寫法｜`tools/history.mjs` 會以正則檢查離線 HTML 是否含未受隔離的 `localStorage` 字樣或 `clear()`；所有持久化只能透過 `localStorage.getItem/setItem/removeItem`，註解內亦避免寫裸 `localStorage`。

## ⭐ 第三層：核心決策與踩坑解法（按重要度排序）

### 關鍵決策（為何這樣做）
- `2026-12-24`｜本機邊角偵測採「純 JS 先出 → AI 背景細修」｜拍完立刻進入確認畫面零延遲；`DocAligner` 僅在偵測成功且使用者尚未開始拖曳時無感更新四角。
- `2026-12-24`｜iPhone/iPad 與 Android/桌面分流存檔｜iPhone/iPad 優先呼叫原生 `navigator.share({ files })` 方便「儲存影像」進相簿；Android/桌面直接觸發 JPG 下載。
- `2026-12-25`｜R2 規範升級採 `doc-cam.settings`（`schemaVersion: 1`）｜保留並相容舊鍵 `doc-cam.language` / `doc-cam.filterMode`，遇損毀 JSON 安全回退預設值，零白屏風險。
- `2026-12-25`｜Toast 改為獨立固定浮層（`#appToast` + `#dialogToast`）｜修正原本 `#saveToast` 藏在 Stage 3 內導致 Stage 1 錯誤訊息看不到、及 `#siriCopyStatus` 擠動版面的問題；統一 1.8 秒自動淡出。
- `2026-12-25`｜補上獨立 `tools/smoke.mjs` 與 `.github/workflows/verify.yml`｜`smoke.mjs` 採唯讀靜態伺服器且不匯入 `preview.mjs`（避免 CI 誤觸 `preparePreview()` 改動 `version.js`）。

### 踩坑與解法（防重踩）
- `2026-12-25`｜快速切換離開相機頁可能漏關鏡頭串流｜`startCamera()` 取得 `getUserMedia` 後補檢查 `currentStage !== 'camera'`，若已離頁立即 `stop()` 所有 track。
- `2026-12-25`｜`history.mjs` 阻擋裸 `localStorage` 與 `clear()`｜`resetAllSettings()` 改逐鍵 `removeItem`，註解與文字亦不出現裸字樣，避免封存失敗。
- `2026-12-25`｜`<dialog>` top layer 會蓋住頁面級 Toast｜於 `<dialog>` 內放置 `#dialogToast`（`position: fixed`），確保 R053 分享與 Siri 複製提示在彈窗開啟時清晰可見且不擠動排版。
- `2026-12-25`｜`#help`、`#close`、`.mode-btn`、`.slider-val`、`.inline-btn` 原低於 44px｜全面對齊 `--tap-min: 44px`，並將 `--soft` 提亮至 `#b2aca2` 提升 WCAG AA 對比餘裕。

## 📥 第四層：近期討論收件區（待壓縮）

- `2026-12-25`｜已完成 `v002` R2 規範升級（封存 `v001`、R053 分享、Open Graph、全域錯誤逃生、CI 與 UI 打磨）；待實機確認 iOS Safari / Android Chrome / iPad 與 Siri 捷徑體驗。
