"""Bounded, suburb-scoped residential sale observations from the Domain API."""

import http.client
import json
import math
import re
from dataclasses import dataclass, field
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from itertools import islice
from urllib.error import HTTPError, URLError
from urllib.request import HTTPRedirectHandler, Request, build_opener


_ENDPOINT = "https://api.domain.com.au/v1/listings/residential/_search"
_STATES = frozenset(("ACT", "NSW", "NT", "QLD", "SA", "TAS", "VIC", "WA"))
_MAX_RESPONSE_BYTES = 8 * 1024 * 1024


@dataclass
class FeedResult:
    observations: list = field(default_factory=list)
    issues: list = field(default_factory=list)
    pages_fetched: int = 0
    retry_after_seconds: int = 0
    http_status: int = 0

    @property
    def complete(self):
        return not self.issues


class _NoRedirect(HTTPRedirectHandler):
    # The API key is valid only on the explicitly configured provider endpoint.
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def _text(value):
    return value.strip() if isinstance(value, str) else ""


def _location(scope):
    if not isinstance(scope, dict):
        raise ValueError("Each Domain scope must be an object")

    state = _text(scope.get("state")).upper()
    suburb = " ".join(_text(scope.get("suburb")).split())
    postcode = scope.get("postCode", scope.get("postcode", ""))
    if state not in _STATES or not suburb or len(suburb) > 100 or not suburb.isprintable():
        raise ValueError("Each Domain scope needs an Australian state and a suburb")
    if postcode != "" and (not isinstance(postcode, str) or not re.fullmatch(r"[0-9]{4}", postcode)):
        raise ValueError("Domain postcode must be a four-digit string")
    return {"state": state, "suburb": suburb, "postCode": postcode,
            "includeSurroundingSuburbs": False}


def _retry_after(headers, now):
    value = headers.get("Retry-After", "").strip()
    if re.fullmatch(r"[0-9]{1,12}", value):
        return int(value)
    try:
        reset = parsedate_to_datetime(value)
        if reset.tzinfo is None:
            reset = reset.replace(tzinfo=timezone.utc)
        return max(0, math.ceil((reset - now).total_seconds()))
    except (TypeError, ValueError, OverflowError):
        return 0


def _provider_id(listing):
    value = listing.get("id") if isinstance(listing, dict) else None
    if type(value) is int and 0 < value < 10 ** 20:
        value = str(value)
    if isinstance(value, str) and re.fullmatch(r"[1-9][0-9]{0,19}", value):
        return value
    return None


def _observation(listing, provider_id, location, observed_at):
    if not isinstance(listing, dict):
        return None, "invalid listing record"
    if _text(listing.get("listingType")).casefold() != "sale":
        return None, "non-sale or missing listing type"

    if provider_id is None:
        return None, "invalid listing ID"

    details = listing.get("propertyDetails")
    if not isinstance(details, dict):
        return None, "missing listing geography"
    state = _text(details.get("state")).upper()
    suburb = " ".join(_text(details.get("suburb")).split())
    postcode = _text(details.get("postcode"))
    if (state != location["state"] or suburb.casefold() != location["suburb"].casefold()
            or (location["postCode"] and postcode != location["postCode"])):
        return None, "listing outside requested scope"

    if _text(details.get("propertyType")).casefold() != "house":
        return None, None

    price_details = listing.get("priceDetails")
    if price_details is None:
        return None, None
    if not isinstance(price_details, dict):
        return None, "invalid price details"
    display = price_details.get("displayPrice")
    if display is None or isinstance(display, str) and not display.strip():
        return None, None
    if not isinstance(display, str):
        return None, "invalid advertised price"

    return {
        "provider": "domain",
        "provider_listing_id": provider_id,
        "listing_id": "domain:" + provider_id,
        "display_price": display,
        "observed_at": observed_at,
        "state": state,
        "suburb": suburb,
        "postcode": postcode or None,
        "property_type": _text(details.get("propertyType")) or None,
    }, None


