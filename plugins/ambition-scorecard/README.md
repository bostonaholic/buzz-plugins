# Ambition Scorecard

[![Filter regressions and copy the checks missing from cedar-lantern](./demo-poster.png)](./demo.mp4)

[Watch the demo (mp4)](./demo.mp4)

In Buzz Desktop 1.0.19 or newer, add this folder in Settings → Plugins →
Manage plugins → Add → Browse. Review the file grant. The plugin reads
configured files on save, Refresh and Reload Buzz. It runs no commands.
A separate auditor must produce the reports.

In Settings → Ambition Scorecard, load sample data or select latest or
baseline and paste JSON or choose a file. File selection imports immediately.
Set a target from 1 to 100 (default 80). Save optional paths for repeat reads.
If file access fails, remove the paths and use manual imports or agent tools.
A refresh replaces the snapshots for configured paths, including manual imports.

Open Ambition Scorecard to search names or gaps. Expand a row for checks
and copy the gaps. Scores are out of 100. The smaller fraction is raw
points. The portfolio compares the two report averages. Regressions compare
matching names only. The sidebar adds regressions and repositories with
unpinned actions. A repository can count twice.

## Scorecard v1

Use UTF-8 JSON up to 512 KiB, an ISO timestamp with timezone and at most
200 unique repositories. Include the applicable dimensions from agentic,
types, lint, ci, security, deps, testing, formal, craft and autonomy.

```json
{
  "generated_at": "2026-01-09T12:00:00Z",
  "repos": [{
    "name": "maple-atlas", "channel": "#maple", "kind": "ts-web",
    "public": true, "stateful": false, "score": 70, "earned": 7, "possible": 10,
    "unpinned_actions": [],
    "dimensions": {
      "testing": {"earned": 7, "possible": 10, "passed": ["Unit tests"], "gaps": ["Add browser checks"]}
    },
    "gaps": ["[testing] Add browser checks"]
  }]
}
```

## Privacy and tools

Paths, target and snapshots persist in local storage per viewer across
communities on this device. Clear snapshots deletes both reports. Save blank
paths to forget file locations. The plugin does not sync them to a relay.
The viewer’s agents can read report data and replace snapshots. Tool output
may enter agent conversations. Optional repository path fields are discarded.
Keep sensitive information out of all other fields.

- `ambition_scorecard_summary` lists low scores (limit 1–50, default 10).
  Set `only_regressions` to restrict that list. Totals cover the portfolio.
- `ambition_scorecard_repo` takes an exact `name`.
- `ambition_scorecard_record` takes `kind` (latest or baseline) and `payload_json` (string).

## Verification

From the repository root run `npm ci --ignore-scripts`,
`npx --no-install playwright install chromium` and `npm test`.
Run `node scripts/capture-ambition-scorecard.mjs frames` with a new directory
and FFmpeg. The demo uses the real plugin in a simulated host with fictional
reports and a simulated clipboard.
