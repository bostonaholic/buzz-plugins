# Buzz plugins

Independent plugins for [Buzz Desktop](https://github.com/block/buzz-app).
Each folder under `plugins/` is a standalone package. No build is required.

[Persistent Highlights](plugins/message-highlights/) saves selected passages on this
device and links back to the original messages.

To try a local package, open Settings → Plugins → Manage plugins → Add →
Browse. Choose the folder containing `manifest.json` and `plugin.js`.
Review its code and permissions before enabling it. Plugins run in the app
and can access private conversations.

See [contributor instructions](AGENTS.md) for validation.
Licensed under [MIT](LICENSE).
