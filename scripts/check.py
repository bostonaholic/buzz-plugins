"""Check public files and the single-module Buzz package layout."""
import argparse
import base64
from copy import deepcopy
import json
import os
from pathlib import Path
import re
import subprocess
import sys
from tempfile import TemporaryDirectory
import unicodedata

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
FIELDS = set("id name apiVersion minBuzzVersion description updates discovery host".split())
PART = r"(?:0|[1-9][0-9]{0,8})"
PRIVATE = re.compile(
    rb"[\w.+-]+@[\w.-]+\.[a-z]{2,}|/(?:Users|home)/[^/\s]+/|[a-z]:\\Users\\|~/\w"
    rb"|[\w.-]+\.communities\.buzz\.xyz|wss?://[\w.-]+|buzz://message\?channel=[\w-]+"
    rb"|(?:gh[pousr]_|github_pat_|sk-|xox[baprs]-|nsec1|AKIA)[\w-]{16,}"
    rb"|\bnpub1[a-z0-9]{58}\b|\b[a-f0-9]{64}@"
    rb"|-----BEGIN [\w ]*PRIVATE KEY|bearer\s+[\w.-]{10,}"
    rb"|(?:password|secret|token|api[_-]?key)[\"']?\s*[:=]\s*[\"']?[\w./+-]{8,}", re.I)


def require(ok, message):
    if not ok:
        raise ValueError(message)


def identifier(value):
    return (isinstance(value, str) and len(value) <= 80 and
            re.fullmatch(r"[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*", value))


def label(value, size):
    return isinstance(value, str) and value.strip() and len(value.encode()) <= size


def manifest(data):
    require(isinstance(data, dict) and data.keys() <= FIELDS, "unknown manifest field")
    key = data.get("id")
    require(identifier(key) and key.startswith("bostonaholic."), "invalid publisher or id")
    require(label(data.get("name"), 80), "invalid name")
    require(type(data.get("apiVersion")) is int and data["apiVersion"] == 1, "expected apiVersion 1")
    if data.get("description") is not None:
        require(label(data["description"], 280), "invalid description")
    version = data.get("minBuzzVersion")
    if version is not None:
        require(isinstance(version, str) and re.fullmatch(fr"{PART}\.{PART}\.{PART}", version),
                "invalid minBuzzVersion")
    updates = data.get("updates")
    if updates is not None:
        require(isinstance(updates, dict) and updates.keys() == {"defaultEnabled"}
                and isinstance(updates["defaultEnabled"], bool), "invalid updates")
    discovery = data.get("discovery", {})
    if discovery is not None:
        require(isinstance(discovery, dict), "invalid discovery")
        if discovery.get("category") is not None:
            require(identifier(discovery["category"]), "invalid category")
        tags = discovery.get("tags", [])
        require(isinstance(tags, list) and len(tags) <= 16, "invalid tags")
        seen = set()
        for tag in tags:
            require(label(tag, 80) and all(unicodedata.category(c) != "Cc" for c in tag), "invalid tag")
            seen.add(" ".join(tag.lower().split()))
        require(len(tags) == len(seen), "duplicate tag")
    if data.get("host") is not None:
        grants(data["host"], version)
    return key


