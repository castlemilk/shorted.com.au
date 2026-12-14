import datetime as dt
import unittest
from copy import deepcopy

from check_house_register_snapshot import API, LISTING, compare


class SnapshotTest(unittest.TestCase):
    now = dt.datetime(2026, 12, 2, tzinfo=dt.timezone.utc)
    pdf = f"{API}/ABC/statement/48"
    digest = "b" * 64

    def setUp(self):
        self.history = [{"sha": "a" * 40, "commit": {"committer": {"date": "2026-12-01T05:00:00Z"}}}]
        self.index = {"source_url": LISTING, "parliament": 48,
                      "entries": [{"aph_id": "ABC", "kind": "api", "url": self.pdf}]}
        self.statement = {"aph_id": "ABC", "chamber": "house", "parliament": 48,
                          "source": {"url": self.pdf, "sha256": self.digest}}

    def read(self, url):
        if url.startswith("https://api.github.com/"):
            return self.history
        self.assertIn("/" + self.history[0]["sha"] + "/", url)
        return self.index if url.endswith("index.json") else self.statement

    def audit(self, documents=None):
        return compare({self.pdf: self.digest} if documents is None else documents, self.read, self.now)

    def test_known_document_agrees(self):
        self.assertEqual(self.audit()["matching_pdfs"], 1)

    def test_changed_bytes_and_missing_urls_are_reported(self):
        self.assertEqual(self.audit({self.pdf: "c" * 64})["changed"], [self.pdf])
        result = self.audit({"previous": self.digest})
        self.assertEqual((result["new"], result["absent"]), (1, 1))

    def test_duplicate_members_invalid(self):
        self.index["entries"].append(deepcopy(self.index["entries"][0]))
        with self.assertRaises(ValueError):
            self.audit()

    def test_record_cannot_reference_another_member(self):
        self.statement["source"]["url"] = f"{API}/XYZ/statement/48"
        with self.assertRaises(ValueError):
            self.audit()

    def test_closed_or_stale_directory_rejected(self):
        self.index["parliament"] = 47
        with self.assertRaises(ValueError):
            self.audit()
        self.index["parliament"] = 48
        self.history[0]["commit"]["committer"]["date"] = "2026-10-02T00:00:00Z"
        with self.assertRaises(ValueError):
            self.audit()
