"""Reviewed, topic-specific X visuals. Local ZIP only; never generate images."""
import base64
import datetime as dt
import hashlib
import json
import os
from pathlib import Path
import random
import re
import urllib.request
import urllib.error
import zipfile

ROOT = Path(__file__).resolve().parent / "media"
MAX_IMAGE = 5 * 1024 * 1024
LIBRARIES = {"unlockr": "unlockr-library.zip", "arbstrategy": "arbstrategy-library.zip", "asty": "asty-library.zip", "arbitrage": "arbitrage-library.zip"}

def candidates(topic, root=ROOT):
    if topic not in LIBRARIES:
        return []
    path = root / LIBRARIES[topic]
    if not path.is_file():
        return []
    with zipfile.ZipFile(path) as archive:
        if archive.getinfo("manifest.json").file_size > 100000:
            raise ValueError("Manifest too large")
        manifest = json.loads(archive.read("manifest.json"))
        if manifest.get("schemaVersion") != 1:
            raise ValueError("Unknown media manifest version")
        result, seen = [], set()
        for item in manifest["images"]:
            if not (item.get("topic") == topic and item.get("category") == topic
                    and item.get("usage") == "evergreen" and item.get("asOf") is None
                    and item.get("approved") is True and item.get("eligibleForEvergreenReuse") is True):
                continue
            name = item["filename"]
            if not re.fullmatch(r"[a-zA-Z0-9_-]+\.(?:jpg|jpeg|png)", name):
                raise ValueError("Invalid media filename")
            entry = archive.getinfo("images/" + name)
            if not 0 < entry.file_size <= MAX_IMAGE:
                raise ValueError("Image exceeds configured limit")
            data = archive.read(entry)
            digest = hashlib.sha256(data).hexdigest()
            if digest != item.get("sha256"):
                raise ValueError("Image checksum mismatch")
            if name.endswith(".png"):
                valid = data.startswith(b"\x89PNG\r\n\x1a\n")
            else:
                valid = data.startswith(b"\xff\xd8\xff")
            if not valid:
                raise ValueError("Invalid image signature")
            if digest in seen:
                continue
            seen.add(digest)
            result.append(dict(item, data=data))
        return result

def select(topic, root=ROOT, day=None):
    rows = sorted(candidates(topic, root), key=lambda x: x["filename"])
    if not rows:
        return None
    # Stable shuffled cycle by UTC date; different dates within one cycle
    # use different images. Skipped topic days mean repeats remain possible.
    random.Random("ArbStrategy-media-v1:" + topic).shuffle(rows)
    day = day or dt.datetime.now(dt.timezone.utc).date()
    return rows[day.toordinal() % len(rows)]

def upload(item, org, token):
    if not org or not token:
        raise RuntimeError("Buffer media configuration missing")
    # tus metadata pairs must match the documented comma-separated wire format.
    metadata = ",".join(key + " " + base64.b64encode(value.encode()).decode()
                         for key, value in (("filename", item["filename"]), ("organizationId", org)))
    req = urllib.request.Request("https://uploads.buffer.com/uploads", data=item["data"],
            headers={"Authorization": "Bearer " + token, "Tus-Resumable": "1.0.0",
                     "Content-Type": "application/offset+octet-stream",
                     "Upload-Length": str(len(item["data"])), "Upload-Metadata": metadata},
            method="POST")
    try:
        with urllib.request.urlopen(req, timeout=30) as response:
            asset = json.load(response)
    except urllib.error.HTTPError as err:
        # Logs are public. Keep diagnostic hints, never raw response bodies,
        # credentials, organization values, upload URLs or server headers.
        try:
            body = err.read(4096).decode("utf-8", errors="replace").lower()
        except (OSError, ValueError):
            body = ""
        fields = [label for label, marker in (
            ("filename", "filename"), ("organizationId", "organizationid"),
            ("Upload-Length", "upload-length"), ("Upload-Metadata", "metadata"),
            ("Content-Type", "content-type"), ("tus", "tus"),
            ("assets:write", "assets:write"), ("file format", "format"),
            ("offset", "offset")) if marker in body]
        hint = ", ".join(fields) or "no recognized field in response"
        meaning = {400:"invalid or missing upload parameter", 401:"authentication failed",
                   403:"check assets:write scope and organization access", 413:"file too large",
                   415:"unsupported format", 422:"file could not be processed",
                   429:"upload rate limit"}.get(err.code, "upload service error")
        raise RuntimeError(f"Buffer media upload HTTP {err.code}: {meaning}; response hints: {hint}") from None
    if asset.get("status") != "ready" or asset.get("type") != "image" or not asset.get("id"):
        raise RuntimeError("Buffer did not confirm a ready image asset")
    return asset["id"]

