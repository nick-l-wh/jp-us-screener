"""Export the charts underlying a particular accepted scan snapshot."""

from __future__ import annotations

import csv
import json
import math
import re
import tempfile
from collections import Counter
from datetime import date, timedelta
from pathlib import Path

from jp_us_screener.config import load_config
from jp_us_screener.localprices import bars_from_asia_csv, index_price_files, match_price_file
from jp_us_screener.models import Bar
from jp_us_screener.workbench_analysis import publish_analysis
from jp_us_screener.publish import SCAN_IDS, scan_publication_status

MARKETS = {"US": "XNYS", "JP": "XTKS"}
FRAME = {"adx": "A", "pullback": "A", "weak": "A", "young": "A", "turtle": "B"}
SCAN_NAMES = dict(zip(SCAN_IDS, ("ADX", "Pullback", "Squeeze On", "Turtle Soup Plus One", "Weak ADX", "Young Trend")))


def candidates(snapshot):
    if snapshot.get("mode") != "real" or snapshot.get("demo_disclaimer"):
        raise ValueError("圖表只接受正式掃描快照")
    records = {}
    for market in MARKETS:
        day = snapshot["markets"][market]["as_of"]
        for scan in SCAN_IDS:
            block = snapshot["scans"][scan]["markets"][market]
            if len(block["matches"]) != block["counts"]["matches"]:
                raise ValueError(f"{market}/{scan} 命中筆數不符")
            for row in block["matches"]:
                ticker = row["symbol"]
                if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]{0,31}", ticker) or row["last_date"] != day:
                    raise ValueError(f"{market}/{scan} 代號或交易日不符")
                item = records.setdefault((market, ticker), {
                    "market": market, "ticker": ticker, "name": row["name"], "date": day,
                    "close": row["close"], "volume": row["volume"], "rank": row.get("technical_rank"), "scans": [], "frames": [],
                    "context": {}, "chart": True, "plan": None, "closes": row.get("sparkline", []),
                })
                if scan in item["scans"] or (row["close"], row["volume"]) != (item["close"], item["volume"]):
                    raise ValueError(f"{ticker} 命中重複或行情不一致")
                item["scans"].append(scan)
                frame = FRAME.get(scan)
                if frame and frame not in item["frames"]:
                    item["frames"].append(frame)
    return records


def verify_export(path, records):
    """Compare individual dated memberships, including duplicate or unexpected rows."""
    expected = Counter((m, t, s, row["date"]) for (m, t), row in records.items() for s in row["scans"])
    aliases = {name.lower(): key for key, name in SCAN_NAMES.items()}
    aliases.update({key: key for key in SCAN_IDS})
    aliases.update({"turtle soup plus one - buy": "turtle", "squeeze on": "squeeze"})
    with Path(path).open(encoding="utf-8-sig", newline="") as handle:
        found = Counter()
        for row in csv.DictReader(handle):
            key = (row["market"], row["ticker"], aliases.get(row["scan"].strip().lower()), row["as_of"])
            found[key] += 1
    if found != expected:
        raise ValueError(f"掃描 CSV 與快照不符：缺少 {sum((expected-found).values())} 筆，多出 {sum((found-expected).values())} 筆")


def write_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, allow_nan=False, separators=(",", ":")) + "\n", encoding="utf-8")


def same_bundle(left, right):
    def files(path):
        return {f.relative_to(path) for f in path.rglob("*.json")}
    paths = files(left)
    return paths == files(right) and all((left / p).read_bytes() == (right / p).read_bytes() for p in paths)


def _retained_bars(root, previous, market, ticker, as_of):
    version = previous["snapshot_id"]
    if not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9._-]{0,95}", version):
        raise ValueError("上一個快照識別碼無效")
    path = root / version / "charts" / market / f"{ticker}.json"
    try:
        chart = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return []
    if (chart["snapshot_id"], chart["market"], chart["ticker"], chart["date"]) != (version, market, ticker, as_of.isoformat()):
        raise ValueError(f"{market}:{ticker} 的上一份圖表版本不符")
    return [Bar(market, ticker, bar["date"], bar["open"], bar["high"], bar["low"], bar["close"], bar["volume"], "split_and_dividend")
            for bar in chart["bars"]]


