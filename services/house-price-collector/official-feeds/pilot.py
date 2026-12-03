"""Private, opt-in pilot for official Domain and REA advertised prices."""

import argparse
from contextlib import closing, contextmanager, nullcontext
import fcntl
import json
import os
from pathlib import Path
import re
import sqlite3
import stat
import time

import domain_feed
import rea_feed


TTL_SECONDS = 24 * 60 * 60
REQUIRED = {
    "rea": ("REA_AGENCY_ID", "REA_CLIENT_ID", "REA_CLIENT_SECRET"),
    "domain": ("DOMAIN_STATE", "DOMAIN_SUBURB", "DOMAIN_API_KEY"),
}
SCOPES = {"rea": "listing:listings:export", "domain": "api_listings_read"}
SCHEMA = """
CREATE TABLE IF NOT EXISTS prices (
    provider TEXT NOT NULL, scope TEXT NOT NULL, listing_id TEXT NOT NULL,
    display_price TEXT NOT NULL, observed_at INTEGER NOT NULL,
    PRIMARY KEY (provider, scope, listing_id)
);
CREATE TABLE IF NOT EXISTS scopes (
    provider TEXT NOT NULL, scope TEXT NOT NULL,
    verified INTEGER NOT NULL, checked_at INTEGER NOT NULL,
    PRIMARY KEY (provider, scope)
);
CREATE TABLE IF NOT EXISTS rate_limits (
    provider TEXT PRIMARY KEY, retry_at INTEGER NOT NULL
);
CREATE VIEW IF NOT EXISTS current_prices AS
SELECT p.provider, p.scope, p.listing_id, p.display_price, p.observed_at
FROM prices p JOIN scopes s USING (provider, scope)
WHERE s.verified = 1 AND p.observed_at > CAST(strftime('%s','now') AS INTEGER) - 86400;
"""


class CacheError(RuntimeError):
    pass


@contextmanager
def private_file(path):
    fd = os.open(path, os.O_NOFOLLOW | os.O_RDWR | os.O_CREAT, 0o600)
    try:
        info = os.fstat(fd)
        if (
            not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid()
            or info.st_mode & 0o077 or info.st_nlink != 1
        ):
            raise CacheError("Cache files must be owner-only regular files")
        yield fd
    finally:
        os.close(fd)


@contextmanager
def cache(directory):
    directory = directory.expanduser()
    directory.mkdir(mode=0o700, exist_ok=True)
    info = directory.lstat()
    if not stat.S_ISDIR(info.st_mode) or info.st_uid != os.getuid() or info.st_mode & 0o077:
        raise CacheError("Cache directory must be owner-only and cannot be a symlink")
    database = directory / "pilot.sqlite3"
    with private_file(directory / "pilot.lock") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise CacheError("Another pilot run holds the private cache") from None
        with private_file(database):
            pass
        with closing(sqlite3.connect(database)) as db:
            db.execute("PRAGMA secure_delete = ON")
            db.executescript(SCHEMA)
            yield db


def prune(db, now):
    with db:
        db.execute("DELETE FROM prices WHERE observed_at <= ?", (now - TTL_SECONDS,))
        db.execute("DELETE FROM scopes WHERE checked_at <= ?", (now - TTL_SECONDS,))
        db.execute("DELETE FROM rate_limits WHERE retry_at <= ?", (now,))


def verify_scope(db, provider, scope, verified, now):
    db.execute("INSERT OR REPLACE INTO scopes VALUES (?, ?, ?, ?)",
               (provider, scope, int(verified), now))


def update_cache(db, provider, scope, rows, now):
    # A full snapshot replaces the exact provider scope, including removals and price withholding.
    with db:
        db.execute("DELETE FROM prices WHERE provider = ? AND scope = ?", (provider, scope))
        db.executemany(
            "INSERT INTO prices VALUES (?, ?, ?, ?, ?)",
            ((provider, scope, listing_id, display, now) for listing_id, display in rows),
        )
        verify_scope(db, provider, scope, True, now)


def domain_rows(settings):
    location = {
        "state": settings["DOMAIN_STATE"],
        "suburb": settings["DOMAIN_SUBURB"],
        "postCode": settings.get("DOMAIN_POSTCODE", ""),
    }
    feed = domain_feed.DomainFeed(settings["DOMAIN_API_KEY"])
    result = feed.collect([location])
    if not result.complete:
        if result.http_status in {401, 403}:
            return ("blocked", [], "Domain denied access. Check the API key and api_listings_read.",
                    result.retry_after_seconds)
        if result.http_status == 429:
            return "rate_limited", [], "Domain returned HTTP 429.", result.retry_after_seconds or 60
        if result.http_status == 503:
            return "incomplete", [], "Domain returned HTTP 503.", result.retry_after_seconds
        return "incomplete", [], "Domain did not return a complete snapshot.", result.retry_after_seconds
    rows = []
    for item in result.observations:
        if (item.get("property_type") or "").casefold() == "house":
            display = rea_feed.valid_price_view(item["display_price"])
            if display:
                rows.append((item["provider_listing_id"], display))
    return "complete", rows, "", 0


