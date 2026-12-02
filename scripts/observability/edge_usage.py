"""Publish aggregate Cloudflare zone usage. Credentials and analytics stay out of CI logs."""
import json
import os
import re
import sys
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone

PROJECT = "rosy-clover-477102-t5"
ZONE = "41b338d2d75853d7bedb9a93f1e824f1"
QUERY = """query Usage($zone: string!, $start: Time!, $end: Time!) {
 viewer { zones(filter:{zoneTag:$zone}) {
 httpRequestsAdaptiveGroups(limit:64,filter:{requestSource:"eyeball",datetime_geq:$start,datetime_lt:$end}) {
 dimensions { cacheStatus } count sum { edgeResponseBytes } } } } }"""
BQ = f"https://bigquery.googleapis.com/bigquery/v2/projects/{PROJECT}/datasets/shorted_observe/tables/edge_hourly/insertAll"


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


client = urllib.request.build_opener(NoRedirect)


def api(url, token=None, body=None):
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = "Bearer " + token
    req = urllib.request.Request(
        url,
        headers=headers,
        data=json.dumps(body).encode() if body is not None else None,
    )
    with client.open(req, timeout=25) as r:
        data = r.read(262145)
    if len(data) > 262144:
        raise ValueError("response too large")
    return json.loads(data)


def google_token():
    url = os.environ["ACTIONS_ID_TOKEN_REQUEST_URL"]
    # The CI runtime supplies both its private OIDC request endpoint and request token.
    # Cuttlefish may expose that endpoint on its runner network. The requested
    # audience selects the corresponding GCP provider; Google verifies the issuer.
    for provider in ("cuttlefish", "github-provider"):
        audience = (
            "//iam.googleapis.com/projects/334313144667/locations/global/workloadIdentityPools/github-pool/providers/"
            + provider
        )
        args = urllib.parse.urlencode({"audience": "https:" + audience})
        jwt = api(
            url + ("&" if "?" in url else "?") + args,
            os.environ["ACTIONS_ID_TOKEN_REQUEST_TOKEN"],
        )["value"]
        try:
            return api(
                "https://sts.googleapis.com/v1/token",
                body={
                    "audience": audience,
                    "grantType": "urn:ietf:params:oauth:grant-type:token-exchange",
                    "requestedTokenType": "urn:ietf:params:oauth:token-type:access_token",
                    "subjectTokenType": "urn:ietf:params:oauth:token-type:jwt",
                    "subjectToken": jwt,
                    "scope": "https://www.googleapis.com/auth/cloud-platform",
                },
            )["access_token"]
        except urllib.error.HTTPError as exc:
            if exc.code != 400 or provider == "github-provider":
                raise


def snapshot(now):
    end = (now - timedelta(minutes=5)).replace(minute=0, second=0, microsecond=0)
    stamps = [
        x.isoformat().replace("+00:00", "Z") for x in (end - timedelta(hours=1), end)
    ]
    d = api(
        "https://api.cloudflare.com/client/v4/graphql",
        os.environ["CLOUDFLARE_ANALYTICS_TOKEN"],
        {
            "query": QUERY,
            "variables": {"zone": ZONE, "start": stamps[0], "end": stamps[1]},
        },
    )
    if d.get("errors"):
        raise ValueError("zone analytics unavailable")
    (zone,) = d["data"]["viewer"]["zones"]
    rows = zone["httpRequestsAdaptiveGroups"]
    if len(rows) >= 64:
        raise ValueError("truncated")
    statuses = {}
    for r in rows:
        name = r["dimensions"]["cacheStatus"].lower()
        requests, size = r["count"], r["sum"]["edgeResponseBytes"]
        if (
            not re.fullmatch("[a-z0-9_-]{1,32}", name)
            or name in statuses
            or any(type(v) is not int or v < 0 for v in (requests, size))
        ):
            raise ValueError("invalid aggregate")
        statuses[name] = {"status": name, "requests": requests, "bytes": size}
    return {"window_end": stamps[1], "cache": list(statuses.values())}


def main():
    row = snapshot(datetime.now(timezone.utc))
    response = api(
        BQ, google_token(), {"rows": [{"insertId": row["window_end"], "json": row}]}
    )
    if response.get("insertErrors"):
        raise RuntimeError("insert rejected")
    print("Published completed zone window", row["window_end"])


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(
            "Aggregate collection failed:",
            type(exc).__name__,
            getattr(exc, "code", ""),
            file=sys.stderr,
        )
        sys.exit(1)
