# Rewolf

首頁提供交通、雨量與新聞導覽；`/knews` 會轉址至 [KNEWS](https://kevin-hua.github.io/KNEWS/)。

## ChatGPT Actions 雨量 API

- OpenAPI：`https://rewolf.36120312.xyz/openapi.json`
- JSON 下載端點：`GET https://rewolf.36120312.xyz/api/chatgpt/rain`
- 快取：CWA 回應每 10 分鐘更新一次；快取未過期時不會呼叫 CWA。
- 回應包含所有可用雨量站、資料取得時間、快取到期時間、站點數量與快取命中狀態。
- 下載檔名：`taiwan-rain-status.json`

部署時必須將 CWA API Key 設定為 Cloudflare Worker secret `CWA_API_KEY`：

```powershell
npx wrangler secret put CWA_API_KEY
```

在 ChatGPT 的 Actions 設定中輸入 `/openapi.json` 的完整網址即可匯入。API 不需要使用者或 ChatGPT 提供 API Key；部署端的 CWA 憑證不會出現在 OpenAPI 或 API 回應中。

資料來源：中央氣象署自動雨量站開放資料。