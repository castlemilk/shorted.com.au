import json
import unittest
from datetime import datetime, timezone
from email.message import Message
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from io import BytesIO
from threading import Thread
from urllib.error import HTTPError, URLError
from unittest.mock import patch

from domain_feed import DomainFeed, _NoRedirect, _retry_after


RICHMOND = {"state": "vic", "suburb": "Richmond", "postcode": "3121"}
PYRMONT = {"state": "NSW", "suburb": "Pyrmont", "postCode": "2009"}


def listing(listing_id=99, *, display="Contact Agent", **fields):
    return {
        "id": listing_id,
        "listingType": "Sale",
        "priceDetails": {"displayPrice": display, "price": 800000},
        "propertyDetails": {
            "state": "VIC", "suburb": "RICHMOND", "postcode": "3121",
            "propertyType": "House", "displayableAddress": "1 Example St",
        },
        "listingSlug": "1-example-st-richmond-vic-3121-99",
        **fields,
    }


def property_row(*args, **kwargs):
    return {"type": "PropertyListing", "listing": listing(*args, **kwargs)}


class FakeOpener:
    def __init__(self, *resps):
        self.resps = iter(resps)
        self.requests = []

    def open(self, request, *, timeout):
        self.requests.append(request)
        spec = next(self.resps)
        if isinstance(spec, Exception):
            raise spec
        payload, headers = spec
        response = BytesIO(payload if isinstance(payload, bytes) else json.dumps(payload).encode())
        response.headers = headers
        return response


