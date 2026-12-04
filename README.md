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

部署時必須將 CWA API Key 設定為 Cloudflare Worker secret `CWA_API_KEY`：

```powershell
npx wrangler secret put CWA_API_KEY
```

在 ChatGPT 的 Actions 設定中輸入 `/openapi.json` 的完整網址即可匯入。API 不需要使用者或 ChatGPT 提供 API Key；部署端的 CWA 憑證不會出現在 OpenAPI 或 API 回應中。

資料來源：中央氣象署自動雨量站開放資料。