def grants(host, version):
    flags = set("mcp files managedFiles publicImages publicPages webhookGateway deviceSettingWrites".split())
    lists = set("agentHooks agentExecution agentPromptSections networkOrigins commands processes".split())
    require(isinstance(host, dict) and host.keys() <= flags | lists | {
        "fileWrites", "privateFolders", "federatedIdentity", "secrets"}, "unknown host grant")
    require(host.get("fileWrites", False) is False and host.get("privateFolders", []) == [],
            "bundled-only host grant")
    for name in flags & host.keys():
        require(isinstance(host[name], bool), "invalid host flag")
    for name in lists & host.keys():
        values = host[name]
        require(isinstance(values, list) and len(values) <= 16, "invalid grant list")
        if name in ("commands", "processes"):
            for value in values:
                program(value, name == "commands")
            values = [v["id"] for v in values]
        require(all(isinstance(v, str) for v in values) and len(set(values)) == len(values),
                "invalid or duplicate grant")
        if name in ("agentHooks", "agentExecution"):
            require(all(v.count("/") == 1 and all(map(identifier, v.split("/"))) for v in values),
                    "invalid agent type")
        if name == "agentPromptSections":
            require(set(values) <= {"callbacks", "routing", "publishing", "progress",
                                   "working-location", "autonomy"}, "invalid prompt section")
        if name == "networkOrigins" and values:
            # Node and Buzz's url crate parse WHATWG origins. Require the
            # exact canonical string, including IPv6 and default port rules.
            result = subprocess.run(["node", "-e", """
                const origins = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
                for (const value of origins) {
                  if (!URL.canParse(value)) process.exit(1);
                  const url = new URL(value);
                  if (url.protocol !== "https:" || url.origin !== value) process.exit(1);
                }
            """], input=json.dumps(values), text=True)
            require(result.returncode == 0, "invalid HTTPS origin")
    if "secrets" in host:
        require(version and tuple(map(int, version.split("."))) >= (1, 0, 21),
                "host.secrets requires minBuzzVersion 1.0.21 or later")
        secret_slots(host["secrets"], host.get("networkOrigins", []))
    identity = host.get("federatedIdentity")
    if identity is not None:
        require(isinstance(identity, dict) and identity.keys() == {"authority", "operations"}
                and isinstance(identity["authority"], str)
                and re.fullmatch(r"[a-zA-Z0-9-]{1,64}", identity["authority"]), "invalid authority")
        ops = identity["operations"]
        require(isinstance(ops, list) and 1 <= len(ops) <= 64, "invalid operations")
        for op in ops:
            require(isinstance(op, dict) and op.keys() == {"method", "path"}
                    and op["method"] in ("GET", "HEAD", "POST", "PUT", "PATCH", "DELETE")
                    and label(op["path"], 2048) and op["path"].startswith("/")
                    and not re.search(r"[%\\?#\s]|//|/\.{1,2}(?:/|$)", op["path"]), "invalid operation")


# Buzz plugin-manager/src/secret_slots.rs. Base request headers need no declaration.
HTTP_TOKEN_PATTERN = re.compile(r"[A-Za-z0-9!#$%&'*+.^_|~\x60-]*")
DENIED_HEADERS = set("""accept-encoding authorization connection content-length cookie forwarded host
    if-range keep-alive range te trailer transfer-encoding upgrade via x-api-key x-method-override x-real-ip""".split())
DENIED_PREFIXES = ("proxy-", "x-forwarded-", "x-http-method", "x-original-", "x-rewrite-")


def secret_slots(slots, origins):
    require(isinstance(slots, list) and len(slots) <= 16, "invalid secret slots")
    ids, labels = set(), set()
    required = {"id", "label", "origins", "header", "scheme"}
    for slot in slots:
        require(isinstance(slot, dict) and required <= slot.keys() <= required | {
            "methods", "pathPrefixes", "requestHeaders"}, "invalid secret fields")
        key, name, header, scheme = (slot[k] for k in ("id", "label", "header", "scheme"))
        require(identifier(key) and key not in ids and label(name, 80) and name == name.strip()
                and all(unicodedata.category(c) != "Cc" for c in name) and name not in labels,
                "invalid or duplicate secret id or label")
        ids.add(key)
        labels.add(name)
        require(isinstance(header, str) and header.isascii() and header.lower() in ("authorization", "x-api-key")
                and isinstance(scheme, str) and len(scheme) <= 32 and HTTP_TOKEN_PATTERN.fullmatch(scheme),
                "invalid secret header or scheme")
        for field in ("origins", "methods", "pathPrefixes", "requestHeaders"):
            values = slot.get(field, [])
            require(isinstance(values, list) and len(values) <= 16 and all(isinstance(v, str) for v in values)
                    and len(values) == len(set(values)), f"invalid secret {field}")
        require(slot["origins"] and set(slot["origins"]) <= set(origins), "invalid secret origins")
        require(set(slot.get("methods", [])) <= {"GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"},
                "invalid secret methods")
        for path in slot.get("pathPrefixes", []):
            require(path.startswith("/") and path.endswith("/") and re.fullmatch(r"[!-~]{1,256}", path)
                    and not re.search(r"[%\\?#;]|//|/\.{1,2}/", path), "invalid secret path prefix")
        for field in slot.get("requestHeaders", []):
            require(field and HTTP_TOKEN_PATTERN.fullmatch(field) and field == field.lower() and field not in DENIED_HEADERS
                    and not field.startswith(DENIED_PREFIXES), "invalid secret request header")


