# jp-us-screener

美股和日股的收市後股票篩選器。Python 計算 ADX、Pullback、Squeeze On、Turtle Soup Plus One、Weak ADX 和 Young Trend。繁體中文介面可以切換市場和交易日，查看代號、名稱、成交量及 SCTR。指數名單：美股 Russell 1000、日股 TOPIX 500。

[開啟線上版收市掃描](https://nick-l-wh.github.io/jp-us-screener/)。這個分支的已公布掃描是美國 2026-11-25、日本 2026-11-26。線上版要等這個分支合併進 `main` 才會換成這一份；合併前網站仍是 2026-11-20。若這個瀏覽器已有更後的交易日，則顯示該日。仍可在「資料工具」匯入快照。

## 本機使用

使用 Python 3.11 以上版本及 Node.js 22。在專案根目錄執行以下命令。

```sh
python -m pip install -e ".[dev]"
cd web
npm ci
npm run dev
```

在「資料工具」匯入 Python 產生的快照 JSON。瀏覽器為美股和日股各自保留最近 15 個交易日，按交易日期排序。同一市場同日匯入修訂版會更新該日記錄。沒有更後的交易日時，頁面顯示網站最近公布的美日交易日。2026-11-20 的舊快照仍留在 `snapshot-2026-11-20.json`，那一份是改規則之前的計算。2026-11-26 起，美股宇宙是 Russell 1000，日股宇宙是 TOPIX 500（Core30、Large70、Mid400）。

## 計算快照

以下命令在專案根目錄執行。第一行產生 CSV 範本。將自己的行情、股票名單及市值資料另存到 `data/` 後，執行第二行。

```sh
python -m jp_us_screener templates --dir data/templates
python -m jp_us_screener compute --ohlcv data/ohlcv.csv --universe data/universe.csv --marketcap data/marketcap.csv --out snapshots/latest.json
```

股票名單須標明市場和證券類型，以排除 ETF。公布用的名單在 `universes/`：美股讀 iShares IWB 持股裡的權益證券，日股讀 TOPIX 500 的 `code`、`name` 和 manifest 指定的系列欄。換名單時替換 CSV，並改 `universes/manifest.json` 的 `file`、`as_of`，日股再改 `size_column`。解析器不按市值剔除。日股 Turtle Soup Plus One 要求收市價大於 500 日圓。Squeeze 與 Weak ADX 沒有市值條件。三個含未分組 OR 的原公式仍按「大型或中型欄位」再加其餘條件執行；公布時整份指數寫進同一個排名池，讓 `SCTR.large` 覆蓋整份名單，沒有另設中型市值族群。

## 測試及離線版

```sh
python -m pytest
cd web
npm test
npm run build
python standalone.py ../screener.html
```

用瀏覽器開啟產生的 HTML 即可在離線環境匯入快照。公開目錄以 `latest.json` 指向最近掃描。網站發布候選股圖表所需的行情，原始價格 CSV 保存在本機。

## 每日更新

所有時間均為香港時間。Asia Breadth MM 平日約 17:00 更新港股、日股及澳股，星期六沿用星期五日股檔。星期一至六 06:15 更新美股，約需 40 分鐘，成功保持安靜，失敗在 Asia Breadth MM 對話回報。

Grok Bot 星期一至六約 08:00（07:45–08:15）取得 Asia Breadth MM 的最新已收市 CSV。星期日沒有自動更新。每日掃描入口在專案根目錄執行。

```sh
python -m pip install -e .
python -m jp_us_screener update --prices-dir /path/to/asia-breadth-prices
```

日線 CSV 欄位為 `Date, Open, High, Low, Close, AdjClose, Volume`，可附 `AdjOpen, AdjHigh, AdjLow`。支援 `us/` 與 `jp/` 目錄。這個入口以 CSV 為來源，兩個市場分別以已完成的實際交易日驗證。資料遲到時沿用該市場的已公布結果，其他市場有新時段仍可公布。補跑會沿用仍然較新的已公布市場。若兩邊均無新時段，不重發。驗證失敗時保留上一份有效結果。

Python 會在 `web/public/data/workbench/<snapshot_id>/` 產生 `signals.json` 和每隻候選的 `charts/<market>/<ticker>.json`，並核對收市價、成交量和交易日。瀏覽器使用這些 JSON 顯示圖表和候選。若對應 OHLCV 尚未發布，工作台可顯示同一快照內已有的收市價序列。要補齊已發布快照的完整日 K，可使用原本的 Asia Breadth MM CSV：

```sh
python -m jp_us_screener charts --snapshot web/public/data/latest.json --prices-dir /path/to/asia-breadth-prices
```

`published` 表示本地資料已寫入。只有通過驗證並推送到 GitHub 的結果會由 Pages 發布。發布後核對公開 `latest.json` 和 `publication.json` 的版本及美日交易日，再將 US scan 和 JP scan CSV 交給 Futu bot。交接只包含數據。

截至 2026-12-05（香港時間），用同一美股交易日比較網站 ADX 與 StockCharts 的完整名單及 Russell 1000 交集。2026-12-06 起的首次日常掃描交簡短總結，之後停止這個對比。日常只回報新數據日期、網站連結、重要覆蓋問題或對比結果。
