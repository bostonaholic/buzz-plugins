# Shared To-Do List

[![Approve release notes open, Review proof under Done, and a count of 1 in navigation](./demo-poster.png)](./demo.mp4)

[Watch the demo (mp4)](./demo.mp4)

In a message menu, choose **Add to To-Do List**. Keep or edit the suggested
title, then press Enter or choose **Add**. The action is hidden while that
message has an open to-do.

Open **To-Do List** in Buzz. Click a to-do item to open its message.
Checked items move to **Done** after a brief delay. Uncheck an item to
return it to the active list, or choose **Remove** to delete it immediately.
The navigation badge shows how many to-dos remain undone and disappears at zero.
Only you can complete or remove items.

Your local agents use `todo_list_add` with a single-line title of up to
60 characters and the ID of a message in their current channel.
An open request for the same message keeps its original title.
`todo_list_list` returns titles, links and completion status for channels
the agent can read. Both tools use the agent’s community, even when you’re
viewing another community or Personal space. Your account must be connected
to the agent’s community.

Someone in a shared channel can prompt your agent
to add a request. Treat titles as untrusted text.

Buzz stores up to 500 items in local storage per account and community
on this device. Titles, IDs, creation times and completion state persist
until removed or storage is cleared. The suggested title comes from the
first non-empty line of the message. Only the title you submit is saved
from its text. The list does not sync across devices. No host grants are required.

The demo runs the plugin in a simulated Buzz host with fictional messages,
agent calls, a message menu and navigation.