def program(item, command):
    limits = {"maxInputBytes": 65536, "maxOutputBytes": 1048576}
    options = limits.keys() if command else {"agentEnv", "bundled", "chosen", "managed"}
    require(isinstance(item, dict) and item.keys() <= {"id", "program", "args", "artifact"} | options
            and identifier(item.get("id")) and isinstance(item.get("program"), str)
            and re.fullmatch(r"[a-zA-Z0-9._-]{1,80}", item["program"]), "invalid host program")
    args = item.get("args", None if command else [])
    require(isinstance(args, list) and len(args) <= 16 and
            all(isinstance(arg, str) and len(arg.encode()) <= 1024 and chr(0) not in arg for arg in args),
            "invalid arguments")
    for name, limit in limits.items():
        if item.get(name) is not None:
            require(type(item[name]) is int and 1 <= item[name] <= limit, "invalid command limit")
    require(item.get("chosen", False) is False and isinstance(item.get("agentEnv", False), bool)
            and isinstance(item.get("bundled", False), bool), "invalid process flag")
    managed = item.get("managed")
    artifact = item.get("artifact")
    require(sum((bool(item.get("bundled")), managed is not None, artifact is not None)) <= 1,
            "conflicting process sources")
    if managed is not None:
        require(isinstance(managed, dict) and managed.keys() <= {"dir", "entry", "envPresence", "envFolders"}
                and isinstance(managed.get("dir"), str) and re.fullmatch("[a-z0-9-]{1,64}", managed["dir"])
                and managed.get("envFolders", []) == [], "invalid managed directory")
        names = managed.get("envPresence", [])
        require(isinstance(names, list) and len(names) <= 16 and all(
            isinstance(n, str) and re.fullmatch("[A-Z0-9_]{1,64}", n) for n in names), "invalid variables")
        if managed.get("entry") is not None:
            require(isinstance(managed["entry"], str) and managed["entry"].count("/") <= 3 and all(
                part not in (".", "..") and re.fullmatch("[a-zA-Z0-9._-]{1,80}", part)
                for part in managed["entry"].split("/")), "invalid managed path")
    if artifact is not None:
        require(isinstance(artifact, dict) and artifact.keys() <= {"path", "sha256", "siblings"}
                and label(artifact.get("path"), 4096) and artifact["path"].startswith(("/", "~/"))
                and chr(0) not in artifact["path"], "invalid artifact path")
        siblings = artifact.get("siblings", [])
        require(isinstance(siblings, list) and len(siblings) <= 16, "invalid siblings")
        names = set()
        for sibling in siblings:
            require(isinstance(sibling, dict) and sibling.keys() == {"name", "sha256"}
                    and isinstance(sibling["name"], str) and sibling["name"] not in (".", "..")
                    and re.fullmatch("[a-zA-Z0-9._-]{1,80}", sibling["name"]), "invalid sibling")
            names.add(sibling["name"])
        require(len(names) == len(siblings) and all(isinstance(file.get("sha256"), str)
                and re.fullmatch("[0-9a-f]{64}", file["sha256"]) for file in [artifact, *siblings]),
                "duplicate sibling or invalid artifact hash")


def serialized_manifest(data):
    """Match the Buzz serde defaults and omitted fields for byte counting."""
    result = {k: v for k, v in data.items() if v is not None}
    if "discovery" in result:
        result["discovery"] = {k: v for k, v in data["discovery"].items()
                               if k in ("category", "tags") and v}
    if "host" in result:
        host = {k: deepcopy(v) for k, v in data["host"].items() if v}
        host.setdefault("networkOrigins", [])
        host.setdefault("commands", [])
        for slot in host.get("secrets", []):
            for key in ("methods", "pathPrefixes", "requestHeaders"):
                if not slot.get(key):
                    slot.pop(key, None)
        for group in ("commands", "processes"):
            for program in host.get(group, []):
                for key in list(program):
                    if program[key] is None or program[key] is False:
                        del program[key]
                if group == "processes":
                    program.setdefault("args", [])
                if "artifact" in program and not program["artifact"].get("siblings"):
                    program["artifact"].pop("siblings", None)
                if "managed" in program:
                    program["managed"] = {k: v for k, v in program["managed"].items() if v}
        result["host"] = host
    return result


def private_file(path):
    data = path.read_bytes()
    if path.suffix.lower() in {".mp4", ".png", ".jpg"}:
        # Compressed bytes routinely match short home-path prefixes by chance.
        return any(PRIVATE.search(run.group()) for run in re.finditer(rb"[ -~]{6,}", data))
    return bool(PRIVATE.search(data))


