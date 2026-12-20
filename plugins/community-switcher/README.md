# Community Switcher

[![Fieldwork selected in the sidebar with its shortcut and confirmation](./demo-poster.png)](./demo.mp4)

[Watch the demo (mp4)](./demo.mp4)

Open the Communities card in the Channels sidebar. The check marks your current
community. The first nine communities show Buzz’s default shortcuts in switcher
order. Personal space has no number. On Buzz 1.0.21 the toolbar also has a list.

- Press ⌘⇧D to search by name or address. Move with ↑ and ↓, press Enter to
  switch or Escape to cancel. With an empty search, press 1–9 to jump.
- Press ⌘Y outside a text field to return to the previous community.
- Buzz handles ⌘1–⌘9 and ⌘⇧[ / ⌘⇧]. Use Ctrl instead of ⌘ on other platforms.
  Settings → Shortcuts lets you change bindings. Badges always show defaults.

Requires Buzz Desktop 1.0.19 or later. Add this folder in Settings → Plugins →
Manage plugins → Add → Browse. Switching opens Channels. If a deployment uses
a private alias instead of an address, use Buzz’s own switcher for that entry.

The plugin reads joined communities and selection, displays their icons through
Buzz and requests navigation. It registers sidebar, settings, shortcut and
palette controls. It requests no extra host permissions. The previous destination
stays in memory per viewer until unload. Only the confirmation setting is saved
in local storage per viewer. Turn it off in Settings → Community Switcher.

The demo runs this module with fictional data and simulated Buzz controls,
navigation, keyboard dispatch, themes and notifications. From the repository
root, install dependencies per [AGENTS.md](../../AGENTS.md), run
`npx playwright install chromium`, then `npm test`. Record into a new directory
with `node scripts/capture-community-switcher.mjs frames`.
