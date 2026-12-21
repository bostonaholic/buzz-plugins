# GitHub Thread Finder

[![Select the launch thread directly in Buzz search](./demo-poster.png)](./demo.mp4)

[Watch the demo (mp4)](./demo.mp4)

1. Press **⌘K** (Ctrl+K on Windows or Linux) in Buzz.
2. Paste a GitHub issue or pull request URL, or type `acme/rocket#123`.
3. Select the conversation under **GitHub Threads** and press **Enter**.

Select **Search all messages** for older references, Enterprise links and
shorthand mentions. This opens the highest-ranked match. Reopen Buzz search
to see the other matches. Buzz displays up to eight rows per group.

Use a full HTTPS URL for Enterprise. Hosts and nondefault ports stay separate.
File views, comments and query parameters resolve to the same number.
Issues and pull requests share numbers. A bare number lacks repository context.

## Coverage and privacy

When a session becomes ready, the plugin reads linked Solo chats, channel
descriptions and up to 200 messages matching “github.com” (newest first
when supported). It checks edits and deletions and updates the index as
Buzz delivers events. Typing only reads memory.

Selecting the history search runs five Buzz queries of up to three pages of
50 candidates each. Relay indexing and these limits can omit references.
Incomplete results can be retried. Linked Solo chats rank first, then thread
roots, repeated mentions, single mentions and channel descriptions.

The plugin stores no data on disk, requests no host grants and makes no
GitHub requests. Pull status comes from the optional GitHub plugin's cache.
Changing account, community, connection or channel access clears the index.
Buzz requires a registered page for search destinations. It renders nothing
and redirects the selected result to the conversation.

The demo simulates native search, the relay and navigation using fictional
data and the actual plugin. From the repository root run
`npm ci --ignore-scripts`, `npx playwright install chromium`, `npm test` and
`node scripts/capture-github-thread-finder.mjs frames` with a new output directory.
