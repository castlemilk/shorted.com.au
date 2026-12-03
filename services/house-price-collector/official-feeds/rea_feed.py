"""Read-only adapter for the agency-scoped REA Partner Listing Export API."""

import base64
import http.client
import json
import re
from dataclasses import dataclass
from decimal import Decimal
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qsl, urlencode, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener
from xml.etree import ElementTree

_HOST = "api.realestate.com.au"
_EXPORT_PATH = "/listing/v1/export"
_EXPORT = "https://" + _HOST + _EXPORT_PATH
_TOKEN = "https://" + _HOST + "/oauth/token"
_SCOPE = "listing:listings:export"
_MAX_PAGE_BYTES = 8 * 1024 * 1024
_DISPLAY = {"yes", "true", "1"}
_AU_STATES = {"ACT", "NSW", "NT", "QLD", "SA", "TAS", "VIC", "WA"}
_AMOUNT = r"(?:\$\s*(?:[1-9][0-9]{0,2}(?:,[0-9]{3})+|[1-9][0-9]{0,8})(?:\.[0-9]{1,2})?\s*[km]?|[1-9][0-9]{0,3}(?:\.[0-9]{1,2})?\s*[km]|[1-9][0-9]{0,2}(?:,[0-9]{3})+)"
_PRICE_VIEW = re.compile(
    rf"(?:(?:price guide|auction guide|auction|from|offers (?:over|above|from)|"
    rf"guide|between|asking)\s*:?\s+)?{_AMOUNT}(?:\s*(?:[-–—]|to|and)\s*{_AMOUNT})?\s*\+?",
    re.IGNORECASE | re.ASCII,
)
_NUMERIC_PRICE = re.compile(r"[0-9]{1,10}(?:\.[0-9]{1,2})?")


@dataclass(frozen=True)
class Listing:
    agency_id: str
    listing_id: str  # REAXML uniqueID, scoped to the agency and listing type.
    price_display: str
    suburb: str
    state: str
    postcode: str


class FeedError(RuntimeError):
    def __init__(self, message, *, status=None, retry_after=None):
        super().__init__(message)
        self.status = status
        self.retry_after = retry_after


class _NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def _retry_after(value):
    if value is None:
        return None
    try:
        return max(0, int(value))
    except ValueError:
        pass
    try:
        until = parsedate_to_datetime(value)
        if until.tzinfo is None:
            until = until.replace(tzinfo=timezone.utc)
        return max(0, int((until - datetime.now(timezone.utc)).total_seconds()) + 1)
    except (ValueError, TypeError, OverflowError):
        return None


def _request(request, *, timeout, max_bytes):
    try:
        with build_opener(_NoRedirect()).open(request, timeout=timeout) as response:
            if response.status != 200:
                raise FeedError("Unexpected REA response", status=response.status)
            data = response.read(max_bytes + 1)
            if len(data) > max_bytes:
                raise FeedError("REA response exceeded the size limit")
            return data, response.headers
    except HTTPError as error:
        with error:
            raise FeedError(
                f"REA request failed (HTTP {error.code})",
                status=error.code,
                retry_after=_retry_after((error.headers or {}).get("Retry-After")),
            ) from None
    except (URLError, OSError, http.client.HTTPException):
        raise FeedError("REA request failed during transport") from None


def acquire_token(client_id, client_secret, *, timeout=15):
    """Exchange explicitly provided REA OAuth credentials for an export-scoped token."""
    if not client_id or not client_secret or ":" in client_id:
        raise FeedError("Valid REA OAuth client credentials are required")
    basic = base64.b64encode(f"{client_id}:{client_secret}".encode("utf-8")).decode("ascii")
    request = Request(
        _TOKEN,
        data=b"grant_type=client_credentials",
        headers={
            "Authorization": "Basic " + basic,
            "Content-Type": "application/x-www-form-urlencoded",
            "Accept": "application/json",
        },
        method="POST",
    )
    data, _ = _request(request, timeout=timeout, max_bytes=64 * 1024)
    try:
        token = json.loads(data)
        scopes = re.split(r"[\s,]+", token["scope"])
        access_token = token["access_token"]
        if token["token_type"].lower() != "bearer" or not _valid_token(access_token):
            raise ValueError
    except (KeyError, TypeError, ValueError, AttributeError):
        raise FeedError("Invalid REA OAuth response") from None
    if _SCOPE not in scopes:
        raise FeedError("REA OAuth token is missing listing:listings:export")
    return access_token


def _valid_token(token):
    return isinstance(token, str) and bool(re.fullmatch(r"[A-Za-z0-9._~+/-]+=*", token))


def _value(node, path):
    return (node.findtext(path) or "").strip()


def valid_price_view(value):
    """Keep a bounded, recognized monetary phrase and discard free-form contact text."""
    text = " ".join(value.split())
    return text if len(text) <= 50 and _PRICE_VIEW.fullmatch(text) else None


