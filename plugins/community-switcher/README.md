# Community Switcher

[![Fieldwork selected with unread dots on Northstar and Sandbox](./demo-poster.png)](./demo.mp4)

[Watch the demo (mp4)](./demo.mp4)

Click an icon in the far-left rail to switch communities. The vertical mark
shows the active community. Numbers 1–9 follow Buzz’s default shortcut order.
Personal space is the globe marked ⇧0. Hover for the full name, address and shortcut.

A dot on an icon means that community has unread activity. The toolbar
dot means another community has unread activity. Open the list or search
to see a count for items that need you, such as mentions and direct messages.
Personal space and the current community never show indicators.

The plugin reads unread totals or channel counts from sessions Buzz already
keeps open. It opens no connections for notifications and saves no counts.
Indicators stay hidden when Buzz has no fresh data. A background session
that starts late may appear after you refocus Buzz. Channel counts respect
mutes and the Solo sidebar restriction. Other plugins’ notification filters
are unavailable, so counts can differ from Buzz’s own switcher.

The rail uses Buzz Desktop’s workspace layout on 1.0.21. The collapsible
Communities card in Channels takes its place on older versions, below 640px,
or if the layout is unavailable. Select **Use sidebar card** at the bottom
of the rail to keep the card. Restore the rail in Settings → Community Switcher.
On 1.0.21 the card header shows the active name and the toolbar has a list.

- Press ⌘⇧D to search by name or address. Move with ↑ and ↓, press Enter to
  switch or Escape to cancel. With an empty search, press 0–9 to jump.
- Press ⌘⇧0 (Ctrl+Shift+0) for Personal space, or 0 in the empty palette.
- Press ⌘Y outside a text field to return to the previous community.
- Buzz handles ⌘1–⌘9 and ⌘⇧[ / ⌘⇧]. Use Ctrl instead of ⌘ on other platforms.
  Settings → Shortcuts lets you change bindings. Badges always show defaults.

Requires Buzz Desktop 1.0.19 or later. Add this folder in Settings → Plugins →
Manage plugins → Add → Browse. Switching opens Channels. If a deployment uses
a private alias instead of an address, use Buzz’s own switcher for that entry.

The plugin reads joined communities and selection, loads their icons and
requests navigation. Rail icons can make HTTPS requests to image hosts. It registers sidebar, settings, shortcut and
palette controls. It requests no extra host permissions. The previous destination
stays in memory per viewer until unload. Rail and confirmation settings are saved
in local storage per viewer. Change them in Settings → Community Switcher.

The demo runs this module with fictional data and simulated Buzz controls,
navigation, keyboard dispatch, themes and notifications. From the repository
root, install dependencies per [AGENTS.md](../../AGENTS.md), run
`npx playwright install chromium`, then `npm test`. Record into a new directory
with `node scripts/capture-community-switcher.mjs frames`.
