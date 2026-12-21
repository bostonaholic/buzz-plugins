# Persistent Highlights

[![A highlighted deadline and the Highlight selection menu item beside a selected thread reply.](./demo-poster.png)](./demo.mp4)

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

A dotted underline marks highlighted text in chat and threads. Hover to see
a solid underline and a pointer. Click for two actions. **Edit** opens the Highlights
sidebar and focuses the saved passage. **Remove** deletes it immediately
with **Undo**. Links keep their usual behavior. Use ↑ or ↓ to switch actions
and Escape to dismiss the menu.

## Ask your agent

Ask your agent to “highlight ‘Plant in spring’ in this reply” or “remove my
highlight on ‘Plant in spring’.” Include a message link when needed. Agent
changes appear in **View highlights** and paint when the message is visible.
**Undo** works for agent removals. The demo shows the manual controls.

| Tool | Required inputs | Result |
| --- | --- | --- |
| `message_highlights_add` | `message_id`, `quote` | Saves one unique exact passage or returns the existing highlight ID. |
| `message_highlights_list` | None | Lists IDs, quotes, authors, message and thread references and known status. Optional `message_id` filters to one message. |
| `message_highlights_remove` | `highlight_id` | Removes one highlight using its `id` from the list. |

All three tools default to the current channel, including threads. Only in a
confirmed private chat between you and your agent can the agent supply
`channel_id` to target another channel. Both of you need read access in
the active community. Calls without a conversation are refused.

Use the text as displayed, including whitespace. For repeated text, quote a
longer unique passage. Offscreen messages must be simple single-line text.
Open formatted or multiline messages before asking. Adding a highlight
reads the message through Buzz to verify its current revision and access.
Listing and removing use the saved copy, even after an edit or deletion.

**Privacy** — Agent instructions require an explicit request from the owner.
Buzz supplies the agent’s owner and conversation but does not identify who
requested a tool call. Tool arguments and results can expose excerpts to
the agent’s model, including past text returned by the list tool. Avoid
highlighting confidential text.

## What stays on this device

The plugin uses WebKit localStorage under `bostonaholic.message-highlights.store.v1`
with separate keys per viewer and community origin. It stores quotes, up to
64 UTF-16 units on either side, a text checksum, author details, IDs and times.
The per-key limit is two million UTF-16 units. Device quota can be lower.
A failed write leaves the previous data intact. Retry a failed read from the panel.

Other code running in the app can read this storage. Excerpts are unencrypted.
The device retains them after a source edit or deletion until you remove
them or the app's website data is cleared or evicted. No device sync or
export. Manual highlighting observes deletion events already received by
the active session.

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
file as a blob in Chromium with synthetic Buzz services and React. To repeat
in WebKit, run `npx playwright install webkit` and
`BMH_BROWSER=webkit node --test tests/highlights.test.js`. Set
`PREVIEW_DIR` to a directory outside the repository to capture previews.

For live verification, add this folder through Browse. Test selection from a
link and a reply, both themes, virtual scrolling, Remove and Undo, clipboard,
exact jumps, a plugin reload, and a full Buzz restart with the same account.
Verify another viewer and community see no previous excerpts. Ask an agent
to add, list and remove a highlight in a shared channel, then repeat from
a private chat targeting that channel. Confirm a shared chat cannot target
another channel.
