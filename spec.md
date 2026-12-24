# SPEC.md — ReceiptZIP: Gmail Receipt & Invoice Tax Pack Exporter (Chrome Extension MV3)

> **定位**：100% 瀏覽器本地運作的 Gmail 報稅收據與發票批次打包工具。零主機費、零 Google OAuth 審核成本、一次性買斷（無月費續扣爭議）。  
> **目標市場**：全球英文市場為主（鎖定 1–4 月歐美報稅季的自由工作者、小企業主、會計報帳族群），同時原生支援多語系收據偵測（含繁中、日文、歐語）。  
> **開發方式**：交由 Google Antigravity Agent 依本規格書建置、撰寫單元測試與打包；開發者負責實機驗收、申請 Chrome Web Store 帳號與串接收款。

---

## 1. 核心架構與硬性約束（不可違反）

1. **Manifest V3 純前端架構（0 主機費）**
   - 所有郵件讀取、PDF 生成、附件下載、CSV 彙整與 ZIP 打包**全部在瀏覽器本地完成**，不設立後端伺服器、不回傳任何郵件內容至外部 API。
   - **嚴禁使用 Gmail REST API + Google OAuth (`gmail.readonly`)**：該權限屬於 Google Restricted Scope，需通過昂貴的第三方資安稽核（CASA Tier 2）。本專案改採 **Content Script 直接在已登入的 `https://mail.google.com/*` 分頁內操作 DOM 與下載連結**，完全避開 OAuth 審核。
2. **最小權限原則（確保 Chrome Web Store 一次過審）**
   - `permissions` 僅限：`["storage", "downloads"]`
   - `host_permissions` 僅限：`["https://mail.google.com/*", "https://api.lemonsqueezy.com/*"]`（若改用 ExtensionPay 則替換為其網域）。
   - 所有第三方函式庫（`jszip`、`jspdf`、`html2canvas`）必須**打包進本地 Bundle**，嚴禁載入外部 CDN 腳本（符合 MV3 CSP 規範）。
3. **零客服設計（Self-Serve Only）**
   - 不設自建會員帳號系統、不賣月費訂閱。
   - 採 **Lemon Squeezy（Merchant of Record）一次性買斷授權碼**，全球刷卡、發票、各國 VAT／銷售稅與退費全由平台代為處理；使用者只需在擴充功能貼上 License Key 即可解鎖。

---

## 2. MVP 功能規格（嚴格控制在 1 週內可完成）

### 2.1 一鍵報稅收據篩選（Smart Receipt Search）
- 當使用者位於 `https://mail.google.com/*` 並點擊擴充功能圖示（Popup）時，顯示簡潔控制面板：
  - **日期區間快選**：`2026 Full Year`、`2026 Q4`、`Last 30 Days`、`Custom Range (Start / End)`。
  - **收據關鍵字預設查詢**（可由使用者微調）：
    `((receipt OR invoice OR billing OR statement OR "order confirmation" OR "payment confirmation" OR 發票 OR 收據 OR 帳單) after:YYYY/MM/DD before:YYYY/MM/DD)`
  - 點擊 **「Find Receipts in Gmail」** 後，自動將 Gmail 搜尋框導向該查詢結果頁。

### 2.2 批次擷取與節流佇列（Batch Extraction Queue）
- 使用者在 Gmail 列表頁勾選要匯出的信件（或點擊「Select All Visible」批次匯出目前列表）。
- 支援以下防錯與穩定機制：
  - **人類節奏延遲（Throttling）**：每封信件擷取間隔 `800ms–1500ms` 隨機延遲，避免觸發 Gmail 介面異常或被限流。
  - **即時進度條與暫停／繼續（Pause / Resume / Cancel）**：顯示 `Processing 12 / 45...`，中途中斷仍可匯出已完成的部分。
  - **容錯略過**：若單封信件載入逾時（> 8 秒），記錄至 `errors.txt` 並自動繼續下一封，不中斷整批任務。

