import io
import json
import unittest
from email.message import Message
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.parse import parse_qs, urlsplit

import rea_feed


def listing(
    id_="fixture-1", *, tag="residential", status="current", category="House",
    agency="ABCDEF", country="AUS", view="", price="<price>650000</price>",
    address_display="yes",
):
    return f"""
    <{tag} status="{status}">
      <agentID>{agency}</agentID><uniqueID>{id_}</uniqueID>
      <category name="{category}"/>{price}{view}
      <address display="{address_display}">
        <street>Synthetic Street</street><suburb>Richmond</suburb><state>VIC</state>
        <postcode>3121</postcode><country>{country}</country>
      </address>
      <listingAgent id="1"><email>private@example.invalid</email></listingAgent>
    </{tag}>
    """


def page(*rows):
    return ('<?xml version="1.0" encoding="UTF-8"?>'
            '<!DOCTYPE propertyList SYSTEM "http://reaxml.realestate.com.au/propertyList.dtd">'
            "<propertyList>" + "".join(rows) + "</propertyList>").encode()


def headers(**fields):
    message = Message()
    for name, value in fields.items():
        message[name.replace("_", "-")] = value
    return message


class FeedTests(unittest.TestCase):
    def test_display_price_view_is_authoritative(self):
        rows = rea_feed.parse_page(page(listing(
            view="<priceView>Between $400,000 and $600,000</priceView>",
            address_display="no",
        )), "ABCDEF")
        self.assertEqual(rows, [
            rea_feed.Listing("ABCDEF", "fixture-1", "Between $400,000 and $600,000", "Richmond", "VIC", "")
        ])

    def test_documented_default_and_explicit_affirmative_display(self):
        for attr in ("", ' display="yes"', ' display="1"', ' display="true"'):
            with self.subTest(attr=attr):
                result = rea_feed.parse_page(page(listing(price=f"<price{attr}>650000.25</price>")), "ABCDEF")
                self.assertEqual(result[0].price_display, "$650,000.25")
                self.assertEqual(result[0].postcode, "3121")

    def test_ignores_hidden_and_contact_replacements(self):
        options = (
            {"price": '<price display="false">650000</price>', "view": "<priceView>$600k</priceView>"},
            {"price": '<price display="0">650000</price>'},
            {"price": '<price display="no">650000</price>'},
            {"price": '<price display="unknown">650000</price>'},
            {"view": "<priceView>Contact Agent</priceView>"},
            {"view": "<priceView>450K call 0412345678</priceView>"},
            {"view": "<priceView>Price withheld</priceView>"},
            {"view": "<priceView>Under Offer</priceView>"},
            {"view": "<priceView>$600,000 email a@example.invalid</priceView>"},
            {"view": '<priceView display="no">$600,000</priceView>'},
        )
        for option in options:
            with self.subTest(option=option):
                self.assertEqual(rea_feed.parse_page(page(listing(**option)), "ABCDEF"), [])

    def test_filters_unqualified_property_types_and_statuses(self):
        result = rea_feed.parse_page(page(
            listing(status="sold"), listing(status="offmarket"), listing(status="comingsoon"),
            listing(tag="rental"), listing(category="Unit"), listing(country="NZ"), listing(),
        ), "ABCDEF")
        self.assertEqual(len(result), 1)

    def test_malformed_xml_and_unexpected_agency_raise(self):
        for data in (b"<propertyList>", b"<html/>", page(listing(agency="ZZZZZZ")),
                     b'<!DOCTYPE propertyList [<!ENTITY secret "payload">]><propertyList/>'):
            with self.subTest(data=data):
                with self.assertRaises(rea_feed.FeedError):
                    rea_feed.parse_page(data, "ABCDEF")

    def test_pagination_keeps_the_query_and_uses_documented_request(self):
        responses = (
            (page(listing()), headers(x_next_link='"/v1/export?agency_id=ABCDEF&page=123"')),
            (page(listing(id_="fixture-2")), headers()),
        )
        with patch.object(rea_feed, "_request", side_effect=responses) as send:
            rows = rea_feed.collect("ABCDEF", "fake-token")
        self.assertEqual([row.listing_id for row in rows], ["fixture-1", "fixture-2"])
        requests = [attempt.args[0] for attempt in send.call_args_list]
        for request in requests:
            target = urlsplit(request.full_url)
            params = parse_qs(target.query)
            self.assertEqual((target.scheme, target.netloc, target.path),
                             ("https", "api.realestate.com.au", "/listing/v1/export"))
            self.assertEqual(request.get_method(), "GET")
            self.assertEqual(request.headers["Authorization"], "Bearer fake-token")
            self.assertEqual(params["agency_id"], ["ABCDEF"])
            self.assertEqual(params["status"], ["current"])
            self.assertEqual(params["listing_types"], ["residential"])
        self.assertEqual(parse_qs(urlsplit(requests[1].full_url).query)["page"], ["123"])

    def test_partial_snapshot_preserves_status_for_retry(self):
        first = (page(listing()), headers(x_next_link="/v1/export?page=123"))
        for code in (401, 403, 404, 429, 500, 503):
            failure = HTTPError("https://api.realestate.com.au", code, "protected",
                                headers(retry_after="45"), io.BytesIO(b"private"))
            received = type("Response", (io.BytesIO,), {"status": 200, "headers": first[1]})(first[0])
            with patch.object(rea_feed, "build_opener") as make_opener:
                make_opener.return_value.open.side_effect = [received, failure]
                with self.assertRaises(rea_feed.FeedError) as raised:
                    rea_feed.collect("ABCDEF", "fake-token")
            self.assertEqual(raised.exception.status, code)
            self.assertEqual(raised.exception.retry_after, 45)
            self.assertNotIn("private", str(raised.exception))

    def test_unexpected_links_are_rejected_without_another_request(self):
        for link in (
            "https://example.invalid/listing/v1/export?page=123",
            "/v1/export?agency_id=ZZZZZZ&page=123",
            "/v1/export?page=123&status=sold",
            "/v1/export?page=123&page=124",
        ):
            with self.subTest(link=link):
                with patch.object(rea_feed, "_request", return_value=(page(), headers(x_next_link=link))) as send:
                    with self.assertRaises(rea_feed.FeedError):
                        rea_feed.collect("ABCDEF", "fake-token")
                    self.assertEqual(send.call_count, 1)

    def test_bounds_and_cycle_fail_without_returning_rows(self):
        response = (page(), headers(x_next_link="/v1/export?page=123"))
        for cap in (1, 2):
            with patch.object(rea_feed, "_request", return_value=response) as send:
                with self.assertRaises(rea_feed.FeedError):
                    rea_feed.collect("ABCDEF", "fake-token", max_pages=cap)
            self.assertEqual(send.call_count, cap)

    def test_oauth_requires_export_scope(self):
        for scope in ("listing:listings:export", "listing:listings:write"):
            data = json.dumps({"access_token": "fake-token", "token_type": "bearer", "scope": scope}).encode()
            with patch.object(rea_feed, "_request", return_value=(data, headers())) as send:
                if scope.endswith(":export"):
                    self.assertEqual(rea_feed.acquire_token("fake-id", "fake-secret"), "fake-token")
                else:
                    with self.assertRaises(rea_feed.FeedError):
                        rea_feed.acquire_token("fake-id", "fake-secret")
            request = send.call_args.args[0]
            self.assertEqual(request.full_url, "https://api.realestate.com.au/oauth/token")
            self.assertEqual(request.get_method(), "POST")
            self.assertEqual(request.data, b"grant_type=client_credentials")


if __name__ == "__main__":
    unittest.main()