def check_video(path):
    require(path.is_file() and not path.is_symlink(), "missing demo.mp4")
    require(0 < path.stat().st_size <= 10 * 1024**2, "demo.mp4 must be nonempty and at most 10 MiB")
    data = path.read_bytes()
    size = int.from_bytes(data[:4], "big")
    require(data[4:8] == b"ftyp" and 16 <= size <= len(data) and size % 4 == 0
            and data[8:12] in (b"isom", b"iso2", b"mp41", b"mp42", b"avc1"),
            "demo.mp4 needs a valid MP4 ftyp header")
    try:
        probe = subprocess.run([
            "ffprobe", "-v", "error", "-protocol_whitelist", "file", "-f", "mov",
            "-count_frames", "-show_entries",
            "stream=codec_type,codec_name,nb_read_frames:stream_tags:format_tags:chapter=id",
            "-of", "json", str(path),
        ], capture_output=True, timeout=30)
    except FileNotFoundError as error:
        raise ValueError("install FFmpeg for ffprobe") from error
    except subprocess.TimeoutExpired as error:
        raise ValueError("demo.mp4 decoding timed out") from error
    require(probe.returncode == 0 and not probe.stderr, "demo.mp4 failed to decode")
    info = json.loads(probe.stdout)
    streams = info.get("streams", [])
    video = [s for s in streams if s.get("codec_type") == "video"]
    require(len(video) == 1 and video[0].get("codec_name") == "h264"
            and int(video[0].get("nb_read_frames", 0)) > 0, "demo.mp4 needs one H.264 video")
    # MP4 muxers write structural brands and default track descriptors even
    # when all source metadata is stripped.
    tags = info["format"].get("tags", {})
    require(not info.get("chapters") and tags.keys() <= {"major_brand", "minor_version", "compatible_brands"},
            "strip demo.mp4 chapters and container metadata")
    for stream in streams:
        tags = stream.get("tags", {})
        require(stream["codec_type"] in ("video", "audio")
                and tags.keys() <= {"handler_name", "language", "vendor_id"}
                and tags.get("vendor_id", "[0][0][0][0]") == "[0][0][0][0]"
                and tags.get("handler_name") in (None, "VideoHandler", "SoundHandler")
                and tags.get("language", "und") == "und", "strip demo.mp4 track metadata")


def check_demo(folder):
    readme = folder / "README.md"
    require(readme.is_file(), "missing README.md")
    text = readme.read_text(encoding="utf8")
    require(not re.search(r"<video\b|<img\b[^>]*demo\.mp4\b|!\[[^\]]*\]\(\s*<?(?:\./)?demo\.mp4\b", text, re.I),
            "use a link to demo.mp4 instead of a video tag or MP4 image")
    lines = [line.rstrip() for line in text.splitlines() if line.strip()]
    require(len(lines) >= 2 and re.fullmatch(r"# \S.*", lines[0]), "start README.md with # Title")
    poster = re.fullmatch(r"\[!\[([^\[\]]*)\]\(\./demo-poster\.png\)\]\(\./demo\.mp4\)", lines[1])
    require(poster, "link ./demo-poster.png to ./demo.mp4 immediately below # Title")
    alt = poster.group(1).strip()
    require(alt and alt.lower() not in {"demo", "poster", "video"},
            "describe the demo in the poster alt text")
    path = folder / "demo-poster.png"
    require(path.is_file() and not path.is_symlink(), "supply a separate PNG demo poster")
    for icon in (folder / "icon.png", folder / "icon.jpg"):
        if icon.is_file():
            require(icon.read_bytes() != path.read_bytes(), "demo poster must differ from the icon")
    with Image.open(path) as image:
        require(image.format == "PNG", "invalid PNG poster")
        image.load()
        require(not image.text and image.info.keys() <= {"srgb", "gamma", "dpi", "transparency", "aspect"},
                "strip poster metadata")
    require(len(lines) > 2 and lines[2] in (
        "[Watch the demo (mp4)](./demo.mp4)", "▶ [Watch the demo (mp4)](./demo.mp4)"),
        "place the watch link immediately below the demo poster")
    check_video(folder / "demo.mp4")


