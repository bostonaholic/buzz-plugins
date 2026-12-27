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

Every plugin must include a playable H.264 `demo.mp4` (at most 10 MiB).
Use fictional data, strip metadata, and review the footage for private details.
Put a linked demo-poster.png with descriptive alt text and the watch link
immediately below the plugin README title.

```markdown
# Plugin name

[![Select a passage and find it after reloading](./demo-poster.png)](./demo.mp4)

[Watch the demo (mp4)](./demo.mp4)
```

Strip poster metadata. Never reuse the plugin icon as the poster.
GitHub opens the video file page. Buzz 1.0.19 displays the text only.
Avoid raw video tags and MP4 image embeds.

To record Persistent Highlights from the repository root, run
`node scripts/capture-highlights.mjs frames` with a new directory. Review
`frames/demo.mp4` and `frames/demo-poster.png` before copying both into
the plugin folder. The recording runs the plugin in a simulated Buzz host.
For Shared To-Do List, run `node scripts/capture-todo-list.mjs <new-directory>` outside the tracked output paths.

Use Node 22+, FFmpeg with libx264 and ffprobe, and Python 3.11+ in a virtual
environment. Create it with `python3 -m venv .venv` and activate it with
`. .venv/bin/activate`. After reviewing the hooks, run
`git config core.hooksPath .githooks` once per clone. Git checks the staged
files before commit and outgoing snapshots before push. This setting
replaces any existing hooks path and applies to linked worktrees.
Install zizmor for local tests and staged workflow, action or zizmor
configuration changes.

Use [buzz-plugin-authoring](.agents/skills/buzz-plugin-authoring/SKILL.md)
and [buzz-plugin-demo](.agents/skills/buzz-plugin-demo/SKILL.md). Mirror
changes under `.claude/skills/` as byte-identical regular files. Claude Code
checks plugin demos after edits and validates the local checkout before
commit, push, PR creation or merge. Shell detection covers literal commands.
Git hooks and CI run independently.

Before committing or opening a PR run

1. `npm ci --ignore-scripts && python3 -m pip install -r requirements.txt`
2. `python3 scripts/check.py` (files, packages and reachable commit history)
3. `python3 -m unittest discover -s scripts`
4. `npm test` (install test browsers as directed by the plugin README)
5. `git diff --check` and review the staged diff.

Use SSH-signed commits with a bracketed scope. Verify each signature with
`git log -1 --show-signature` before pushing. Open a PR against main with
verification evidence and any live checks still outstanding.

## Shared To-Do List storage

Keep `bostonaholic.todo-list.store.v1:` (account and community) and
`bostonaholic.todo-list.settings.v1:` (account) permanent. Never write, clear
or migrate user data on activation, disposal, reload or update. Migrations
must be additive and non-destructive. Preserve safe v1 extensions on writes.
Keep settings validation strict and derive community identity from Buzz.
Never overwrite corrupt or unsupported stores. Keep frozen release fixtures
in `tests/todo-list.test.js` and add upgrade tests for each storage change.