def attachment(item, org, token):
    if item is None:
        return "[]", None
    asset_id = upload(item, org, token)
    # GraphQL input field names are unquoted; all strings are JSON-escaped.
    alt = str(item.get("altText", ""))[:1000]
    value = "[{image: {id: " + json.dumps(asset_id) + ", metadata: {altText: " + json.dumps(alt) + ", userTags: []}}}]"
    print("Buffer image ready:", item["filename"])
    return value, asset_id

def confirmed(post, asset_id):
    return not asset_id or any(a.get("id") == asset_id for a in post.get("assets", []))

def self_test():
    from tempfile import TemporaryDirectory
    from unittest.mock import patch
    from io import BytesIO
    with TemporaryDirectory() as d:
        root = Path(d)
        assert select("unlockr", root) is None
        image = b"\xff\xd8\xfftest"
        item = {"topic":"unlockr","category":"unlockr","usage":"evergreen","asOf":None,
                "approved":True,"eligibleForEvergreenReuse":True,"filename":"test.jpg",
                "sha256":hashlib.sha256(image).hexdigest(),"altText":"Test image"}
        with zipfile.ZipFile(root / "unlockr-library.zip", "w") as archive:
            archive.writestr("manifest.json", json.dumps({"schemaVersion":1,"images":[item]}))
            archive.writestr("images/test.jpg", image)
        assert select("asty", root) is None
        assert select("arbstrategy", root) is None
        assert select("arbitrage", root) is None
        arb_item = dict(item, topic="arbstrategy", category="arbstrategy", filename="arb-test.jpg")
        with zipfile.ZipFile(root / "arbstrategy-library.zip", "w") as archive:
            archive.writestr("manifest.json", json.dumps({"schemaVersion":1,"images":[arb_item, item]}))
            archive.writestr("images/arb-test.jpg", image)
        assert len(candidates("arbstrategy", root)) == 1
        assert select("arbstrategy", root)["filename"] == "arb-test.jpg"
        asty_item = dict(item, topic="asty", category="asty", filename="asty-test.jpg")
        with zipfile.ZipFile(root / "asty-library.zip", "w") as archive:
            archive.writestr("manifest.json", json.dumps({"schemaVersion":1,"images":[asty_item, arb_item, item]}))
            archive.writestr("images/asty-test.jpg", image)
        assert len(candidates("asty", root)) == 1
        assert select("asty", root)["filename"] == "asty-test.jpg"
        assert select("arbstrategy", root)["filename"] == "arb-test.jpg"
        assert select("unlockr", root)["filename"] == "test.jpg"
        arbitrage_item = dict(item, topic="arbitrage", category="arbitrage", filename="arbitrage-test.jpg")
        with zipfile.ZipFile(root / "arbitrage-library.zip", "w") as archive:
            archive.writestr("manifest.json", json.dumps({"schemaVersion":1,"images":[arbitrage_item, asty_item, arb_item, item]}))
            archive.writestr("images/arbitrage-test.jpg", image)
        assert len(candidates("arbitrage", root)) == 1
        assert select("arbitrage", root)["filename"] == "arbitrage-test.jpg"
        assert select("asty", root)["filename"] == "asty-test.jpg"
        assert select("arbstrategy", root)["filename"] == "arb-test.jpg"
        selected = select("unlockr", root)
        assert selected["data"] == image
        # Exercise actual request construction, without any real Buffer call.
        reply = BytesIO(b'{"id":"test-asset","status":"ready","type":"image"}')
        with patch(__name__ + ".urllib.request.urlopen", return_value=reply) as mock_open:
            assert upload(selected, "test-org", "test-token") == "test-asset"
            request = mock_open.call_args.args[0]
            assert request.get_method() == "POST"
            assert request.full_url == "https://uploads.buffer.com/uploads"
            assert request.data == image
            assert request.get_header("Upload-length") == str(len(image))
            assert request.get_header("Upload-metadata") == "filename dGVzdC5qcGc=,organizationId dGVzdC1vcmc="
            assert request.get_header("Tus-resumable") == "1.0.0"
        error = urllib.error.HTTPError("https://uploads.buffer.com/uploads", 400, "Bad Request", {}, BytesIO(b"Invalid Upload-Metadata; test-token"))
        with patch(__name__ + ".urllib.request.urlopen", side_effect=error):
            try:
                upload(selected, "test-org", "test-token")
            except RuntimeError as err:
                assert "HTTP 400" in str(err) and "Upload-Metadata" in str(err)
                assert "test-token" not in str(err)
            else:
                raise AssertionError("Upload error must fail before post creation")
        with patch(__name__ + ".upload", return_value="example-id"):
            gql, asset_id = attachment(selected, "test-org", "test-token")
            assert 'id: "example-id"' in gql and asset_id == "example-id"
        assert confirmed({"assets":[{"id":"example-id"}]}, asset_id)
        assert not confirmed({"assets":[]}, asset_id)
        assert attachment(None, None, None) == ("[]", None)
    print("Media library tests passed.")
