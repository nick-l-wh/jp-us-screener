import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "web" / "public" / "data"


def symbols(snapshot: dict, scan_id: str, market: str) -> list[str]:
    return [row["symbol"] for row in snapshot["scans"][scan_id]["markets"][market]["matches"]]


def test_published_nov20_snapshot_matches_the_computed_result():
    dated = json.loads((DATA / "snapshot-2026-11-20.json").read_text(encoding="utf-8"))
    assert dated["snapshot_id"] == "333c3e1d581cb716"
    assert dated["semantics_version"] == "2026-11-22.provisional.2.jp-yen"
    assert dated["mode"] == "real"
    assert dated["demo_disclaimer"] is None
    assert dated["markets"]["US"]["as_of"] == "2026-11-20"
    assert dated["markets"]["JP"]["as_of"] == "2026-11-20"
    us = dated["config"]["cohort_thresholds"]["US"]
    jp = dated["config"]["cohort_thresholds"]["JP"]
    assert us["enabled"] is True and us["currency"] == "USD"
    assert (us["large_min"], us["mid_min"], us["mid_max"], us["small_min"]) == (100_000_000_000, 25_000_000_000, 100_000_000_000, None)
    assert jp["enabled"] is True and jp["currency"] == "JPY"
    assert (jp["large_min"], jp["mid_min"], jp["mid_max"], jp["small_min"]) == (1_000_000_000_000, 250_000_000_000, 1_000_000_000_000, None)
    assert len(dated["cohort_ranks"]["US"]["large"]) == 112
    assert len(dated["cohort_ranks"]["US"]["mid"]) == 258
    assert len(dated["cohort_ranks"]["JP"]["large"]) == 192
    assert len(dated["cohort_ranks"]["JP"]["mid"]) == 275
    missing = [row for row in dated["cohort_ranks"]["unranked"] if row["reason"] == "missing_market_cap"]
    assert len(missing) == 942
    assert all(row["qualified_symbol"].startswith("US:") for row in missing)
    assert symbols(dated, "pullback", "JP") == ["4912"]
    assert symbols(dated, "weak", "JP") == ["4385"]
    assert symbols(dated, "adx", "JP") == []
    assert symbols(dated, "squeeze", "JP") == []
    assert symbols(dated, "young", "JP") == []
    assert sorted(symbols(dated, "pullback", "US")) == ["CMG", "HDB", "IBN", "INSM"]
    assert sorted(symbols(dated, "squeeze", "US")) == ["ALRM", "DV"]
    assert sorted(symbols(dated, "weak", "US")) == ["ADBE", "CDNS", "GS", "NXPI", "ORCL", "SNPS"]
    assert sorted(symbols(dated, "young", "US")) == ["INSM", "PANW"]
    assert symbols(dated, "adx", "US") == []
    assert dated["scans"]["turtle"]["markets"]["JP"]["counts"]["matches"] == 68
    assert dated["scans"]["turtle"]["markets"]["US"]["counts"]["matches"] == 113
    for scan in dated["scans"].values():
        for market in scan["markets"].values():
            for row in market["matches"]:
                assert row["last_date"] == "2026-11-20"


