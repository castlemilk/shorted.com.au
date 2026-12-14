"""New-format documents must never be rescued by a legacy model answer."""
import json
import re
import sqlite3
from dataclasses import replace
from pathlib import Path

import pytest

import notice_direct as nd
from test_notice_direct import TEXT, FakeClient, FakeConn, answer_604, ctx, make_pdf, row
from test_notice_direct import extractor as make_extractor

CASES = json.loads((Path(__file__).parents[1] / "jobs/internal/jobs/ownership/testdata/notices/reform_format_guard.json").read_text())["cases"]
REFORM_CASES = [c for c in CASES if c["expected_format"]]


def plausible_legacy_answer():
    # This is a valid legacy-shaped reading of the transitional 604's voting
    # table. Publishing it would silently discard the notice's new semantics.
    return answer_604(
        holder_name="Example Investments Pty Ltd", subject_company="Example Research Limited",
        previous_pct=5.2, present_pct=5.8, previous_votes=5_200_000, present_votes=5_800_000,
        event_date=None,
        quotes={
            "holder_name": "Name: Example Investments Pty Ltd",
            "previous_pct": "Previous notice 5,200,000 5.20%",
            "previous_votes": "Previous notice 5,200,000 5.20%",
            "present_pct": "Present notice 5,800,000 5.80%",
            "present_votes": "Present notice 5,800,000 5.80%",
        },
    )


@pytest.mark.parametrize("case", REFORM_CASES, ids=lambda c: c["id"])
def test_legacy_model_answer_cannot_publish_a_reform_notice(case):
    notice, reason = nd.validate_notice(
        plausible_legacy_answer(), case["text"], headline=case["headline"],
        announced_on="2026-12-04", shares_on_issue=100_000_000,
        scan=False, model="test",
    )
    assert notice is None
    assert reason == "unsupported_format"


@pytest.mark.parametrize("case", REFORM_CASES, ids=lambda c: c["id"])
def test_reform_notice_is_withheld_before_any_paid_model_call(case):
    client = FakeClient({})
    extractor = nd.NoticeExtractor(client=client, primary="p", checker="c", arbiter="a")
    assert extractor.extract(ctx(text=case["text"])) == (None, "unsupported_format")
    assert not client.calls


@pytest.mark.parametrize("case", CASES, ids=lambda c: c["id"])
def test_format_detection_keeps_legacy_and_reference_text_distinct(case):
    assert nd.unsupported_notice_format(case["text"]) == case["expected_format"]


def test_legacy_voting_table_remains_accepted_up_to_the_last_legacy_day():
    legacy = next(c for c in CASES if c["id"] == "legacy_604")
    for announced in ("2026-10-16", nd.LAST_LEGACY_DAY):
        notice, reason = nd.validate_notice(
            plausible_legacy_answer(), legacy["text"], headline=legacy["headline"],
            announced_on=announced, shares_on_issue=100_000_000,
            scan=False, model="test",
        )
        assert reason == "", announced
        assert notice.present_pct == 5.8


# --- the commencement belt (REFORM_COMMENCEMENT, issue #971) -------------------------------------

LEGACY = next(c for c in CASES if c["id"] == "legacy_604")
GO_OWNERSHIP = Path(__file__).parents[1] / "jobs/internal/jobs/ownership"


def test_the_commencement_is_the_go_constant_and_the_last_legacy_day_is_the_day_before():
    import datetime as dt

    src = (GO_OWNERSHIP / "notice_commencement.go").read_text()
    m = re.search(r'const reformCommencement = "(\d{4}-\d{2}-\d{2})"', src)
    assert m and m.group(1) == nd.REFORM_COMMENCEMENT == "2026-12-04"
    assert dt.date.fromisoformat(nd.LAST_LEGACY_DAY) + dt.timedelta(days=1) == dt.date.fromisoformat(nd.REFORM_COMMENCEMENT)


