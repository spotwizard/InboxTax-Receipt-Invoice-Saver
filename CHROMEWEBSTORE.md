# Chrome Web Store Listing — ReceiptZIP — Gmail Receipt & Invoice Saver

> Last Updated: 2026-12-22

## Store Listing

**Extension Name** [REQUIRED]
ReceiptZIP — Gmail Receipt & Invoice Saver

**Short Description** [REQUIRED]
Export Gmail receipts and invoices into an accountant-ready ZIP with UTF-8 CSV summary and clean A4 PDFs — 100% locally in your browser.

**Detailed Description** [REQUIRED]
ReceiptZIP is a fast, 100% local Gmail receipt exporter and invoice downloader for Gmail that turns scattered tax emails into one organized, accountant-ready ZIP archive.

Key features:
Bulk save Gmail to PDF: Select receipts in Gmail and export them into clean, readable A4 PDFs inside a single tax receipts ZIP.
Smart receipt search: Filter Gmail by date range (Full Year, Q4, Last 30 Days, or Custom Range), vendor keyword, or PDF attachments only.
Accountant-ready CSV summary: Generates a UTF-8 with BOM 00_expense_summary.csv file that opens cleanly in Excel and Google Sheets without garbled characters.
Pro bookkeeping tools: Unlock unlimited emails per batch, automatic on-device expense categorization, subtotal/tax/Tax ID breakdown, QuickBooks / Xero and Taiwan Tax CSV formats, original PDF attachment preservation, and custom filename templates.
Multilingual support: Detects amounts and dates across USD ($), EUR (€), GBP (£), TWD (NT$), and JPY (¥) receipts.

How to use it:
1. Open Gmail in Chrome and click the ReceiptZIP icon in your browser toolbar.
2. Pick a date range and click "Find Receipts in Gmail" to filter your receipts and invoices.
3. Check the emails you want to export (or click "Select All Visible") and click "Export Tax Pack (.ZIP)".
4. Download your single TaxPack_Gmail_YYYY-MM-DD.zip containing all PDFs and your expense summary spreadsheet.

Privacy first:
ReceiptZIP processes all emails, PDFs, and spreadsheets strictly inside your local browser. No Gmail OAuth login is required, no email content is ever uploaded to any external server, and there are zero tracking analytics. The only external connection is optional license key activation and validation when you choose to unlock Pro.

**Category** [REQUIRED]
Productivity

**Single Purpose** [REQUIRED]
Exports selected Gmail receipt and invoice emails locally into an organized ZIP archive containing PDFs and a CSV expense summary.

**Primary Language** [REQUIRED]
English

## Graphics & Assets

| Asset | Dimensions | Status | Filename |
|-------|-----------|--------|----------|
| Store Icon [REQUIRED] | 128×128 PNG | ✅ Ready | `public/icons/icon-128.png` |
| Screenshot 1 [REQUIRED] | 1280×800 | ⬜ Not created | `store-assets/screenshot-1-search.png` |
| Screenshot 2 [RECOMMENDED] | 1280×800 | ⬜ Not created | `store-assets/screenshot-2-export.png` |
| Screenshot 3 [RECOMMENDED] | 1280×800 | ⬜ Not created | `store-assets/screenshot-3-zip-csv.png` |
| Small Promo Tile [RECOMMENDED] | 440×280 | ⬜ Not created | `store-assets/promo-small-440x280.png` |

### Screenshot Notes
- **Screenshot 1 (1280×800)**: Gmail search results with the ReceiptZIP popup open, highlighting one-click date presets (`2026 Full`, `2026 Q4`, `Last 30d`, `Custom`) and `More filters` (`PDF attachment only`).
- **Screenshot 2 (1280×800)**: Active batch export showing live progress bar, `Pause` / `Stop & Save` controls, and CSV Format selector (`Standard`, `QuickBooks / Xero`, `Taiwan Tax`).
- **Screenshot 3 (1280×800)**: Side-by-side preview of the downloaded `TaxPack_Gmail_YYYY-MM-DD.zip` opened in Excel (`00_expense_summary.csv` with Category, Subtotal, Tax, Total, Tax ID) alongside a clean rendered A4 receipt PDF.

