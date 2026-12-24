# doc-cam 專案規範

本專案遵循相鄰 `../webapp-kit/AGENTS.md` 及其共通規範（無法存取共用庫時改讀 `docs/WEBAPP-RULES.md`）。

## 產品定位與專案例外

- **裝置定位**：偏行動裝置（iPhone → iPad → Android 手機 → Android 平板），主力為單手／雙手手持拍文件。電腦版保留完整的選圖／拖放圖片 → 四邊與彎曲校正 → 效果微調 → 下載 JPG 流程。
- **刻意極簡（KISS）**：
  - 固定三步驟：`拍照取景` → `確認四邊（含選用四邊彎曲修正）` → `效果微調與存進相簿`。
  - 不做多頁合一、不合成 PDF、不彈確認框或檔名詢問。
  - 只提供 3 種效果模式（`原圖` / `清晰文件` / `黑白`，記住上次選擇）與 1 條明暗滑桿（每次重拍或新選圖自動歸零防過曝）。
- **深色機身例外**：為模擬實體相機觀景窗並減少拍紙時周圍反光干擾，本工具採用低彩度暖炭黑機身（`#1f1e1c`）搭配紙白強調鍵（`#eae6dc`）。
- **語言選單位置**：為維持觀景窗極簡與實體感，`<select id="language">` 置於「?」使用說明內頂部。
- **Siri 語音捷徑（R035 / R038）**：首版已於「?」內建 18 語系 3 步 Siri 捷徑教學與 `webapp://peterkuo.github.io/doc-cam/` 複製按鈕；待 macOS 簽署環境就緒後補入已簽署 `tools/doc-cam.shortcut`，未簽署前不交付未驗證檔案。

## 常用指令

```powershell
node tools/icons.mjs
node tools/prepare-preview.mjs
node --test tools/verify.mjs
node tools/preview.mjs
```
