# Shared To-Do List

[![Approve release notes open, Review proof under Done, and a count of 1 in navigation](./demo-poster.png)](./demo.mp4)

[Watch the demo (mp4)](./demo.mp4)

Requires Buzz Desktop 1.0.21 or later. When upgrading from a previous version,
review the new permissions in **Settings → Plugins → Update**.

In a message menu, choose **Add to To-Do List**. Keep or edit the suggested
title, then press Enter or choose **Add**. The action is hidden while that
message has an open to-do.

Open **To-Do List** in Buzz. Click a to-do item to open its message.
Checked items move to **Done** after a brief delay. Uncheck an item to
return it to the active list, or choose **Remove** to delete it immediately.
The navigation badge shows how many to-dos remain undone and disappears at zero.
Only you can complete or remove items.

Your local agents use `todo_list_add` with a single-line action title of up to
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
until removed or storage is cleared. Only the title you submit is
saved from the message text. The list does not sync across devices.

## Smart titles

Smart titles are **off by default**. The local suggestion uses the first
non-empty line of the message. To suggest an action such as “Verify the
release date” instead, open **Settings → To-Do List**.

1. Choose a provider and fast model. Changing providers resets the model.
   For **Custom model…**, enter the provider’s model ID (1–128 visible
   ASCII characters, no spaces) and choose **Save model**. Choose a fast
   model with reasoning off. A model that spends the 64-token response
   budget on reasoning can return an empty title and still incur charges.
2. Choose **Set key** or **Open plugin settings**. Buzz stores each API key
   in the OS credential store (Keychain on macOS). The plugin can check its
   status and request removal. Buzz adds the key to requests without exposing
   it to the plugin. Use **Remove key** or Buzz plugin settings to delete it.
3. Choose **Test** to send a fixed sample to the provider, even while Smart
   titles are off. Enable **Smart titles** to use it for message suggestions.

**Opening Add to To-Do List sends up to the first 4,000 characters of the
message to the selected provider**, including private messages, when enabled
with a saved key. This happens before you choose **Add**. Cancel can’t recall
a sent request. Provider charges and data policies apply. OpenRouter may
forward the request to a model provider. Agent-created items skip this step.

You can type immediately. Suggestions never replace your edits. If generation
fails or exceeds eight seconds, edit the local suggestion or choose **Retry**
to send the message again. Review generated text before saving.

The plugin stores the toggle, provider and model per account on this device,
separately from the list scope. The manifest requests HTTPS access and one
credential slot per provider. Each slot allows POST only under its listed path.

| Provider | Allowed URL prefix |
| --- | --- |
| Anthropic | `https://api.anthropic.com/v1/` |
| OpenAI | `https://api.openai.com/v1/` |
| OpenRouter | `https://openrouter.ai/api/v1/` |
| Google Gemini | `https://generativelanguage.googleapis.com/v1beta/openai/` |
| xAI | `https://api.x.ai/v1/` |

## Demo

The demo runs the plugin in a simulated Buzz host with fictional messages,
agent calls, a message menu and navigation.
