# Number Suite

[English](../../README.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Deutsch](README.de.md) · [Français](README.fr.md) · [Español](README.es.md) · [Português (Brasil)](README.pt-BR.md) · [Русский](README.ru.md) · [Tiếng Việt](README.vi.md) · [العربية](README.ar.md)

Number Suite 可在 Obsidian 的標題、題註、參照、註腳與尾註旁顯示編號。只在畫面上顯示時，不會修改 Markdown；要把編號寫入檔案，得另行執行操作。

這是常用操作的**簡明指南**。H7–H9、題註與物件綁定、穩定參照及註腳的完整說明，請看[英文進階指南](../advanced.md)或[簡體中文進階指南](../advanced.zh-CN.md)。

<!-- section: installation -->
## 安裝

需要 Obsidian 1.12.7 或更新版本。支援桌面版與 Android；iOS 尚未驗證。

1. 在 Obsidian 的「設定 → 第三方外掛程式 → 瀏覽」搜尋 Number Suite，安裝後啟用。
2. 手動安裝時，從同一個 [GitHub Release](https://github.com/ZHYX91/obsidian-number-suite/releases) 下載版本 ZIP，解壓後將 `number-suite` 資料夾放進 `.obsidian/plugins/`。也可以把同一版本的 `main.js`、`manifest.json` 和 `styles.css` 放進 `.obsidian/plugins/number-suite/`。
3. 重新載入 Obsidian 並啟用外掛。請勿混用不同版本的檔案。

**手動升級：** 在現有外掛資料夾中，僅以同一版本的 `main.js`、`manifest.json` 和 `styles.css` 替換對應檔案。保留 `data.json`，以保留設定。若有 `recovery.json`、`recovery.pending.json` 或 `recovery.initial.json`，也請保留；這些檔案儲存批次處理的復原／還原資料，升級時不要覆寫或刪除。

<!-- section: quick-start -->
## 快速上手

先開啟一篇 Markdown 筆記，再從命令面板執行**打開目前筆記控制面板**。即使功能區已隱藏，也能開啟**目前筆記**側欄。

1. 在 **設定 → Number Suite → 標題編號** 開啟「顯示虛擬編號」。
2. 回到即時預覽或閱讀檢視，標題旁就會顯示編號，但原始文字保持不變。
3. 要將編號寫入 Markdown，請在編輯模式開啟筆記，在側欄的「**修改正文**」選擇「**向目前筆記寫入標題序號**」，檢查預覽後再套用。

單篇筆記的顯示選項會存入筆記屬性（Properties），但顯示本身不改寫標題。預覽依檔案折疊，檔名旁顯示變更與警告數量；展開後可繼續載入全部結果。停用外掛會停止新的批次或復原寫入，已送出的寫入仍可能完成。若無法安全撤銷，請保留外掛目錄中已有的 `recovery.json`、`recovery.pending.json` 和 `recovery.initial.json`，先檢查筆記。

從命令面板選擇**打開標題思維導圖**即可瀏覽筆記。要調整章節順序，先開啟**調整結構**。若要將整節移到另一標題下，先啟用**顯示與外觀 → 允許更換標題的父章節**（預設關閉），再拖到目標標題中央，或用**移動章節**選擇位置。移動會修改 Markdown，可以復原。

<!-- section: captions -->
## 題註與參照

在獨立圖片、表格、公式或程式碼區塊上方加一行題註，開頭必須是固定英文關鍵字 `Figure:`、`Table:`、`Equation:` 或 `Code:`。題註會顯示成標籤，並可附上編號。在同一篇筆記內，`@[[#標題]]` 會顯示成可點擊的參照。標題或題註本身的區塊 ID 可以用 `@[[#^block-id]]` 參照。連到一般段落區塊時，保留 Obsidian 的原有行為。註腳 `[^id]` 和尾註 `[^endnote:id]` 會分開編號。

題註預設在整篇筆記內按類型計數。可選擇在指定標題層級重新計數，例如 **Figure 1.2-1**。

```markdown
Figure: Architecture

![[architecture.png]]
```

移動題註或修正關鍵字大小寫時，原有的行內與獨立區塊 ID 會跟著題註保留，既有區塊引用仍指向同一題註。

一般的同筆記標題連結（如 `[[#Plan]]`）預設不顯示編號，需另外啟用。使用「複製交叉參照」時，外掛會沿用既有區塊 ID；若需要新增，先檢查寫入預覽。明確標為 `[^footnote:id]` 的註腳與 `[^id]` 一起計數。

<!-- section: numbering -->
## 編號樣式與檔案安全

可以選用階層編號、公文與法律文件形式，以及繁體中文、日文、韓文、阿拉伯—印度數字等樣式範例。切換介面語言不會自動切換樣式，選擇樣式也不會寫入 Markdown。寫入、移除、重新編號、建立題註和新增參照 ID 等操作則可能修改檔案。標題文字變動可能使舊連結失效，請檢查預覽並備份重要筆記。7–9 級標題使用擴充語法，其他 Markdown 編輯器不一定認得。

寫入編號時可選用不可見的 U+2060 標記（實驗功能，預設關閉）。清理時可只移除標記，保留看得見的編號。「全部還原」會移除本篇筆記的 Number Suite 設定，讓它重新使用全域設定，其他屬性會保留。

<!-- section: settings -->
## 在哪裡調整設定

批次作業的設定位於「**寫入與清理**」，連結選項位於「**連結與引用**」，編號外觀則在「**顯示與外觀**」。

<!-- section: limitations -->
## 使用範圍與限制

- 一篇 Markdown 筆記使用一套編號規則；題註和交叉引用也只在同一檔案內計算。
- 清單、引言、程式碼範例、HTML 區塊和 frontmatter 裡的標題或題註不參與文件編號。一般清單文字中的註腳與交叉引用仍可使用。
- 對 Structural Tables 的表格，只有能確認檔案、原文與範圍時才提供題註操作。舊版或不支援的表格會顯示停用提示；請在原始碼模式手動新增或編輯題註。

<!-- section: privacy-and-support -->
## 隱私與協助

外掛在本機執行，不連網、不收集遙測。顯示編號不會寫入筆記；寫入、清理和重新編號需先檢查預覽。修改標題文字可能影響既有標題連結。回報問題時請附版本、操作步驟和不含私人資料的最小 Markdown 範例。

[完整英文使用指南](../../README.md) · [回報問題](https://github.com/ZHYX91/obsidian-number-suite/issues/new/choose) · [MIT 授權](../../LICENSE)
