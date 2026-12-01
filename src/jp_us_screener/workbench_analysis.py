"""Generate dated workbench indicators using the published prices and exchange calendar."""

from __future__ import annotations

import json
from datetime import date, timedelta
from pathlib import Path

from jp_us_screener.indicators import ema, ema_from_optional, wilder_atr
from jp_us_screener.io import atomic_write


def ti65(closes):
    if len(closes) >= 65 and (quarter := sum(closes[-65:])) > 0:
        return (sum(closes[-7:]) / 7) / (quarter / 65)
    return None


def weekly_macd(bars, sessions):
    """Return initialized values for fully completed exchange weeks."""
    def monday(day):
        parsed = date.fromisoformat(day)
        return parsed - timedelta(days=parsed.weekday())

    week_ends = {
        day for day, following in zip(sessions, sessions[1:])
        if monday(day) != monday(following)
    }
    weeks = [bar for bar in bars if bar["date"] in week_ends]
    closes = [bar["close"] for bar in weeks]
    line = [fast - slow if slow is not None else None
            for fast, slow in zip(ema(closes, 3), ema(closes, 10))]
    signals = ema_from_optional(line, 16)
    return [[bar["date"], macd, signal] for bar, macd, signal in zip(weeks, line, signals)
            if signal is not None]


def analyze(closes, bars=(), sessions=(), source=None):
    result = {"ti65": ti65(closes), "weekly": [], "channel": []}
    if not bars:
        return result
    result["weekly"] = weekly_macd(bars, sessions)
    history = [bar["close"] for bar in bars]
    if source:
        result["source"] = source
    if not closes or len(history) < len(closes) or any(
        abs(left - right) > 0.005 for left, right in zip(history[-len(closes):], closes)
    ):
        return result
    mid = ema(history, 20)
    atr = wilder_atr([bar["high"] for bar in bars], [bar["low"] for bar in bars], history, 14)
    result["channel"] = [
        [round(middle, 6), round(middle + 2.5 * width, 6), round(middle - 2.5 * width, 6)]
        if middle is not None and width is not None else None
        for middle, width in zip(mid[-len(closes):], atr[-len(closes):])
    ]
    return result


def publish_analysis(public_dir, snapshot, records, charts=None, *, previous=None, retained=()):
    """Publish one lookup file without changing the original scan or chart JSON."""
    version = snapshot["snapshot_id"]
    public = Path(public_dir)
    prior_stocks = {}
    if previous and retained:
        prior_version = previous["snapshot_id"]
        prior_path = public / "workbench-analysis" / f"{prior_version}.json"
        if prior_path.is_file():
            lookup = json.loads(prior_path.read_text(encoding="utf-8"))
            if lookup.get("snapshot_id") == prior_version:
                prior_stocks = lookup["stocks"]
    stocks = {}
    for (market, ticker), row in records.items():
        key = f"{market}:{ticker}"
        if charts is None:
            path = public / "workbench" / version / "charts" / market / f"{ticker}.json"
            chart = json.loads(path.read_text(encoding="utf-8")) if path.is_file() else {}
        else:
            chart = charts.get(key, {})
        prior = prior_stocks.get(key)
        if not chart and market in retained and prior and prior.get("date") == row["date"]:
            stocks[key] = prior
            continue
        stocks[key] = {
            "date": row["date"],
            **analyze(row.get("closes") or [], chart.get("bars", []), chart.get("sessions", []), chart.get("source")),
        }
    path = public / "workbench-analysis" / f"{version}.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    atomic_write(path, json.dumps({"snapshot_id": version, "stocks": stocks}, separators=(",", ":"), allow_nan=False) + "\n")
    return path
