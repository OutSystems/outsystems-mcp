# Instructions on every harness

Skill docs, agent files, commands and playbooks are instructions a model follows. For each changed instruction, ask
"the agent is told X, so it does Y, and the harness or the server does Z" on every harness in `AGENTS.md`'s table that
loads the file. Probe with `claude --plugin-dir <dir>` where you can; say which harness you could not try.

## Patterns seen

- **A call the harness cannot make in that order.** "Make `auth_status` the session's first call" where Claude Desktop's
  first OutSystems call starts sign-in and must be a read-only probe (#108, open).
- **Agent and tool names that do not resolve.** `subagent_type: "planner"` where the plugin registers
  `legacy-modernization:planner` (#109); in `legacy-modernization/`, an MCP tool named in one form only in
  `allowed-tools` (`AGENTS.md` gives both).
- **A tool list that leaves the role unable to do its step.** A deny list without Bash, where Claude Code leaves Glob
  and Grep out of the default set, so the role cannot list or search files; an allowlist with Glob and Grep fixes it
  (#109).
- **Waiting with no way to wait.** A poll loop with a count and no instruction on how to pause between polls, where a
  bare `sleep` is blocked (#109).
- **A tool default the step needs off.** A browser step on a `file://` page that the browser tool blocks by default;
  serve the folder on localhost instead (#109).
- **Text that is true for one server only.** An instruction that relies on a server change that older servers refuse
  (an argument rejected as unknown), while the text says the server ignores it; gate it on the live tool schema, which
  the agent loads anyway (#108, open).
- **Two skills that disagree.** A plugin playbook that files feedback "on your own initiative" where the main
  `outsystems` skill requires the user's consent; the main skill wins (#109).
- **Frontmatter from upstream.** A `description` that names the upstream app's roles and paths instead of what this
  plugin does (#109).
