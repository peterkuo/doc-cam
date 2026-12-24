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
- `index.html` / `style.css`：三階段介面、安全區留白、直橫向／平板自適應與 `?` 說明對話框。
- `imaging.js`：純 JS 影像引擎（四角偵測、3×3 透視變換、四邊二次貝茲 Coons 網格展平、局部背景估計去陰影、JPEG EXIF 寫入）。
- `app.js`：鏡頭管理、拖放匯入、四角與四邊曲線拖曳、放大鏡繪製、效果即時預覽與分享／下載存檔。
- `locales.js`：完整 18 語系翻譯與自動偵測回退。
- `site.js` / `sw.js` / `download.js` / `versions.js` / `version.js`：共用更新隔離（R037）、手動更新、離線單檔下載、歷史版本與 GoatCounter 線上計數。
- `localStorage` 僅保存 `doc-cam.language` 與 `doc-cam.filterMode`。

## 單檔離線版產生與驗收、授權和素材來源
- 由 `node tools/offline.mjs` 產生 `offline.html`（移除線上更新與啟動區、保留完整 MIT 授權與 R042 `by TaiOne`／公開清單連結）。
- 全部程式與圖示（`tools/icons.mjs`）皆為原創零外部依賴，採 MIT License（© 2026 TaiOne）。

## 本次更新的通用偏好與範本同步狀態
- 2026-12-24 依據 `webapp-kit` 最新五份規範建立基準（保留 `.webapp-kit` 與 `docs/WEBAPP-RULES.md`），首版即含 R034、R035、R037、R042。

## 共用 webApps.html 與 GitHub 公開 webApps 目錄各自的登記及驗收狀態
- Local 測試清單：已登記 `doc-cam` 並刷新。
- GitHub 公開目錄：尚未提交與發布（待使用者確認「要不要 git & gh？」）。

## 本機預覽、測試、建置及發布指令
```powershell
cd C:\projects\webApp\doc-cam
node tools/icons.mjs
node tools/prepare-preview.mjs
node --test tools/verify.mjs
node tools/preview.mjs
```

## GitHub 儲存庫、分支、Pages 來源、正式網址
- 尚未建立 Git 與 GitHub 儲存庫；預計為 `peterkuo/doc-cam`、`main` 根目錄、`https://peterkuo.github.io/doc-cam/`。

## 如何查核線上版本與本機待發布內容
- 本機預覽版號：`v001`（尚未初始化 Git）。

## 統計、搜尋驗證及索引狀態
- `site.js` 已配置 GoatCounter `/doc-cam/`（僅於正式站連線開啟時觸發）。尚未發布，未驗證線上入帳。

## 已測項目與結果、實機待測項目
- 自動化測試：`node --test tools/verify.mjs` 全數通過；Playwright 無頭瀏覽器走完桌面（`1280×800`）與手機（`390×844`）三步驟流程、彎曲修正、三模式切換、明暗歸零、JPG 下載、零主控台錯誤與零水平溢位。
- 實機待測：iPhone Safari / 主畫面版即時觀景窗對焦、Web Share 儲存影像、iOS 照片 EXIF `DocCam` 關鍵字搜尋、補光燈支援度（Android Chrome）、iPad 橫向操作與 Siri `webapp://` 語音啟動。

## 已知限制與下一步
- 尚未取得 macOS 簽署環境產生 `tools/doc-cam.shortcut`，首版提供 3 步手動建立與 URL 複製。
- 下一步：請使用者於本機預覽檢視後，確認「要不要 git & gh？」。
