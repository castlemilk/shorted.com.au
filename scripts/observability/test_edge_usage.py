import unittest
from datetime import datetime, timezone
from unittest.mock import patch
import edge_usage as edge


class Snapshot(unittest.TestCase):
    def run_fixture(self, rows, errors=None):
        d = {
            "errors": errors,
            "data": {"viewer": {"zones": [{"httpRequestsAdaptiveGroups": rows}]}},
        }
        with patch.dict(
            edge.os.environ, {"CLOUDFLARE_ANALYTICS_TOKEN": "fixture"}
        ), patch.object(edge, "api", return_value=d):
            return edge.snapshot(datetime(2026, 12, 2, 1, 2, tzinfo=timezone.utc))

    def test_population_and_closed_window(self):
        row = self.run_fixture(
            [
                {
                    "dimensions": {"cacheStatus": "HIT"},
                    "count": 2,
                    "sum": {"edgeResponseBytes": 12},
                }
            ]
        )
        self.assertEqual(
            row,
            {
                "window_end": "2026-12-02T00:00:00Z",
                "cache": [{"status": "hit", "requests": 2, "bytes": 12}],
            },
        )
        self.assertIn('requestSource:"eyeball"', edge.QUERY)

    def test_failure_is_not_zero(self):
        with self.assertRaisesRegex(RuntimeError, "zone analytics permission denied"):
            self.run_fixture([], [{"message": "does not have permission"}])
        with self.assertRaisesRegex(ValueError, "truncated"):
            self.run_fixture([{}] * 64)

    def test_invalid_labels_and_negative_values(self):
        for status, count in [("bad@host", 2), ("hit", -2)]:
            with self.assertRaises(ValueError):
                self.run_fixture(
                    [
                        {
                            "dimensions": {"cacheStatus": status},
                            "count": count,
                            "sum": {"edgeResponseBytes": 0},
                        }
                    ]
                )


class Worker(unittest.TestCase):
    def test_narrow_scope_and_observed_zero(self):
        response = {
            "data": {
                "viewer": {
                    "accounts": [
                        {
                            "workersInvocationsAdaptive": [
                                {"sum": {"requests": 7, "errors": 0}}
                            ]
                        }
                    ]
                }
            }
        }
        with patch.object(edge, "api", return_value=response) as req:
            self.assertEqual(
                edge.worker_snapshot("2026-12-02T12:00:00Z", "fixture"),
                {"requests": 7, "errors": 0},
            )
            self.assertIn(
                'scriptName:"shorted-edge-cache"', req.call_args.args[2]["query"]
            )
            self.assertEqual(
                req.call_args.args[2]["variables"]["start"], "2026-12-02T11:00:00Z"
            )

    def test_zone_publication_survives_missing_worker_access(self):
        with patch.object(
            edge,
            "snapshot",
            return_value={"window_end": "2026-12-02T12:00:00Z", "cache": []},
        ), patch.object(
            edge,
            "worker_snapshot",
            side_effect=RuntimeError("Worker analytics unavailable"),
        ), patch.object(
            edge, "google_token", return_value="google"
        ), patch.object(
            edge, "api", return_value={}
        ) as api, patch.dict(
            edge.os.environ, {"CLOUDFLARE_ANALYTICS_TOKEN": "fixture"}
        ):
            edge.main()
            self.assertNotIn("worker", api.call_args.args[2]["rows"][0]["json"])


class Diagnostics(unittest.TestCase):
    def test_reports_only_the_provider_permission(self):
        import io
        from urllib.error import HTTPError

        exc = HTTPError(
            edge.BQ,
            403,
            "forbidden",
            {},
            io.BytesIO(
                b'{"error":{"status":"PERMISSION_DENIED","message":"sensitive principal missing bigquery.datasets.get"}}'
            ),
        )
        self.addCleanup(exc.close)
        self.assertEqual(
            edge.failure_reason(exc),
            "private table HTTP 403 PERMISSION_DENIED bigquery.datasets.get",
        )
