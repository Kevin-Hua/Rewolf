# Rewolf 網站：技術與實作計畫

> 本文件先提出技術選型；尚未開始 TypeScript 專案設定、程式開發或部署。
> 實作進度記錄於 [progress.md](./progress.md)。

## 1. 專案目標

建立使用 Rewolf Logo 的私人網站，讓經核准的使用者登入並查詢 Jira 工單。第一個功能以現有 Jira4 桌面程式及其 SQLite 快取為參考；第一版以唯讀查詢及手動同步為主。

### 已確認的需求

- 使用者透過 Cloudflare Access 登入；使用既有 Cloudflare 自訂網域。
- 每位使用者提供自己的 Jira 帳號及 API Key；憑證需保存，供該使用者同步資料。
- 工單存放在共用資料庫；所有核准使用者都可查看共用工單，包括其他使用者同步或匯入的資料。
- 既有 Jira4 SQLite 資料庫是初始資料來源，但不直接上傳完整資料庫。
- 已確認可將 Jira 資料及憑證放在 Cloudflare；實際匯入前仍須確認共享範圍及具體公司政策。
- 前端與後端使用 **TypeScript**。

## 2. 建議使用的語言與技術

以下是第一版建議，不代表已安裝或部署。

| 層面 | 技術或語言 | 用途 |
|---|---|---|
| 前端程式 | TypeScript、React | 建立工單列表、篩選及憑證設定介面 |
| 前端畫面 | HTML、CSS | 語意化結構、響應式版面與 Rewolf 品牌樣式 |
| 後端程式 | TypeScript、Cloudflare Workers | 登入身分驗證、Jira API、憑證及工單查詢 |
| 網站建置 | Vite、Cloudflare Vite plugin | 建置前端及與 Workers 本機開發整合 |
| 資料庫 | Cloudflare D1、SQLite SQL | 保存共用工單、同步狀態及加密後的使用者憑證 |
| 身分驗證 | Cloudflare Access | 管理登入與核准使用者名單 |
| 憑證加密 | Web Crypto API、Workers Secrets | 在伺服器端加密 API Key；加密金鑰與資料庫分開保存 |
| Jira 整合 | Jira Cloud REST API v3、HTTPS、JSON | 驗證個人憑證及取得工單 |
| 本機匯入工具 | Node.js、TypeScript、SQLite 讀取工具 | 從 Jira4 SQLite 選取經核准的欄位並轉換為 D1 可匯入格式 |
| 開發工具 | Node.js、npm、TypeScript、Wrangler、Git | 套件管理、型別檢查、本機執行、Cloudflare 設定與版本管理 |
| 測試 | Vitest、Cloudflare Workers Vitest integration | 測試程式邏輯及 Workers／D1 整合 |
| 瀏覽器驗證 | Playwright | 驗證主要使用流程與響應式介面 |
| 格式與品質 | ESLint、Prettier、TypeScript strict mode | 保持程式一致並及早發現錯誤 |
| 設定與文件 | JSON／JSONC、Markdown | 專案設定、部署說明與進度追蹤 |

TypeScript 會在建置時轉換成瀏覽器與 Workers 執行的 JavaScript；不需以 JavaScript 作為主要開發語言。Node.js 用於開發和匯入工具，正式後端執行於 Workers，而不是一般 Node.js 伺服器。

版本、具體 SQLite 讀取套件及正式部署設定在初始化時依相容性選定並鎖定。Workers 型別優先依實際設定使用 `wrangler types` 產生；前端、Workers 和 Node.js 工具分別設定適當型別環境。

## 3. 系統架構

```text
使用者
  ↓ Cloudflare Access：僅核准使用者
React + TypeScript 網站
  ↓ HTTPS
TypeScript Worker API
  ├─ D1：共用工單、同步狀態、加密的個人憑證
  ├─ Workers Secrets：憑證加密金鑰
  └─ Jira Cloud REST API：使用該使用者的 Jira 憑證同步

Jira4 SQLite ── 本機受控匯出／轉換 ──→ D1
```