@pytest.mark.parametrize("announced, held", [
    ("2025-06-16", False),
    ("2026-12-03", False),
    (" 2026-12-03 ", False),
    ("2026-12-04", True),
    ("2026-12-05", True),
    ("2027-06-03", True),
    ("2027-06-04", True),
    # A date that cannot be read is never assumed to be a legacy one.
    ("", True),
    (None, True),
    ("04/12/2026", True),
    ("03/12/2026", True),
    ("2026-12-03T23:30:00Z", True),
    ("20261203", True),
    ("not a date", True),
])
def test_announced_under_reform(announced, held):
    assert nd.announced_under_reform(announced) is held


@pytest.mark.parametrize("announced", ["2026-12-04", "2026-12-05", "2027-06-04", "", "garbled"])
def test_a_legacy_layout_announced_under_the_new_regime_is_refused_whatever_the_reading(announced):
    # The same document and the same answer that validate on 2026-12-03 (the test above).
    notice, reason = nd.validate_notice(
        plausible_legacy_answer(), LEGACY["text"], headline=LEGACY["headline"],
        announced_on=announced, shares_on_issue=100_000_000, scan=False, model="test",
    )
    assert notice is None
    assert reason == "unsupported_format"


def test_a_scan_announced_under_the_new_regime_is_refused_too():
    notice, reason = nd.validate_notice(
        plausible_legacy_answer(), "", headline=LEGACY["headline"],
        announced_on="2026-12-04", shares_on_issue=100_000_000, scan=True, model="test",
    )
    assert (notice, reason) == (None, "unsupported_format")


@pytest.mark.parametrize("scan", [False, True])
def test_a_notice_announced_under_the_new_regime_is_withheld_before_any_paid_model_call(scan):
    client = FakeClient({})
    extractor = nd.NoticeExtractor(client=client, primary="p", checker="c", arbiter="a")
    held = replace(ctx(scan=scan, text=LEGACY["text"]), announced_on="2026-12-04")
    assert extractor.extract(held) == (None, "unsupported_format")
    assert not client.calls
    assert extractor.stats["unsupported_format"] == 1


def test_the_selection_stops_at_the_last_legacy_day_on_the_newest_announcement_row():
    sql = " ".join(nd.SELECT_SQL.split())
    # HAVING on the newest row, not WHERE on any row: a PDF listed on both sides of the
    # commencement must not pass on its older row.
    assert "HAVING max(ann.announcement_date) <= %(until)s::date" in sql
    assert "announcement_date <= %(until)s" not in sql.split("GROUP BY")[0]
    assert "unsupported_format" not in sql  # a held notice is never offered to a model


def test_until_defaults_to_the_last_legacy_day_and_cannot_be_raised_past_it():
    assert nd.legacy_until("") == nd.legacy_until(None) == nd.LAST_LEGACY_DAY == "2026-12-03"
    assert nd.legacy_until("2026-06-30") == "2026-06-30"
    assert nd.legacy_until("2026-12-03") == "2026-12-03"
    for bad in ("2026-12-04", "2027-01-01", "9999-12-31", "tomorrow", "03/12/2026"):
        with pytest.raises(ValueError):
            nd.legacy_until(bad)


def test_the_command_refuses_a_later_until_before_it_touches_a_model_or_the_database(monkeypatch):
    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.delenv("OPENROUTER_API_KEY", raising=False)
    monkeypatch.setattr(nd, "from_env", lambda: pytest.fail("a refused --until reached the model setup"))
    assert nd.main(["--until", "2026-12-04"]) == 2
    assert nd.main(["--until", "2027-06-03", "--no-dry-run", "--skip-gold-check"]) == 2


def test_a_run_refuses_a_later_until_and_selects_nothing():
    conn = FakeConn([row("https://www.asx.com.au/asxpdf/1.pdf")], shares=664_000_000)
    with pytest.raises(ValueError):
        nd.run(conn, make_extractor({}), limit=0, workers=1, budget_min=10, since="", dry_run=False, until="2026-12-04")
    assert conn.statements == []


