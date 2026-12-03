from contextlib import closing, redirect_stdout
import io
import json
import os
from pathlib import Path
import sqlite3
from tempfile import TemporaryDirectory
import time
import unittest
from urllib.error import HTTPError
from unittest.mock import patch

import pilot
from test_domain_feed import FakeOpener, property_row
from test_rea_feed import headers, listing, page

REA = {"REA_AGENCY_ID": "ABCDEF", "REA_CLIENT_ID": "fake", "REA_CLIENT_SECRET": "fake"}
DOMAIN = {"DOMAIN_STATE": "VIC", "DOMAIN_SUBURB": "Richmond", "DOMAIN_POSTCODE": "3121", "DOMAIN_API_KEY": "fake"}
TOKEN = (b'{"scope":"listing:listings:export","token_type":"bearer","access_token":"fixture"}', headers())


class PilotTests(unittest.TestCase):
    def setUp(self):
        temporary = TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.directory = Path(temporary.name)

    def invoke(self, provider, settings, cache=True):
        args = [provider]
        if cache:
            args += ["--cache-dir", str(self.directory)]
        output = io.StringIO()
        with redirect_stdout(output):
            code = pilot.main(args, settings=settings)
        return code, json.loads(output.getvalue())

    def select(self, sql):
        with closing(sqlite3.connect(self.directory / "pilot.sqlite3")) as db:
            return db.execute(sql).fetchall()

    def test_unconfigured_run_blocks_both_providers_without_requests(self):
        for provider in ("rea", "domain"):
            with patch.object(pilot.rea_feed, "_request") as rea, patch.object(pilot.domain_feed, "build_opener") as domain:
                code, result = self.invoke(provider, {}, cache=False)
                self.assertEqual(code, 2)
                self.assertEqual(result["status"], "blocked")
                self.assertEqual(result["required_scope"], pilot.SCOPES[provider])
                self.assertEqual(set(result["missing"]), set(pilot.REQUIRED[provider]))
                rea.assert_not_called()
                domain.assert_not_called()

    def test_rea_without_cache_outputs_count_only(self):
        with patch.object(pilot.rea_feed, "_request", side_effect=[TOKEN, (page(listing()), headers())]):
            code, result = self.invoke("rea", REA, cache=False)
        self.assertEqual(code, 0)
        self.assertEqual(result["count"], 1)
        self.assertNotIn("fixture", str(result))
        self.assertEqual(list(self.directory.iterdir()), [])

    def test_rea_replaces_only_complete_authorized_scope(self):
        initial = (page(listing()), headers())
        other = (page(listing(id_="other-listing", agency="ZZZZZZ")), headers())
        withheld = (page(listing(view="<priceView>Contact Agent</priceView>")), headers())
        with patch.object(pilot.rea_feed, "_request", side_effect=[TOKEN, initial, TOKEN, other, TOKEN, withheld]):
            self.assertEqual(self.invoke("rea", REA)[0], 0)
            self.assertEqual(self.invoke("rea", {**REA, "REA_AGENCY_ID": "ZZZZZZ"})[0], 0)
            self.assertEqual(self.select("SELECT count(*) FROM current_prices"), [(2,)])
            code, summary = self.invoke("rea", REA)
            self.assertEqual((code, summary["status"]), (3, "no_prices"))
        self.assertEqual(self.select("SELECT scope, listing_id FROM current_prices"), [("ZZZZZZ", "other-listing")])
        self.assertEqual(self.select("SELECT scope FROM prices"), [("ZZZZZZ",)])

    def test_domain_partial_does_not_write_observations_or_certify_old_snapshot(self):
        complete = FakeOpener(([property_row(display="$800,000")], {"X-Total-Count": "1"}))
        partial = FakeOpener(([property_row(display="$700,000")], {"X-Total-Count": "2"}))
        with patch.object(pilot.domain_feed, "build_opener", side_effect=[complete, partial]):
            self.assertEqual(self.invoke("domain", DOMAIN)[0], 0)
            self.assertEqual(self.select("SELECT display_price FROM current_prices"), [("$800,000",)])
            code, summary = self.invoke("domain", DOMAIN)
        self.assertEqual(code, 2)
        self.assertEqual(summary["status"], "incomplete")
        self.assertEqual(self.select("SELECT display_price FROM prices"), [("$800,000",)])
        self.assertEqual(self.select("SELECT display_price FROM current_prices"), [])

    def test_domain_inconsistent_pages_leave_cached_rows_unverified(self):
        first_page = [property_row(index, display=None) for index in range(1, 51)]
        second_pages = (
            ([property_row(50, display="$700,000")], {"X-Total-Count": "51"}),
            ([property_row(51, display="$700,000")], {"X-Total-Count": "52"}),
        )
        for second_page in second_pages:
            with self.subTest(second_page=second_page):
                complete = FakeOpener(([property_row(display="$800,000")], {"X-Total-Count": "1"}))
                partial = FakeOpener((first_page, {"X-Total-Count": "51"}), second_page)
                with patch.object(pilot.domain_feed, "build_opener", side_effect=[complete, partial]):
                    self.assertEqual(self.invoke("domain", DOMAIN)[0], 0)
                    code, summary = self.invoke("domain", DOMAIN)
                self.assertEqual((code, summary["status"]), (2, "incomplete"))
                self.assertEqual(self.select("SELECT display_price FROM prices"), [("$800,000",)])
                self.assertEqual(self.select("SELECT display_price FROM current_prices"), [])

    def test_domain_contact_text_removes_prior_price(self):
        complete = FakeOpener(([property_row(display="$800,000")], {"X-Total-Count": "1"}))
        withheld = FakeOpener(([property_row(display="Contact Agent 0412345678")], {"X-Total-Count": "1"}))
        with patch.object(pilot.domain_feed, "build_opener", side_effect=[complete, withheld]):
            self.assertEqual(self.invoke("domain", DOMAIN)[1]["count"], 1)
            code, summary = self.invoke("domain", DOMAIN)
            self.assertEqual((code, summary["status"], summary["count"]), (3, "no_prices", 0))
        self.assertEqual(self.select("SELECT * FROM prices"), [])


    def test_non_house_and_non_monetary_text_never_count(self):
        apartment = property_row(display="$800,000")
        apartment["listing"]["propertyDetails"]["propertyType"] = "Apartment"
        for value in ("Contact Agent", "202611", "Auction 01/12/2026", "3 bedrooms", "0412345678"):
            with self.subTest(value=value):
                fixture = FakeOpener(([apartment, property_row(100, display=value)],
                                      {"X-Total-Count": "2"}))
                with patch.object(pilot.domain_feed, "build_opener", return_value=fixture):
                    code, summary = self.invoke("domain", DOMAIN, cache=False)
                self.assertEqual((code, summary["status"], summary["count"]), (3, "no_prices", 0))

    def test_unprivileged_rea_token_denies_before_export(self):
        token = (b'{"scope":"listing:listings:write","token_type":"bearer","access_token":"fixture"}', headers())
        with patch.object(pilot.rea_feed, "_request", return_value=token) as send:
            code, summary = self.invoke("rea", REA, cache=False)
        self.assertEqual(code, 2)
        self.assertEqual(summary["status"], "blocked")
        self.assertEqual(send.call_count, 1)

    def test_rate_limit_is_remembered_across_scopes(self):
        failure = pilot.rea_feed.FeedError("HTTP 429", status=429, retry_after=45)
        with patch.object(pilot.rea_feed, "_request", side_effect=[TOKEN, failure]) as send:
            self.assertEqual(self.invoke("rea", REA)[1]["retry_after_seconds"], 45)
            self.assertEqual(self.invoke("rea", {**REA, "REA_AGENCY_ID": "ZZZZZZ"})[1]["status"], "backoff")
            self.assertEqual(send.call_count, 2)

    def test_complete_empty_snapshot_clears_scope_without_certifying_health(self):
        complete = FakeOpener(([property_row(display="$800,000")], {"X-Total-Count": "1"}))
        empty = FakeOpener(([], {"X-Total-Count": "0"}))
        with patch.object(pilot.domain_feed, "build_opener", side_effect=[complete, empty]):
            self.assertEqual(self.invoke("domain", DOMAIN)[0], 0)
            code, summary = self.invoke("domain", DOMAIN)
        self.assertEqual((code, summary["status"], summary["count"]), (3, "no_prices", 0))
        self.assertEqual(self.select("SELECT display_price FROM prices"), [])

    def test_503_retry_after_stops_future_requests_for_both_providers(self):
        domain = FakeOpener(HTTPError(
            "https://api.domain.com.au", 503, "unavailable", headers(retry_after="60"), io.BytesIO(),
        ))
        rea = pilot.rea_feed.FeedError("REA request failed (HTTP 503)", status=503, retry_after=60)
        with patch.object(pilot.domain_feed, "build_opener", return_value=domain), \
             patch.object(pilot.rea_feed, "_request", side_effect=[TOKEN, rea]) as rea_send:
            for provider, settings in (("domain", DOMAIN), ("rea", REA)):
                with self.subTest(provider=provider):
                    code, summary = self.invoke(provider, settings)
                    self.assertEqual((code, summary["status"], summary["retry_after_seconds"]),
                                     (2, "incomplete", 60))
                    code, summary = self.invoke(provider, settings)
                    self.assertEqual((code, summary["status"]), (2, "backoff"))
                    self.assertGreater(summary["retry_after_seconds"], 0)
            self.assertEqual(len(domain.requests), 1)
            self.assertEqual(rea_send.call_count, 2)

    def test_expired_rows_are_invisible_and_pruned(self):
        with pilot.cache(self.directory) as db:
            pilot.update_cache(db, "rea", "ABCDEF", [("fixture", "$500,000")],
                               int(time.time()) - pilot.TTL_SECONDS)
        self.assertEqual(self.select("SELECT * FROM current_prices"), [])
        self.assertEqual(self.invoke("prune", {})[0], 0)
        self.assertEqual(self.select("SELECT * FROM prices"), [])
        self.assertEqual((self.directory / "pilot.sqlite3").stat().st_mode & 0o777, 0o600)

    def test_refuses_nonprivate_directory(self):
        os.chmod(self.directory, 0o755)
        self.assertEqual(self.invoke("rea", REA)[1]["status"], "blocked")
        self.assertEqual(list(self.directory.iterdir()), [])


if __name__ == "__main__":
    unittest.main()
