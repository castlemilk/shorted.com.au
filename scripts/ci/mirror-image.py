"""Stream one GAR image, its index children and missing blobs to the Shorted mirror."""
import hashlib
import json
import os
import re
import ssl
import subprocess
import sys
import time
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

REGISTRY = "cuttlefish-registry.benebsworth.com"
USER_AGENT = "Shorted-RegistryMirror/1.0 (+https://github.com/castlemilk/shorted.com.au)"
CHUNK = 8 * 1024 * 1024
DIGEST = re.compile(r"sha256:[a-f0-9]{64}")


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


class JobIdentity:
    def __init__(self):
        self.token = ""
        self.refresh_at = 0

    def __call__(self, force=False):
        if force or time.monotonic() >= self.refresh_at:
            url = urlsplit(os.environ["ACTIONS_ID_TOKEN_REQUEST_URL"])
            if url.scheme != "https":
                raise ValueError("Job identity requires HTTPS")
            query = dict(parse_qsl(url.query))
            query["audience"] = "cuttlefish-registry"
            request = Request(urlunsplit(url._replace(query=urlencode(query))), headers={
                "User-Agent": USER_AGENT,
                "Authorization": "Bearer " + os.environ["ACTIONS_ID_TOKEN_REQUEST_TOKEN"],
            })
            with build_opener(NoRedirect).open(request, timeout=20) as response:
                token = json.load(response)["value"]
            if not isinstance(token, str) or len(token) < 100:
                raise ValueError("Missing job identity")
            self.token = token
            self.refresh_at = time.monotonic() + 150
        return self.token


class Mirror:
    def __init__(self, source, destination, token):
        self.source = source
        self.destination = destination
        self.token = token
        self.http = build_opener(NoRedirect)
        self.bytes_sent = 0
        self.blobs_sent = 0

    def request(self, method, path, data=None, headers=None, *, expected):
        for refresh in (False, True):
            req = Request(self.destination + path, method=method, data=data, headers={
                **(headers or {}), "User-Agent": USER_AGENT,
                "Authorization": "Bearer " + self.token(refresh),
            })
            try:
                with self.http.open(req, timeout=60) as response:
                    if response.status not in expected:
                        raise ValueError(f"Unexpected {method} status {response.status}")
                    return response.status, response.headers
            except HTTPError as exc:
                exc.close()
                if exc.code in expected:
                    return exc.code, exc.headers
                if exc.code != 401 or refresh:
                    raise

    def upload_chunk(self, path, chunk, offset):
        end = offset + len(chunk) - 1
        headers = {"Content-Type": "application/octet-stream", "Content-Range": f"{offset}-{end}"}
        for attempt in range(3):
            try:
                if attempt:
                    # R2 may have accepted the part before the connection closed.
                    # Ask this upload session before sending the bytes again.
                    _, progress = self.request("GET", path, expected=(204,))
                    current = progress.get("Range")
                    if current == f"0-{end}" and end > 0:
                        return
                    if current != f"0-{max(0, offset - 1)}":
                        raise ValueError("Unexpected registry upload offset")
                status, response = self.request("PATCH", path, chunk, headers,
                                                expected=(202, 416) if attempt else (202,))
                if status == 202:
                    return
                # A late first response can advance the offset between GET and PATCH.
                if response.get("Range") == f"0-{end}":
                    return
                raise ValueError("Registry rejected the expected chunk offset")
            except (URLError, ConnectionError, TimeoutError, ssl.SSLEOFError) as exc:
                reason = exc.reason if isinstance(exc, URLError) else exc
                if attempt == 2 or not isinstance(reason, (ConnectionError, TimeoutError, ssl.SSLEOFError)):
                    raise
                time.sleep(2 ** attempt)

    def blob(self, descriptor):
        digest, size = descriptor["digest"], descriptor["size"]
        if not DIGEST.fullmatch(digest) or type(size) is not int or size < 0:
            raise ValueError("Invalid blob descriptor")
        status, _ = self.request("HEAD", "/blobs/" + digest, expected=(200, 404))
        if status == 200:
            return
        # Declare the digest so R2 can assemble large layers directly at their final key.
        _, headers = self.request("POST", "/blobs/uploads/?digest=" + digest, b"", expected=(202,))
        location = headers["Location"] or ""
        prefix = urlsplit(self.destination).path
        if not re.fullmatch(re.escape(prefix) + r"/blobs/uploads/[a-f0-9-]+", location):
            raise ValueError("Unexpected registry upload location")
        path = location[len(prefix):]
        try:
            with subprocess.Popen(["crane", "blob", self.source + "@" + digest], stdout=subprocess.PIPE) as proc:
                try:
                    hasher = hashlib.sha256()
                    offset = 0
                    while chunk := proc.stdout.read(CHUNK):
                        end = offset + len(chunk)
                        if end > size:
                            raise ValueError("Layer exceeds declared size")
                        hasher.update(chunk)
                        self.upload_chunk(path, chunk, offset)
                        offset = end
                    if proc.wait() or offset != size or "sha256:" + hasher.hexdigest() != digest:
                        raise ValueError("Source layer failed verification")
                finally:
                    if proc.poll() is None:
                        proc.kill()
            self.request("PUT", path + "?digest=" + digest, b"", expected=(201,))
        except Exception:
            try:
                self.request("DELETE", path, expected=(204, 404))
            except (OSError, ValueError):
                pass
            raise
        self.bytes_sent += size
        self.blobs_sent += 1

    def manifest(self, digest, reference):
        if not DIGEST.fullmatch(digest):
            raise ValueError("Invalid manifest digest")
        if reference == digest:
            status, _ = self.request("HEAD", "/manifests/" + digest, expected=(200, 404))
            if status == 200:
                return
        raw = subprocess.check_output(["crane", "manifest", self.source + "@" + digest])
        if "sha256:" + hashlib.sha256(raw).hexdigest() != digest:
            raise ValueError("Source manifest failed verification")
        manifest = json.loads(raw)
        if "manifests" in manifest:
            for child in manifest["manifests"]:
                self.manifest(child["digest"], child["digest"])
        else:
            for desc in [manifest["config"], *manifest["layers"]]:
                self.blob(desc)
        self.request("PUT", "/manifests/" + reference, raw,
                     {"Content-Type": manifest["mediaType"]}, expected=(201,))


if __name__ == "__main__":
    source, digest = sys.argv[1].rsplit("@", 1)
    dest, tag = sys.argv[2].rsplit(":", 1)
    host, repo = dest.split("/", 1)
    if host != REGISTRY or not re.fullmatch(r"shorted/[a-z][a-z0-9-]*", repo):
        raise SystemExit("Unexpected destination registry or repository")
    if not re.fullmatch(r"[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,127}", tag):
        raise SystemExit("Invalid image tag")
    mirror = Mirror(source, f"https://{host}/v2/{repo}", JobIdentity())
    mirror.manifest(digest, tag)
    print(f"Mirrored {repo}:{tag} blobs_uploaded={mirror.blobs_sent} bytes_uploaded={mirror.bytes_sent}")
