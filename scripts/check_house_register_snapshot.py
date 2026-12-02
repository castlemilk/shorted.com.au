"""Compare Shorted's current House PDFs with ANU Cybernetic Studio's nightly directory.

The source is the CC BY 4.0 Peculiar Interests dataset. Only document identifiers,
official URLs and SHA-256 hashes are used. Run with the collector's DATABASE_URL.
"""

import datetime as dt
import json
import os
import re
import sys
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

import psycopg2

REPO = "ANUcybernetics/peculiar-interests"
INDEX = "raw/house/48/index.json"
LISTING = "https://www.aph.gov.au/Senators_and_Members/Members/Register"
API = "https://interests-register-api-public.aph.gov.au/api/members"
LIMIT = 2 * 1024 * 1024


def read_json(url):
    req = Request(url, headers={"User-Agent": "Shorted-InfluenceCollector/1.0 (+https://shorted.com.au)"})
    with urlopen(req, timeout=25) as response:
        data = response.read(LIMIT + 1)
        if len(data) > LIMIT:
            raise ValueError("Public directory record exceeds the size limit")
        return json.loads(data)


def official_url(row):
    url = row["url"]
    if row["kind"] == "api" and url == f"{API}/{row['aph_id']}/statement/48":
        return url
    parts = urlsplit(url)
    if (row["kind"] == "static" and parts.scheme == "https"
            and parts.netloc in {"www.aph.gov.au", "static.aph.gov.au"}
            and re.fullmatch(r"/-/media/03_Senators_and_Members/32_Members/Register/48p/[A-Za-z]+/[A-Za-z0-9_%-]+[.]pdf", parts.path, re.I)):
        return "https://www.aph.gov.au" + parts.path
    raise ValueError("Unrecognised official statement URL")


def compare(documents, read=read_json, now=None):
    now = now or dt.datetime.now(dt.timezone.utc)
    history = read(f"https://api.github.com/repos/{REPO}/commits?path={INDEX}&per_page=1")
    sha = history[0]["sha"]
    if not re.fullmatch(r"[0-9a-f]{40}", sha):
        raise ValueError("Invalid snapshot revision")
    committed = dt.datetime.fromisoformat(history[0]["commit"]["committer"]["date"].replace("Z", "+00:00"))
    if not dt.timedelta(0) <= now - committed <= dt.timedelta(days=28):
        raise ValueError("Directory publication is stale or in the future")
    base = f"https://raw.githubusercontent.com/{REPO}/{sha}"
    index = read(f"{base}/{INDEX}")
    if index["parliament"] != 48 or index["source_url"] != LISTING or not index["entries"]:
        raise ValueError("Unexpected House directory")
    entries = {}
    people = set()
    for row in index["entries"]:
        person = row["aph_id"]
        if not re.fullmatch(r"[A-Za-z0-9]+", person) or person in people:
            raise ValueError("Missing or duplicate member identifier")
        people.add(person)
        url = official_url(row)
        if url in entries:
            raise ValueError("Duplicate official URL")
        entries[url] = row
    missing = len(documents.keys() - entries.keys())
    new = len(entries.keys() - documents.keys())
    changed = []
    for url in sorted(documents.keys() & entries.keys()):
        row = entries[url]
        record = read(f"{base}/data/48/house/{row['aph_id']}.json")
        source = record["source"]
        if (record["aph_id"] != row["aph_id"] or record["chamber"] != "house"
                or record["parliament"] != 48 or source["url"] != row["url"]
                or not re.fullmatch(r"[0-9a-f]{64}", source["sha256"])):
            raise ValueError("Statement metadata disagrees with the pinned directory")
        if source["sha256"] != documents[url]:
            changed.append(url)
    return {"revision": sha, "published": committed.isoformat(), "listing": LISTING,
            "members": len(entries), "new": new, "absent": missing,
            "matching_pdfs": len(documents.keys() & entries.keys()) - len(changed),
            "changed": changed}


def main():
    with psycopg2.connect(os.environ["DATABASE_URL"], connect_timeout=10) as db:
        db.set_session(readonly=True)
        with db.cursor() as cursor:
            cursor.execute("""
                SELECT source_url,content_sha256 FROM register_documents
                WHERE chamber='house' AND parliament=48 AND superseded_by IS NULL
                  AND last_listed_at=(SELECT max(last_listed_at) FROM register_documents
                                      WHERE chamber='house' AND parliament=48)
            """)
            documents = dict(cursor.fetchall())
    if not documents:
        raise ValueError("Production House manifest is empty")
    result = compare(documents)
    print(json.dumps(result, indent=2))
    return int(bool(result["new"] or result["absent"] or result["changed"]))


if __name__ == "__main__":
    sys.exit(main())
