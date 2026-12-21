# GitHub Thread Finder

[![Find a launch review thread and jump to one of three matching messages](./demo-poster.png)](./demo.mp4)

[Watch the demo (mp4)](./demo.mp4)

Press **⌘K** (Ctrl+K on Windows or Linux) in Buzz and paste a GitHub issue
or pull request URL. Press **Enter** when **GitHub Threads** is highlighted.
Otherwise select it first.

Use ↑ and ↓ on the results page and press Enter to open a conversation.
Expand multiple matches to jump to a particular message. Paste another
reference into the field to search again. Escape clears the field.

- Try `acme/rocket#123`, `acme/rocket/pull/123` or `acme/rocket/issues/123`.
  A number alone lacks repository context. Issues and pulls share numbers.
- Use full HTTPS URLs for Enterprise. Hosts and nondefault ports stay separate.
  File views, comments and query parameters resolve to the same number.
- Linked Solo chats appear first, followed by matching thread roots, repeated
  mentions, single mentions and channel descriptions.

## Coverage and privacy

Buzz searches the current community with your account. Each of five searches
reads up to three pages of 50 candidates. Search indexing can miss URLs and
edited-in references. Only returned candidates can be checked for edits and
deletions. Incomplete reads show a warning. Rerun Find to refresh a snapshot.

No host grants or GitHub requests. Pull status comes from the optional GitHub
plugin's cache. Paste reads the clipboard on click. Copy link writes a Buzz
message link. When the session is ready, the plugin reads linked Solo chats
in batches to show hints in Buzz search. Typing uses only in-memory hints.
They clear on account, community, connection or Solo roster changes and
unload. Opening a result checks links again. Buzz can retain page routes
in navigation history.

The demo uses the plugin with simulated Buzz controls, clipboard, relay and
navigation. From the repository root run `npm ci --ignore-scripts`,
`npx playwright install chromium`, `npm test` and
`node scripts/capture-github-thread-finder.mjs frames` with a new output directory.
