# Buzz plugins

Independent plugins for [Buzz Desktop](https://github.com/block/buzz-app).
Each folder under `plugins/` is a standalone package. No build is required.

[Community Switcher](plugins/community-switcher/) shows shortcut numbers and lets you switch communities by name.

[Persistent Highlights](plugins/message-highlights/) saves selected passages on this
device and links back to the original messages.
[Shared To-Do List](plugins/todo-list/) lets agents request your review with a title and a message link.

[Skill Autocomplete](plugins/skill-autocomplete/) suggests local skills when you type `/` in the composer.

To try a local package, open Settings → Plugins → Manage plugins → Add →
Browse. Choose the folder containing `manifest.json` and `plugin.js`.
Review its code and permissions before enabling it. Plugins run in the app
and can access private conversations.

Contributing? Follow [AGENTS.md](AGENTS.md) for dependencies and local skills.
Review [.githooks/](.githooks/) and run `git config core.hooksPath .githooks`
to check staged files and outgoing commits from any Git client. This changes
the hooks path for the clone, including linked worktrees.

Licensed under [MIT](LICENSE).
