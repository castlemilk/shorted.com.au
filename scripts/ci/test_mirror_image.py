import hashlib
import importlib.util
import io
import json
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch
from urllib.error import HTTPError

spec = importlib.util.spec_from_file_location("mirror_image", Path(__file__).with_name("mirror-image.py"))
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class MirrorTests(unittest.TestCase):
    def setUp(self):
        self.client = module.Mirror("source.test/shorted/job", "https://destination.test/v2/shorted/job",
                                    lambda force: "renewed" if force else "first")

    def test_resolves_lost_patch_response_at_the_recorded_offset(self):
        lost = module.URLError(module.ssl.SSLEOFError("connection closed"))
        for progress, status, expected_calls in [
            ("0-17", 202, ["PATCH", "GET"]),
            ("0-9", 202, ["PATCH", "GET", "PATCH"]),
            ("0-9", 416, ["PATCH", "GET", "PATCH"]),
        ]:
            with self.subTest(progress=progress, status=status):
                responses = [lost, (204, {"Range": progress}), (status, {"Range": "0-17"})]
                with patch.object(self.client, "request", side_effect=responses) as request, patch.object(module.time, "sleep"):
                    self.client.upload_chunk("/upload", b"12345678", 10)
                self.assertEqual([call.args[0] for call in request.call_args_list], expected_calls)

    def test_invalid_offset_and_permission_errors_stop_the_transfer(self):
        lost = module.URLError(ConnectionResetError("connection reset"))
        with patch.object(self.client, "request", side_effect=[lost, (204, {"Range": "0-11"})]), patch.object(module.time, "sleep"):
            with self.assertRaisesRegex(ValueError, "upload offset"):
                self.client.upload_chunk("/upload", b"12345678", 10)
        denied = HTTPError("https://registry.test", 403, "denied", {}, None)
        self.addCleanup(denied.close)
        with patch.object(self.client, "request", side_effect=denied) as request:
            with self.assertRaises(HTTPError):
                self.client.upload_chunk("/upload", b"x", 0)
        self.assertEqual(request.call_count, 1)

    def test_retries_authentication_with_same_chunk_and_no_redirect(self):
        attempts = []
        def send(req, timeout):
            self.assertEqual(req.get_header("User-agent"), module.USER_AGENT)
            attempts.append((req.get_header("Authorization"), req.data))
            if len(attempts) == 1:
                raise HTTPError(req.full_url, 401, "expired", {}, None)
            result = MagicMock()
            result.__enter__.return_value.status = 202
            return result
        with patch.object(self.client.http, "open", side_effect=send):
            self.client.request("PATCH", "/blobs/uploads/example", b"chunk", expected=(202,))
        self.assertEqual(attempts, [("Bearer first", b"chunk"), ("Bearer renewed", b"chunk")])
        self.assertIsNone(module.NoRedirect().redirect_request(None, 307, "", {}, "https://other.test/"))

    def test_checks_stream_before_publication_and_aborts_corrupt_upload(self):
        content = b"1234567890"
        digest = "sha256:" + hashlib.sha256(content).hexdigest()
        for actual, valid in [(content, True), (b"123456789x", False)]:
            with self.subTest(valid=valid):
                proc = MagicMock()
                proc.stdout = io.BytesIO(actual)
                proc.wait.return_value = 0
                proc.__enter__.return_value = proc
                calls = []
                def request(method, path, data=None, headers=None, *, expected):
                    calls.append((method, len(data or b"")))
                    if method == "POST":
                        self.assertIn(digest, path)
                        return 202, {"Location": "/v2/shorted/job/blobs/uploads/abc"}
                    return expected[-1], {}
                with patch.object(self.client, "request", side_effect=request), patch.object(
                        module.subprocess, "Popen", return_value=proc), patch.object(module, "CHUNK", 4):
                    if valid:
                        self.client.blob({"digest": digest, "size": 10})
                    else:
                        with self.assertRaisesRegex(ValueError, "verification"):
                            self.client.blob({"digest": digest, "size": 10})
                self.assertEqual(calls, [("HEAD", 0), ("POST", 0), ("PATCH", 4), ("PATCH", 4),
                                         ("PATCH", 2), ("PUT" if valid else "DELETE", 0)])

    def test_rejects_foreign_upload_location_before_reading_layer(self):
        with patch.object(self.client, "request", side_effect=[
                (404, {}), (202, {"Location": "https://other.test/v2/blobs/uploads/a"})]):
            with self.assertRaisesRegex(ValueError, "upload location"):
                self.client.blob({"digest": "sha256:" + "a" * 64, "size": 2})

    def test_identity_reuses_token_and_renews_for_expiry_or_rejection(self):
        identity = module.JobIdentity()
        def token_reply():
            reply = MagicMock()
            reply.__enter__.return_value = io.BytesIO(json.dumps({"value": "a" * 150}).encode())
            return reply
        with patch.dict(module.os.environ, {"ACTIONS_ID_TOKEN_REQUEST_URL": "https://issuer.test/token?job=1",
                                            "ACTIONS_ID_TOKEN_REQUEST_TOKEN": "fixture"}), patch.object(
                module, "build_opener") as opener, patch.object(module.time, "monotonic", return_value=0) as now:
            send = opener.return_value.open
            send.side_effect = [token_reply(), token_reply(), token_reply()]
            identity()
            identity()
            self.assertEqual(send.call_count, 1)
            now.return_value = 151
            identity()
            identity(True)
            self.assertEqual(send.call_count, 3)
            self.assertIn("job=1&audience=cuttlefish-registry", send.call_args.args[0].full_url)


if __name__ == "__main__":
    unittest.main()
