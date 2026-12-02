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
        for rows, errors in [([], ["denied"]), ([{}] * 64, None)]:
            with self.assertRaises(ValueError):
                self.run_fixture(rows, errors)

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
