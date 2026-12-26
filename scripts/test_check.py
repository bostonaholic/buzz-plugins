import json
import os
import shutil
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from PIL import Image
from PIL.PngImagePlugin import PngInfo
from check import (PRIVATE, check_demo, check_history, check_tools, check_video, manifest, package,
                   private_file, serialized_manifest)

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

    def test_secret_slots(self):
        origin = "https://example.org"
        slot = dict(id="api-key", label="Example key", origins=[origin], header="Authorization", scheme="Bearer")

        def declaration(slots, version="1.0.21"):
            return dict(VALID, minBuzzVersion=version, host=dict(networkOrigins=[origin], secrets=slots))

        manifest(declaration([slot, dict(slot, id="other", label="Other", header="X-API-Key", scheme="",
                                        methods=["POST"], pathPrefixes=["/", "/api/v1/"], requestHeaders=["version"])]))
        many = [dict(slot, id=f"key-{i}", label=str(i)) for i in range(17)]
        manifest(declaration(many[:16], "1.0.100"))
        for version in [None, "1.0.9", "1.0.20", "0.9.99"]:
            with self.subTest(version=version), self.assertRaisesRegex(ValueError, "1.0.21"):
                manifest(declaration([], version))
        for slots in [None, {}, many, [None], [{}], [slot, dict(slot, id="second")],
                      [slot, dict(slot, label="Second")]]:
            with self.subTest(slots=slots), self.assertRaisesRegex(ValueError, "secret"):
                manifest(declaration(slots))
        data = declaration([dict(slot, methods=[], pathPrefixes=[], requestHeaders=[])])
        self.assertEqual(serialized_manifest(data)["host"]["secrets"], [slot])
        self.assertNotIn("secrets", serialized_manifest(declaration([]))["host"])

    def test_invalid_secret_fields(self):
        origin = "https://example.org"
        slot = dict(id="key", label="Example", origins=[origin], header="x-api-key", scheme="")
        invalid = {
            "extra": [False], "id": ["a..b", "1key", "Key", "k"*81],
            "label": ["", " lead", "end ", "a\x7fb", "界"*27],
            "origins": [[], ["https://example.net"], [origin, origin], [None]],
            "header": ["cookie", "x-api-Key", None], "scheme": ["a b", "a"*33, "a:", 1],
            "methods": [["post"], ["TRACE"], ["GET", "GET"], None],
            "pathPrefixes": [["/p"+str(i)+"/" for i in range(17)], ["/", "/"]] +
                            [[path] for path in ("p/", "/p", "//", "/a/../", "/./", "/%20/", "/;/",
                                                "/?/", "/#/", "/\\/", "/ /", "/界/", "/"+"a"*255+"/")],
            "requestHeaders": [[str(i) for i in range(17)], ["a", "a"], [{}]] +
                              [[name] for name in ("", "X-test", "a:b", "cookie", "range", "if-range",
                                "authorization", "x-api-key", "x-http-method-override", "proxy-test",
                                "x-forwarded-for", "x-original-url", "x-rewrite-url", "host", "via")],
        }
        for key, cases in invalid.items():
            for value in cases:
                host = dict(networkOrigins=[origin], secrets=[slot | {key: value}])
                with self.subTest(key=key, value=value), self.assertRaisesRegex(ValueError, "secret"):
                    manifest(dict(VALID, minBuzzVersion="1.0.21", host=host))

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

    def test_video(self):
        with TemporaryDirectory() as root:
            path = Path(root) / "demo.mp4"
            with self.assertRaisesRegex(ValueError, "missing demo"):
                check_video(path)
            for invalid in [b"", b"not a video", b"1234ftypisom", bytes(10 * 1024**2 + 1),
                            bytes([0, 0, 0, 16]) + b"ftypisom" + bytes(4)]:
                path.write_bytes(invalid)
                with self.assertRaises(ValueError):
                    check_video(path)

            def encode(codec, *extra):
                subprocess.run([
                    "ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "color=s=64x64:d=0.2",
                    "-c:v", codec, "-map_metadata", "-1", "-fflags", "+bitexact",
                    "-flags:v", "+bitexact", "-metadata:s:v", "encoder=", *extra, path,
                ], check=True)

            encode("mpeg4")
            with self.assertRaisesRegex(ValueError, "H.264"):
                check_video(path)
            encode("libx264", "-metadata", "title=unwanted")
            with self.assertRaisesRegex(ValueError, "container metadata"):
                check_video(path)
            encode("libx264", "-metadata:s:v", "handler_name=unwanted")
            with self.assertRaisesRegex(ValueError, "track metadata"):
                check_video(path)
            encode("libx264")
            check_video(path)

    @patch("check.check_video")
    def test_demo_block(self, video):
        with TemporaryDirectory() as root:
            folder = Path(root)
            readme = folder / "README.md"
            poster = folder / "demo-poster.png"
            title = "# Title\n\n"
            link = "[Watch the demo (mp4)](./demo.mp4)"
            preview = "[![Choose a passage](./demo-poster.png)](./demo.mp4)\n\n"
            with self.assertRaisesRegex(ValueError, "missing README"):
                check_demo(folder)
            readme.write_text(title + link)
            with self.assertRaisesRegex(ValueError, "demo-poster"):
                check_demo(folder)
            readme.write_text(title + preview + link)
            with self.assertRaisesRegex(ValueError, "separate PNG"):
                check_demo(folder)
            image = Image.new("RGB", (32, 32))
            image.save(poster)
            for name in ("icon.png", "icon.jpg"):
                icon = folder / name
                icon.write_bytes(poster.read_bytes())
                with self.assertRaisesRegex(ValueError, "differ"):
                    check_demo(folder)
                icon.unlink()
            Image.new("RGB", (1, 1)).save(folder / "icon.png")
            check_demo(folder)
            video.assert_called_once_with(folder / "demo.mp4")
            for invalid in [title + preview, link, title + "Intro\n" + preview + link,
                            title + preview + "    " + link, title + preview + link + "\n<VIDEO>",
                            title + preview + link + '\n<IMG alt="movie"\n src="./demo.mp4">',
                            title + preview + link + "\n![Broken](./demo.mp4)",
                            title + preview + link.replace("./demo.mp4", "./other.mp4"),
                            title + preview.replace("Choose a passage", " ") + link,
                            title + preview.replace("demo-poster.png", "icon.png") + link,
                            title + preview.replace("demo-poster.png", "icon.jpg") + link]:
                readme.write_text(invalid)
                with self.subTest(invalid=invalid), self.assertRaises(ValueError):
                    check_demo(folder)
            readme.write_text(title + preview + link)
            metadata = PngInfo()
            metadata.add_text("Artist", "unexpected")
            image.save(poster, pnginfo=metadata)
            with self.assertRaisesRegex(ValueError, "poster metadata"):
                check_demo(folder)
            poster.write_bytes(b"broken")
            with self.assertRaises(OSError):
                check_demo(folder)

    def test_binary_privacy(self):
        with TemporaryDirectory() as root:
            for filename in ["demo-poster.png", "demo.mp4"]:
                path = Path(root) / filename
                path.write_bytes(b"\0~/" + b"x\0")
                self.assertFalse(private_file(path))
                for secret in [b"~/" + b"private", b"user@" + b"example.org",
                               b"ghp_" + b"a"*36, b"host.communities" + b".buzz.xyz"]:
                    path.write_bytes(b"\0" + secret + b"\0")
                    self.assertTrue(private_file(path))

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

    @patch.dict(os.environ, {"GITHUB_REF": ""})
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

    @patch.dict(os.environ, {"GITHUB_REF": "refs/pull/1/merge", "GITHUB_SHA": "a"*40})
    @patch("check.subprocess.check_output")
    def test_only_synthetic_merge_is_exempt(self, git):
        head, base, tip = [c*40 for c in (b"a", b"b", b"c")]
        hidden = b"user@" + b"example.org"
        public = b"reader@" + b"users.noreply.github.com"
        github = b"noreply@" + b"github.com"

        def entry(sha, author=public, committer=public):
            return b"\0".join([sha, b"Reader", author, b"Signer", committer, b"change", b""])

        def run(parents, history):
            git.side_effect = lambda args, **kw: history if "log" in args else parents
            check_history()

        merge = entry(head, hidden, github)
        parents = b" ".join([head, base, tip])
        run(parents, entry(tip) + merge + entry(base))
        for field in [b"Reader", b"Signer", b"change"]:
            with self.subTest(field=field), self.assertRaisesRegex(ValueError, "private data"):
                run(parents, merge.replace(field, hidden) + entry(base) + entry(tip))
        for invalid in [merge + entry(base, hidden) + entry(tip),
                        merge + entry(base) + entry(tip, hidden),
                        entry(head, hidden, public), merge + entry(tip, hidden, github)]:
            with self.assertRaisesRegex(ValueError, "noreply"):
                run(parents, invalid)
        for other in [head + b" " + tip, parents + b" " + base, tip + b" " + head + b" " + base]:
            with self.assertRaisesRegex(ValueError, "noreply"):
                run(other, merge)
        for ref in ["refs/heads/main", "refs/pull/1/head", ""]:
            with patch.dict(os.environ, {"GITHUB_REF": ref}), self.assertRaisesRegex(ValueError, "noreply"):
                run(parents, merge)

    def test_repo_hooks_and_mirrors(self):
        source = Path(__file__).resolve().parents[1]
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            for folder in [".agents/skills", ".claude/skills", ".claude/hooks", ".githooks"]:
                shutil.copytree(source / folder, root / folder)
            (root / "scripts").mkdir()
            for file in [".claude/settings.json", "scripts/validate.sh"]:
                shutil.copy(source / file, root / file)
            check_tools(root)
            for file, replacement in [
                (".claude/skills/buzz-plugin-demo/SKILL.md", b"drift"),
                (".agents/skills/buzz-plugin-authoring/SKILL.md", b""),
                (".claude/settings.json", b"{}"),
                (".claude/hooks/check-plugin-demo.mjs", b"invalid syntax here"),
            ]:
                path = root / file
                original = path.read_bytes()
                path.write_bytes(replacement)
                with self.subTest(file=file), self.assertRaises(ValueError):
                    check_tools(root)
                path.write_bytes(original)
            (root / ".githooks/pre-commit").chmod(0o644)
            with self.assertRaisesRegex(ValueError, "chmod"):
                check_tools(root)
            (root / ".claude/hooks/pre-commit-guard.mjs").unlink()
            with self.assertRaisesRegex(ValueError, "PreToolUse"):
                check_tools(root)

    def test_privacy(self):
        for value in [b"name@" + b"example.org", b"/Users" + b"/person/path",
                      b"host.communities" + b".buzz.xyz", b"ghp_" + b"x"*36,
                      b"secret=" + b"0123456789", b"buzz://message?" + b"channel=example"]:
            self.assertRegex(value, PRIVATE)