### 2.3 資料解析與清理（Data Extractor）
針對每封擷取的信件，於本地解析出以下欄位：
- `date`：格式化為 `YYYY-MM-DD`（解析 Gmail 郵件日期標頭）。
- `vendor`：從寄件人顯示名稱或網域清理出的簡短廠商名（例：`Uber Receipts <noreply@uber.com>` → `Uber`）。
- `subject`：郵件主旨。
- `detected_amount` & `currency`：使用 Regex 啟發式規則抓取信件內文最可能的總金額與幣別（支援 `USD / $`、`EUR / €`、`GBP / £`、`TWD / NT$`、`JPY / ¥`）；若無法確定則留空，不亂填猜測數字。
- `attachments`：偵測該封信件是否附帶原始 `.pdf` 附件（提供開關：`Prefer original PDF attachment when available`，預設開啟）。

### 2.4 會計師友善輸出（Accountant-Ready ZIP）
匯出單一壓縮檔 `TaxPack_Gmail_YYYY-MM-DD.zip`，內部結構如下：
- `00_expense_summary.csv`（**UTF-8 with BOM**，確保 Windows Excel 直接開啟不亂碼）
  - 欄位：`Date,Vendor,Subject,Detected_Amount,Currency,File_Name,Has_Original_Attachment,Gmail_URL`
- `receipts/` 資料夾：
  - 檔名規則：`YYYY-MM-DD_<Vendor>_<SanitizedSubject>.pdf`（自動過濾 Windows/macOS 非法字元，重複檔名自動加 `_2`、`_3`）。
  - 若信件無原始 PDF 附件，則將該封信件正文渲染為乾淨、分頁正常的 A4 PDF 存入。
  - 若有原始 PDF 附件且使用者開啟保留選項，則將原始 PDF 一併以相同日期與廠商前綴命名存入。

### 2.5 免費試用與付費解鎖（Freemium Paywall）
- **免費版（Free）**：總計可免費匯出 **10 封收據**（完整 ZIP + CSV，不加浮水印，讓使用者直接驗證價值）。
- **專業版（Pro — \$19 USD 一次性買斷，早鳥可定 \$14.99）**：
  - 無上限批次匯出。
  - 自訂檔名範本（例如 `{YYYY-MM-DD}_{Vendor}` 或 `{Vendor}_{YYYY-MM-DD}`）。
  - 多年度／自訂日期區間無限制。
- **授權驗證流程（Lemon Squeezy）**：
  - Popup 內建「Unlock Pro」頁籤，提供購買連結與 License Key 輸入框。
  - 呼叫 `POST https://api.lemonsqueezy.com/v1/licenses/activate` 驗證成功後，將 `{ isPro: true, licenseKey, instanceId, verifiedAt }` 存入 `chrome.storage.local`。

---

## 3. 技術棧與專案目錄結構

- **語言與打包**：TypeScript + Vite + `@crxjs/vite-plugin`（支援 HMR 與標準 MV3 build）
- **UI 框架**：Preact 或輕量 React + Tailwind CSS（保持套件體積 < 1.5MB）
- **核心依賴（全數本地打包）**：
  - `jszip`（產生 ZIP）
  - `jspdf` + `html2canvas`（將郵件 DOM 渲染為 PDF）
- **單元測試**：Vitest（驗證檔名清理、金額與幣別 Regex、CSV UTF-8 BOM 輸出與重複檔名處理）

```text
receiptzip-gmail/
├── SPEC.md
├── package.json
├── tsconfig.json
├── vite.config.ts
├── public/
│   └── icons/                 # 16x16, 48x48, 128x128 PNG
├── src/
│   ├── manifest.ts            # MV3 manifest 定義（最小權限）
│   ├── background/
│   │   └── service-worker.ts  # 處理 chrome.downloads 與授權狀態快取
│   ├── content/
│   │   ├── gmail-dom.ts       # Gmail 列表偵測、自動搜尋、節流讀取郵件 DOM
│   │   └── pdf-renderer.ts    # 郵件正文轉乾淨 A4 PDF
│   ├── popup/
│   │   ├── index.html
│   │   ├── main.tsx
│   │   └── App.tsx            # 日期篩選、進度條、匯出按鈕、Pro 解鎖頁籤
│   └── lib/
│       ├── parser.ts          # 廠商名稱清理、日期格式化、金額/幣別 Regex 解析
│       ├── csv.ts             # UTF-8 with BOM CSV 生成器
│       ├── zip-builder.ts     # 檔名去重清理 + JSZip 打包
│       └── license.ts         # Lemon Squeezy License Key 啟用與驗證邏輯
└── tests/
    ├── parser.test.ts
    ├── csv.test.ts
    └── zip-builder.test.ts
```

