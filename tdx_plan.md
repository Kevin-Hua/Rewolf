# Rewolf：TDX 與 CWA 整合計畫

> 實作進度見 [progress.md](./progress.md)。Jira4 計畫仍暫停，見 [jira4_plan.md](./jira4_plan.md)。

## 目標與已確認需求

參考現有 TDX Web，使用 TDX 與中央氣象署（CWA）API 收集並整合資料，在 Rewolf 網站顯示：

- 台鐵班次與即時資訊。
- 公車路線與預估到站。
- 捷運即時資訊。
- 雨量觀測。
- 提供獨立交通／雨量頁面，並在交通查詢中顯示相關地點的雨量。
- 第一版只需暫存近期資料，不建立長期歷史資料庫。
- 首頁與 TDX／CWA 公開；未來 Jira4 另外保護。
- 參考既有台鐵與公車範圍，以及 TRTC／KRTC 捷運；附近雨量站最遠 10 公里。

## Rewolf 首頁與專案導覽

建立 Rewolf 首頁，以專案卡片或導覽連結進入不同功能：

- **TDX 交通**：台鐵、公車與捷運查詢。
- **CWA 氣象**：雨量站與雨量觀測查詢。
- **未來專案**：保留擴充空間；Jira4 仍維持暫停，不在第一版實作。

TDX 查詢頁仍可顯示相關地點的 CWA 雨量；首頁作為入口，不需要重複顯示所有即時資料。

## 主題選擇

參考 TDX Web 的八種深淺、冷暖主題，在 Rewolf 首頁與各專案頁提供一致的主題選擇：

- 深色：Midnight Ember、Charcoal Amber、Deep Ocean、Slate Frost。
- 淺色：Dawn Sand、Cream Paper、Sky Mist、Arctic Snow。
- 預設參考現有的 Deep Ocean；使用者可隨時切換。
- 將選擇保存在瀏覽器，重新整理及切換頁面後維持；不同裝置不自動同步。
- 確保主題選擇支援鍵盤操作、清楚標示目前選擇，並檢查文字及狀態顏色對比。

## 既有專案參考

參考來源為 `E:\Git\GitHub\Kindway\TDX_Web\`。其現有後端使用 Python Flask；Rewolf 延續網站計畫，以 TypeScript 重新實作，不直接假設 Flask 或本機磁碟快取能在 Workers 原樣運作。

已確認的參考功能：

- 台鐵：站點、班次、指定日期、即時看板、列車資訊及票價。
- 公車：縣市、路線搜尋、站序及預估到站。
- 捷運：現有即時看板支援 TRTC、KRTC；其他業者需另行確認 API 和資料可用性。
- CWA：自動雨量站資料，現有專案使用資料集 `O-A0002-001`。

實作時須重新確認 TDX／CWA 資料格式、授權方式、供應狀態、使用條款及最新額度；上述項目是參考功能，不保證外部服務始終提供即時資料。

## 建議技術

| 層面 | 技術 | 用途 |
|---|---|---|
| 前端 | TypeScript、React、HTML、CSS | 交通及雨量頁面、查詢與整合顯示 |
| 後端 | TypeScript、Cloudflare Workers | 呼叫 API、資料轉換、錯誤處理及快取 |
| 建置 | Node.js、npm、Vite、Cloudflare Vite plugin、Wrangler | 開發、型別檢查及部署 |
| 認證 | Workers Secrets | 保存 TDX 憑證及 CWA API Key，不傳送至瀏覽器 |
| 快取 | Workers Cache API；視需要評估 KV | 暫存近期的站點、班表、即時資訊及雨量 |
| 測試 | Vitest、Workers Vitest integration、Playwright | 測試資料轉換、錯誤、快取及介面 |

Worker 使用 HTTPS 向 TDX 取得及更新 OAuth2 token，再呼叫交通資料 API；CWA 金鑰只由後端使用。不得把任何金鑰寫入程式碼、前端、版本控制或日誌，也不讀取或複製既有專案的 `.env`。

TDX 支援主要憑證及最多三組備用憑證。每次來源請求優先使用主要組，遇到認證拒絕或 HTTP 429 時依序嘗試已設定的備用組；其他來源錯誤不切換。所有可用組皆失敗時回傳明確錯誤，每次新請求仍先嘗試主要組。各組 token 快取是 Worker 執行個體局部狀態，並非全域共享或全域限流。使用備用憑證必須符合 TDX 帳戶與 API 使用規範，不應用於繞過服務限制。

既有 CWA 程式有停用 TLS 憑證驗證的寫法；新系統**不得沿用**，必須驗證 TLS，連線失敗時明確顯示錯誤。

## 資料流程與快取

```text
使用者 → React 網站 → Workers API
                       ├─ 近期資料快取
                       ├─ TDX：台鐵、公車、捷運
                       └─ CWA：雨量站觀測
