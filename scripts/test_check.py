import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from PIL import Image
from check import PRIVATE, check_history, manifest, package, serialized_manifest

VALID = dict(id="bostonaholic.test", name="Test", apiVersion=1)
JS = "export const inject=[]; export function apply(ctx) {}"


class Checks(unittest.TestCase):
    def test_manifest(self):
        manifest(dict(VALID, minBuzzVersion="1.0.19", discovery={"future": True}))
        for key in VALID:
            with self.assertRaises(ValueError):
                manifest({k: v for k, v in VALID.items() if k != key})
        for patch in [dict(id="bostonaholic.a--b"), dict(id="bostonaholic." + "a"*68),
                      dict(id="other.test"), dict(name="界"*27), dict(apiVersion=True),
                      dict(apiVersion=2), dict(extra=1), dict(minBuzzVersion="1.01.2"),
                      dict(minBuzzVersion="1.0.19-beta"), dict(updates={"bad": True}),
                      dict(host={"unknown": True}), dict(discovery={"tags": ["A", " a "]})]:
            with self.subTest(patch=patch), self.assertRaises(ValueError):
                manifest(VALID | patch)

    def test_host(self):
        manifest(VALID | {"host": {"processes": [{"id": "reader", "program": "read"}],
                                   "networkOrigins": ["https://example.org"]}})
        for host in [{"networkOrigins": ["http://example.org"]}, {"agentHooks": ["incomplete"]},
                     {"commands": [{}]}, {"fileWrites": True}, {"federatedIdentity": {}},
                     {"processes": [{"id": "run", "program": "read", "chosen": True}]}]:
            with self.subTest(host=host), self.assertRaises(ValueError):
                manifest(VALID | {"host": host})

    def test_package(self):
        with TemporaryDirectory() as root:
            folder = Path(root)
            (folder / "manifest.json").write_text(json.dumps(VALID))
            with self.assertRaises(ValueError):
                package(folder)
            for js in ["module.exports = {}", JS+"import 'x'", JS+"import('x')", JS+"?"]:
                (folder / "plugin.js").write_text(js)
                with self.assertRaises(ValueError):
                    package(folder)
            (folder / "plugin.js").write_text(JS)
            for size in [(4097, 1), (1025, 1024)]:
                Image.new("RGB", size).save(folder / "icon.png")
                with self.assertRaises(ValueError):
                    package(folder)
            (folder / "icon.png").write_bytes(bytes(1024**2 + 1))
            with self.assertRaises(ValueError):
                package(folder)
            Image.new("RGB", (512, 512)).save(folder / "icon.png")
            self.assertEqual(package(folder), VALID["id"])

    def test_canonical_origins(self):
        for origin in ["https://example.org", "https://[::1]:8443", "https://127.0.0.1"]:
            manifest(VALID | {"host": {"networkOrigins": [origin]}})
        for host in ["[::::]", "[0:0:0:0:0:0:0:1]", "127.1", "EXAMPLE.org",
                     "example.org:443", "example.org/", "example.org?x", "example.org:99999"]:
            with self.subTest(host=host), self.assertRaisesRegex(ValueError, "HTTPS origin"):
                manifest(VALID | {"host": {"networkOrigins": ["https://" + host]}})

    def test_readme(self):
        with TemporaryDirectory() as root:
            folder = Path(root)
            (folder / "manifest.json").write_text(json.dumps(VALID))
            (folder / "plugin.js").write_text(JS)
            readme = folder / "README.md"
            readme.write_bytes(b"a" * (256 * 1024))
            self.assertEqual(package(folder), VALID["id"])
            readme.write_bytes(b"a" * (256 * 1024 + 1))
            with self.assertRaisesRegex(ValueError, "256 KiB"):
                package(folder)
            readme.write_bytes(bytes([255]))
            with self.assertRaisesRegex(ValueError, "UTF-8"):
                package(folder)

    def test_artifact_limit_includes_json_escapes_and_icon(self):
        with TemporaryDirectory() as root:
            folder = Path(root)
            (folder / "manifest.json").write_text(json.dumps(VALID))
            code = JS + "//" + '"' * 100
            artifact = {"manifest": VALID, "code": code}
            spare = 8 * 1024**2 - len(json.dumps(artifact, separators=(",", ":")).encode())
            (folder / "plugin.js").write_bytes((code + " " * spare).encode())
            self.assertEqual(package(folder), VALID["id"])
            Image.new("RGB", (1, 1)).save(folder / "icon.png")
            with self.assertRaisesRegex(ValueError, "8 MiB"):
                package(folder)

    def test_module_diagnostic(self):
        with TemporaryDirectory() as root:
            folder = Path(root)
            (folder / "manifest.json").write_text(json.dumps(VALID))
            (folder / "plugin.js").write_text(JS + "import('other')")
            with self.assertRaisesRegex(ValueError, "self-contained"):
                package(folder)

    def test_serialized_manifest_defaults(self):
        data = VALID | {"discovery": {"future": True}, "host": {"mcp": False,
                         "processes": [{"id": "run", "program": "reader", "chosen": False}]}}
        self.assertEqual(serialized_manifest(data), VALID | {
            "discovery": {}, "host": {"networkOrigins": [], "commands": [],
                                      "processes": [{"id": "run", "program": "reader", "args": []}]}})
        self.assertNotIn("args", data["host"]["processes"][0])

    @patch("check.subprocess.check_output")
    def test_history(self, log):
        public = b"123+reader@" + b"users.noreply.github.com"
        private = b"user@" + b"example.org"
        fields = [b"a"*40, b"Contributor", public, b"GitHub", b"noreply@" + b"github.com", b"change"]
        good = b"\0".join(fields) + b"\0"
        log.return_value = good
        check_history()
        self.assertIn("--all", log.call_args.args[0])
        relay = b"chat.communities" + b".buzz.xyz"
        for index, value in [(1, relay), (2, private), (4, private), (4, public+b".org"),
                             (5, b"subject\n\nCo-authored-by: Helper <user@" + relay + b">"),
                             (5, b"ghp_" + b"x"*36), (5, b"/Users" + b"/name/repo")]:
            bad = fields.copy()
            bad[index] = value
            log.return_value = good + b"\0".join(bad) + b"\0"
            with self.subTest(index=index), self.assertRaises(ValueError) as failure:
                check_history()
            self.assertNotIn(value.decode(), str(failure.exception))

    def test_privacy(self):
        for value in [b"name@" + b"example.org", b"/Users" + b"/person/path",
                      b"host.communities" + b".buzz.xyz", b"ghp_" + b"x"*36,
                      b"secret=" + b"0123456789", b"buzz://message?" + b"channel=example"]:
            self.assertRegex(value, PRIVATE)