def test_published_latest_is_the_local_price_snapshot():
    latest = json.loads((DATA / "latest.json").read_text(encoding="utf-8"))
    dated = json.loads((DATA / "snapshot-2026-12-07.json").read_text(encoding="utf-8"))
    prior_session = json.loads((DATA / "snapshot-2026-12-04.json").read_text(encoding="utf-8"))
    earlier_session = json.loads((DATA / "snapshot-us-2026-12-03-jp-2026-12-04.json").read_text(encoding="utf-8"))
    prior_published = json.loads((DATA / "snapshot-us-2026-11-30-jp-2026-12-01.json").read_text(encoding="utf-8"))
    retained = json.loads((DATA / "snapshot-2026-11-30.json").read_text(encoding="utf-8"))
    previous = json.loads((DATA / "snapshot-2026-11-27.json").read_text(encoding="utf-8"))
    carried = json.loads((DATA / "snapshot-us-2026-11-25-jp-2026-11-27.json").read_text(encoding="utf-8"))
    prior_local = json.loads((DATA / "snapshot-us-2026-11-25-jp-2026-11-26.json").read_text(encoding="utf-8"))
    notice = json.loads((DATA / "publication.json").read_text(encoding="utf-8"))
    prior = json.loads((DATA / "snapshot-2026-11-20.json").read_text(encoding="utf-8"))
    assert latest == dated
    assert latest["snapshot_id"] == "c7250321e1ee1f10"
    assert latest["diff"]["baseline_id"] == "802949616217f441"
    assert prior_session["snapshot_id"] == "802949616217f441"
    assert prior_session["markets"]["US"]["as_of"] == "2026-12-04"
    assert prior_session["markets"]["JP"]["as_of"] == "2026-12-04"
    assert earlier_session["snapshot_id"] == "56d0134eed7e9f10"
    assert earlier_session["markets"]["US"]["as_of"] == "2026-12-03"
    assert earlier_session["markets"]["JP"]["as_of"] == "2026-12-04"
    assert latest["snapshot_id"] != prior_session["snapshot_id"]
    assert latest["snapshot_id"] != prior_published["snapshot_id"]
    assert latest["snapshot_id"] != prior["snapshot_id"]
    assert latest["snapshot_id"] != retained["snapshot_id"]
    assert latest["snapshot_id"] != previous["snapshot_id"]
    assert latest["snapshot_id"] != carried["snapshot_id"]
    assert prior_published["snapshot_id"] == "d2a715dbce80df57"
    assert prior_published["markets"]["US"]["as_of"] == "2026-11-30"
    assert prior_published["markets"]["JP"]["as_of"] == "2026-12-01"
    assert retained["snapshot_id"] == "4f7b5564be205514"
    assert retained["markets"]["US"]["as_of"] == "2026-11-30"
    assert retained["markets"]["JP"]["as_of"] == "2026-11-30"
    assert previous["snapshot_id"] == "820ba67e10634ae7"
    assert previous["markets"]["US"]["as_of"] == "2026-11-27"
    assert previous["markets"]["JP"]["as_of"] == "2026-11-27"
    assert carried["snapshot_id"] == "6e766a9a66d32d24"
    assert carried["markets"]["US"]["as_of"] == "2026-11-25"
    assert carried["markets"]["JP"]["as_of"] == "2026-11-27"
    assert prior_local["snapshot_id"] == "b10aaf00a207ce76"
    assert prior_local["markets"]["US"]["as_of"] == "2026-11-25"
    assert prior_local["markets"]["JP"]["as_of"] == "2026-11-26"
    assert latest["generated_at"] == "2026-12-08T00:00:00+00:00"
    assert latest["semantics_version"] == "2026-11-26.index.1.jp-yen"
    assert latest["mode"] == "real"
    assert latest["demo_disclaimer"] is None
    assert latest["markets"]["US"]["as_of"] == "2026-12-07"
    assert latest["markets"]["JP"]["as_of"] == "2026-12-07"
    assert latest["markets"]["US"]["eligible_stocks"] == 959
    assert latest["markets"]["JP"]["eligible_stocks"] == 499
    assert latest["config"]["cohort_thresholds"]["US"]["enabled"] is False
    assert latest["config"]["cohort_thresholds"]["JP"]["enabled"] is False
    assert symbols(latest, "adx", "US") == ["BAH", "CACI", "RBLX", "S", "SN"]
    assert symbols(latest, "pullback", "US") == ["SMMT", "LSCC", "S", "FTNT", "NET", "ZS", "PANW", "BAH", "FFIV", "SAIL", "RBLX", "UI", "CHTR", "BBIO", "INSM", "ACM"]
    assert symbols(latest, "squeeze", "US") == ["FE"]
    assert symbols(latest, "turtle", "US") == ["AAL", "ARE", "BHF", "CFG", "CRUS", "DECK", "FIVE", "LULU", "LYB", "OLED", "PNFP", "VFC", "XE"]
    assert symbols(latest, "weak", "US") == ["CNM", "LULU", "M", "ROST", "UWMC"]
    assert symbols(latest, "young", "US") == ["S", "BAH", "FFIV", "LSCC", "FTNT", "BIIB", "PANW", "SAIC", "NET"]
    assert symbols(latest, "adx", "JP") == ["3626", "3774", "4307", "4684", "4768", "6701", "6702", "8060", "9759"]
    assert symbols(latest, "pullback", "JP") == ["4704", "6701", "3697", "6702", "4307", "6501", "4768", "3402", "6532", "2331", "4503", "4912"]
    assert symbols(latest, "squeeze", "JP") == []
    assert symbols(latest, "turtle", "JP") == ["1911", "4887", "5838", "8233"]
    assert symbols(latest, "weak", "JP") == ["3288"]
    assert symbols(latest, "young", "JP") == []
    assert latest["scans"]["squeeze"]["markets"]["US"]["counts"]["matches"] == 1
    assert latest["scans"]["squeeze"]["markets"]["US"]["counts"]["no_match"] == 956
    assert latest["scans"]["squeeze"]["markets"]["US"]["counts"]["insufficient_warmup"] == 2
    assert latest["scans"]["weak"]["markets"]["US"]["counts"]["matches"] == 5
    assert latest["scans"]["weak"]["markets"]["US"]["counts"]["no_match"] == 953
    assert latest["scans"]["adx"]["markets"]["US"]["counts"]["no_match"] == 952
    assert latest["scans"]["adx"]["markets"]["US"]["counts"]["insufficient_warmup"] == 2
    assert latest["scans"]["pullback"]["markets"]["US"]["counts"]["no_match"] == 938
    assert latest["scans"]["pullback"]["markets"]["US"]["counts"]["insufficient_warmup"] == 5
    assert latest["scans"]["turtle"]["markets"]["US"]["counts"]["no_match"] == 945
    assert latest["scans"]["turtle"]["markets"]["US"]["counts"]["insufficient_warmup"] == 1
    assert latest["scans"]["young"]["markets"]["US"]["counts"]["no_match"] == 948
    assert latest["scans"]["young"]["markets"]["US"]["counts"]["insufficient_warmup"] == 2
    assert latest["scans"]["adx"]["markets"]["JP"]["counts"]["no_match"] == 490
    assert latest["scans"]["adx"]["markets"]["JP"]["counts"]["insufficient_warmup"] == 0
    assert latest["scans"]["pullback"]["markets"]["JP"]["counts"]["no_match"] == 487
    assert latest["scans"]["pullback"]["markets"]["JP"]["counts"]["insufficient_warmup"] == 0
    assert latest["scans"]["squeeze"]["markets"]["JP"]["counts"]["no_match"] == 499
    assert latest["scans"]["squeeze"]["markets"]["JP"]["counts"]["insufficient_warmup"] == 0
    assert latest["scans"]["turtle"]["markets"]["JP"]["counts"]["no_match"] == 495
    assert latest["scans"]["turtle"]["markets"]["JP"]["counts"]["insufficient_warmup"] == 0
    assert latest["scans"]["weak"]["markets"]["JP"]["counts"]["no_match"] == 498
    assert latest["scans"]["weak"]["markets"]["JP"]["counts"]["insufficient_warmup"] == 0
    assert latest["scans"]["young"]["markets"]["JP"]["counts"]["no_match"] == 499
    assert latest["scans"]["young"]["markets"]["JP"]["counts"]["insufficient_warmup"] == 0
    held_out = {
        "ADC", "AES", "AGCO", "AIT", "AN", "APD", "APG", "APH", "APTV", "BMNR",
        "CLH", "CNH", "CR", "CRS", "CUBE", "D", "DAL", "DDS", "DHI", "DRI",
        "EG", "EHC", "EQH", "ETR", "EW", "FHN", "GL", "GNRC", "H", "HEI-A",
        "HOLX", "IDA", "JHX", "LEN-B", "LMT", "LOAR", "LPX", "LUV", "MAS", "MOD",
        "MSA", "MSM", "MTB", "NSC", "OGE", "PAG", "PNW", "RBA", "RPM", "RYN",
        "SCHW", "SNDR", "SPG", "STE", "TECH", "TOL", "TXT", "UHAL", "ULS", "VNT",
        "VOYA", "XPO",
        "8303", "8377",
    }
    for scan in latest["scans"].values():
        for market, block in scan["markets"].items():
            assert block["counts"]["matches"] + block["counts"]["no_match"] + block["counts"].get("insufficient_warmup", 0) + block["counts"].get("unmet_dependency", 0) == latest["markets"][market]["eligible_stocks"]
            for row in block["matches"]:
                assert row["last_date"] == latest["markets"][market]["as_of"]
                assert row["symbol"] not in held_out
                assert not str(row["symbol"]).startswith("SYN")
                assert row["market_cap"] in (None, "")
                assert not row.get("data_notice")
    assert notice["snapshot_id"] == latest["snapshot_id"]
    assert notice["sessions"] == {"US": "2026-12-07", "JP": "2026-12-07"}
    assert notice["title"] == "已公布 2026-12-07"
    assert "美國數據日期 2026-12-07" in notice["body"]
    assert "日本數據日期 2026-12-07" in notice["body"]
    for market in ("US", "JP"):
        for scan_id in ("adx", "pullback", "squeeze", "turtle", "weak", "young"):
            assert notice["scans"][market][scan_id] == "valid"