def _price_display(node):
    prices = node.findall("price")
    price_views = node.findall("priceView")
    if len(prices) != 1 or len(price_views) > 1:
        return None
    price = prices[0]
    # An omitted attribute is displayed by REA's documented default.
    if price.get("display", "yes").strip().lower() not in _DISPLAY:
        return None
    if price_views:
        view = price_views[0]
        if (
            view.get("display", "yes").strip().lower() in _DISPLAY
            and not len(view)
        ):
            return valid_price_view(view.text or "")
        # The site's text takes precedence even when it gives no price.
        return None
    text = (price.text or "").strip()
    if len(price) or not _NUMERIC_PRICE.fullmatch(text):
        return None
    amount = Decimal(text)
    if amount <= 2900:
        return None
    return f"${amount:,.0f}" if amount == amount.to_integral_value() else f"${amount:,.2f}"


def parse_page(data, agency_id):
    """Read advertised amounts or recognizable vendor price text from REAXML."""
    try:
        xml = data.decode("utf-8-sig")
        if re.search(r"<!\s*ENTITY\b|<!\s*DOCTYPE[^>]*\[", xml, re.IGNORECASE):
            raise FeedError("REA XML contains an unsupported internal DTD")
        root = ElementTree.fromstring(xml)
    except (ElementTree.ParseError, UnicodeError):
        raise FeedError("Invalid REA XML response") from None
    if root.tag != "propertyList":
        raise FeedError("Unexpected REA XML root")
    listings = []
    for node in root.findall("residential"):
        if node.get("status", "").lower() != "current":
            continue
        category = node.find("category")
        if category is None or category.get("name", "").lower() != "house":
            continue
        if _value(node, "agentID").upper() != agency_id.upper():
            raise FeedError("REA response included a missing or unexpected agency ID")
        country = _value(node, "address/country").upper()
        state = _value(node, "address/state").upper()
        address = node.find("address")
        if country not in {"", "AU", "AUS", "AUSTRALIA"} or state not in _AU_STATES:
            continue
        postcode = ""
        if address.get("display", "yes").strip().lower() in _DISPLAY:
            candidate = _value(address, "postcode")
            if re.fullmatch(r"[0-9]{4}", candidate):
                postcode = candidate
        price = _price_display(node)
        if price is None:
            continue
        listing_id = _value(node, "uniqueID")
        if not listing_id or len(listing_id) > 50:
            raise FeedError("REA listing is missing a valid agency listing identifier")
        listings.append(Listing(agency_id, listing_id, price, _value(node, "address/suburb"), state, postcode))
    return listings


def _next_cursor(header, filters):
    try:
        link = urlsplit(header.strip().strip('"'))
        if link.fragment or link.path not in {_EXPORT_PATH, "/v1/export", ""}:
            raise ValueError
        if (link.netloc or link.scheme) and (link.scheme, link.netloc) != ("https", _HOST):
            raise ValueError
        pairs = parse_qsl(link.query, strict_parsing=True, max_num_fields=4)
        fields = dict(pairs)
        if len(fields) != len(pairs) or set(fields) - {*filters, "page"}:
            raise ValueError
        if any(fields.get(name, value) != value for name, value in filters.items()):
            raise ValueError
        cursor = fields.get("page", "")
        if not re.fullmatch(r"[0-9]{1,32}", cursor):
            raise ValueError
        return cursor
    except ValueError:
        raise FeedError("Invalid REA pagination link") from None


def collect(agency_id, access_token, *, max_pages=20, timeout=15):
    """Return a complete agency snapshot or raise FeedError before handing off any rows."""
    if not re.fullmatch(r"[a-zA-Z]{6}", agency_id or ""):
        raise FeedError("A valid, expressly authorised REA agency ID is required")
    if not _valid_token(access_token):
        raise FeedError("A valid REA OAuth Bearer token is required")
    if not 1 <= max_pages <= 100 or not 0 < timeout <= 60:
        raise FeedError("Invalid REA collection limits")

    filters = {"agency_id": agency_id, "listing_types": "residential", "status": "current"}
    query = filters.copy()
    rows = {}
    cursors = set()
    for _ in range(max_pages):
        request = Request(
            _EXPORT + "?" + urlencode(query),
            headers={"Authorization": "Bearer " + access_token, "Accept": "application/xml"},
            method="GET",
        )
        data, headers = _request(request, timeout=timeout, max_bytes=_MAX_PAGE_BYTES)
        for row in parse_page(data, agency_id):
            if row.listing_id in rows:
                raise FeedError("REA snapshot repeated an agency listing ID")
            rows[row.listing_id] = row
        next_links = headers.get_all("x-next-link", [])
        if not next_links:
            return list(rows.values())
        if len(next_links) != 1:
            raise FeedError("REA response included multiple pagination headers")
        cursor = _next_cursor(next_links[0], filters)
        if cursor in cursors:
            raise FeedError("REA pagination repeated a cursor")
        cursors.add(cursor)
        query["page"] = cursor
    raise FeedError("REA snapshot exceeded the page limit")
