# 家總管

以 GitHub Pages 提供的靜態房務網站，包含空房與房屋資訊、退租點交、Firebase 同步設定及手機入口。房屋主檔在瀏覽器解鎖；退租紀錄先存本機，再透過 Firebase Authentication 與 Cloud Firestore 同步。網站沒有自建 API 伺服器。

## 架構與入口

| 檔案／介面 | 職責 |
| --- | --- |
| `index.html` | 功能入口與操作流程說明。 |
| `vacancy.html`、`checkout.html` | 房屋資訊、空房清單及退租點交。已完成點交會成為空房清單的來源。 |
| `house-core.js`／`HouseCore` | 設定與配對格式驗證、專案綁定、本機紀錄驗證、版本比較、合併及原子寫入。 |
| `cloud-sync.js`／`HouseCloud` | 共用 Firebase 初始化、登入、權限檢查、加解密、快照合併、交易寫入及同步狀態。 |
| `trusted-device.js`／`HouseTrusted` | 管理密碼導出金鑰、主檔解密，以及 IndexedDB 裝置信任。 |
| `app-session.js`／`HousePage` | 操作頁解鎖、清除畫面、跨頁鎖定；提供手機外殼傳入金鑰的介面。 |
| `sync-setup.html`、`sync-setup.js` | 連結專案、登入、解鎖同步、加密備份及配對連結。 |
| `mobile-login.html`、`mobile-login.js` | 匯入配對設定、帳號與管理密碼驗證，以及 iframe 工作區。 |
| `secure-data.js` | 既有加密房屋主檔 `HOUSE_VAULT`。 |

各頁共用相同的資料鍵與同步模組。`upload-local.html` 保留舊網址，會導向 `sync-setup.html#step3`，使用同一套比對及同步流程。

## 資料與同步規則

本機退租資料存於 localStorage 的 `house_ops_checkout_v1`，**快取仍是明文**。畫面鎖定不會加密或清除這份快取；雲端同步也不等同於額外備份。請在私人、具螢幕鎖定的瀏覽器環境使用。

- 本機新增、修改與刪除先保留為待同步資料。刪除使用 `__deleted: true` 標記，標記持續保留，避免舊裝置重新上傳已刪除的紀錄。
- 本機寫入使用 Web Locks，讀取最新資料與寫回都在同一個鎖內完成。不支援 Web Locks 的瀏覽器會停止寫入並提示更新。
- 同步只使用經伺服器確認、沒有尚待提交寫入的完整快照進行合併；快取快照不能用來判斷某筆資料在雲端不存在。
- 完整快照先解密及驗證，再修改本機。上傳透過 Firestore transaction 重新讀取同一筆遠端資料並比較版本；確認成功時，也不會覆蓋已更新的本機版本。
- 比較先使用 `updated_at`。時間相同時，刪除標記優先，再比較排序後的資料內容，使各裝置得到確定的相同結果。`_pending` 不參與內容比較。
- `updated_at` 取自用戶端時鐘；`nextTime` 保證本機同筆紀錄的新時間大於已知舊版。這不能消除不同裝置的時鐘偏差，也不是欄位層級的衝突合併。多裝置同時改同筆資料仍會選出單一版本，請保持裝置時間正確。
- 本機 JSON／紀錄格式損壞，或雲端解密、格式檢查失敗時，停止相關寫入並顯示錯誤。不要以清空本機資料或強制覆寫雲端作為修復方式；先保全原始資料，再由管理員檢查。

瀏覽器會綁定 Firebase 專案，避免把既有本機房務資料傳到其他專案。清除連線設定會保留本機資料及專案綁定；不同專案請使用獨立瀏覽器設定檔。

## 加密、密碼與裝置信任

保留既有 v1 加密協定：AES-GCM 256 位元金鑰，PBKDF2／SHA-256 導出金鑰，雲端金鑰使用 `housesystem-sync-v1|{projectId}` 作為 salt，迭代 250000 次。主檔使用自身的 salt、IV、迭代參數與 gzip 標記。每次雲端加密產生新的 12 位元組 IV，儲存 `v`、`iv`、`ct`。

房務內容經加密後才傳到 Firestore；文件 ID、更新時間、寫入 UID 等同步中繼資料仍可由獲授權的後端讀取者看見。Firebase 登入密碼與家總管管理密碼用途不同。所有使用同一份加密房務資料的裝置，需使用相同管理密碼；變更協定、salt 或密碼前必須規劃既有資料的重新加密與遷移。

