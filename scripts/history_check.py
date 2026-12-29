"""Privacy patterns and Git commit-history validation."""
import os
import re

PRIVATE = re.compile(
    rb"[\w.+-]+@[\w.-]+\.[a-z]{2,}|/(?:Users|home)/[^/\s]+/|[a-z]:\\Users\\|~/\w"
    rb"|[\w.-]+\.communities\.buzz\.xyz|wss?://[\w.-]+|buzz://message\?channel=[\w-]+"
    rb"|(?:gh[pousr]_|github_pat_|sk-|xox[baprs]-|nsec1|AKIA)[\w-]{16,}"
    rb"|\bnpub1[a-z0-9]{58}\b|\b[a-f0-9]{64}@"
    rb"|-----BEGIN [\w ]*PRIVATE KEY|bearer\s+[\w.-]{10,}"
    rb"|(?:password|secret|token|api[_-]?key)[\"']?\s*[:=]\s*[\"']?[\w./+-]{8,}", re.I)

# GitHub signs web merges with its own noreply committer. Contributors
# should use the noreply identity shown in their GitHub email settings.
NOREPLY = re.compile(
    rb"(?<![\w.+-])(?:(?:[0-9]+\+)?[\w-]+(?:\[bot\])?@users\.noreply\.github\.com"
    rb"|noreply@github\.com)(?![\w.-])", re.I)
GITHUB_EMAIL = b"noreply@" + b"github.com"
DEPENDABOT_EMAIL = b"49699333+dependabot[bot]@" + b"users.noreply.github.com"
DEPENDABOT_SIGNOFF = re.compile(
    rb"(?m)^Signed-off-by: dependabot\[bot\] <support@" + rb"github\.com>\r?$")


def require(ok, message):
    if not ok:
        raise ValueError(message)


def private_file(path):
    data = path.read_bytes()
    if path.suffix.lower() in {".mp4", ".png", ".jpg"}:
        # Compressed bytes routinely match short home-path prefixes by chance.
        return any(PRIVATE.search(run.group()) for run in re.finditer(rb"[ -~]{6,}", data))
    return bool(PRIVATE.search(data))


def synthetic_merge(git):
    # A PR checkout includes GitHub's temporary merge. Only that exact
    # two-parent HEAD can be exempt. Keep both parents in the log walk.
    if re.fullmatch(r"refs/pull/[0-9]+/merge", os.getenv("GITHUB_REF", "")):
        row = git("rev-list", "-1", "--parents", "HEAD").split()
        if len(row) == 3 and os.getenv("GITHUB_SHA") in (None, row[0].decode()):
            return row[0]


def check_history(git, extra=()):
    raw = git("log", "--all", "--no-show-signature", "-z",
              "--format=%H%x00%an%x00%ae%x00%cn%x00%ce%x00%B", *extra)
    if not raw:
        return
    fields = raw.removesuffix(b"\0").split(b"\0")
    require(len(fields) % 6 == 0, "unexpected git log format")
    merge = synthetic_merge(git)
    violations = []
    for i in range(0, len(fields), 6):
        sha, author, email, committer, address, message = fields[i:i+6]
        synthetic = sha == merge and address == GITHUB_EMAIL
        dependabot = email == DEPENDABOT_EMAIL and address == GITHUB_EMAIL
        if any(not NOREPLY.fullmatch(value) or re.search(rb"[a-fA-F0-9]{64}@", value)
               for value in ((address,) if synthetic else (email, address))):
            violations.append(f"{sha[:12].decode()}: use GitHub noreply for author and committer")
        for label, value in [("author", author), ("committer", committer), ("message", message)]:
            if dependabot and label == "message":
                value = DEPENDABOT_SIGNOFF.sub(b"", value)
            if PRIVATE.search(NOREPLY.sub(b"", value)):
                violations.append(f"{sha[:12].decode()}: private data in commit {label}")
    require(not violations, "\n".join(violations))
