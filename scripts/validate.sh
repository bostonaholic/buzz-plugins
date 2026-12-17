#!/bin/sh
# Git and Claude invoke this from the project root, including in worktrees.
set -eu
python=python3
if [ -x .venv/bin/python3 ]; then
    python=.venv/bin/python3
fi
if ! "$python" -c 'import sys, PIL; sys.exit(sys.version_info < (3, 11))' 2>/dev/null; then
    echo 'Validation requires Python 3.11+ and Pillow. Run python3 -m venv .venv and .venv/bin/python3 -m pip install -r requirements.txt.' >&2
    exit 2
fi
result=$("$python" scripts/check.py "$@")
case "$result" in
    "Privacy and package checks passed"*) printf '%s\n' "$result" ;;
    *) echo 'Validator failed to confirm success.' >&2; exit 2 ;;
esac