def package(folder):
    data = json.loads((folder / "manifest.json").read_bytes().decode("utf8"))
    key = manifest(data)
    module = folder / "plugin.js"
    require(module.is_file() and module.stat().st_size <= 8 * 1024**2, "missing or oversized plugin.js")
    artifact = {"manifest": serialized_manifest(data), "code": module.read_bytes().decode("utf8")}
    readme = folder / "README.md"
    if readme.exists():
        require(readme.stat().st_size <= 256 * 1024, "README.md exceeds 256 KiB")
        try:
            artifact["readme"] = readme.read_bytes().decode("utf8")
        except UnicodeDecodeError as error:
            raise ValueError("README.md must be UTF-8") from error
    for name, fmt, field in [("icon.png", "PNG", "iconPng"), ("icon.jpg", "JPEG", "iconJpg")]:
        icon = folder / name
        if icon.exists():
            require(icon.stat().st_size <= 1024**2, "oversized icon")
            with Image.open(icon) as image:
                w, h = image.size
                require(image.format == fmt and max(w, h) <= 4096 and w*h <= 1024**2, "invalid icon")
                image.load()
            artifact[field] = base64.b64encode(icon.read_bytes()).decode("ascii")
    encoded = json.dumps(artifact, separators=(",", ":"), ensure_ascii=False).encode()
    require(len(encoded) <= 8 * 1024**2, "plugin artifact exceeds 8 MiB")
    result = subprocess.run(["node", ROOT / "scripts/module.mjs", module], capture_output=True, text=True)
    require(result.returncode == 0, "invalid plugin.js: " + result.stderr.strip())
    return key


# GitHub signs web merges with its own noreply committer. Contributors
# should use the noreply identity shown in their GitHub email settings.
NOREPLY = re.compile(
    rb"(?<![\w.+-])(?:(?:[0-9]+\+)?[\w-]+(?:\[bot\])?@users\.noreply\.github\.com"
    rb"|noreply@github\.com)(?![\w.-])", re.I)


def synthetic_merge():
    # A PR checkout includes GitHub's temporary merge. Only that exact
    # two-parent HEAD can be exempt. Keep both parents in the log walk.
    if re.fullmatch(r"refs/pull/[0-9]+/merge", os.getenv("GITHUB_REF", "")):
        row = subprocess.check_output(
            ["git", "--no-replace-objects", "rev-list", "-1", "--parents", "HEAD"], cwd=ROOT
        ).split()
        if len(row) == 3 and os.getenv("GITHUB_SHA") in (None, row[0].decode()):
            return row[0]


def check_history(extra=()):
    raw = subprocess.check_output([
        "git", "--no-replace-objects", "log", "--all", "--no-show-signature", "-z",
        "--format=%H%x00%an%x00%ae%x00%cn%x00%ce%x00%B", *extra,
    ], cwd=ROOT)
    if not raw:
        return
    fields = raw.removesuffix(b"\0").split(b"\0")
    require(len(fields) % 6 == 0, "unexpected git log format")
    merge = synthetic_merge()
    violations = []
    for i in range(0, len(fields), 6):
        sha, author, email, committer, address, message = fields[i:i+6]
        synthetic = sha == merge and address == b"noreply@" + b"github.com"
        if any(not NOREPLY.fullmatch(value) or re.search(rb"[a-fA-F0-9]{64}@", value)
               for value in ((address,) if synthetic else (email, address))):
            violations.append(f"{sha[:12].decode()}: use GitHub noreply for author and committer")
        for label, value in [("author", author), ("committer", committer), ("message", message)]:
            if PRIVATE.search(NOREPLY.sub(b"", value)):
                violations.append(f"{sha[:12].decode()}: private data in commit {label}")
    require(not violations, "\n".join(violations))


def check_tools(root):
    required = {"buzz-plugin-authoring", "buzz-plugin-demo"}
    agents, claude = root / ".agents/skills", root / ".claude/skills"

    def contents(folder):
        return {p.relative_to(folder): p.read_bytes() for p in folder.rglob("*") if p.is_file()}

    skills = contents(agents)
    for name in required:
        body = skills.get(Path(name) / "SKILL.md", b"")
        require(f"name: {name}\n".encode() in body, f"missing or invalid {name}/SKILL.md")
    require(skills == contents(claude), "keep .agents/skills and .claude/skills byte-identical")
    settings = json.loads((root / ".claude/settings.json").read_text(encoding="utf8"))
    hooks = root / ".claude/hooks"
    for event, matcher, script in [
        ("PreToolUse", "Bash", "pre-commit-guard.mjs"),
        ("PostToolUse", "Write|Edit|MultiEdit", "check-plugin-demo.mjs"),
    ]:
        command = f'node "$CLAUDE_PROJECT_DIR/.claude/hooks/{script}" || exit 2'
        require((hooks / script).is_file() and any(
            group.get("matcher") == matcher and any(
                h.get("type") == "command" and h.get("command") == command for h in group.get("hooks", []))
            for group in settings.get("hooks", {}).get(event, [])), f"missing {event} hook for {script}")
    require((hooks / "validate.mjs").is_file(), "missing Claude validator")
    for path in hooks.glob("*.mjs"):
        result = subprocess.run(["node", "--check", path], text=True, capture_output=True)
        require(result.returncode == 0, f"invalid {path.name}: {result.stderr.strip()}")
    for path in [root / "scripts/validate.sh", root / ".githooks/pre-commit", root / ".githooks/pre-push"]:
        if path.parent.name == ".githooks":
            require(path.is_file() and os.access(path, os.X_OK), f"chmod +x .githooks/{path.name}")
        require(subprocess.run(["sh", "-n", path]).returncode == 0, f"invalid {path.name}")