第一版建議先以**一個由管理員設定的 Jira Cloud 網站**為範圍，避免將工單代碼與不同 Jira 網站混淆。是否需要支援多個 Jira 網站，應在實作前確認。

## 4. 安全與資料權限

- 以 Access 管理指定使用者，並保護正式、預覽及其他可能的部署入口；後端驗證 Access 身分，不信任用戶端自行提供的使用者 ID。
- 個人 API Key 僅以加密形式保存於 D1；加密金鑰以 Workers Secrets 管理，不寫入原始碼、瀏覽器儲存、日誌或版本控制。
- 使用者只能設定、更換或刪除自己的憑證；API 不回傳已保存的 Key。設計金鑰輪替、憑證撤銷及錯誤處理流程。
- 防範跨站請求、未授權 API 存取、注入與憑證外送；限制 Jira 連線目的地並避免透過重新導向洩露憑證。
- 共用資料庫**不會自動套用個人的 Jira 工單權限**。任何核准使用者都能看到共享範圍內的資料，即使其個人 Jira 帳號原本無權查看；在匯入和同步前須確認所有使用者與資料範圍。
- 加密不是管理員隔離：能管理應用程式及其金鑰的人仍可能取得或使用憑證，應限制 Cloudflare 管理權限。

## 5. 第一版功能

1. Rewolf 品牌介面，支援桌面與行動裝置。
2. 使用者登入後設定並驗證自己的 Jira 憑證。
3. 以專案、負責人、狀態及關鍵字篩選工單。
4. 顯示工單編號、關聯工單、摘要、狀態、更新時間及 Jira 連結。
5. 使用登入者的憑證手動同步，顯示同步時間、結果與錯誤。
6. 同步失敗或結果不完整時，不可將未取得的工單誤判為已刪除；重複同步不可產生重複工單。

第一版不包含工單編輯、留言、附件、工時或自動排程。Jira4 的自訂負責人欄位如何對應 Jira API，需在實作時確認；不能假設其等同 Jira 指派人。

## 6. 既有資料匯入

- 來源：`E:\Git\repository\Jira4\publish\jira4.sqlite3`；原始資料庫保持不變。
- 使用一致的唯讀快照，只選取經確認的工單欄位及必要關聯，轉換後匯入 D1。D1 不能直接讀取本機 SQLite 檔案。
- 不匯入憑證、個人筆記、留言、工時及其他未核准資料。
- 先使用測試資料驗證欄位轉換、重複匯入及查詢結果；實際匯入前確認共享範圍。
- 實際資料及匯出檔不加入版本控制，不公開或寫入日誌，完成後清理暫存檔。

## 7. 階段與驗收

1. **確認技術選型**：確認建議工具及單一 Jira 網站假設。
2. **初始化**：建立 TypeScript、React、Workers 和 D1 專案；加入 Logo 與基本介面。
3. **登入及安全**：設定 Access 白名單、驗證身分、保護所有部署入口與 API。
4. **資料與憑證**：建立 D1 結構、遷移與個人憑證加密管理。
5. **Jira 同步**：實作唯讀手動同步、分頁、去重與錯誤處理。
6. **工單查詢**：完成清單、搜尋、篩選與同步狀態。
7. **匯入與驗收**：先測試，再依核准範圍匯入；驗證登入、憑證隔離及工單共享行為。
8. **後續擴充**：依實際需求評估 Analytics、Cron、Queues、KV 與 R2。

完成前需通過型別檢查、相關單元及整合測試、主要瀏覽器流程，以及未登入、未授權、憑證錯誤與同步失敗等情境測試。

## 參考

- [Cloudflare Workers TypeScript](https://developers.cloudflare.com/workers/languages/typescript/)
- [Cloudflare Vite plugin](https://developers.cloudflare.com/workers/vite-plugin/)
- [Workers Vitest integration](https://developers.cloudflare.com/workers/testing/vitest-integration/)
- [Cloudflare Access JWT 驗證](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/)
- [D1 資料匯入](https://developers.cloudflare.com/d1/best-practices/import-export-data/)
- [Workers Secrets](https://developers.cloudflare.com/workers/configuration/secrets/)