def test_a_run_selects_up_to_the_last_legacy_day_by_default():
    conn = FakeConn([], shares=664_000_000)
    nd.run(conn, make_extractor({}), limit=0, workers=1, budget_min=10, since="", dry_run=True)
    selects = [p for s, p in zip(conn.statements, conn.params) if "FROM substantial_holder_notice_attempts a" in s]
    assert selects == [{"since": None, "until": "2026-12-03", "limit": 10**9}]
    conn = FakeConn([], shares=664_000_000)
    nd.run(conn, make_extractor({}), limit=0, workers=1, budget_min=10, since="2026-01-01", dry_run=True, until="2026-06-30")
    selects = [p for s, p in zip(conn.statements, conn.params) if "FROM substantial_holder_notice_attempts a" in s]
    assert selects == [{"since": "2026-01-01", "until": "2026-06-30", "limit": 10**9}]


def test_a_run_neither_fetches_nor_reads_nor_records_a_notice_announced_under_the_new_regime(monkeypatch):
    # The selection's bound is in SQL, which this fake does not run: the rows below stand for a
    # selection that let them through. The run's own rule still holds them.
    fetched = []
    monkeypatch.setattr(nd, "fetch_pdf", lambda url, session=None: fetched.append(url) or make_pdf([TEXT]))
    legacy_url = "https://www.asx.com.au/asxpdf/legacy.pdf"
    conn = FakeConn([
        row(legacy_url, announced="2026-12-03"),
        row("https://www.asx.com.au/asxpdf/held-1.pdf", announced="2026-12-04"),
        row("https://www.asx.com.au/asxpdf/held-2.pdf", announced="2027-02-01"),
        row("https://www.asx.com.au/asxpdf/held-3.pdf", announced=None),
    ], shares=664_000_000)
    ex = make_extractor({"P": answer_604(), "C": answer_604()})
    counts = nd.run(conn, ex, limit=0, workers=1, budget_min=10, since="", dry_run=False)
    assert counts["selected"] == 1 and counts["held_new_regime"] == 3
    assert fetched == [legacy_url]
    assert counts["written"] == 1 and counts["model_calls"] == 1
    assert len(ex.client.calls) == 2  # the two readers of the one legacy notice
    written = [p for s, p in zip(conn.statements, conn.params)
               if s.startswith(("INSERT INTO substantial_holder_notices", "UPDATE substantial_holder_notice_attempts"))]
    assert written and all("held-" not in str(p) for p in written)


def test_guard_record_is_explicit_keeps_source_and_does_not_clobber_a_concurrent_success():
    # Execute the actual portable UPDATE rather than asserting its SQL spelling.
    db = sqlite3.connect(":memory:")
    db.create_function("now", 0, lambda: "2026-12-04T00:00:00Z")
    db.execute("CREATE TABLE substantial_holder_notice_attempts (announcement_url TEXT, outcome TEXT, read_by TEXT, detail TEXT, attempted_at TEXT)")
    db.executemany("INSERT INTO substantial_holder_notice_attempts VALUES (?, ?, ?, ?, ?)", [
        ("https://example.test/source.pdf", "no_voting_power", "parser", "old", "old"),
        ("https://example.test/completed.pdf", "parsed", "model", "confirmed", "old"),
        ("https://example.test/parser-completed.pdf", "parsed", "parser", "confirmed", "old"),
    ])

    class Cursor:
        def execute(self, sql, params):
            db.execute(sql.replace("%s", "?"), params)

    for url in ["source", "completed", "parser-completed"]:
        nd.record_withheld(Cursor(), f"https://example.test/{url}.pdf", "no_voting_power", "unsupported_format")
    source = db.execute("SELECT * FROM substantial_holder_notice_attempts WHERE announcement_url = ?", ("https://example.test/source.pdf",)).fetchone()
    assert source[:3] == ("https://example.test/source.pdf", "unsupported_format", "parser")
    assert "prior parser outcome: no_voting_power" in source[3]
    assert source[4] == "2026-12-04T00:00:00Z"
    assert db.execute("SELECT count(*) FROM substantial_holder_notice_attempts WHERE outcome = 'parsed' AND detail = 'confirmed'").fetchone()[0] == 2
    db.close()
