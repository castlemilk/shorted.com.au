"""Publish aggregate Cloudflare zone usage. Credentials and analytics stay out of CI logs."""
import json
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone

PROJECT = "rosy-clover-477102-t5"
ZONE = "41b338d2d75853d7bedb9a93f1e824f1"
QUERY = """query Usage($zone: string!, $start: Time!, $end: Time!) {
 viewer { zones(filter:{zoneTag:$zone}) {
 httpRequestsAdaptiveGroups(limit:64,filter:{requestSource:"eyeball",datetime_geq:$start,datetime_lt:$end}) {
 dimensions { cacheStatus } count sum { edgeResponseBytes } } } } }"""
ACCOUNT = "2132ccf47ceb5fff234c34d85490470a"
WORKER_QUERY = """query Worker($account: string!, $start: Time!, $end: Time!) {
 viewer { accounts(filter:{accountTag:$account}) {
 workersInvocationsAdaptive(limit:1,filter:{scriptName:"shorted-edge-cache",datetime_geq:$start,datetime_lt:$end}) {
 sum {requests errors} } } } }"""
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
    host = urllib.parse.urlsplit(url).hostname or ""
    providers = (
        ("github-provider", "cuttlefish")
        if host.endswith(".actions.githubusercontent.com")
        else ("cuttlefish", "github-provider")
    )
    for i, provider in enumerate(providers):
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
            if exc.code not in (400, 403) or i == len(providers) - 1:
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
        messages = [
            str(e.get("message", "")).lower()
            for e in d["errors"]
            if isinstance(e, dict)
        ]
        denied = any("permission" in m or "not authorized" in m for m in messages)
        raise RuntimeError(
            "zone analytics permission denied"
            if denied
            else "zone analytics query rejected"
        )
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


def worker_snapshot(window_end, token):
    end = datetime.fromisoformat(window_end.replace("Z", "+00:00"))
    start = (end - timedelta(hours=1)).isoformat().replace("+00:00", "Z")
    result = api(
        "https://api.cloudflare.com/client/v4/graphql",
        token,
        {
            "query": WORKER_QUERY,
            "variables": {"account": ACCOUNT, "start": start, "end": window_end},
        },
    )
    if result.get("errors"):
        raise RuntimeError("Worker analytics unavailable")
    (account,) = result["data"]["viewer"]["accounts"]
    (group,) = account["workersInvocationsAdaptive"]
    totals = {k: group["sum"][k] for k in ("requests", "errors")}
    if any(type(n) is not int or n < 0 for n in totals.values()):
        raise ValueError("invalid Worker aggregate")
    return totals


def main():
    row = snapshot(datetime.now(timezone.utc))
    token = (
        os.environ.get("CLOUDFLARE_WORKER_ANALYTICS_TOKEN")
        or os.environ["CLOUDFLARE_ANALYTICS_TOKEN"]
    )
    try:
        row["worker"] = worker_snapshot(row["window_end"], token)
    except (OSError, KeyError, TypeError, ValueError, RuntimeError) as exc:
        # Keep the independent zone snapshot when account analytics is unavailable.
        print("Worker analytics unavailable:", failure_reason(exc), file=sys.stderr)
    response = api(
        BQ,
        google_token(),
        {
            "rows": [
                {
                    "insertId": row["window_end"]
                    + ("-worker" if "worker" in row else ""),
                    "json": row,
                }
            ]
        },
    )
    if response.get("insertErrors"):
        raise RuntimeError("insert rejected")
    print(
        "Published completed zone window",
        row["window_end"],
        "with Worker" if "worker" in row else "zone only",
    )


def failure_reason(exc):
    if isinstance(exc, urllib.error.HTTPError):
        host = urllib.parse.urlsplit(exc.url).hostname
        stage = {
            "api.cloudflare.com": "cloudflare",
            "sts.googleapis.com": "federation",
            "bigquery.googleapis.com": "private table",
        }.get(host, "CI identity")
        reason = ""
        try:
            body = json.loads(exc.read(16384))
            # Do not echo provider messages, URLs, identity tokens, request data or analytics.
            msg = body.get("error", {})
            if isinstance(msg, dict):
                reason = " ".join(
                    sorted(
                        set(
                            re.findall(
                                r"bigquery\.[A-Za-z]+\.[A-Za-z]+",
                                str(msg.get("message", "")),
                            )
                        )
                    )
                )
                code = msg.get("status", "")
                if code in {
                    "PERMISSION_DENIED",
                    "UNAUTHENTICATED",
                    "NOT_FOUND",
                    "INVALID_ARGUMENT",
                }:
                    reason = code + " " + reason
            if stage == "cloudflare":
                reason = " ".join(
                    str(e["code"])
                    for e in body.get("errors", [])
                    if type(e.get("code")) is int
                )
        except (ValueError, TypeError, AttributeError):
            pass
        return f"{stage} HTTP {exc.code} {reason}".strip()
    if isinstance(exc, RuntimeError) and str(exc) in {
        "zone analytics permission denied",
        "zone analytics query rejected",
        "Worker analytics unavailable",
        "insert rejected",
    }:
        return str(exc)
    return type(exc).__name__


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print("Aggregate collection failed:", failure_reason(exc), file=sys.stderr)
        sys.exit(1)