class DomainFeed:
    def __init__(self, api_key, *, timeout=20, opener=None):
        if (not isinstance(api_key, str) or not api_key.strip() or not api_key.isascii()
                or any(char.isspace() or not char.isprintable() for char in api_key)):
            raise ValueError("A valid Domain API key is required")
        if isinstance(timeout, bool) or not isinstance(timeout, (float, int)) or not 0 < timeout <= 60:
            raise ValueError("Domain timeout must be greater than zero and at most 60 seconds")
        self._key = api_key
        self._timeout = timeout
        self._open = (build_opener(_NoRedirect()) if opener is None else opener).open

    def _page(self, location, page, page_size):
        body = json.dumps({"listingType": "Sale", "propertyTypes": ["House"],
                           "locations": [location],
                           "pageNumber": page, "pageSize": page_size}).encode("utf-8")
        request = Request(_ENDPOINT, data=body, method="POST", headers={
            "Content-Type": "application/json", "Accept": "application/json",
            "X-API-Key": self._key,
        })
        with self._open(request, timeout=self._timeout) as response:
            data = response.read(_MAX_RESPONSE_BYTES + 1)
            if len(data) > _MAX_RESPONSE_BYTES:
                raise ValueError("response size limit")
            count_header = response.headers.get("X-Total-Count")
            if count_header is not None and not re.fullmatch(r"[0-9]{1,12}", count_header.strip()):
                raise ValueError("invalid X-Total-Count")
            total = int(count_header) if count_header is not None else None

        rows = json.loads(data)
        if not isinstance(rows, list) or len(rows) > page_size:
            raise ValueError("invalid search page")
        return rows, total

    def collect(self, scopes, *, page_size=50, max_pages=5):
        """Collect up to max_pages per suburb and preserve prior pages on failure.

        A successful empty or exhausted search has complete=True. A capped or
        failed search has complete=False, and its observations remain usable.
        The caller schedules future work after retry_after_seconds.
        """
        if type(page_size) is not int or not 1 <= page_size <= 100:
            raise ValueError("Domain page size must be an integer from 1 to 100")
        if type(max_pages) is not int or not 1 <= max_pages <= 20:
            raise ValueError("Domain page limit must be an integer from 1 to 20")
        scopes = list(islice(scopes, 21))
        if not 1 <= len(scopes) <= 20:
            raise ValueError("Provide between 1 and 20 explicit Domain suburb scopes")
        locations = [_location(scope) for scope in scopes]
        result = FeedResult()
        seen = set()
        max_pages = min(max_pages, (1000 + page_size - 1) // page_size)

        for index, location in enumerate(locations, 1):
            prior_page_ids = set()
            expected_total = None
            fetched_items = 0
            for page in range(1, max_pages + 1):
                prefix = f"Domain scope {index}, page {page}"
                try:
                    rows, total = self._page(location, page, page_size)
                except HTTPError as exc:
                    with exc:
                        result.retry_after_seconds = _retry_after(exc.headers or {}, datetime.now(timezone.utc))
                        status = exc.code
                        result.http_status = status
                    result.issues.append(f"{prefix}: HTTP {status}")
                    if status in (401, 403, 429) or status >= 500 or result.retry_after_seconds:
                        return result
                    break
                except (URLError, OSError, http.client.HTTPException):
                    result.issues.append(f"{prefix}: network or response transport error")
                    return result
                except (ValueError, RecursionError):
                    result.issues.append(f"{prefix}: invalid search response")
                    break

                result.pages_fetched += 1
                if total is not None:
                    if expected_total is not None and total != expected_total:
                        result.issues.append(f"{prefix}: X-Total-Count changed across pages")
                        break
                    expected_total = total
                fetched_items += len(rows)
                if expected_total is not None and fetched_items > expected_total:
                    result.issues.append(f"{prefix}: more results than reported")
                    break
                observed_at = datetime.now(timezone.utc).isoformat()
                issues = set()
                page_ids = set()
                for row in rows:
                    if isinstance(row, dict) and row.get("type") == "PropertyListing":
                        listings = [row.get("listing")]
                    elif (isinstance(row, dict) and row.get("type") == "Project"
                          and isinstance(row.get("listings"), list)):
                        listings = row["listings"]
                    else:
                        issues.add("unhandled search item")
                        continue
                    for listing in listings:
                        provider_id = _provider_id(listing)
                        if provider_id is not None:
                            page_ids.add(provider_id)
                        observation, issue = _observation(listing, provider_id, location, observed_at)
                        if issue:
                            issues.add(issue)
                        if observation and observation["listing_id"] not in seen:
                            seen.add(observation["listing_id"])
                            result.observations.append(observation)
                duplicate_ids = prior_page_ids & page_ids
                if duplicate_ids:
                    issues.add("listing ID repeated across pages")
                result.issues.extend(f"{prefix}: {issue}" for issue in sorted(issues))
                if duplicate_ids:
                    break
                prior_page_ids.update(page_ids)

                if expected_total is not None and fetched_items == expected_total:
                    break
                if len(rows) < page_size:
                    if expected_total is not None:
                        result.issues.append(f"{prefix}: fewer results than reported")
                    break
            else:
                result.issues.append(f"Domain scope {index}: page limit reached")
        return result
