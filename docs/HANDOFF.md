# 專案交接

## 目標與使用情境
- 建立極簡、安心、實體感的文件拍照器 `doc-cam`（繁中「文件相機」／英文 `Doc Camera`），主力支援 iPhone、iPad、Android 手機與平板，電腦版支援選圖／拖放圖片。
- 核心三步：拍照（即時觀景窗 + 相簿／系統相機備援）→ 一律先確認四邊（附放大鏡與選用四邊彎曲修正、90° 旋轉）→ 效果微調（原圖／清晰文件／黑白 + 明暗滑桿）並直接存 JPG 進相簿。

## 使用者已確認的偏好、專案例外及原因
- 專案與路徑命名：`doc-cam`；顯示名稱：繁中「文件相機」、英文 `Doc Camera`。
- 拍照路線：預設即時觀景窗 + 左下角相簿／系統相機備援。
- 調整流程：拍完一律先顯示四個角確認；平常隱藏弧度點，點「彎曲修正」才展開四邊中點弧度拖曳。
- 效果與明暗防呆：3 種模式（`原圖` / `清晰文件` / `黑白`）記住上次選擇；明暗滑桿每次重拍或選新圖自動歸零。
- 存檔與搜尋：iPhone/iPad 走原生分享（儲存影像）、Android/桌面走直接下載 JPG，固定 `doc-YYYYMMDD-HHMMSS.jpg` 檔名並寫入 EXIF `DocCam` 標籤。
- 專案例外：深色暖炭黑機身（`#1f1e1c`）減少拍紙干擾；語言選單置於「?」內；Siri 捷徑於 Windows 尚未有 macOS 簽署環境，依 R038 首版先提供 18 語系 3 步手動教學與 `webapp://` 網址複製，不交付未簽署檔。

## 檔案分工、資料保存、版本與快取機制
- `index.html` / `style.css`：三階段介面、共用 Design Tokens（`--radius`、`--tap-min: 44px`）、安全區留白、直橫向／平板自適應、`prefers-reduced-motion`、Open Graph、`?` 說明對話框（頂部含 R053 分享按鈕）、非擠動 Toast 浮層（`#appToast` / `#dialogToast`）與全域錯誤逃生提示（`#errorBanner`）。
- `imaging.js`：純 JS 影像引擎（四角偵測、3×3 透視變換、四邊二次貝茲 Coons 網格展平、局部背景估計去陰影、JPEG EXIF 寫入）。
- `app.js`：鏡頭管理（含離頁防漏串流）、拖放匯入、四角與四邊曲線拖曳、放大鏡繪製、效果即時預覽、分享／下載存檔、R053 分享按鈕、統一 1.8s Toast、快捷鍵 `?` / `Esc`、`schemaVersion: 1` 安全儲存包裝與全域 `error`/`unhandledrejection` 逃生出口。
- `locales.js`：完整 18 語系翻譯（76 鍵／語系）與自動偵測回退。
- `site.js` / `sw.js` / `download.js` / `versions.js` / `version.js`：共用更新隔離（R037）、手動更新、離線單檔下載、歷史版本與 GoatCounter 線上計數。
- `localStorage` 保存 `doc-cam.settings`（`schemaVersion: 1` JSON）並相容寫入 `doc-cam.language` 與 `doc-cam.filterMode`；所有讀寫均包 `try/catch`，遇損毀 JSON 安全回退。
- `history/`：已封存 `v001`（`history/v001.html` + `history/index.json`）。
- `.github/workflows/verify.yml` + `tools/smoke.mjs`：GitHub Actions 自動靜態驗證、Playwright 雙視窗煙霧測試與 Pages 線上健檢。

## 單檔離線版產生與驗收、授權和素材來源
- 由 `node tools/offline.mjs` 產生 `offline.html`（移除線上更新與啟動區、保留完整 MIT 授權與 R042 `by TaiOne`／公開清單連結）。
- 全部程式與圖示（`tools/icons.mjs`）皆為原創零外部依賴，採 MIT License（© 2026 TaiOne）。