def rea_rows(settings):
    try:
        token = rea_feed.acquire_token(settings["REA_CLIENT_ID"], settings["REA_CLIENT_SECRET"])
        rows = rea_feed.collect(settings["REA_AGENCY_ID"], token)
    except rea_feed.FeedError as error:
        if error.status in {401, 403} or "missing listing:listings:export" in str(error):
            return ("blocked", [], "REA denied access. Check REA agency authorisation and listing:listings:export.",
                    error.retry_after or 0)
        if error.status == 429:
            retry = error.retry_after if error.retry_after is not None else 60
            return "rate_limited", [], "REA returned HTTP 429.", retry
        return "incomplete", [], str(error), error.retry_after or 0
    return "complete", [(item.listing_id, item.price_display) for item in rows], "", 0


def scope_key(provider, settings):
    if provider == "rea":
        if not re.fullmatch(r"[A-Za-z]{6}", settings.get("REA_AGENCY_ID", "")):
            raise ValueError
        return settings["REA_AGENCY_ID"].upper()
    location = domain_feed._location({
        "state": settings.get("DOMAIN_STATE", ""),
        "suburb": settings.get("DOMAIN_SUBURB", ""),
        "postCode": settings.get("DOMAIN_POSTCODE", ""),
    })
    return json.dumps([location["state"], location["suburb"].casefold(), location["postCode"]],
                      ensure_ascii=False, separators=(",", ":"))


def run(provider, settings, db=None):
    now = int(time.time())
    if db is not None:
        prune(db, now)
    missing = [name for name in REQUIRED[provider] if not settings.get(name)]
    summary = {"provider": provider, "status": "blocked", "count": 0, "required_scope": SCOPES[provider]}
    try:
        scope = scope_key(provider, settings)
    except ValueError:
        scope = None
    if db is not None and scope is not None:
        with db:
            # A failed or interrupted check must not continue to certify an older snapshot.
            verify_scope(db, provider, scope, False, now)
    if missing:
        return {**summary, "missing": missing}
    if scope is None:
        return {**summary, "reason": "Invalid provider scope configuration."}
    if db is not None:
        retry = db.execute("SELECT retry_at FROM rate_limits WHERE provider = ?", (provider,)).fetchone()
        if retry:
            return {**summary, "status": "backoff", "retry_after_seconds": retry[0] - now}
    try:
        status, rows, reason, retry_after = (rea_rows if provider == "rea" else domain_rows)(settings)
    except ValueError:
        return {**summary, "reason": "Invalid provider credentials or scope configuration."}
    current_time = int(time.time())
    if status == "complete" and now + TTL_SECONDS <= current_time:
        status, rows, reason = "incomplete", [], "The snapshot expired before verification."
    if db is not None:
        prune(db, current_time)
        if retry_after:
            with db:
                db.execute("INSERT OR REPLACE INTO rate_limits VALUES (?, ?)",
                           (provider, min(current_time + retry_after, 2**63 - 1)))
        if status == "complete":
            update_cache(db, provider, scope, rows, now)
    if status == "complete" and not rows:
        status, reason = "no_prices", "The scope returned no qualifying advertised house prices."
    summary.update(status=status, count=len(rows))
    if reason:
        summary["reason"] = reason
    if retry_after:
        summary["retry_after_seconds"] = retry_after
    return summary


def main(argv=None, *, settings=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("provider", choices=(*REQUIRED, "prune"))
    parser.add_argument("--cache-dir", type=Path, help="Opt in to a private SQLite cache in this directory")
    args = parser.parse_args(argv)
    if args.provider == "prune" and args.cache_dir is None:
        parser.error("prune requires --cache-dir")
    try:
        with (cache(args.cache_dir) if args.cache_dir else nullcontext()) as db:
            if args.provider == "prune":
                prune(db, int(time.time()))
                result = {"status": "complete", "operation": "prune"}
            else:
                result = run(args.provider, os.environ if settings is None else settings, db)
    except (OSError, sqlite3.Error):
        result = {"status": "blocked", "reason": "Could not open or update the private SQLite cache."}
    except CacheError as error:
        result = {"status": "blocked", "reason": str(error)}
    print(json.dumps(result))
    return {"complete": 0, "no_prices": 3}.get(result["status"], 2)


if __name__ == "__main__":
    os.umask(0o077)
    raise SystemExit(main())
