# Skill Autocomplete

[![Typing /ed narrows the local list to copy-edit and photo-edit](./demo-poster.png)](./demo.mp4)

[Watch the demo (mp4)](./demo.mp4)

Type `/` at the start of a message or after whitespace or an opening
bracket. Type part of a skill name or description, then press Enter or Tab
or click a suggestion. Buzz inserts the text and a space. The list shows up
to 50 results and works with ACP agents, multiple mentions and no mentions.

On Buzz Desktop 1.0.19 and later, keep the bundled Mentions plugin enabled.
Its slash matcher opens the menu. **Local skills** adds plain text alongside
any native skill chips, so the same name can appear twice. Only the native
chip attaches a skill reference. Text insertion does not run a skill or
guarantee that the recipient supports it.

## Settings

Open Settings → App → Skill Autocomplete. Suggestions start enabled.
Choose `/skill-name` or `$skill-name`, add or remove folders and use the
arrows to change priority. The first folder wins for duplicate names.
Reset folders restores these defaults in order.

1. `~/.agents/skills`
2. `~/.claude/skills`
3. `~/.codex/skills`
4. `~/.gemini/skills`
5. `~/.gemini/config/skills` then `~/.gemini/antigravity-cli/skills`

Use absolute paths, `~/` paths or `$CODEX_HOME/skills`. The last uses
`~/.codex` when the environment variable is missing or relative.
Preview skills shows the current results. Opening Settings or typing a query
uses the in-memory list for up to 60 seconds. **Refresh now**, reloading Buzz
or changing settings invalidates it. Cached suggestions stay visible during
automatic refresh. If scanning fails, check that Buzz can run Python 3,
then choose Retry. Typing more characters does not retry a failed scan.

## Access and limits

The single host command `scan-skills` runs `python3 -I -c` with a fixed
script. It receives only the folder list as JSON on standard input, up to
16 folders and 8 KiB. It follows symlinks and examines up to 4,096 immediate
entries per folder. It reads up to 16 KiB of each child’s `SKILL.md` for
a leading frontmatter block with a name and optional description. It skips
missing or inaccessible folders and unnamed files. Only single-word command names of up
to 159 characters appear. Results stop at 512 skills or 256 KiB of JSON.

The command does not execute skill contents, write files or use the network.
The plugin stores only settings in this device’s local storage under
`bostonaholic.skill-autocomplete.settings.v1`. It leaves unreadable settings
intact and pauses suggestions. Folder labels and descriptions stay local.
The selected text becomes part of your draft.

The demo uses the plugin in a simulated composer with fictional skills.
To reproduce it from the repository root, install the [test dependencies](../../AGENTS.md),
run `npx playwright install chromium`, then run
`node scripts/capture-skill-autocomplete.mjs <new-directory>`.
