# Shared To-Do List

[![Approve release notes open, Done (1) collapsed, and a navigation badge of 1](./demo-poster.png)](./demo.mp4)

[Watch the demo (mp4)](./demo.mp4)

In a message menu, choose **Add to To-Do List**. Keep or edit the suggested
title, then press Enter or choose **Add**. The action is hidden while that
message has an open to-do.

Open **To-Do List** in Buzz. Click a to-do item to open its message.
Choose **Edit** on an open or completed item to change its title. Use one
line of up to 60 characters. Press Enter or choose **Save** to keep it.
Press Escape or choose **Cancel** to discard changes.

Checked items move to **Done** after a brief delay. Choose **Done (N)** to
show or hide completed items. **Done** starts collapsed and resets when
you switch accounts, communities or scopes.
Uncheck an item to return it to the active list, or choose **Remove** to
delete it immediately.
The navigation badge shows how many to-dos remain undone and disappears at zero.
Only you can edit, complete or remove items.

Your local agents use `todo_list_add` with a verb-first action title of up to
60 characters and the ID of a message in their current channel.
An open request for the same message keeps its original title.
Agents always add to their own community, even while you view another
community or Personal space. Your account must be connected to the agent’s
community. Someone in a shared channel can prompt your agent to add a
request. Treat titles as untrusted text.

Choose a scope in **Settings → To-Do List** for your account on this device.
Switching modes leaves every item in its original community.

- **Per-community** (default) shows the selected community’s list and badge.
  `todo_list_list` returns only items in channels the agent can read in its
  own community.
- **Global** combines all joined communities in one list and badge, including
  in Personal space. Each item shows its community and opens there.
  Your agents can list titles, message links, community names and
  completion status across communities, including items from private channels
  they can’t read.

Buzz stores up to 500 items in local storage per account and community
on this device. Titles, IDs, creation times and completion state persist
until removed or storage is cleared. The list does not sync across devices.
This plugin supports Buzz Desktop 1.0.19 and requires no host grants.

## Title agent

In **Settings → To-Do List → Title agent**, keep **Off (use first line)**
or choose one of your agents running on this device. Choose a fast agent
with few tools. Buzz saves your selection locally per account, separately
from the list scope. An offline selection stays visible until you change it.

**Opening Add to To-Do List shares up to 4,000 characters of that message
with your selected agent** when a route is available. This includes private
messages from channels or communities the agent can’t read. Its configured
model and normal tools still apply. Cancel can’t recall a delivered request.

Buzz looks for a chat you and the selected agent have joined, in this order.

1. A one-to-one DM.
2. A private one-to-one Solo chat.
3. A private Solo chat with only you and your agents in that community.
4. A private stream or forum with only you and your agents in that community.

**Test** sends a sample to the first available destination above. Huddles
are only used for messages in the original Huddle thread. Choose
**Cancel test** to stop waiting. Buzz checks ownership against its agent
roster, including known offline agents. If another person or their agent
joins a private destination while you wait, the plugin discards the reply.

Without one of these destinations, suggestions still work on messages in
the selected agent’s community when you and the agent have joined the
original channel. Buzz asks in the original thread, or in the original
Solo chat or DM, including group DMs. Otherwise you get the first non-empty
line.

The agent is asked to call only `todo_list_suggest_title` and finish
silently. Buzz can show typing and activity. The plugin cannot prevent
an agent from posting a reply or using another tool.

Edit the title immediately, wait for an action such as “Verify the release
date”, or choose **Use first line**. Typing or closing cancels the suggestion.
For agents without guarded delivery, Buzz can still deliver a queued request
after cancellation. The plugin ignores late replies.
If the request fails or takes 15 seconds, you can edit the first line or
choose **Retry** to ask again. Review the title before choosing **Add**.
Only the title you submit is saved to the list. Agent-created items already
have titles and skip this request.

## Data retention

Updates, reloads and unloading the plugin leave your lists, scope and title
agent selection untouched. In Personal space, choose a community or switch
to **Global** in **Settings → To-Do List**. Changing scope does not move
or delete items.

The permanent local storage keys start with `bostonaholic.todo-list.store.v1:`
for each account and community and `bostonaholic.todo-list.settings.v1:` for
each account. New items use the normalized community address. The plugin also
reads older spellings and saves changes to existing items in their original
store. Updates must preserve safe extra fields and use only additive,
non-destructive migrations tested against frozen release data.

If a store is damaged or uses an unsupported version, the page shows a warning
and any rows it can safely read. The plugin blocks writes to that community.
Keep the stored data intact and retry after restoring a valid copy or installing
a compatible version.

The title agent has a separate per-account key starting with
`bostonaholic.todo-list.title-agent.v1:`. Earlier releases can still read
the scope setting. An unreadable or unsupported setting falls back to
**Per-community** or **Off**. Changing it is blocked to preserve the
original data, including any unknown fields.

## Demo

The demo runs the plugin in a simulated Buzz host with fictional messages,
agent calls, a message menu and navigation. Scout suggests a title on Add.
The owner expands and collapses Done, then edits the open item without
asking Scout again. Record this sequence with
`node scripts/capture-todo-list.mjs frames --title-agent`. Omit
`--title-agent` to record the default first-line behavior.
