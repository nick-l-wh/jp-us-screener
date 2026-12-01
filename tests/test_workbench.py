import json
from pathlib import Path

import pytest

from jp_us_screener.models import Bar
from jp_us_screener.publish import SCAN_IDS
from jp_us_screener.workbench import candidates, export_bundle


def test_published_charts_match_every_scan_membership():
    public = Path(__file__).resolve().parents[1] / "web/public/data"
    snap = json.loads((public / "snapshot-2026-11-27.json").read_text(encoding="utf-8"))
    root = public / "workbench" / snap["snapshot_id"]
    manifest = json.loads((root / "signals.json").read_text(encoding="utf-8"))
    assert manifest["snapshot_id"] == snap["snapshot_id"]
    expected = candidates(snap)
    assert len(expected) == len(manifest["signals"]) == 28
    for market, counts in {"US": (1, 15, 0, 1, 0, 3), "JP": (0, 9, 0, 0, 0, 0)}.items():
        signals = [s for s in manifest["signals"] if s["market"] == market]
        assert tuple(sum(scan in s["scans"] for s in signals) for scan in SCAN_IDS) == counts
        for signal in signals:
            ticker = signal["ticker"]
            assert signal["scans"] == expected[market, ticker]["scans"]
            chart = json.loads((root / "charts" / market / (ticker + ".json")).read_text(encoding="utf-8"))
            assert (chart["snapshot_id"], chart["market"], chart["ticker"]) == (snap["snapshot_id"], market, ticker)
            assert chart["bars"][-1]["date"] == chart["date"] == signal["date"]
            assert chart["bars"][-1]["close"] == pytest.approx(signal["close"])
            assert chart["sessions"] == manifest["markets"][market]["sessions"]


def test_market_dates_retry_and_failed_replacement(tmp_path):
    days = {"US": "2026-11-25", "JP": "2026-11-27"}
    markets = {m: {"as_of": d} for m, d in days.items()}
    scans = {}
    for scan in SCAN_IDS:
        blocks = {}
        for m, d in days.items():
            matches = [{"symbol": "TEST", "name": "Test", "last_date": d, "close": 10, "volume": 100}] if scan == "adx" else []
            blocks[m] = {"matches": matches, "counts": {"matches": len(matches), "no_match": 1}}
        scans[scan] = {"markets": blocks}
    snapshot = {"snapshot_id": "test-1", "mode": "real", "markets": markets, "scans": scans}

    def history(market, ticker, day):
        return [Bar(market, ticker, day.isoformat(), 9, 11, 8, 10, 100, "split_and_dividend")]

    dest = export_bundle(tmp_path, snapshot, history)
    signal_file = dest / "signals.json"
    original = signal_file.read_bytes()
    assert export_bundle(tmp_path, snapshot, history) == dest
    sessions = json.loads(original)["markets"]
    assert "2026-11-26" not in sessions["US"]["sessions"]  # Thanksgiving
    assert sessions["JP"]["date"] == "2026-11-27"
    snapshot["scans"]["adx"]["markets"]["US"]["matches"][0]["close"] = 12
    with pytest.raises(ValueError):
        export_bundle(tmp_path, snapshot, history)
    assert signal_file.read_bytes() == original
