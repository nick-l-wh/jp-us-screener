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


def test_ti65_requires_65_closes_and_uses_seven_over_sixty_five():
    from jp_us_screener.workbench_analysis import ti65

    closes = list(range(1, 66))
    assert ti65(closes[:-1]) is None
    assert ti65(closes) == pytest.approx(62 / 33)


def test_weekly_macd_uses_last_exchange_session_and_skips_incomplete_week():
    from datetime import date, timedelta

    from jp_us_screener.workbench_analysis import weekly_macd

    monday = date(2026, 1, 5)
    sessions = []
    bars = []
    for week in range(29):
        for weekday in (0, 3):  # Thursday is the last scheduled session.
            day = (monday + timedelta(weeks=week, days=weekday)).isoformat()
            sessions.append(day)
            if week < 28 or weekday == 0:
                bars.append({"date": day, "close": 100 + week if weekday == 3 else 999})
    results = weekly_macd(bars, sessions)
    assert results[-1][0] == sessions[-3]
    assert results[-1][1:] == pytest.approx([3.5, 3.5])


def test_published_net_channel_and_weekly_indicators_match_the_snapshot():
    public = Path(__file__).resolve().parents[1] / "web/public/data"
    snapshot = json.loads((public / "snapshot-2026-11-30.json").read_text())
    indicators = json.loads((public / "workbench-analysis" / (snapshot["snapshot_id"] + ".json")).read_text())
    net = indicators["stocks"]["US:NET"]
    closes = candidates(snapshot)["US", "NET"]["closes"]
    assert net["date"] == "2026-11-30"
    assert net["ti65"] == pytest.approx((sum(closes[-7:]) / 7) / (sum(closes[-65:]) / 65))
    assert net["weekly"][-1][0] == "2026-11-27"
    assert len(net["channel"]) == len(closes)
    for middle, upper, lower in net["channel"]:
        assert upper > middle > lower
        assert upper - middle == pytest.approx(middle - lower, abs=2e-6)


def test_published_net_candles_match_the_dated_snapshot():
    public = Path(__file__).resolve().parents[1] / "web/public/data"
    snapshot = json.loads((public / "snapshot-2026-11-30.json").read_text(encoding="utf-8"))
    version = snapshot["snapshot_id"]
    signal = candidates(snapshot)["US", "NET"]
    chart = json.loads((public / "workbench-ohlcv" / version / "US/NET.json").read_text(encoding="utf-8"))
    bars = chart["bars"]
    assert (chart["snapshot_id"], chart["market"], chart["ticker"], chart["date"]) == (
        version, "US", "NET", signal["date"],
    )
    assert bars[-1]["date"] == signal["date"]
    assert [bar["close"] for bar in bars[-len(signal["closes"]):]] == pytest.approx(signal["closes"], abs=1e-6)
    dates = [bar["date"] for bar in bars]
    assert dates == sorted(set(dates))
    for bar in bars:
        assert 0 < bar["low"] <= min(bar["open"], bar["close"])
        assert bar["high"] >= max(bar["open"], bar["close"])
        assert bar["volume"] >= 0


