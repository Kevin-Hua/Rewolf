# Rewolf 實作進度

TDX／CWA 需求見 [tdx_plan.md](./tdx_plan.md)，Jira4 規劃見 [jira4_plan.md](./jira4_plan.md)。後續完成階段、調整計畫或遇到阻礙時更新本文件。

## 目前狀態

Jira4 已暫停；TDX／CWA 第一版已實作並以模擬資料測試。首頁和交通／氣象公開，雨量站對應距離上限為 10 公里。已透過 GitHub 部署至 Cloudflare Workers，並設定 TDX 與 CWA 生產環境憑證；真實 API 尚未全面驗收。

## TDX／CWA 規劃

- [x] 確認台鐵、公車、捷運、雨量及交通地點附近雨量的需求。
- [x] 規劃 Rewolf 首頁，作為 TDX、CWA 與未來專案的入口。
- [x] 規劃參考 TDX Web 的八種主題與瀏覽器偏好保存。
- [x] 建立獨立計畫：[tdx_plan.md](./tdx_plan.md)。
- [x] 確認服務範圍、公開權限及雨量站對應距離。
- [x] 建立首頁、專案導覽、八種主題與偏好保存。
- [x] 實作台鐵、公車、捷運、雨量查詢與附近雨量；使用 Workers Secrets 和近期快取。
- [x] 本機測試、型別檢查、正式建置與部署打包 dry run。
- [x] 以模擬資料驗證四類查詢和附近雨量互動；確認未設定憑證時顯示錯誤。
- [x] 建立不含憑證的 `.dev.vars.example` 本機設定範本。
- [x] 加入 Cloudflare Workers 與 GitHub 連線、自動部署及執行時機密設定說明。
- [x] 連接 GitHub `Kevin-Hua/Rewolf` 的 `main` 分支，完成首次 Cloudflare 建置與部署；首頁可公開存取，未設定 TDX 憑證時 API 回應 503。
- [x] 綁定自訂網域 `rewolf.36120312.xyz`，確認 HTTPS 首頁可存取。
- [x] 設定 TDX 和 CWA 執行時機密；正式網站的台鐵站點及雨量站 API 均已以真實資料回應。
- [x] 實作最多三組 TDX 備用憑證，於認證失敗或限流時依序切換；不完整的憑證組會明確報錯。
- [ ] 將備用憑證安全設定至 Cloudflare，部署後驗證真實故障切換及來源使用規範。
- [ ] 用真實憑證驗證 API 資料格式、來源額度及 Workers Free CPU 使用量。
- [ ] 設定公開 API 的限流與濫用防護，完成真實資料驗收。
- [ ] 更新 README：目前寫入權限遭拒，暫將使用與部署說明記錄於 TDX 計畫。

## Jira4 階段追蹤（暫停）

- [x] 整理第一版需求及 TypeScript 技術建議
- [ ] 確認技術選型與 Jira 網站範圍
- [ ] 初始化 TypeScript、React、Workers 和 D1
- [ ] 設定 Cloudflare Access 與存取保護
- [ ] 實作 D1 結構及個人 Jira 憑證加密管理
- [ ] 實作 Jira 唯讀手動同步
- [ ] 建立共用工單清單、搜尋與篩選
- [ ] 使用測試資料驗證匯入與安全性
- [ ] 確認範圍後匯入實際工單資料
- [ ] 測試、部署及驗收

## 已確認

- 使用 Rewolf Logo，第一個功能為 Jira 工單查詢。
- 指定使用者透過 Cloudflare Access 登入，各自保存 Jira API Key。
- 工單資料由所有核准使用者共享，並參考既有 Jira4 SQLite 資料庫。
- 前端與後端採用 TypeScript。
- 僅查看既有資料庫的資料表與欄位名稱；未讀取工單內容或修改資料庫。

## 待確認

- 確認建議的 React、Vite、Workers、D1 及測試工具組合。
- 確認第一版是否只需連接一個 Jira Cloud 網站。
- 部署時確認網域、Access 設定、使用者白名單及帳戶資源；不在本文件記錄憑證。
- 實際匯入前確認工單與欄位共享範圍，以及公司政策的具體限制。