## Permissions Justification

| Permission | Type | Justification |
|------------|------|---------------|
| `storage` | permissions | Stores the user's optional Pro license key status and current batch export progress locally on the device so settings persist across popup closes. |
| `downloads` | permissions | Saves the locally generated `TaxPack_Gmail_YYYY-MM-DD.zip` archive directly to the user's Downloads folder when they click "Export Tax Pack (.ZIP)". |
| `https://mail.google.com/*` | host_permissions | Required to run smart receipt searches, detect selected email rows, read the opened receipt content, and download same-origin PDF invoice attachments directly inside the user's active Gmail tab without requiring Gmail OAuth API access. |
| `https://api.gumroad.com/*` | host_permissions | Required solely to activate and periodically validate optional Pro license keys entered by users who purchase ReceiptZIP Pro. No email content or personal data is ever sent to this endpoint. |

## Privacy & Data Use

### Data Collection

**Does the extension collect user data?** No

ReceiptZIP does not collect, transmit, store off-device, or share any email content, attachments, browsing history, or personal communications. All email parsing, PDF generation, expense categorization, and ZIP creation occur 100% locally inside the user's browser. When a user voluntarily enters a Pro license key, only the license key string and product ID are sent to Gumroad (`api.gumroad.com`) to verify purchase validity.

| Data Type | Collected? | Transmitted Off-Device? | Purpose | Shared with Third Parties? |
|-----------|-----------|------------------------|---------|---------------------------|
| Personally identifiable info | No | No | N/A | No |
| Health info | No | No | N/A | No |
| Financial info | No | No | Receipt amounts are parsed locally into the user's own CSV file and never leave the browser. | No |
| Authentication info | No | No | Optional Pro license key is verified with Gumroad only when entered by the user. | No |
| Personal communications | No | No | Selected Gmail receipts are read locally in-browser solely to generate the user's local ZIP download. | No |
| Location | No | No | N/A | No |
| Web history | No | No | N/A | No |
| User activity | No | No | N/A | No |
| Website content | No | No | Gmail receipt content is converted locally to PDF/CSV on explicit user action and never leaves the device. | No |

### Data Use Certification
- [x] Data is NOT sold to third parties
- [x] Data is NOT used for purposes unrelated to the extension's core functionality
- [x] Data is NOT used for creditworthiness or lending purposes

## Privacy Policy

**Privacy Policy URL** [REQUIRED]
`https://spotwizard.github.io/InboxTax-Receipt-Invoice-Saver/privacy-policy.html`
*(Ready-to-host static page at `docs/privacy-policy.html` — enable GitHub Pages on `main` branch `/docs` folder.)*

## Distribution

**Visibility**: Public
**Regions**: All regions

## Developer Info

**Publisher Name** [REQUIRED]
Kanso

**Contact Email** [REQUIRED]
`<Fill in your public support email>`

**Support URL / Email** [RECOMMENDED]
`https://github.com/spotwizard/InboxTax-Receipt-Invoice-Saver/issues`

**Homepage URL** [RECOMMENDED]
`https://github.com/spotwizard/InboxTax-Receipt-Invoice-Saver`

## Version History

| Version | Date | Changes | Status |
|---------|------|---------|--------|
| 1.0.0 | 2026-12-24 | Initial release: 100% local Gmail receipt search, batch PDF/ZIP export, UTF-8 BOM CSV summary, on-device AI/rule expense categorization & tax breakdown, QuickBooks & Taiwan Tax CSV formats, and Gumroad one-time Pro license activation & validation. | Draft |

## Review Notes

### Known Issues / Limitations
- Live Gumroad checkout URL (`https://kansolabs.gumroad.com/l/receiptzip`) and Product ID (`76m85RyUT9L5S4yjALMDFw==`) are configured in `src/popup/App.tsx` and `src/lib/license.ts`.
- Production store builds MUST use `npm run package:store` (or `npm run build`), NEVER `npm run build:dev`. The automated constraint test suite verifies that `dist/` contains zero dev-only Pro flags.

### Rejection History
- None.