def test_published_latest_candles_cover_every_candidate():
    public = Path(__file__).resolve().parents[1] / "web/public/data"
    snapshot = json.loads((public / "latest.json").read_text(encoding="utf-8"))
    version = snapshot["snapshot_id"]
    assert version == "ad1c547f2d3987ff"
    records = candidates(snapshot)
    signals = json.loads((public / "workbench" / version / "signals.json").read_text(encoding="utf-8"))
    assert signals["snapshot_id"] == version
    assert len(records) == len(signals["signals"]) == 85
    us_files = sorted(path.name for path in (public / "workbench" / version / "charts" / "US").glob("*.json"))
    jp_files = sorted(path.name for path in (public / "workbench" / version / "charts" / "JP").glob("*.json"))
    assert len(us_files) == 66
    assert us_files == [
        "AKAM.json", "AMTM.json", "ANET.json", "APP.json", "AVAV.json", "AVGO.json",
        "AXON.json", "AXSM.json", "BAH.json", "BEPC.json", "BSY.json", "BXP.json",
        "CACI.json", "CART.json", "CHTR.json", "CHWY.json", "CORT.json", "CPNG.json",
        "CSCO.json", "DHI.json", "DUOL.json", "EXP.json", "FFIV.json", "FIVE.json",
        "FTNT.json", "GAP.json", "GM.json", "GTLB.json", "ILMN.json", "INSM.json",
        "JBL.json", "KEYS.json", "KMX.json", "LBTYA.json", "LBTYK.json", "LOAR.json",
        "LSCC.json", "META.json", "MOD.json", "MPWR.json", "MRNA.json", "NET.json",
        "NTAP.json", "NUE.json", "P.json", "PANW.json", "PLTR.json", "PTC.json",
        "RAL.json", "RBLX.json", "RBRK.json", "RYN.json", "S.json", "SAIL.json",
        "SMMT.json", "TEM.json", "TFX.json", "TLN.json", "TTC.json", "TXN.json",
        "U.json", "UI.json", "WSO.json", "WY.json", "WYNN.json", "ZS.json",
    ]
    assert len(jp_files) == 19
    assert jp_files == [
        "1969.json", "3099.json", "3132.json", "3697.json", "4203.json", "4307.json",
        "4385.json", "4523.json", "4716.json", "6324.json", "6501.json", "6532.json",
        "6701.json", "6702.json", "6806.json", "7550.json", "7701.json", "7974.json",
        "8111.json",
    ]
    by_key = {(row["market"], row["ticker"]): row for row in signals["signals"]}
    assert set(by_key) == set(records)
    for (market, ticker), row in records.items():
        signal = by_key[(market, ticker)]
        assert signal["chart"] is True
        assert signal["date"] == row["date"] == snapshot["markets"][market]["as_of"]
        chart = json.loads((public / "workbench" / version / "charts" / market / f"{ticker}.json").read_text(encoding="utf-8"))
        bars = chart["bars"]
        assert (chart["snapshot_id"], chart["market"], chart["ticker"], chart["date"]) == (
            version, market, ticker, row["date"],
        )
        assert bars[-1]["date"] == row["date"]
        assert bars[-1]["close"] == pytest.approx(row["close"])
        assert bars[-1]["volume"] == row["volume"]
        # Large yen closes can differ by a few millionths in the lookback window. Last bars still match exactly.
        assert [bar["close"] for bar in bars[-len(row["closes"]):]] == pytest.approx(row["closes"], abs=1e-5)
        dates = [bar["date"] for bar in bars]
        assert dates == sorted(set(dates))
        for bar in bars:
            assert {"date", "open", "high", "low", "close", "volume"} <= set(bar)
            assert 0 < bar["low"] <= min(bar["open"], bar["close"])
            assert bar["high"] >= max(bar["open"], bar["close"])
            assert bar["volume"] >= 0
    analysis = json.loads((public / "workbench-analysis" / f"{version}.json").read_text(encoding="utf-8"))
    assert analysis["snapshot_id"] == version
    assert set(analysis["stocks"]) == {f"{market}:{ticker}" for market, ticker in records}


def test_latest_snapshot_has_a_keltner_channel_for_every_candidate():
    public = Path(__file__).resolve().parents[1] / "web/public/data"
    snapshot = json.loads((public / "snapshot-2026-11-30.json").read_text())
    analysis = json.loads((public / "workbench-analysis" / (snapshot["snapshot_id"] + ".json")).read_text())
    records = candidates(snapshot)
    assert len(records) == 33
    for (market, ticker), row in records.items():
        stock = analysis["stocks"][f"{market}:{ticker}"]
        assert stock["date"] == row["date"]
        assert len(stock["channel"]) == len(row["closes"])
        middle, upper, lower = stock["channel"][-1]
        assert upper > middle > lower
        assert upper - middle == pytest.approx(middle - lower, abs=2e-6)


def test_retained_market_carries_the_same_date_channel(tmp_path):
    from jp_us_screener.workbench_analysis import publish_analysis

    public = Path(__file__).resolve().parents[1] / "web/public/data"
    snap = json.loads((public / "snapshot-2026-11-30.json").read_text())
    old_path = public / "workbench-analysis" / (snap["snapshot_id"] + ".json")
    prior = json.loads(old_path.read_text())
    analysis_path = tmp_path / "workbench-analysis" / old_path.name
    analysis_path.parent.mkdir()
    analysis_path.write_text(old_path.read_text())
    output = publish_analysis(tmp_path, {**snap, "snapshot_id": "partial"}, candidates(snap),
                              charts={}, previous=snap, retained={"US"})
    stocks = json.loads(output.read_text())["stocks"]
    assert stocks["US:ROIV"] == prior["stocks"]["US:ROIV"]
    assert stocks["JP:3402"]["channel"] == []
