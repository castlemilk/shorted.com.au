#!/usr/bin/env python3
"""Export recent ASX report links from the announcement corpus for Shorted."""

import argparse
import csv
from datetime import date
import json
from pathlib import Path
import re
import sqlite3
import tempfile


PDF_URL = re.compile(
    r"https://www\.asx\.com\.au/asx/v2/statistics/displayAnnouncement\.do"
    r"\?display=pdf&idsId=([0-9]+)"
)
REPORT_TYPES = (
    ("annual_results", r"\bappendix 4e\b|\bpreliminary final report\b"),
    ("annual_report", r"\bannual (?:financial )?reports?\b|\bform (?:10 k|20 f)\b"),
    ("half_year_results", r"\bappendix 4d\b|\b(?:half year(?:ly)?|interim) (?:financial )?(?:report|results|statements|accounts)\b|\b(?:hy|1h|h1) ?\d{2,4} (?:financial )?results\b"),
    ("full_year_results", r"\b(?:full year|annual|fy ?\d{2,4}) (?:financial )?results\b"),
    ("quarterly_report", r"\bappendix (?:4c|5b)\b|\bform 10 q\b|\bquarterly(?: activit(?:ies|y)(?: and)?)? cash ?flows? (?:report|statement)s?\b"),
    ("financial_report", r"\bfinancial (?:report|statements)\b"),
)
NON_REPORT = re.compile(
    r"\b(?:date of|release date|webcast|conference call|invitation|briefing|"
    r"presentation|notification of release|notice of release|transcript|advisory|"
    r"notice of meeting|access to the annual report)\b|"
    r"\b(?:delay|extension|postponement) (?:in|of|to)\b|"
    r"\b(?:report|accounts|results) (?:delay|postponement)\b"
)
MAX_PER_STOCK = 6


def report_type(title):
    words = " ".join(re.findall(r"[a-z0-9]+", title.casefold()))
    if NON_REPORT.search(words):
        return None
    return next((kind for kind, pattern in REPORT_TYPES if re.search(pattern, words)), None)


def read_roster(path):
    with path.open(encoding="utf-8-sig", newline="") as source:
        for line in source:
            if line.startswith("Company name,ASX code,"):
                columns = next(csv.reader([line]))
                break
        else:
            raise ValueError("ASX roster header not found")
        return {
            row["ASX code"]: row["Company name"]
            for row in csv.DictReader(source, fieldnames=columns)
            if re.fullmatch(r"[A-Z0-9]{1,4}", row.get("ASX code") or "")
        }


def build_catalog(index, earliest):
    with sqlite3.connect(index.resolve().as_uri() + "?mode=ro", uri=True, timeout=30) as db:
        rows = db.execute("""
            SELECT code,released_date,headline,source_url
            FROM releases
            WHERE released_date BETWEEN ? AND ?
            ORDER BY released_date DESC, code, source_url
        """, (earliest.isoformat(), date.today().isoformat())).fetchall()

    catalog = {}
    for code, released, headline, source_url in rows:
        if not re.fullmatch(r"[A-Z0-9]{1,4}", code):
            continue
        match = PDF_URL.fullmatch(source_url)
        if match is None:
            continue
        kind = report_type(headline)
        if kind is None:
            continue
        reports = catalog.setdefault(code, [])
        if len(reports) < MAX_PER_STOCK:
            reports.append({"id": match[1], "date": released, "title": headline, "type": kind})
    return dict(sorted(catalog.items()))


def write_json(path, catalog):
    with tempfile.NamedTemporaryFile("w", encoding="utf-8", dir=path.parent, delete=False) as output:
        temporary = Path(output.name)
        try:
            output.write("{\n")
            output.write(",\n".join(
                f"  {json.dumps(code)}: {json.dumps(reports, ensure_ascii=False)}"
                for code, reports in catalog.items()
            ))
            output.write("\n}\n")
            output.close()
            temporary.chmod(0o644)
            temporary.replace(path)
        finally:
            temporary.unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("index", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--since", type=date.fromisoformat, default=date(date.today().year - 2, 1, 1))
    parser.add_argument("--roster", type=Path, help="ASX company directory CSV for measuring coverage")
    parser.add_argument("--coverage", type=Path, help="Write one source and coverage row per roster company")
    args = parser.parse_args()
    if args.coverage and not args.roster:
        parser.error("--coverage requires --roster")
    catalog = build_catalog(args.index, args.since)
    if not catalog:
        parser.error("No ASX report URLs matched the selected date range")
    roster = read_roster(args.roster) if args.roster else {}
    write_json(args.output, catalog)
    print(f"{sum(map(len, catalog.values()))} links for {len(catalog)} tickers")
    if roster:
        print(f"{len(roster.keys() & catalog.keys())} of {len(roster)} ASX roster companies have a catalog report")
    if args.coverage:
        with args.coverage.open("w", encoding="utf-8", newline="") as output:
            writer = csv.writer(output)
            writer.writerow(("asx_code", "company_name", "asx_announcements", "report_links", "latest_report_date", "latest_report"))
            for code, name in sorted(roster.items()):
                reports = catalog.get(code, [])
                latest = reports[0] if reports else None
                writer.writerow((
                    code, name, f"https://www.asx.com.au/markets/trade-our-cash-market/announcements.{code.lower()}",
                    len(reports), latest["date"] if latest else "",
                    f"https://www.asx.com.au/asx/v2/statistics/displayAnnouncement.do?display=pdf&idsId={latest['id']}" if latest else "",
                ))


if __name__ == "__main__":
    main()