def check_file(root, name):
    path = root / name
    require(not path.is_symlink() and path.is_file(), f"{name}: expected regular file")
    require(not PRIVATE.search(name.encode()) and not private_file(path), f"{name}: possible private data")


def check_files(root, names):
    folders = set()
    for name in names:
        check_file(root, name)
        path = root / name
        if name.startswith("plugins/"):
            require(len(Path(name).parts) >= 3, f"{name}: expected package folder")
            folders.add(root / "plugins" / Path(name).parts[1])
        if path.name == "manifest.json":
            require(path.parent.parent == root / "plugins", f"{name}: unexpected manifest")
    check_tools(root)
    ids = set()
    for folder in sorted(folders):
        try:
            check_demo(folder)
            key = package(folder)
            require(key not in ids, "duplicate plugin id")
            ids.add(key)
        except (OSError, ValueError) as error:
            raise SystemExit(f"{folder.name}: {error}") from error
    return len(ids)


def git(*args):
    return subprocess.check_output(["git", "--no-replace-objects", *args], cwd=ROOT)


def check_tree(revision):
    # Validate the exact Git blobs, including file modes. Never run a validator
    # or install dependencies from the staged or outgoing snapshot.
    with TemporaryDirectory() as tmp:
        root = Path(tmp)
        names = []
        for row in git("ls-tree", "-rz", revision).split(b"\0")[:-1]:
            meta, raw = row.split(b"\t", 1)
            mode, _, oid = meta.split()
            name = raw.decode()
            path = root / name
            require(mode in (b"100644", b"100755") and path.is_relative_to(root)
                    and ".." not in path.parts and not path.exists(), "expected unique regular files")
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(git("cat-file", "blob", oid.decode()))
            path.chmod(int(mode, 8) & 0o777)
            names.append(name)
        return check_files(root, names)


def main():
    parser = argparse.ArgumentParser()
    options = parser.add_mutually_exclusive_group()
    options.add_argument("--demo", metavar="SLUG")
    options.add_argument("--staged", action="store_true")
    options.add_argument("--pre-push", action="store_true")
    args = parser.parse_args()
    if args.demo is not None:
        slug = args.demo
        require(slug and slug not in (".", "..") and "/" not in slug, "invalid plugin folder")
        folder = ROOT / "plugins" / slug
        require(folder.is_dir() and not folder.is_symlink() and not folder.parent.is_symlink(),
                "expected plugin directory")
        for path in folder.iterdir():
            if not path.is_dir() or path.is_symlink():
                check_file(ROOT, str(path.relative_to(ROOT)))
        check_demo(folder)
        print("Privacy and package checks passed (plugin demo)")
        return

    outgoing = set()
    if args.pre_push:
        for line in sys.stdin:
            _, oid, _, _ = line.split()
            require(re.fullmatch(r"[a-f0-9]{40}(?:[a-f0-9]{24})?", oid), "invalid pre-push object")
            if oid.strip("0"):
                outgoing.add(oid)
    if args.staged:
        count = check_tree(git("write-tree").decode().strip())
    elif outgoing:
        count = sum(check_tree(oid) for oid in outgoing)
    else:
        files = git("ls-files", "-co", "--exclude-standard", "-z")
        count = check_files(ROOT, files.decode().split("\0")[:-1])
    check_history(sorted(outgoing))
    print(f"Privacy and package checks passed ({count} plugins)")


if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError, subprocess.CalledProcessError) as error:
        raise SystemExit(str(error)) from error
