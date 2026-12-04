# Rewolf

首頁提供交通、雨量與新聞導覽；`/knews` 會轉址至 [KNEWS](https://kevin-hua.github.io/KNEWS/)。

## ChatGPT Actions 雨量 API

- OpenAPI：`https://rewolf.36120312.xyz/openapi.json`
- JSON 下載端點：`GET https://rewolf.36120312.xyz/api/chatgpt/rain`
- 快取：CWA 回應每 10 分鐘更新一次；快取未過期時不會呼叫 CWA。
- 回應包含所有可用雨量站、資料取得時間、快取到期時間、站點數量與快取命中狀態。
- 下載檔名：`taiwan-rain-status.json`

### 單一雨量站查詢

在網址加上 `stationID`，只回傳指定雨量站的資料，例如臺北站：

```text
https://rewolf.36120312.xyz/api/chatgpt/rain?stationID=466920
```

```powershell
curl.exe "https://rewolf.36120312.xyz/api/chatgpt/rain?stationID=466920"
```

- `stationID` 區分大小寫，須與 CWA 測站代碼完全相符。
- 單站查詢直接顯示 JSON，不強制下載；`data` 保持陣列格式，成功時只有一筆，`stationCount` 為 `1`。
- 各站查詢與完整下載共用同一份 10 分鐘快取，先檢查快取，再篩選測站，不會為每個測站重新呼叫 CWA。
- 未指定 `stationID` 時保留原本的所有站點 JSON 下載。
- 代碼格式無效、空白或重複指定時回傳 `400`；找不到測站時回傳 `404`。錯誤回應不快取。
- ChatGPT Actions 請指定 `stationID`，避免完整資料超過回應大小限制。更新後請重新匯入 OpenAPI，讓 Actions 取得此參數。
- `fetchedAt` / `expiresAt` 是快取時間；各站實際觀測時間請看 `observedAt`。

### 全部測站雨量（一般 ChatGPT 對話建議使用）

一個純 ASCII 網址即可取得所有測站的精簡雨量文字，不需要先查代碼或開啟第二個網址：

```text
https://rewolf.36120312.xyz/api/chatgpt/rain/all
```

```powershell
curl.exe "https://rewolf.36120312.xyz/api/chatgpt/rain/all"
```

- 回應為 `text/plain; charset=utf-8`，前兩行為說明與 `fetchedAt`、`expiresAt`、`stations` 數量，之後為 CSV：`id,name,area,time,10min,1hr,24hr`。
- `area` 為縣市加鄉鎮市區，`time` 為臺灣時間 `HH:MM`，雨量單位 mm，`-` 表示無資料。
- 約 1,300 多站、約 4 萬字元，低於 ChatGPT 單頁讀取上限；與其他雨量端點共用 10 分鐘快取。
- ChatGPT 網頁工具不會開啟自行組合的網址，也常拒絕開啟回應中出現的連結（例如 `rainUrl`、`next`），但使用者貼上的網址可正常讀取。因此一般對話請貼上此網址，讓 ChatGPT 在同一頁內依名稱找到測站。

### 雨量站目錄（不需要代碼或中文網址）

從第一頁開始列出測站，無須先知道測站代碼或搜尋字：

```text
https://rewolf.36120312.xyz/api/chatgpt/rain/stations?page=1
```

```powershell
curl.exe "https://rewolf.36120312.xyz/api/chatgpt/rain/stations?page=1"
```

- 不帶 `q` 時列出所有測站；不帶 `page` 時預設第一頁。
- 每頁最多 50 筆，包含 `id`、`name`、`county`、`town` 與 `rainUrl`，不強制下載。
- `rainUrl` 是該測站單站雨量的完整網址。ChatGPT 網頁工具通常只開啟使用者貼上或已讀取頁面中出現的網址，自行組合的網址（例如自行替換 `stationID`）會在送出前被拒絕（`Internal Error` / `not accessible via this tool`，Worker Logs 無紀錄）。請讓 ChatGPT 直接開啟回應中的 `rainUrl`，不要自行組合網址。
- 回應包含 `page`、`pageSize`、`totalPages`、`totalMatches` 與 `next`。依照 `next` 的完整網址讀取下一頁，直到找到測站或 `next` 為 `null`，不必猜測搜尋字或代碼。
- `page` 須為正整數且不可重複指定。超過最後一頁時回傳 `200`、空的 `stations` 與 `next: null`。
- 所有頁面共用 10 分鐘快取，與單站雨量、搜尋及完整下載共用來源資料。若分頁期間 `fetchedAt` 改變，請從第一頁重新讀取，避免混用不同批資料。
- 一般 ChatGPT 對話仍需提供目錄網址；網站有 OpenAPI 不代表普通對話會自動發現或使用 API。

### 搜尋雨量站代碼

不知道測站代碼時，先用名稱、縣市、鄉鎮市區或部分代碼搜尋：

```text
https://rewolf.36120312.xyz/api/chatgpt/rain/stations?q=臺北
```

```powershell
curl.exe --get --data-urlencode "q=臺北" "https://rewolf.36120312.xyz/api/chatgpt/rain/stations"
```

- `q` 為選填；提供時，去除前後空白後長度須為 1 至 80 字元，不可重複指定或包含控制字元。省略則使用完整目錄模式，`q=` 仍視為無效輸入。
- 以部分字串比對，英文字母不區分大小寫，`台` 與 `臺` 視為相同；回傳的原始代碼不變。
- 搜尋結果也支援 `page`，`next` 會保留 `q`。`totalMatches` 為符合條件的總筆數；`truncated: true` 表示本頁並未包含所有結果，是否還有下一頁請以 `next` 為準。
- 沒有符合測站時回傳 `200` 與空陣列；輸入無效時回傳 `400`。
- 搜尋、單站雨量與完整下載共用同一份 10 分鐘快取，搜尋結果不會覆蓋完整資料。

ChatGPT Actions 重新匯入 OpenAPI 後，可先呼叫 `searchTaiwanRainStations`（不帶 `q`、`page=1`）讀取目錄，也可提供 `q` 搜尋。再將選定測站的 `id` 傳給 `getTaiwanRainStatus` 的 `stationID`。多個測站符合時應先依名稱與行政區確認，不要猜測代碼或將測站雨量當成整個城市的實測值。

測試提示詞（一般 ChatGPT 對話）：

> 請用網頁工具開啟 https://rewolf.36120312.xyz/api/chatgpt/rain/all ，在內容中找到名稱為「麥寮」的測站（若有多站相符請全部列出），回報測站代碼、行政區、觀測時間與過去 10 分鐘、1 小時、24 小時累積雨量。不要開啟其他網址，無法取得資料時請說明錯誤，不要猜測。

目錄與 rainUrl 流程（適用可開啟回應連結的用戶端）：

> 請用網頁工具開啟 https://rewolf.36120312.xyz/api/chatgpt/rain/stations?page=1 ，不要自行猜測搜尋參數或代碼。如本頁未找到，依照回應的 next 網址讀取下一頁，直到找到名稱完全為「臺北」的測站，再原樣開啟該站的 rainUrl（不要自行組合或修改網址）。請列出測站代碼、行政區、觀測時間與過去 10 分鐘、1 小時、24 小時累積雨量；無法取得資料時請說明錯誤，不要猜測。

部署時必須將 CWA API Key 設定為 Cloudflare Worker secret `CWA_API_KEY`：

```powershell
npx wrangler secret put CWA_API_KEY
```

在 ChatGPT 的 Actions 設定中輸入 `/openapi.json` 的完整網址即可匯入。API 不需要使用者或 ChatGPT 提供 API Key；部署端的 CWA 憑證不會出現在 OpenAPI 或 API 回應中。

### 連線測試端點

```text
https://kvh-rewolf.kindway-4be.workers.dev/api/ping
```

固定回傳 `{"status":"ok","source":"cloudflare-worker"}`，不查快取、不呼叫外部 API，並以 `Cache-Control: no-store` 回應；會忽略 query 參數，可加上 `diagnostic=標記` 方便在 Worker Logs 中比對。若 ChatGPT 讀取失敗且 Worker Logs 沒有對應紀錄，表示請求未到達 Worker。`wrangler.jsonc` 已啟用 Workers Logs，避免部署時關閉儀表板上的日誌設定。

資料來源：中央氣象署自動雨量站開放資料。