信任裝置僅在 IndexedDB 保留不可匯出的 `CryptoKey` 與專案資訊，不保留管理密碼；讀取舊版信任資料時會移除舊密碼封裝欄位。手動鎖定會停止同步、清除頁面記憶體中的解鎖狀態並通知同來源頁面，下次需再次輸入管理密碼。取消信任會刪除保存的金鑰。

此網站及其原始碼是公開內容。不要提交真實登入密碼、管理密碼、Service Account 私鑰或解密後的房務資料。Firebase Web App 四個連線欄位屬於公開設定；存取控制依靠 Authentication 與 Firestore 規則。配對連結的 fragment 包含公開設定與 Email，不包含密碼、解鎖金鑰或房務紀錄。

## 手機管理員自動登入與其他裝置唯讀（2026-11-11）

- 管理員 Email 已指定為 `handsomeboy784@gmail.com`。必須先在 Firebase Authentication 建立同一帳號、驗證 Email 並完成正常登入，程式碼設定不能取代身分驗證。
- 在手機空房頁輸入管理員帳號與 Firebase 密碼，勾選「記住這台裝置」。成功後由 Firebase Auth 的 `browserLocalPersistence` 安全保存此瀏覽器工作階段，其他瀏覽器不會因此登入；網站不會保存 Firebase 密碼。
- 同一手機同一瀏覽器下次開啟網站，Firebase 嘗試自動恢復工作階段；房務主檔仍需使用管理密碼解鎖，或使用該瀏覽器先前已存入 IndexedDB 的加密金鑰。清除網站資料、登出或瀏覽器限制儲存時需重新登入。
- 其他裝置使用授權會員帳號，新的 `housesystem_ops_edits` 集合是會員唯讀、已驗證管理員可寫；網站不以 Email 預填或按鈕隱藏取代 Firestore 權限驗證。
- 權限以已驗證 Firebase **帳號**判斷，不是硬體綁定；若其他裝置也使用管理員帳號驗證成功，仍可編輯。需要真正單一手機白名單須額外設計可由伺服器驗證的裝置憑證。
- GitHub Pages 靜態檔案更新不會自動建立 Firebase 管理員帳號，也不代表已部署 Firebase 規則。管理者須在 Firebase 後台完成專案連線及規則發布後，才可確認跨裝置同步。

## 第一次設定 Firebase

以下工作需要管理員在 Firebase Console 完成，發布 Pages 不會自動完成：

1. 建立或選擇 Firebase 專案，新增網頁應用程式，取得 `apiKey`、`authDomain`、`projectId`、`appId`。
2. 在 Authentication 開啟 Email/Password，建立供各裝置登入的帳號，並確認部署網域的相關設定。
3. 建立 Cloud Firestore，檢查並發布儲存庫的 `firestore.rules`。
4. `handsomeboy784@gmail.com` 是內建指定管理員；該 Firebase 帳號必須完成 Email 驗證。其他帳號仍需由管理員建立 `housesystem_members/{UID}` 文件。
5. 回到設定頁檢查讀取權限、輸入家總管管理密碼並完成同步，確認後產生手機配對連結。

目前規則授予已驗證的 `handsomeboy784@gmail.com` 及會員文件存在的帳號共享 `housesystem_checkouts` 集合讀寫權限，前端不能自行新增會員。`enabled` 欄位本身不會停用帳號的存取權；停用資格需管理員移除會員文件，或另行設計並發布對應規則。

**GitHub Pages 部署只更新靜態網站，不會更新既有 Firebase 專案的 Authentication 設定、會員資料或 Firestore rules。** 儲存庫內有規則檔案，也不代表正式專案已套用；正式登入與讀寫權限仍需在目標專案確認。

## 明德退款帳號的直接顯示與跨裝置保護