def export_bundle(public_dir, snapshot, series, *, inputs=None, scan_csv=None, retained=(), previous=None):
    import exchange_calendars

    version = snapshot["snapshot_id"]
    if not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9._-]{0,95}", version):
        raise ValueError("快照識別碼無效")
    records = candidates(snapshot)
    if scan_csv:
        verify_export(scan_csv, records)
    extra = json.loads(Path(inputs).read_text(encoding="utf-8-sig")) if inputs else {}
    if extra and extra.get("snapshot_id") != version:
        raise ValueError("計劃／市寬檔與快照版本不符")
    root = Path(public_dir) / "workbench"
    root.mkdir(parents=True, exist_ok=True)
    destination = root / version
    with tempfile.TemporaryDirectory(dir=root) as temporary:
        stage = Path(temporary) / version
        markets = {}
        charts = {}
        for market, calendar_name in MARKETS.items():
            as_of = date.fromisoformat(snapshot["markets"][market]["as_of"])
            rows = [r for (m, _), r in records.items() if m == market]
            bars_by_symbol = {
                r["ticker"]: (
                    _retained_bars(root, previous, market, r["ticker"], as_of) if market in retained
                    else series(market, r["ticker"], as_of)
                )
                for r in rows
            }
            start = min((b[0].date for b in bars_by_symbol.values() if b), default=as_of.isoformat())
            calendar = exchange_calendars.get_calendar(calendar_name, start=start, end=as_of + timedelta(days=370))
            sessions = [d.date().isoformat() for d in calendar.sessions]
            session_set = set(sessions)
            if as_of.isoformat() not in session_set:
                raise ValueError(f"{market} {as_of} 非交易日")
            status = "complete" if all(scan_publication_status(snapshot["scans"][s]["markets"][market]) == "valid" for s in SCAN_IDS) else "partial"
            markets[market] = {"date": as_of.isoformat(), "sessions": sessions, "status": status}
            breadth = {d: v for d, v in extra.get("breadth", {}).get(market, {}).items() if d in session_set and d <= as_of.isoformat()}
            for row in rows:
                ticker = row["ticker"]
                bars = bars_by_symbol[ticker]
                if not bars and market in retained:
                    row["chart"] = False
                    continue
                if (not bars or bars[-1].date != row["date"] or
                        not math.isclose(bars[-1].close, row["close"], rel_tol=1e-6) or
                        bars[-1].volume != row["volume"] or any(b.date not in session_set for b in bars)):
                    raise ValueError(f"{market}:{ticker} 圖表與快照收市價、成交量或交易日不符")
                supplement = extra.get("stocks", {}).get(f"{market}:{ticker}", {})
                row["context"] = supplement.get("context", {})
                row["plan"] = supplement.get("plan")
                plan_frame = (row["plan"] or {}).get("frame")
                if plan_frame in ("A", "B") and plan_frame not in row["frames"]:
                    row["frames"].append(plan_frame)
                points = [{k: getattr(b, k) for k in ("date", "open", "high", "low", "close", "volume")} for b in bars]
                chart = {
                    "snapshot_id": version, "market": market, "ticker": ticker, "date": row["date"],
                    "bars": points, "sessions": sessions, "breadth": breadth,
                }
                charts[f"{market}:{ticker}"] = chart
                write_json(stage / "charts" / market / (ticker + ".json"), chart)
        write_json(stage / "signals.json", {"snapshot_id": version, "markets": markets, "signals": list(records.values())})
        try:
            stage.rename(destination)
        except OSError:
            if not destination.is_dir() or not same_bundle(stage, destination):
                raise ValueError("現有圖表版本內容不同，已保留原版本")
    publish_analysis(public_dir, snapshot, records, charts, previous=previous, retained=retained)
    return destination


def export_from_csv(args):
    snapshot = json.loads(Path(args.snapshot).read_text(encoding="utf-8-sig"))
    index = index_price_files(Path(args.prices_dir))
    config = load_config(None)

    def series(market, ticker, day):
        path, error = match_price_file(index, market, ticker)
        if not error:
            bars, error = bars_from_asia_csv(path, market, ticker, through=day, lookback_start=day - timedelta(days=1095), config=config)
        if error:
            raise ValueError(error)
        return bars

    print(export_bundle(args.public_dir, snapshot, series, inputs=args.workbench_inputs, scan_csv=args.scan_csv))
    return 0
