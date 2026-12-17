# Repository guidelines

Use a separate worktree and a focused branch from main. Each plugins/<slug>
folder ships one self-contained ES module and a Buzz API v1 manifest with a
bostonaholic.* ID. Follow the [1.0.19 contract](https://github.com/block/buzz-app/tree/v1.0.19/examples/plugins).
Declare only required services. Clean up listeners and UI on unload.

This public repository uses the [MIT License](LICENSE). Keep tracked files
and all Git metadata free of relay hostnames, agent public keys, personal
email addresses, local paths, secrets, tokens, private links and chat data.
Use your verified GitHub noreply address for both author and committer. Never
include relay-based Co-authored-by trailers. Review the full diff, image
metadata and commit log manually. The scanner catches common patterns only.

Use Node 22+ and Python 3.11+ in a virtual environment. Before a PR run

1. `npm ci --ignore-scripts && python3 -m pip install -r requirements.txt`
2. `python3 scripts/check.py` (files, packages and reachable commit history)
3. `python3 -m unittest discover -s scripts`
4. `npm test` (install test browsers as directed by the plugin README)
5. `git diff --check` and review the staged diff.

Use SSH-signed commits with a bracketed scope. Verify each signature with
`git log -1 --show-signature` before pushing. Open a PR against main with
verification evidence and any live checks still outstanding.