- 「明德2D」與「明德3B」的完整銀行帳號不放入公開 GitHub 程式碼。管理員解鎖後，系統會先從裝置既有的加密資料載入，再嘗試透過 Firebase Authentication + Cloud Firestore 讀取同一組使用管理金鑰加密的帳號資料
- 已連結相同 Firebase 專案、以具有存取權的 Firebase 帳號登入、並使用相同家總管管理密碼的裝置，可在退租紀錄與每週帳務頁直接看到完整銀行帳號；不再需要「加密同步碼」
- 首次寫入時，若當前裝置已經透過退租頁的「加密儲存」保存帳號，且已登入 Firebase，解鎖就會嘗試自動上傳加密資料。管理員在任一裝置儲存新帳號時也會嘗試更新加密雲端資料，之後的裝置可自動讀取
- 若 Firebase 尚未設定、尚未登入或讀寫失敗，則會保留既有本機帳號，不會把明文寫進靜態網站。初次上傳需管理員在具登入權限的裝置完成一次帳號儲存；GitHub Pages 的部署本身不能代替登入並寫入 Firestore
- Cloud Firestore 文件位於既有有會員權限檢查的 `housesystem_checkouts/finance-mingde-refunds-v1`，`type=finance-accounts-v1`，其中帳號經 AES-GCM 使用管理員主檔金鑰加密，雲端 checkout 資料同步會忽略此類文件。請勿直接修改密文或在 Firebase 中儲存明文
- 銀行帳號受管理密碼與 Firebase 權限共同保護。不同裝置要先有相同的 Firebase 連線設定與授權登入；如果要真正免 Firebase 帳號登入，需專用服務端認證機制，不能只使用公開的 GitHub Pages

## 每週帳務與管理費收據

在「每週帳務 → 管理費」可依物件名稱搜尋，或點「未附收據」找出最近一期還沒附檔的物件。已同步的管理員可以從物件的收據按鈕補傳，或在新增、編輯時同時儲存費用和收據。主管解鎖後可查看及下載。管理費不會自動改變待付款或備用金餘額。

每次可選一個檔案，同一期可多次上傳。支援 20 MB 以內的照片和 2 MB 以內的 PDF。瀏覽器會把照片轉成最長邊 2200 像素、最多 500 KiB 的 JPEG，HEIC 及 HEIF 須由裝置支援解碼。PDF 保留原檔。請另外保留原始收據。

初始管理費來自加密的 `management-fees-secure.js`。每張收據都保留上傳時的物件、金額、繳費週期和已繳年月。以物件 ID 關聯，之後修改月份不會把舊收據轉到新月份。

收據索引和檔案都沿用房務金鑰及 Firestore 的 `housesystem_ops_edits` 權限。每份檔案以 60 KiB 分段，各自加密，並在同一批次寫入索引及必要的管理費異動。檔案分段的 `clientUpdatedAt` 使用保留值 `~blob-v1`。清單訂閱排除這些分段，使用者選取收據後才讀取並驗證檔案。請勿將實際收據或解密後的房務資料放進公開網站或測試檔。

## 開發、驗證與部署

使用 Node.js 24 與 npm，與 GitHub Actions 環境保持一致。在儲存庫目錄執行：

```sh
npm ci
npm test
npx playwright install --with-deps chromium
npm run test:browser
npm run build
```

`npm test` 執行核心資料規則測試，以及 JavaScript 語法與本機資源連結檢查。`npm run test:browser` 使用 Playwright 驗證瀏覽器流程；Windows 預設使用標準路徑的 Google Chrome，可用 `CHROME_PATH` 指定執行檔。其他平台使用 Playwright 安裝的 Chromium。

瀏覽器測試以合成主檔、測試帳密和合成 Firebase adapter 模擬登入、權限、快照及交易，不連線操作真實房務後端。通過測試代表這些模擬條件下的流程通過，**不代表已驗證正式 Firebase 專案、正式帳號或已部署的安全規則**。

`npm run build` 將明確列出的前端執行檔複製到 `_site`，並產生 `.nojekyll` 與包含版本及提交識別的 `release.json`。新增前端資源時，要同步更新 `scripts/build.mjs` 的檔案清單。

`.github/workflows/deploy.yml` 在 `main` 收到 push 或手動觸發時，先執行 `validate`：安裝依賴、核心檢查、瀏覽器測試、建置及上傳 Pages artifact。`deploy` 依賴 `validate` 成功後才發布。GitHub 儲存庫的 Pages 來源需使用 GitHub Actions；實際發布是否成功，以該次工作流程與站上的 `release.json` 為準。

若要讓同一個工作流程自動發布 Firestore 規則，請在 GitHub 儲存庫設定 `FIREBASE_PROJECT_ID` repository variable，以及內容為 Firebase service-account JSON 的 `FIREBASE_SERVICE_ACCOUNT` repository secret。兩者缺一時，Pages 仍會部署，但規則工作會略過；本專案不把憑證提交到 Git。
