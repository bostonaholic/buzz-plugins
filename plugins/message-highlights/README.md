# Persistent Highlights

[![Persistent Highlights demo — save a linked deadline and a thread reply, then reopen both after a plugin reload.](./demo-poster.png)](./demo.mp4)

[Watch the demo (mp4)](./demo.mp4)

The 22-second demo runs the plugin in a simulated Buzz workspace with fictional messages.

A local [Buzz Desktop 1.0.19](https://github.com/block/buzz-app/tree/v1.0.19)
plugin. Choose this folder in Settings → Plugins → Manage plugins → Add →
Browse. Review the code before enabling it. No build or host grants are needed.

1. Select a passage in one message. Right-click it and choose **Highlight selection**.
2. Choose **View highlights** in the channel or DM menu. In an active Solo chat,
   use the highlighter button in the header. The host omits launchers for
   archived Solo chats and can omit them for cached or read-only views.
3. The list includes thread replies. When a thread context is available,
   **Current thread** includes the root and its replies.
4. **Open message** jumps to the original. **Copy link** copies its internal
   Buzz URL. If clipboard access fails, select the displayed URL to copy it.
5. Choose **Remove** in the list or reselect the exact passage and choose
   **Remove highlight**. Use **Undo** to restore it.

## What stays on this device

The plugin uses WebKit localStorage under `bostonaholic.message-highlights.store.v1`
with separate keys per viewer and community origin. It stores quotes, up to
64 UTF-16 units on either side, a text checksum, author details, IDs and times.
The per-key limit is two million UTF-16 units. Device quota can be lower.
A failed write leaves the previous data intact. Retry a failed read from the panel.

Other code running in the app can read this storage. Excerpts are unencrypted.
They stay local, including after a source edit or deletion, until you remove
them or the app's website data is cleared or evicted. No device sync or export.
Avoid highlighting confidential text. The plugin issues no network reads.
It observes deletion events already received by the active session.

## Compatibility

The [message action API](https://github.com/block/buzz-app/blob/v1.0.19/src/features/conversation/contracts.ts#L452-L504)
provides message identity. Selection and repaint rely on private message DOM
attributes and CSS Custom Highlights. Test them again after Buzz updates.
Only one contiguous selection in a supported message body is accepted.
Controls, hidden content, spoilers, cross-message selections and special
renderers can be unavailable.

The codec joins rendered text in document order, retaining whitespace and
UTF-16 offsets, with newlines for blocks and explicit breaks. Formatting and
links can span nodes. Matching offsets, quote and context take priority.
Otherwise a unique contextual match can move. A unique quote alone suffices only when Buzz
confirms the same edit ID through the message action. Ambiguous or missing
quotes stay in the list. A verified edit with no match shows **Message edited**.
Spans crossing an excluded control show **Unsupported content**.
Scrolling away never implies deletion. A deletion badge requires observed signed author or signer evidence
and can be absent after a restart or for other deletion types.

## Development checks

Follow [repository setup](../../AGENTS.md), then run
`npx playwright install chromium` before `npm test`. The tests load this exact
file as a blob in Chromium with synthetic Buzz services and React. Set
`PREVIEW_DIR` to a directory outside the repository to capture previews.

For live verification, add this folder through Browse. Test selection from a
link and a reply, both themes, virtual scrolling, Remove and Undo, clipboard,
exact jumps, a plugin reload, and a full Buzz restart with the same account.
Verify another viewer and community see no previous excerpts.