```

- 優先按使用者查詢或需求更新資料，不預設長期保存；第一版不依賴排程。
- 依來源更新頻率分別設計站點、班表、到站和雨量快取時間；實際 TTL 及可接受的過期時間在實作前確認，不將建議值當成即時資料。
- Cloudflare Cache API 的資料以資料中心為範圍，不是全球共享快取，也不能視為全域鎖。設計時須考慮快取失效及多地同時向來源請求。
- TDX 憑證、token 期限及各 API 速率限制須依實際帳戶和官方文件確認；避免多使用者造成不受控的來源請求，並在限流時顯示明確提示。
- 第一版來源失敗時明確顯示錯誤，不提供過期快取備援；如日後加入備援，須明確標示資料時間與過期狀態。
- 不預設部署付費服務；實作前驗證 Workers Free 的 CPU、子請求和來源 API 限制是否足夠。

## 畫面與資料整合

### 台鐵

查詢起訖站、日期、班次與即時狀態；以可取得的車站位置提供附近雨量。票價和列車詳情列為參考功能，是否納入第一版需確認。

### 公車

依縣市搜尋路線，精確篩選所選路線，並以子路線選單分別顯示站序、方向與預估到站；以選取站牌位置提供附近雨量。TDX 未提供子路線識別的到站資訊時，依路線、方向與站牌配對並標示其可能不屬於所選子路線。可用縣市及更新頻率依 TDX 資料而定。

### 捷運

依業者與車站查詢即時看板；初始參考 TRTC、KRTC。以選取車站位置提供附近雨量。

### 雨量

可獨立選擇雨量站，顯示觀測時間、近期及累積雨量；以 CWA 實際回應欄位為準，清楚區分觀測值與預報。

### 交通地點與雨量站對應

- 優先使用可靠座標對應，顯示所用雨量站、距離及觀測時間；最大距離為 10 公里。
- 找不到合理對應或資料過期時，顯示「無可用的附近雨量資料」，不猜測、不誤稱為車站實測雨量。
- 站點對應可參考原專案，但不得僅因站名相似就假定位置相同。

## 階段與驗收

1. **確認範圍**：確認站點／縣市、頁面細節、資料更新時間、雨量站對應規則及公開或登入權限。
2. **初始化**：建立 TypeScript、React 和 Workers 專案；設定必要機密及本機測試方式。
3. **資料來源**：實作 TDX 認證、CWA 請求、驗證及資料轉換。
4. **快取與限流**：測試快取失效、多次請求、來源限流、錯誤及過期資料提示。
5. **首頁與專案頁面**：建立 Rewolf 首頁、專案導覽與主題選擇，完成台鐵、公車、捷運、雨量查詢，以及交通地點的附近雨量。
6. **驗證與部署**：以測試資料驗證各來源和整合行為；在設定好憑證後測試真實 API，再評估免費額度並部署。

驗收須包含：四種資料正常顯示、資料來源和時間清楚、查詢參數安全、憑證不外洩、來源失敗及限流有提示、無對應雨量站時不產生誤導資訊。

## 待確認

- 第一版站點、路線快取分別為 24 小時、1 小時；即時看板、公車到站為 1 分鐘，台鐵班表為 5 分鐘，雨量為 10 分鐘。來源中斷時不提供過期資料；後續仍需確認可接受的更新與過期時間。
- 是否需要票價、列車詳情、站點收藏與捷運首末班資訊。
- TDX／CWA 帳戶憑證、API 額度及資料使用條款；不要在聊天或文件中提供憑證。

## 第一版本機執行與部署

需要符合套件要求的 Node.js 和 npm，使用 `npm ci` 安裝相依套件。依 TDX 和 CWA 平台的流程申請憑證，將 `.dev.vars.example` 複製為專案根目錄下不納入版本控制的 `.dev.vars`，再填入憑證：

```dotenv
TDX_CLIENT_ID="填入自己的 Client ID"
TDX_CLIENT_SECRET="填入自己的 Client Secret"
TDX_CLIENT_ID_1=""
TDX_CLIENT_SECRET_1=""
TDX_CLIENT_ID_2=""
TDX_CLIENT_SECRET_2=""
TDX_CLIENT_ID_3=""
TDX_CLIENT_SECRET_3=""
CWA_API_KEY="填入自己的 API Key"
```

備用組可保持空白；如設定其中一項，必須同時設定同組 ID 和 Secret，否則 TDX 查詢會顯示設定錯誤，即使已有快取也不例外。正式環境在 Cloudflare Worker 的 **Settings → Variables & Secrets** 將需要的每組 ID 和 Secret 都設為 Secret；不使用的組無須新增。預覽環境有獨立的機密設定。

不要提交、分享或記錄實際憑證。執行 `npm run dev` 啟動網站；未設定相應憑證時，相關查詢會顯示錯誤。`npm test` 執行測試，`npm run build` 執行型別檢查及正式建置，`npm run preview` 預覽建置結果。

### 透過 GitHub 自動部署

1. 將專案推送至自己的 GitHub 儲存庫；確認 `.dev.vars` 和實際憑證沒有提交。
2. 在 Cloudflare 控制台選擇 **Workers & Pages → Create application → GitHub**，授權 Cloudflare 存取此儲存庫，並選擇要連接的儲存庫。
3. 設定正式部署分支、根目錄及以下命令：
   - Worker 名稱：`kvh-rewolf`，須與 `wrangler.jsonc` 的 `name` 一致。
   - Root directory：儲存庫根目錄（留空）。
   - Build command：`npm run build`。
   - Deploy command：`npx wrangler deploy`。不要使用 `npm run deploy` 作為這裡的部署命令，因為該指令也會建置，造成重複建置。
4. 選擇 **Save and Deploy**。先確認實際暴露範圍並設定 `/api/*` 限流及濫用防護，再在 Worker 的 **Settings → Variables & Secrets** 新增 `TDX_CLIENT_ID`、`TDX_CLIENT_SECRET` 和 `CWA_API_KEY`，並以 Secret 類型保存。它們是 Worker 執行時的機密，不是 Build variables；不需將本機 `.dev.vars` 上傳。
5. 確認部署紀錄和測試結果。之後推送到正式分支會觸發自動建置及部署；其他分支的預覽設定依 Cloudflare 專案設定而定。如連接現有 Worker，改由該 Worker 的 **Settings → Builds → Connect** 選擇儲存庫。

首次部署後網站可能已可透過 `workers.dev` 存取；先確認實際暴露範圍並設定 `/api/*` 限流及濫用防護，再設定正式憑證或對外分享。Workers Builds 免費方案目前每月提供 3,000 分鐘建置時間；Worker 執行額度另計，實際額度以 [Cloudflare 文件](https://developers.cloudflare.com/workers/ci-cd/builds/limits-and-pricing/)為準。

### 手動部署（替代方式）

1. 在 Cloudflare 帳戶確認 Workers Free、部署網域與各服務的最新額度；建立帳戶或啟用功能的要求以 Cloudflare 當時規定為準。
2. 透過 `npx wrangler login` 登入自己的帳戶。分別執行 `npx wrangler secret put TDX_CLIENT_ID`、`npx wrangler secret put TDX_CLIENT_SECRET`、`npx wrangler secret put CWA_API_KEY`，依互動提示安全輸入值，不要寫在指令或版本控制中。
3. 執行 `npm run deploy`；此指令先建置，再透過 Wrangler 部署 Worker 與靜態網站。部署前可使用 `npm run build` 和 `npx wrangler deploy --dry-run` 檢查打包結果。
4. 在公開部署前，依實際流量、網域和 Cloudflare 方案設定適當的 `/api/*` 限流與濫用防護，並確認 TDX／CWA 帳戶限制；監控使用量和錯誤後再開放使用。

第一版只使用 Workers 與靜態資產，不需要 D1、KV、R2、Queues 或排程。免費方案有請求、CPU 等限制，不保證所有流量均免費；升級、額外產品或超額可能產生成本。Workers Cache API 是資料中心局部快取，不是全域快取或限流機制；快取失效及多地請求仍可能增加上游流量。

網站已部署，台鐵站點及雨量站 API 已以真實憑證取得資料；其他資料來源、備用憑證切換及免費方案 CPU／額度仍需實際驗證，不能保證正式服務可用。

## 官方參考

- [Cloudflare Cache API](https://developers.cloudflare.com/workers/runtime-apis/cache/)
- [Cloudflare Workers 限制](https://developers.cloudflare.com/workers/platform/limits/)
- [Workers Secrets](https://developers.cloudflare.com/workers/configuration/secrets/)
- [Workers Builds 與 Git 整合](https://developers.cloudflare.com/workers/ci-cd/builds/)
- [Workers Builds 設定](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/)
- [TDX 運輸資料流通服務平臺](https://tdx.transportdata.tw/)
- [中央氣象署開放資料](https://opendata.cwa.gov.tw/)