class DomainFeedTests(unittest.TestCase):
    def test_repeat_across_pages_includes_unpriced_and_normalizes_id(self):
        opener = FakeOpener(
            ([property_row(display=None)], {"X-Total-Count": "2"}),
            ([property_row("99", display="$800,000")], {"X-Total-Count": "2"}),
        )
        result = DomainFeed("test-key", opener=opener).collect([RICHMOND], page_size=1)
        self.assertFalse(result.complete)
        self.assertIn("listing ID repeated across pages", result.issues[0])

    def test_duplicate_ids_are_tracked_per_scope(self):
        opener = FakeOpener(
            ([property_row()], {"X-Total-Count": "1"}),
            ([property_row()], {"X-Total-Count": "1"}),
        )
        result = DomainFeed("test-key", opener=opener).collect([RICHMOND, RICHMOND], page_size=1)
        self.assertTrue(result.complete)
        self.assertEqual(len(result.observations), 1)

    def test_inconsistent_supplied_totals_across_pages(self):
        opener = FakeOpener(
            ([property_row()], {"X-Total-Count": "4"}),
            ([property_row(100)], {}),
            ([property_row(101)], {"X-Total-Count": "3"}),
        )
        result = DomainFeed("test-key", opener=opener).collect([RICHMOND], page_size=1)
        self.assertFalse(result.complete)
        self.assertIn("X-Total-Count changed across pages", result.issues[0])
        self.assertEqual(result.pages_fetched, 3)

    def test_request_and_raw_price_normalization(self):
        opener = FakeOpener(([property_row(display="  $800,000 – $850,000 ")],
                              {"X-Total-Count": "1"}))
        result = DomainFeed("test-key", opener=opener).collect([RICHMOND])
        self.assertTrue(result.complete)
        self.assertEqual(result.pages_fetched, 1)
        request = opener.requests[0]
        self.assertEqual(request.get_method(), "POST")
        self.assertEqual(request.full_url, "https://api.domain.com.au/v1/listings/residential/_search")
        self.assertEqual(request.get_header("X-api-key"), "test-key")
        self.assertEqual(json.loads(request.data), {
            "listingType": "Sale", "propertyTypes": ["House"], "pageNumber": 1, "pageSize": 50,
            "locations": [{"state": "VIC", "suburb": "Richmond", "postCode": "3121",
                           "includeSurroundingSuburbs": False}],
        })
        row, = result.observations
        self.assertEqual(row["listing_id"], "domain:99")
        self.assertEqual(row["provider_listing_id"], "99")
        self.assertEqual(row["display_price"], "  $800,000 – $850,000 ")
        self.assertNotIn("url", row)
        self.assertNotIn("address", row)
        self.assertEqual(datetime.fromisoformat(row["observed_at"]).tzinfo, timezone.utc)
        self.assertNotIn("price", row)

    def test_project_observations_and_missing_display(self):
        opener = FakeOpener(([
            {"type": "Project", "listings": [listing(), listing(100, display=None)]},
            property_row(),
        ], {}))
        result = DomainFeed("test-key", opener=opener).collect([RICHMOND])
        self.assertTrue(result.complete)
        self.assertEqual(len(result.observations), 1)
        self.assertEqual(result.observations[0]["display_price"], "Contact Agent")

    def test_rejects_unscoped_or_rental_rows(self):
        opener = FakeOpener(([
            property_row(),
            property_row(101, listingType="Rent"),
            property_row(102, propertyDetails={"state": "VIC", "suburb": "Richmond",
                                               "postcode": "3122"}),
            property_row(True),
        ], {}))
        result = DomainFeed("test-key", opener=opener).collect([RICHMOND])
        self.assertFalse(result.complete)
        self.assertEqual([x["listing_id"] for x in result.observations], ["domain:99"])
        self.assertEqual(len(result.issues), 3)

    def test_429_stops_before_next_scope_and_keeps_prior_rows(self):
        headers = Message()
        headers["Retry-After"] = "48191"
        opener = FakeOpener(([property_row()], {"X-Total-Count": "2"}),
                            HTTPError("https://api.domain.com.au", 429, "Too Many Requests",
                                      headers, BytesIO(b"must never be logged")))
        result = DomainFeed("test-key", opener=opener).collect([RICHMOND, PYRMONT], page_size=1)
        self.assertFalse(result.complete)
        self.assertEqual(result.retry_after_seconds, 48191)
        self.assertEqual(result.pages_fetched, 1)
        self.assertEqual(len(result.observations), 1)
        self.assertEqual(result.issues, ["Domain scope 1, page 2: HTTP 429"])
        self.assertEqual([json.loads(req.data)["pageNumber"] for req in opener.requests], [1, 2])

    def test_retry_after_http_date_and_invalid_value(self):
        now = datetime(2026, 1, 1, 0, 0, 0, tzinfo=timezone.utc)
        self.assertEqual(_retry_after({"Retry-After": "Thu, 01 Jan 2026 00:01:30 GMT"}, now), 90)
        self.assertEqual(_retry_after({"Retry-After": "bad-date"}, now), 0)

    def test_page_limit_is_partial(self):
        opener = FakeOpener(([property_row()], {}))
        result = DomainFeed("test-key", opener=opener).collect(
            [RICHMOND], page_size=1, max_pages=1)
        self.assertFalse(result.complete)
        self.assertEqual(result.pages_fetched, 1)
        self.assertEqual(len(result.observations), 1)

    def test_invalid_json_is_partial_and_next_scope_can_succeed(self):
        opener = FakeOpener((b"oops", {}), ([], {}))
        result = DomainFeed("test-key", opener=opener).collect([RICHMOND, PYRMONT])
        self.assertFalse(result.complete)
        self.assertEqual(result.pages_fetched, 1)
        self.assertEqual(len(opener.requests), 2)

    def test_network_failure_stops_without_exposing_transport_exception(self):
        opener = FakeOpener(URLError("sensitive diagnostics"))
        result = DomainFeed("test-key", opener=opener).collect([RICHMOND, PYRMONT])
        self.assertEqual(result.pages_fetched, 0)
        self.assertEqual(result.issues, ["Domain scope 1, page 1: network or response transport error"])
        self.assertEqual(len(opener.requests), 1)

    def test_rejects_unbounded_or_invalid_configuration_before_request(self):
        opener = FakeOpener()
        feed = DomainFeed("test-key", opener=opener)
        for scope in ([], [{}], [{"state": "VIC"}], [RICHMOND] * 21):
            with self.assertRaises(ValueError):
                feed.collect(scope)
        self.assertEqual(opener.requests, [])

    def test_full_http_round_trip_with_local_provider_fixture(self):
        requests = []

        class ProviderFixture(BaseHTTPRequestHandler):
            def do_POST(self):
                body = self.rfile.read(int(self.headers["Content-Length"]))
                requests.append((self.path, self.headers.get("X-API-Key"), json.loads(body)))
                result = json.dumps([property_row()]).encode()
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(result)))
                self.send_header("X-Total-Count", "1")
                self.end_headers()
                self.wfile.write(result)

            def log_message(self, *args):
                pass

        with ThreadingHTTPServer(("127.0.0.1", 0), ProviderFixture) as server:
            worker = Thread(target=server.serve_forever, daemon=True)
            worker.start()
            endpoint = f"http://127.0.0.1:{server.server_port}/v1/listings/residential/_search"
            try:
                with patch("domain_feed._ENDPOINT", endpoint):
                    result = DomainFeed("test-key").collect([RICHMOND])
            finally:
                server.shutdown()
                worker.join()

        path, api_key, body = requests[0]
        self.assertEqual(path, "/v1/listings/residential/_search")
        self.assertEqual(api_key, "test-key")
        self.assertEqual(body["locations"][0]["postCode"], "3121")
        self.assertTrue(result.complete)
        self.assertEqual(result.observations[0]["display_price"], "Contact Agent")

    def test_redirect_handler_does_not_forward_credentials(self):
        self.assertIsNone(_NoRedirect().redirect_request(None, None, 302, "", {}, "https://elsewhere"))


if __name__ == "__main__":
    unittest.main()