---

## 4. 驗收標準與測試清單（QA Checklist）

### 自動化測試（由 Antigravity Agent 執行並全數通過）
- [ ] `parser.test.ts`：測試英文、繁中、日文收據金額（`$19.99`、`NT$1,250`、`€45,00`、`USD 120.00`）與日期解析正確。
- [ ] `csv.test.ts`：驗證輸出含 UTF-8 BOM（`\uFEFF`），且主旨含逗號或雙引號時正確跳脫（RFC 4180）。
- [ ] `zip-builder.test.ts`：驗證檔名非法字元（`/ \ : * ? " < > |`）被安全替換，且同名檔案自動編號不覆蓋。

### 本機實機驗收（載入 `dist/` 至 Chrome `chrome://extensions` 開發者模式）
- [ ] 在真實 Gmail 信箱點擊「Find Receipts in Gmail」，能正確觸發搜尋並列出收據信件。
- [ ] 勾選 3 封不同類型信件（純文字收據、含圖表 HTML 收據、附帶 PDF 附件發票），可成功下載單一 ZIP。
- [ ] 解壓縮後用 Excel 開啟 `00_expense_summary.csv` 無亂碼，PDF 排版清晰可讀。
- [ ] 匯出滿 10 封後正確觸發 Pro 解鎖提示；輸入測試 License Key 後成功解鎖無上限匯出。
- [ ] 檢查 DevTools Network 面板：確認除授權驗證外，**零外部請求**（100% 本地處理）。

---

## 5. 上架前準備清單（開發者親自操作）

1. **Chrome Web Store 開發者帳號**：至 [Chrome Web Store Developer Dashboard](https://www.google.com/search?q=https%3A%2F%2Fchrome.google.com%2Fwebstore%2Fdevconsole) 繳交一次性 \$5 美元註冊費。
2. **Lemon Squeezy 收款商品**：建立一次性買斷商品（\$14.99 或 \$19 USD），開啟 **Generate License Keys**（設 Activation Limit = 3，避免使用者換電腦來信要客服重設）。
3. **隱私權聲明（Privacy Policy）**：用 GitHub Pages 免費放一頁靜態隱私聲明，明確註明「所有郵件與附件皆於使用者瀏覽器本地處理，不儲存、不傳送至任何外部伺服器」。
4. **商店頁面 SEO 關鍵字**：標題與說明自然包含 `Gmail receipt exporter`、`bulk save Gmail to PDF`、`tax receipts ZIP`、`invoice downloader for Gmail`。

---

## 6. 給 Google Antigravity 的開場指令（直接複製貼上）

把這份 `SPEC.md` 放到新資料夾後，在 Antigravity 開啟該資料夾並貼上以下指令即可啟動開發：

```text
Read SPEC.md carefully. Follow all architectural constraints strictly (Manifest V3, 100% client-side, minimal permissions, no Gmail OAuth API, no remote CDN scripts).

Step 1: Scaffold the project structure with TypeScript, Vite, @crxjs/vite-plugin, Tailwind CSS, jszip, jspdf, html2canvas, and Vitest.
Step 2: Implement src/lib/ (parser.ts, csv.ts, zip-builder.ts, license.ts) and write unit tests in tests/. Run `npm test` and fix until all tests pass.
Step 3: Implement the Gmail DOM extractor (src/content/), PDF renderer, background service worker, and clean Popup UI (src/popup/).
Step 4: Run `npm run build` and verify there are zero TypeScript or build errors, then give me step-by-step instructions to load the `dist/` folder into Chrome for live testing on my Gmail inbox.
```
