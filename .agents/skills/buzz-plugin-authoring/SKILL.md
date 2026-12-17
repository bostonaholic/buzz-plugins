---
name: buzz-plugin-authoring
description: Create or update a Buzz Desktop 1.0.19 plugin in bostonaholic/buzz-plugins, including the package, tests, demo and PR checks.
---

# Author a Buzz plugin

1. Read [AGENTS.md](../../../AGENTS.md) and use the feature worktree. For a
   new plugin, create `plugins/<slug>/`. Keep fixtures, source-only modules
   and capture scripts outside that folder. This repository uses MIT.
2. Add or update `manifest.json`. Keep the ID stable and unique. Use
   `bostonaholic.<slug>` with lowercase ASCII letters, digits and single
   separators (dot or hyphen), at most 80 bytes. Set a nonempty `name`
   (80 bytes maximum), numeric `apiVersion: 1` and `minBuzzVersion: "1.0.19"`
   for the 1.0.19 baseline. Request only necessary host grants. Check
   [the versioned examples](https://github.com/block/buzz-app/tree/v1.0.19/examples/plugins)
   before relying on a service.
3. Ship one self-contained `plugin.js`. Export `const inject` as an array of
   literal service names and `function apply(ctx)`. No imports or require calls.
   Use `ctx.effect` to dispose subscriptions, listeners and UI on unload.
   Keep the serialized package within 8 MiB, including README and optional icon.
   Test activation, failure, cleanup and reload in the browser suite.
4. Follow [buzz-plugin-demo](../buzz-plugin-demo/SKILL.md). Ship a working
   `demo.mp4`, a separate `demo-poster.png` and a UTF-8 `README.md` (≤256 KiB)
   with the linked poster and watch caption immediately below the title.
   Document usage, data retention, permissions and any simulated behavior.
5. Run the checks in AGENTS.md before committing and opening a PR. Review
   `git diff --cached --check`, the staged diff and the footage. Keep private
   messages, relay details, paths, credentials and personal emails out of all
   files and Git metadata. Use a verified GitHub noreply identity for both
   author and committer. Stop if the configured identity conflicts.
   When authorized to commit, use a bracketed scope and SSH signing. Verify
   `git verify-commit HEAD`, inspect `git log -1 --format=fuller` and rerun
   `python3 scripts/check.py` before pushing. Report test evidence and any
   outstanding live checks in the PR against main.
