# AGENTS.md — ReceiptZIP 開發護欄與輕量多 AI 協作規範

> **最高原則**：所有產品規格與硬性架構約束以 [`spec.md`](./spec.md) 為唯一依據。本文件只保留「無法完全寫進程式碼」的協作流程與驗證標準；凡是可自動化驗證的規則，**必須優先寫成 Lint 或自動化測試**，而不是不斷堆疊文字規則。

---

## 1. 確定性護欄（必須落實為 Lint / 測試，不可只靠口頭遵守）

在 Scaffold 階段即建立以下確定性檢查，納入 `npm test` 與 `npm run build`：

1. **Manifest 最小權限檢查**（`tests/constraints.test.ts` 或 build check）
   - 斷言 `manifest` / `dist/manifest.json` 的 `permissions` 嚴格等於 `["storage", "downloads"]`。
   - 斷言 `host_permissions` 僅包含 `https://mail.google.com/*` 與 `https://api.lemonsqueezy.com/*`（若改用 ExtensionPay 則替換該項）。
2. **零外洩與 MV3 CSP 靜態掃描**
   - 掃描 `src/` 與 `dist/`：若出現 `gmail.readonly`、外部 CDN `<script src="http...">`、或非白名單網域的 `fetch` / `XMLHttpRequest`，測試必須直接失敗。
3. **模組邊界隔離（ESLint）**
   - `src/lib/` 必須維持 100% 純函式，禁止匯入 `chrome.*` 或瀏覽器 DOM API（確保 `parser.ts`、`csv.ts`、`zip-builder.ts`、`license.ts` 可獨立以 Vitest 測試）。
4. **修正即沉澱**
   - 每次修復 Bug 或 AI 犯錯時，優先補上對應的單元測試、邊界測試或 Lint 規則，而不是只在註解或本文件補說明；避免撰寫解釋 hack 的冗餘註解。

---

## 2. 驗證優先與驗證產物（Verification Artifacts）

「完成」的定義是**提出可檢驗的證據**，而不是僅回報「已寫完程式碼」：

- **必過指令**：每個階段交付前，必須執行 `npm test` 與 `npm run build` 並達零錯誤。
- **本地 Fixture 端對端驗證**：
  - 建立脫敏的本地 Gmail 收據 HTML Fixture（涵蓋：純文字收據、複雜 HTML 表格收據、多幣別 `$` / `NT$` / `€` / `¥`、含原始 PDF 附件）。
  - 跑完整條管線（解析 → PDF 渲染 → CSV → ZIP），產出可供人類直接目視檢查的**驗證產物**：實際 `.zip`、`00_expense_summary.csv` 與渲染後 PDF 頁面預覽／截圖。
- **核心邊界必測**：
  - 日期與多語系金額 Regex（無法確定時留空，不可猜測）。
  - CSV 含 UTF-8 BOM（`\uFEFF`）與 RFC 4180 逗號／雙引號跳脫。
  - 檔名非法字元清理與重複檔名自動編號（`_2`、`_3`）。
  - 批次佇列狀態機（`Idle` / `Running` / `Paused` / `Cancelled`）、節流延遲（`800–1500ms`）、逾時（`> 8s`）寫入 `errors.txt` 並續跑。
  - 免費版 10 封上限與 Pro License 解鎖狀態。

---

## 3. 輕量多 AI 協作流程（做／審分離）

本專案為 1 週 MVP，採精簡的雙角色分工，避免過度工程化：

1. **Builder（實作角色）**
   - 依 `spec.md` Step 1–4 執行 Scaffold、實作、撰寫單元測試與上述確定性護欄，並產出 Fixture 驗證產物。
2. **Independent Reviewer / QA Subagent（獨立審查角色）**
   - 在主要功能完成、交付人類驗收前，**另起乾淨上下文的唯讀 Subagent**，依 `spec.md` 與本文件逐項稽核：
     - 權限與零外洩約束是否完全合規。
     - 邊界案例（免費牆、Pause/Resume、逾時容錯、多語系解析、CSV/ZIP 格式）有無遺漏。
     - 檢視測試結果與驗證產物品質，列出具體缺陷交回 Builder 修正。
3. **人類把關「不可逆的單向門（One-Way Doors）」**
   - 開發者親自負責：載入 `dist/` 到 Chrome 於**真實 Gmail** 實機驗收（含 DevTools Network 面板確認除授權外零外部請求）、Lemon Squeezy 金流與授權實測、Chrome Web Store 上架。
   - **禁止**讓自動化腳本或背景 Agent 直接操作開發者真實個人 Gmail 信箱。

---

## 4. 本專案明確不做（避免過度工程）

- 不自建內部框架、不導入 TLA+ / Lean 等形式化證明工具。
- 不架設雲端無人值守多 Agent Fuzzing 與自動合併（Auto-merge）管線。
- 維持 `spec.md` 的極簡目錄結構與 `< 1.5MB` 套件體積目標。