## 本次更新的通用偏好與範本同步狀態
- 2026-12-24 依據 `webapp-kit` 最新五份規範建立基準（保留 `.webapp-kit` 與 `docs/WEBAPP-RULES.md`），首版即含 R034、R035、R037、R042。
- 2026-12-25 升級至 `webapp-kit` `d6540e5` 規範（`v002`）：補齊四層 `docs/KNOWLEDGE.md`、R053 分享按鈕（置於 `?` 頂端）、Open Graph meta、`schemaVersion: 1` 安全儲存包裝、全域錯誤逃生出口、`--radius`/`--tap-min: 44px` 全域觸控目標 ≥ 44px、`prefers-reduced-motion`、統一 1.8s 非擠動 Toast、`?` 快捷鍵、獨立 `tools/smoke.mjs` 與 `.github/workflows/verify.yml`，並封存 `v001`。
- 2026-12-26 依 `docs/REVIEW.md` 完成 `v003` 體驗打磨與關鍵 Bug 修繕：
  - 修正 Stage 2「壓平」等待 Toast 誤用 `t.checking`（「檢查中…」），18 語系補齊專屬 `flattening`／`discardedNotice`／`undo` 鍵值。
  - `drawLoupe()` 放大鏡準星改為深色外描邊（`rgba(20,19,17,0.78)`）＋紙白內線（`#f5f3ee`），白紙與深色桌面皆清晰。
  - 壓平輸出長邊上限由 `1500px` 調升至 `2200px`，顯著提升密字合約與發票清晰度。
  - `style.css` 收斂 `--top-gap`（`clamp(8px, 1.4svh, 12px)`）歸還頂部觀景窗高度，並以純 CSS 四角框線取代拉伸變形的 `.frame-guides` SVG。
  - `#appToast` 升級為 `popover="manual"`（R098 Top Layer），`#retakeFromCrop`／`#retakeFromReview` 加入單步記憶體備份與 3.5 秒可點擊「復原」Toast（R099）。
  - `#curveToggle` 保留使用者已微調的四邊弧度；`DocAIDetector` 改為互動後延遲預載（避免開頁 300ms 搶 16MB 頻寬）且在 1.2s 無互動內平滑 180ms 補間更新四角；新增桌面 `Ctrl+V` 貼圖、`Enter`/`Space`/`R` 快捷鍵與 Stage 3 雙擊／雙點 1:1 檢視縮放。
  - 重建單檔 `offline.html`（`v003`）。

## 共用 webApps.html 與 GitHub 公開 webApps 目錄各自的登記及驗收狀態
- Local 測試清單與 GitHub 公開目錄：本次依協調流程**未更動 `webApps`**，待協調者統一批次同步版號至 `v002`。

## 本機預覽、測試、建置及發布指令
```powershell
cd C:\projects\webApp\doc-cam
node tools/icons.mjs
node tools/prepare-preview.mjs
node --test tools/verify.mjs
node tools/smoke.mjs   # 需安裝 playwright（CI 自動安裝）
node tools/preview.mjs
```

## GitHub 儲存庫、分支、Pages 來源、正式網址
- 儲存庫：`https://github.com/peterkuo/doc-cam.git`（分支 `main`、根目錄 GitHub Pages）
- 正式網址：`https://peterkuo.github.io/doc-cam/`

## 如何查核線上版本與本機待發布內容
- 前一已發布版本：`v001`（`e2fdeff`，已封存至 `history/v001.html`）。
- 本次待發布／最新發布版本：`v003`（以 `version.js` 與 GitHub `origin/main` 為準）。

## 統計、搜尋驗證及索引狀態
- `site.js` 已配置 GoatCounter `/doc-cam/`（僅於正式站連線開啟時觸發）。

## 已測項目與結果、實機待測項目
- `v003` 自動化驗證（2026-12-26）：`node --test tools/verify.mjs` **18/18 PASS**、`stability-lint doc-cam` **0 error(s), 0 warn(s)**、`stability-smoke doc-cam` **5/5 gates PASS**。
- 靜態與單元測試：`node --test tools/verify.mjs` **18/18 PASS**（新增 R2 靜態防線：無重複 `id`、零 CDN 漂移、Open Graph、R053、reduced motion、44px Tokens、`schemaVersion` 與錯誤逃生）。
- 無頭瀏覽器煙霧測試（系統 Edge CDP）：桌面 `1280×800` 與手機 `390×844` 皆 0 `console.error` / 0 `pageerror` / 0 HTTP ≥ 400 / 0 水平溢位；`#help`、`#pickFileBtn`、`#shutterBtn`、`#close`、`#shareBtn`、`.mode-btn`、`#brightnessReset` 皆 ≥ 44px；`?` 開說明、`Esc` 關閉、R053 分享（`navigator.share` 與剪貼簿降級 1.8s 非擠動 Toast）PASS；三階段裁切／彎曲／旋轉／模式切換／明暗歸零／重整還原／損毀 JSON 安全降級／全域錯誤逃生／`offline.html` (`file://`)／封存 `history/v001.html` (`file://`) 皆 PASS。
- 實機待測：iPhone Safari / 主畫面版即時觀景窗對焦、Web Share 儲存影像、iOS 照片 EXIF `DocCam` 關鍵字搜尋、補光燈支援度（Android Chrome）、iPad 橫向操作與 Siri `webapp://` 語音啟動。

## 已知限制與下一步
- 尚未取得 macOS 簽署環境產生 `tools/doc-cam.shortcut`，維持 3 步手動建立與 URL 複製。
- 下一步：由協調者統一同步 `webApps` 公開清單版號至 `v002`，並在實機驗收上述待測項與 GitHub Actions CI 結果。

- 2026-12-27 (v004): 依 R105/R154 補齊 `[hidden] { display: none !important; }` / `#toast:not(:popover-open):not(.show)` 防護，`stability-lint` 0 錯誤與 `stability-smoke` 8/8 通過。
