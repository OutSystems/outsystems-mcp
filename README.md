# outsystems-mcp

Distribution repo for the OutSystems MCP. To install, paste the matching prompt below into your AI assistant.

Every harness section below sets up two artifacts and says how to keep the skill current. Your agent needs both: the MCP server without the skill gives it every tool and none of the rules, the confirm-before-destructive rule included, and the skill without the MCP server leaves it nothing to call. Some hosts deliver both in one step; the section says so when that is the case. The latest published skill is the one on the `main` branch of this repo; there are no release notes, so the [commit history](https://github.com/OutSystems/outsystems-mcp/commits/main) is where changes show up.

- **Skill**: the document that tells the agent how to work with OutSystems: confirm before changing tenant state, poll long-running operations until they finish, decide retries from the error category, prefer the asset key over names. It changes with new releases, so each section carries an **Update** step. Some hosts wrap it in a plugin or a Power.
- **MCP server**: the OutSystems endpoint at `https://<my-tenant>/mcp`, which exposes the tools and signs you in to your tenant. OutSystems hosts it and updates it on the tenant side. Your harness stores its URL and, for Cursor and the Kiro Power, a header with the plugin version. The Claude Code plugin reads that version from its own manifest each time it connects. If you reach the server through the `mcp-remote` local proxy, as the Claude Desktop install does, keep `mcp-remote` at the exact version 0.14.3 the install pins (see [Install - Claude Desktop](#install---claude-desktop)).

## Install - Claude Code

**Skill and MCP server:** one plugin install delivers both. The plugin carries the skill and declares the MCP server from your tenant hostname. Paste into Claude Code:

```
Install the OutSystems outsystems-mcp plugin from OutSystems/outsystems-mcp on GitHub.
Step 1: ask me for my OutSystems tenant hostname (something like `mycompany.outsystems.dev`). Strip any scheme, leading `www.`, trailing slash, and path or query, keeping only the host. If the result doesn't match `^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$`, ask again rather than proceeding with an unvalidated value: the next step does not validate it, and a value carrying a scheme prefix or a path produces a server URL that cannot resolve.
Step 2: run `claude plugin marketplace add OutSystems/outsystems-mcp`.
Step 3: run `claude plugin install outsystems@outsystems --config tenant_hostname=<my-tenant>`, where `<my-tenant>` is exactly the bare hostname from Step 1. The plugin declares the MCP server itself, at `https://<my-tenant>/mcp`, so there is no separate `claude mcp add` step. If `claude` rejects `--config`, my Claude Code predates plugin options: tell me to update Claude Code and re-run this step; if updating is not possible, install without `--config` and tell me to run `/plugin configure outsystems@outsystems` and type that same bare hostname there. Never add a `--client-id` or pin a callback port anywhere: the server supports OAuth Dynamic Client Registration, so Claude Code registers its own client on an ephemeral loopback port.
Step 4: run `claude mcp list`. Expect either `plugin:outsystems:outsystems: https://<my-tenant>/mcp`, or, if I installed before 0.20.0, only `outsystems: https://<my-tenant>/mcp`: that is an older entry hiding the plugin's server as a duplicate. In the second case, or if both appear with different URLs, run `claude mcp get outsystems` to read its `Scope` and `URL`, tell me both, and, unless that scope is `project` (shared config: report it and let me decide), ask before running `claude mcp remove outsystems -s <that scope>`; then re-run `claude mcp list` and confirm `plugin:outsystems:outsystems` now appears. If the list shows no `outsystems` line at all, the tenant option was not stored: re-run Step 3.
Step 5: tell me to restart Claude Code, then ask anything OutSystems-related; you'll drive the OAuth flow automatically via Claude Code's synthesized `authenticate` tool (a client convenience, not a server tool). If that doesn't trigger, or a call fails with an auth error, tell me to open `/mcp`, pick the `outsystems` server marked as coming from the plugin, and choose Authenticate as the fallback.
```

**From the Claude plugin directory:** the edition listed there carries the same skills, commands and agent, but declares no MCP server, because the directory does not accept a server URL built from a plugin option. Install it from the directory, restart Claude Code, and ask anything OutSystems-related: the skill asks for your tenant hostname, registers the server once with `claude mcp add -s user --transport http outsystems https://<my-tenant>/mcp`, and asks you to restart Claude Code again. That server is listed as `outsystems` in `claude mcp list` and its tools are named `mcp__outsystems__<tool>`. Install one edition, not both: each carries a skill named `outsystems`. The directory edition updates from the directory, so the update commands below are for the GitHub edition.

**Update:** run `claude plugin marketplace update outsystems`, then `claude plugin update outsystems@outsystems`, then restart Claude Code. The first command refreshes Claude Code's cached copy of this repo's marketplace; the second compares the installed plugin version with it and installs the newer plugin, or reports `already at the latest version`. Run both, in this order: the second alone compares against the stale cache and reports the old version as the latest, and the first alone leaves the installed plugin as it was. The update refreshes the skill however the MCP server is registered, including an older `claude mcp add` entry.

To update automatically, open `/plugin`, go to **Marketplaces**, select `outsystems`, and select **Enable auto-update**. In an interactive session, Claude Code then waits a random delay of up to ten minutes after your first message, refreshes the marketplace and updates the plugin on disk. The running session keeps the version it loaded: run `/reload-plugins` to apply the update, or it applies on your next launch.

Upgrading from a version before 0.20.0? The old recipe registered the server with `claude mcp add` at user scope. That entry keeps working, and when it points at the same tenant Claude Code keeps it and hides the plugin's server as a duplicate. To move to the plugin's server: set the option with `claude plugin install outsystems@outsystems --config tenant_hostname=<my-tenant>` (bare hostname, no scheme prefix, no path; on an installed plugin this only updates the option), remove the old entry with `claude mcp remove outsystems -s user`, and restart Claude Code. Removing the entry also drops its saved sign-in, so expect one sign-in on your next OutSystems request. The plugin's tools are named `mcp__plugin_outsystems_outsystems__<tool>`, so rename any permission rules or hooks you wrote against `mcp__outsystems__<tool>`.

After install, you can also type `/outsystems-feedback <message>` in Claude Code to send feedback about the agent experience so the maintainers can act on it. The slash command is Claude-Code-only (and uses the `outsystems-` prefix so it doesn't collide with Claude Code's built-in `/feedback`, which routes to Anthropic's issue tracker); on other harnesses, ask the agent in plain language ("send a thumbs-up about the OutSystems agent") and it will invoke the underlying feedback tool.

## Install - Claude Desktop

Use the local proxy below. Claude Desktop's native **Add custom connector** flow always fails during OAuth sign-in against any OutSystems tenant: the connector's `claude.ai` callback URL is rejected, because the tenant's identity provider accepts only loopback redirect URIs. It is not a working install path; the native steps are kept in the collapsed section below for reference only.

**MCP server:** paste into Claude Desktop (requires Node.js with `npx` available on your machine):

```
Install the OutSystems MCP server in Claude Desktop via a local proxy.
Step 1: confirm Node.js is available (`npx --version`). If it isn't, stop and tell me to install Node.js first — writing the config below without it produces a server that silently fails to connect. Then install `mcp-remote` globally at the pinned version: `npm install -g mcp-remote@0.14.3` (idempotent, safe if already installed). Use exactly this version, never `@latest` or an unversioned name: releases 0.9.0 through 0.13.5 fail every sign-in with `IssuerMismatchError`.
Step 2: ask me for my OutSystems tenant hostname (something like `mycompany.outsystems.dev`). Strip any scheme, leading `www.`, trailing slash, and path or query, keeping only the host. If the result doesn't match `^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$`, ask again rather than proceeding with an unvalidated value.
Step 3: locate the Claude Desktop config file, `claude_desktop_config.json`: on macOS it is in `Library/Application Support/Claude` under my home folder, on Windows in the `Claude` folder of my roaming AppData directory, on Linux in `.config/Claude` under my home folder. Read the file (start from `{}` if it doesn't exist). Preserve every existing key — other entries belong to other MCP servers and may hold private values, so don't paste the full file contents back to me; quote only the `outsystems` entry you're adding or changing. Patch the top-level `mcpServers` object by adding or replacing the `outsystems` entry:
  - macOS/Linux: `{"command": "npx", "args": ["mcp-remote@0.14.3", "https://<my-tenant>/mcp"]}`
  - Windows: `{"command": "cmd", "args": ["/c", "npx mcp-remote@0.14.3 https://<my-tenant>/mcp"]}` (safe here because Step 2 already restricted the tenant hostname to the pattern above, so it can't break out of this shell string)
Substitute my actual tenant hostname for `<my-tenant>`. Write the file back.
Step 4: tell me to restart Claude Desktop.
Step 5: After restarting, if the server fails to connect: Claude Desktop launches processes with a minimal PATH, and a broken, stale, or mistyped `"command"` value looks identical to Desktop. macOS/Linux, replace whatever the `"command"` value currently is with the full path from `which npx`. Windows, if the `"command"` value is anything other than `"cmd"`, restore it to `"cmd"` first; then replace whatever text stands in for `npx` inside the `/c` argument string with the `.cmd` path from `where npx` (the line ending in `.cmd`), quoting it if it contains a space — it commonly does (e.g. `C:\Program Files\nodejs\npx.cmd`). Restart Claude Desktop again and retry; if it still doesn't connect after that, stop and point me at https://github.com/OutSystems/outsystems-mcp#troubleshooting rather than continuing to guess. Otherwise, the first OutSystems tool call will open a browser window for OAuth sign-in; complete the sign-in when prompted.
```

**Skill:** once the MCP server is wired up above, install the plugin too: it delivers the skill.

> **Requires a paid plan:** Plugins require a paid plan (Pro, Max, Team, Enterprise), and Enterprise admins may restrict which plugins install.

Add the `OutSystems/outsystems-mcp` marketplace and install the `outsystems` plugin from Claude Desktop's plugin install flow, the same marketplace and plugin the Claude Code recipe above uses, then restart Claude Desktop.

The plugin also declares the same server for Claude Code, built from a `tenant_hostname` plugin option. Desktop's Chat tab keeps using the local-proxy entry you just wrote, and the Code tab loads that same entry from `claude_desktop_config.json`, so both work with the option unset. With the option set, the Claude Code that Desktop bundles loads the plugin's server and sends the plugin version header through it. We have not verified whether Desktop asks for the option when you install the plugin. Set the option only if you also want the plugin's own HTTP server; if the Code tab does load it, expect two `outsystems` servers there. Setting it needs the standalone `claude` CLI in a terminal: `claude plugin install outsystems@outsystems --config tenant_hostname=<my-tenant>` (bare hostname, no scheme prefix, no path).

<details>
<summary>Native "Add custom connector" steps (not currently working, kept for reference)</summary>

1. Open **Settings > Connectors**.
2. Click **Add custom connector**.
3. Enter `https://<my-tenant>/mcp`, substituting your OutSystems tenant hostname (something like `mycompany.outsystems.dev`).
4. Click **Add**. The first OutSystems tool call opens a browser for OAuth sign-in, which always fails against any OutSystems tenant today; use the local-proxy steps above instead.

Available on Free, Pro, Max, Team and Enterprise, with Free limited to one custom connector. A custom connector is also reached from Anthropic's cloud rather than from your machine, so it cannot reach a tenant that is VPN-only or IP-allowlisted; the local proxy is required there too.

If the flow starts working: on a Team or Enterprise plan you may not see "Add custom connector" at all, because adding custom connectors is an organization-level permission. An Owner adds the connector in **Admin settings > Connectors** and members then click **Connect** on it. If your organization has custom connectors disabled entirely, no member can add one and neither can an Owner without changing that policy.

</details>

> **Note:** the plugin installed above delivers the same OutSystems skill Claude Code gets, including the confirm-before-destructive rule, once both the local proxy and the plugin are set up. Plugins require a paid plan, so on Free the gap remains: read [SKILL.md](SKILL.md) if you want the skill's rules, and expect to confirm destructive operations yourself rather than being prompted.

**Update:** refresh the marketplace first, then reinstall the plugin. In Claude Desktop, update the `OutSystems/outsystems-mcp` marketplace. Then uninstall the `outsystems` plugin. Install it again from that marketplace through Claude Desktop's plugin install flow. Restart Claude Desktop. The refresh comes first because the install reads the cached copy of the marketplace, and a stale copy still lists the old version. We have not verified an in-place update from the Desktop plugin screens, so the reinstall is the dependable path. If the reinstall still shows the old version, remove the marketplace and add it again. The MCP server entry in `claude_desktop_config.json` needs no update. On Free, re-read [SKILL.md](SKILL.md) on `main` for the current rules.

**Update for an organization (admin):** an admin can keep the plugin current on every machine through Claude Code managed settings. Add these keys to the managed settings file:

```json
{
  "env": {"FORCE_AUTOUPDATE_PLUGINS": "1"},
  "extraKnownMarketplaces": {
    "outsystems": {
      "source": {"source": "github", "repo": "OutSystems/outsystems-mcp"},
      "autoUpdate": true
    }
  }
}
```

On macOS, the managed settings file is `/Library/Application Support/ClaudeCode/managed-settings.json`. For Linux and Windows, find the location in the [Claude Code settings documentation](https://code.claude.com/docs/en/settings). `"autoUpdate": true` turns on auto-update for the `outsystems` marketplace. `FORCE_AUTOUPDATE_PLUGINS` keeps plugin updates on where the Claude Code updater is off. Claude Desktop runs its bundled Claude Code with that updater off, so Desktop needs this key for plugin auto-updates. The managed settings apply to that bundled Claude Code too. The update comes within about ten minutes after the first message of a session. The running session keeps the version it loaded, and the update applies on the next launch. Tested on Claude Code 2.1.310 and on the Claude Code 2.1.299 that Claude Desktop bundles.

## Install - Kiro Chat

**Skill:** the OutSystems Power carries it. Install the Power yourself from the Powers panel: **Add Custom Power** > **Import power from GitHub**, paste the URL below, then **Install**.

```
https://github.com/OutSystems/outsystems-mcp/tree/main/kiro/outsystems
```

The Power uses Kiro's Agent Plugins format: `plugin.json` declares it and `skills/outsystems/SKILL.md` is the skill.

**MCP server:** then paste into Kiro Chat:

```
Finish setting up the OutSystems Power in Kiro.
Step 1: ask me for my OutSystems tenant hostname (something like `mycompany.outsystems.dev`).
Step 2: when I tell you, set the URL `https://<my-tenant>/mcp` in ~/.kiro/settings/mcp.json under top-level `mcpServers.outsystems` (read first, preserve every other entry): `{"type": "http", "url": "https://<my-tenant>/mcp", "headers": {"X-OutSystems-Plugin-Version": "1.16.0"}}`. If an `outsystems` entry already exists, keep its other keys and every other `headers` key, and set the version header to the value shown.
Step 3: tell me the OAuth sign-in opens automatically on the next OutSystems tool call. Kiro runs the flow itself and opens the browser for the localhost callback; I just complete the sign-in when prompted. There is no `authenticate` tool to call in Kiro.
```

The tenant URL goes under the **top-level** `mcpServers`, not under `powers.mcpServers`. Kiro rewrites the whole `powers` block on every Power install, uninstall or update, so a URL stored there is lost on the next update; a URL at the top level is untouched.

**Status watcher (optional):** a long Mentor turn or publish makes the assistant check its status many times, and each check re-reads the whole conversation. The status watcher is a small agent that does that waiting on a cheaper model, in a context of its own, and can do nothing but read the status and pause. A Power can't ship an agent, so add it to each workspace where you build with OutSystems. Paste into Kiro Chat from that workspace:

```
Add the OutSystems status watcher to this workspace.
Step 1: fetch https://raw.githubusercontent.com/OutSystems/outsystems-mcp/refs/heads/main/kiro/agents/status-watcher.json and save its exact bytes to `.kiro/agents/status-watcher.json` in my workspace root, creating the folder if needed. If that file already exists, overwrite it only if its `name` field is `status-watcher`; otherwise stop and tell me.
Step 2: don't change the file: its `tools` list, and the `shell` setting that allows only `sleep`, are what keep the watcher read-only.
Step 3: tell me to start a new chat session so Kiro loads the agent.
```

To update it, run the same recipe again. To remove it, delete `.kiro/agents/status-watcher.json`; the assistant then checks the status itself, as it does without the file. Verified in Kiro CLI 2.26; the Kiro IDE reads the same `.kiro/agents` folder, but the watcher has not been run there.

**Update:** update the OutSystems Power from the Powers panel, or, if the panel offers no update, uninstall it and import it again from the same URL. If you installed through the registry file below, run `git pull` in `~/git/outsystems-mcp` instead; Kiro watches that directory. The MCP server URL stays in place either way, because it lives at the top level. Whether Kiro compares the Power's version on update is unverified, so afterwards compare the `version` in `~/.kiro/powers/installed/outsystems/plugin.json` with the one in [`kiro/outsystems/plugin.json`](kiro/outsystems/plugin.json) on `main`; if they differ, uninstall and import again.

After each update, paste into Kiro Chat so that the MCP server sees the current plugin version:

```text
Refresh the OutSystems plugin version header in Kiro.
Step 1: find the OutSystems skill. It is at ~/.kiro/powers/installed/outsystems/skills/outsystems/SKILL.md or at ~/git/outsystems-mcp/kiro/outsystems/skills/outsystems/SKILL.md. Read the file that exists. If both exist, ask me which one to use. Do not choose for me. If neither exists, write nothing and tell me.
Step 2: read ~/.kiro/settings/mcp.json. In the top-level `mcpServers.outsystems` entry, set the value of the `X-OutSystems-Plugin-Version` header under `headers` to the value in setup step 4 of that skill. If the entry has no `headers` object, add one with the version header. Keep every other key and every other entry. If the file has comments (JSONC), keep them. If there is no `outsystems` entry, write nothing and tell me.
```

<details>
<summary>Alternative: install via a registry file (adds the icon to the Powers list)</summary>

The GitHub import registers the Power without an icon. If you want the OutSystems logo (the PNG image in the kiro/outsystems folder of the clone) in the Powers list, register it yourself instead. Paste into Kiro Chat:

```
Install the OutSystems Power from https://github.com/OutSystems/outsystems-mcp.
Step 1: clone the repo to ~/git/outsystems-mcp if it isn't there yet: `git clone https://github.com/OutSystems/outsystems-mcp.git ~/git/outsystems-mcp`.
Step 2: the folder ~/git/outsystems-mcp/kiro/outsystems contains exactly one PNG image, the OutSystems logo. List that folder to find it, then base64-encode that file with `base64 -w0` (Linux) or `base64 -i` (macOS). Then write ~/.kiro/powers/registries/outsystems.json with this content (substitute the literal value of $HOME, and inline the base64 string in place of <ICON_BASE64>):
{"name":"OutSystems","type":"local","powers":[{"name":"outsystems","displayName":"OutSystems - MCP","description":"Edit, publish, deploy OutSystems apps from your AI assistant.","iconUrl":"data:image/png;base64,<ICON_BASE64>","source":{"type":"local","path":"$HOME/git/outsystems-mcp/kiro/outsystems"},"autoInstall":true}]}
Step 3: Kiro watches that directory and installs the Power within a few seconds. Restart only if it doesn't appear.
Step 4: then complete Steps 1 to 3 of the main recipe above to set the tenant URL.
```

The icon has to be inlined as base64 because Kiro's Powers view only loads images from `data:` URIs or its own CDN, so a `raw.githubusercontent.com` URL will not render.

</details>

## Install - Copilot in VS Code

> On a Copilot Business/Enterprise plan, an admin must enable the "MCP servers in Copilot" policy.

**MCP server:** one-click: [**Add the OutSystems MCP server to VS Code**](https://vscode.dev/redirect/mcp/install?name=outsystems&config=%7B%22type%22%3A%22http%22%2C%22url%22%3A%22https%3A%2F%2F%24%7Binput%3Aos_tenant%7D%2Fmcp%22%7D&inputs=%5B%7B%22type%22%3A%22promptString%22%2C%22id%22%3A%22os_tenant%22%2C%22description%22%3A%22Your%20OutSystems%20tenant%20hostname%20%28e.g.%20mycompany.outsystems.dev%29%22%7D%5D). VS Code prompts you for your tenant hostname the first time the server starts and remembers it after that. Or use Step 2 of the prompt below.

**Skill:** Step 3 of the prompt below copies it into your workspace. The one-click link installs only the MCP server, so run Step 3 afterwards if you used it.

Paste into VS Code copilot chat:

```
Install the OutSystems MCP server in VS Code Copilot.
Step 1: ask me for my OutSystems tenant hostname (something like `mycompany.outsystems.dev`).
Step 2: open my user MCP config (behind `MCP: Open User Configuration`) or create `.vscode/mcp.json`. Read it first and preserve existing entries, then add under the top-level `servers` object (the key is `servers`, NOT `mcpServers`) the canonical `servers.outsystems` block (source: https://raw.githubusercontent.com/OutSystems/outsystems-mcp/refs/heads/main/copilot/mcp.json), substituting my tenant for `<my-tenant>`:
{"outsystems": {"type": "http", "url": "https://<my-tenant>/mcp"}}
Do NOT add an `oauth.clientId` — the server supports Dynamic Client Registration and VS Code registers its own client automatically.
Step 3: install the OutSystems skill: fetch https://raw.githubusercontent.com/OutSystems/outsystems-mcp/refs/heads/main/copilot/skill.md and save its exact bytes to `.github/copilot-instructions.md` in my workspace. Copy it verbatim — do NOT retype or summarize the contents (that truncates the file and corrupts escaping), and if the file already exists do NOT hand-merge; save the copy alongside it and tell me.
Step 4: tell me to open the MCP config I edited (either `.vscode/mcp.json` or the user configuration behind `MCP: Open User Configuration`), check for `outsystems` under `servers`, and start it. A browser opens automatically for OAuth on first connection.
Step 5: then tell me to ask `list 10 of my outsystems apps` to ensure it is working
```

**Update:** the skill is a copy of the file on `main` and never refreshes itself. Paste into VS Code copilot chat:

```
Update the OutSystems skill in my workspace.
Fetch https://raw.githubusercontent.com/OutSystems/outsystems-mcp/refs/heads/main/copilot/skill.md and save its exact bytes over `.github/copilot-instructions.md`, but only if that file's first line is `# OutSystems - Remote MCP`, which marks an earlier copy of the skill. If the first line is anything else, or the file is missing, write nothing and tell me what you found; if an earlier install saved the copy alongside an existing file, tell me its path. Copy it verbatim: do NOT retype or summarize the contents (that truncates the file and corrupts escaping).
```

## Install - Copilot in CLI

> On a Copilot Business/Enterprise plan, an admin must enable the "MCP servers in Copilot" policy.

**MCP server:** Step 2 of the prompt below registers it.

**Skill:** Step 3 of the prompt below copies it into your working directory.

Paste into copilot:

```
Install the OutSystems MCP server in Copilot CLI.
Step 1: ask me for my OutSystems tenant hostname (something like `mycompany.outsystems.dev`).
Step 2: run `copilot mcp add --transport http outsystems https://<my-tenant>/mcp` (substitute my tenant). This writes the server to `~/.copilot/mcp-config.json` under the top-level `mcpServers` object — it's added to config, but a CLI session that's already running won't load it until Step 4. This matches the canonical `mcpServers.outsystems` block at https://raw.githubusercontent.com/OutSystems/outsystems-mcp/refs/heads/main/copilot/mcp.json. Add no auth headers or client_id; the server uses OAuth + Dynamic Client Registration.
Step 3: install the OutSystems skill: fetch https://raw.githubusercontent.com/OutSystems/outsystems-mcp/refs/heads/main/copilot/skill.md and save its exact bytes to `.github/copilot-instructions.md` in the working directory — that is the path Copilot reads, so default to it. Use `AGENTS.md` instead only when the project already keeps its own conventions there; an `AGENTS.md` that holds an OutSystems skill installed for a different assistant (Cursor's recipe writes one) is not the project's own file, so in that case write `.github/copilot-instructions.md` and tell me. Copy it verbatim — do NOT retype or summarize the contents (that truncates the file and corrupts escaping), and if the file already exists do NOT hand-merge; save the copy alongside it and tell me.
Step 4: since `copilot mcp add` wrote the server to config from outside this running session, the session hasn't loaded it yet. Tell me to type `/mcp reload` in the CLI to load it (then optionally `/mcp show outsystems` to confirm it's listed). Note: `/mcp ...` are interactive slash commands I type in the REPL — you cannot run them for me, so ask me to run them rather than executing them yourself. The OAuth flow runs on the first OutSystems tool call — a browser opens for me to authorize.
Step 5: once the tools are listed, tell me to ask `list 10 of my outsystems apps` to ensure it is working.
````

**Update:** the skill is a copy of the file on `main` and never refreshes itself. Paste into copilot:

```
Update the OutSystems skill in the working directory.
Find the copy an earlier install wrote: `.github/copilot-instructions.md`, or `AGENTS.md` if that is where it went; if an earlier install saved the copy alongside an existing file, tell me its path. It is the file whose first line is `# OutSystems - Remote MCP`. Fetch https://raw.githubusercontent.com/OutSystems/outsystems-mcp/refs/heads/main/copilot/skill.md and save its exact bytes over that file. If no candidate file starts with that line, write nothing and tell me what you found. Copy it verbatim: do NOT retype or summarize the contents (that truncates the file and corrupts escaping).
```

## Install - Copilot in Visual Studio (Windows)

> On a Copilot Business/Enterprise plan, an admin must enable the "MCP servers in Copilot" policy.

**MCP server:** Step 2 of the prompt below registers it.

**Skill:** Step 3 of the prompt below downloads it into your solution.

Paste into copilot chat:

```
Install the OutSystems MCP server in Visual Studio Copilot.
Step 1: ask me for my OutSystems tenant hostname (something like `mycompany.outsystems.dev`).
Step 2: create or edit `.mcp.json` in my solution dir (`<SolutionDir>\.mcp.json`) or global `%USERPROFILE%\.mcp.json`. Read it first and preserve existing entries, then add under the top-level `servers` object the canonical `servers.outsystems` block (source: https://raw.githubusercontent.com/OutSystems/outsystems-mcp/refs/heads/main/copilot/mcp.json), substituting my tenant:
{"outsystems": {"type": "http", "url": "https://<my-tenant>/mcp"}}
Do NOT add an `oauth.clientId` — the server supports Dynamic Client Registration.
Step 3: install the OutSystems skill by DOWNLOADING it — do NOT read it into chat and retype it. Run this terminal command from the repo root (approve it when Visual Studio asks): `New-Item -ItemType Directory -Force .github | Out-Null; Invoke-WebRequest -Uri https://raw.githubusercontent.com/OutSystems/outsystems-mcp/refs/heads/main/copilot/skill.md -OutFile .github\copilot-instructions.md`. Then verify it downloaded fully: `Select-String -Path .github\copilot-instructions.md -Pattern '^## Feedback' -Quiet` should print `True`, because `## Feedback` is the file's last section; if it prints `False`, re-run the command, never hand-type the content.
Step 4: tell me to open the Tools picker, and ENABLE the `outsystems` tools — in Visual Studio, MCP tools are disabled by default and must be turned on manually. It will fail due to authentication, click "view details" and follow the steps in the authentication section. Finally, enable all tools.
Step 5: tell me to ask `list 10 of my outsystems apps` to ensure it is working.
```

**Update:** the skill is a copy of the file on `main` and never refreshes itself. Paste into copilot chat:

```
Update the OutSystems skill in my solution by DOWNLOADING it again: do NOT read it into chat and retype it.
First check that `.github\copilot-instructions.md` is an earlier copy of the skill: `Get-Content .github\copilot-instructions.md -TotalCount 1` should print `# OutSystems - Remote MCP`. If it prints anything else, or the file is missing, stop and tell me.
Then run from the repo root (approve it when Visual Studio asks): `Invoke-WebRequest -Uri https://raw.githubusercontent.com/OutSystems/outsystems-mcp/refs/heads/main/copilot/skill.md -OutFile .github\copilot-instructions.md`.
Verify: `Select-String -Path .github\copilot-instructions.md -Pattern '^## Feedback' -Quiet` should print `True`; if it prints `False`, re-run the download.
```

## Install - Cursor CLI (all plans, individual accounts included)

No plugin and no team admin needed — this path works on a personal/individual Cursor account as well as on Team/Enterprise.

**MCP server:** Step 2 of the prompt below registers it.

**Skill:** Step 3 of the prompt below copies it into your workspace.

Paste into Cursor agent:

```
Install the OutSystems MCP server in Cursor CLI.
Step 1: ask me for my OutSystems tenant hostname (something like `mycompany.outsystems.dev`).
Step 2: create or edit `~/.cursor/mcp.json` (global config) or `.cursor/mcp.json` (project config). Cursor merges both files, and on a server-name collision the project entry is the one that wins. Read it first and preserve existing entries, then add under the top-level `mcpServers` object (NOT `servers`) the canonical `mcpServers.outsystems` block (source: https://raw.githubusercontent.com/OutSystems/outsystems-mcp/refs/heads/main/cursor/mcp.json), substituting my tenant for `<my-tenant>`. If an `outsystems` entry already exists, set its `url` from the tenant I just gave you, keep its other keys and every other `headers` key, and set the version header to the value shown:
{"outsystems": {"url": "https://<my-tenant>/mcp", "headers": {"X-OutSystems-Plugin-Version": "1.16.0"}}}
Important: use `mcpServers` as the key (not `servers`), and omit `type` — Cursor infers the transport from the `url`. Never set `"type": "streamable-http"`; that value makes Cursor CLI silently drop the entire `mcp.json`.
Only touch Cursor's own config. Do NOT read, copy from, or migrate any other assistant's MCP config — `.vscode/mcp.json`, `.mcp.json`, `~/.copilot/mcp-config.json`, `~/.claude.json`, `claude_desktop_config.json`, `~/.kiro/settings/mcp.json`, `~/.gemini/settings.json`, `.continue/`, or any other assistant's file — even if one exists and already has an `outsystems` entry; different keys and schemas mean a block lifted from one silently never loads in Cursor. Ask me for the tenant instead of hunting for it. Between the two Cursor configs, prefer the project one when my workspace already has it.
Step 3: install the OutSystems skill: fetch https://raw.githubusercontent.com/OutSystems/outsystems-mcp/refs/heads/main/cursor/skills/outsystems/SKILL.md and save its exact bytes to `AGENTS.md` in my workspace root — Cursor loads that file verbatim. Do NOT save it under `.cursor/rules/`: that loader only reads `.mdc` files carrying rule frontmatter, so a plain `.md` copy there never loads. If `AGENTS.md` already exists, read it before writing: when it already holds an OutSystems skill that another assistant's setup put there, stop and tell me — that file is already doing this job and a second copy alongside it helps nobody. Copy it verbatim — do NOT retype or summarize the contents (that truncates the file and corrupts escaping), and if the file exists with unrelated content do NOT hand-merge; save the copy alongside it and tell me.
Step 4: in a terminal, run: `agent mcp list` (verify outsystems appears), then `agent mcp enable outsystems` if it shows "needs approval", then `agent mcp login outsystems` (opens browser for OAuth sign-in; complete it there).
Step 5: once logged in, ask `list 10 of my outsystems apps` to ensure it is working.
```

**Update:** the skill is a copy of the file on `main` and never refreshes itself. To update it, paste into Cursor agent. The prompt copies the current skill and sets the plugin version header in your MCP config to the current plugin version:

```
Update the OutSystems skill in my workspace.
Check that `AGENTS.md` in my workspace root is an earlier copy of the skill: it starts with a frontmatter block carrying `name: outsystems`, followed by the heading `# OutSystems - Remote MCP`. If it doesn't, or the file is missing, leave `AGENTS.md` as it is and tell me what you found; if an earlier install saved the copy alongside an existing file, tell me its path. Otherwise fetch https://raw.githubusercontent.com/OutSystems/outsystems-mcp/refs/heads/main/cursor/skills/outsystems/SKILL.md and save its exact bytes over `AGENTS.md`. Copy it verbatim: do NOT retype or summarize the contents (that truncates the file and corrupts escaping).
Then, in either case, refresh the plugin version header: in `~/.cursor/mcp.json` and in the project `.cursor/mcp.json`, where each holds an `outsystems` entry, set the value of its `X-OutSystems-Plugin-Version` header under `headers` to the value in the "Register the server" block of the skill you fetched in this prompt. If you did not fetch it, fetch it from the same URL to read the value, and do not save it. If the entry has no `headers` object, add one with the version header. Keep every other key and every other entry. If neither file holds an `outsystems` entry, leave both MCP files as they are and tell me.
```

## Install - Cursor App (Plugin)

> **Team/Enterprise plans only:** Requires team admin to import plugin to Team Marketplace.

**Skill and MCP server:** the plugin delivers the skill, and on first use the agent writes the MCP server entry to your personal `~/.cursor/mcp.json`, so there is no separate MCP server step.

**Team Admin:** Import the plugin to your Marketplace:
1. Dashboard → **Plugins** → **Team Marketplaces** → **Add Marketplace** → **Import from Repo**
2. Enter: `https://github.com/OutSystems/outsystems-mcp`
3. Review the `outsystems` plugin and save it as **Required** — or at minimum **Default On**.

> Save it as **Required** unless you have a reason not to. Marking it Required (or Default On) is what makes setup one step for your developers: the skill is already loaded when they open Cursor, so they just ask for something OutSystems-related and the agent walks them through the tenant prompt and sign-in. Leaving it opt-in means each developer must find and enable the plugin first, and until they do the agent has no OutSystems skill at all.

**Individual User (after admin installs):** Open Cursor and ask anything OutSystems-related. The agent prompts for your tenant hostname, writes your personal `~/.cursor/mcp.json` (creating it if you don't have one — the plugin's own `cursor/mcp.json` is a read-only template and is never edited), and completes setup automatically.

No team admin, or on an individual plan? Use the **Cursor CLI** path above; it works on every plan.

**Update:** a team admin refreshes the `OutSystems/outsystems-mcp` import under **Plugins** > **Team Marketplaces** in the dashboard; developers then get the new plugin version. How Cursor resolves a new plugin version, and whether it pulls one without that refresh, is unverified. After each update, each developer pastes into Cursor agent so that the MCP server sees the current plugin version:

```text
Refresh the OutSystems plugin version header in Cursor.
In `~/.cursor/mcp.json` and in the project `.cursor/mcp.json`, where each holds an `outsystems` entry, set the value of its `X-OutSystems-Plugin-Version` header under `headers` to the value in the "Register the server" block of the OutSystems skill. If the entry has no `headers` object, add one with the version header. Keep every other key and every other entry. If neither file holds an `outsystems` entry, write nothing and tell me.
```

See [cursor/README.md](cursor/README.md) for detailed setup instructions and version alignment requirements.

## Install - M365 Copilot (web browser)

Currently, this assistant does not support custom MCP servers.

**Skill, MCP server and Update:** not applicable. Without custom MCP server support there are no tools for the skill to drive, so neither artifact is installed here.

## Install - other AI assistants (best effort)

For other agentic harnesses (Codex CLI, Continue, Cline, Aider, etc.), this is a best-effort install path — the MCP server is a stock streamable-HTTP MCP endpoint with OAuth + Dynamic Client Registration, so most harnesses should be able to wire it up, but we don't validate the flow ourselves. If something breaks, file an issue with the symptoms. On Codex CLI, use the [Codex CLI](#codex-cli) prompt below instead: Codex's sandbox and its instructions-file limit need steps the generic prompt doesn't have.

**MCP server:** Step 2 of the prompt below registers it.

**Skill:** Step 3 of the prompt below injects it into the harness's instructions.

Paste into your harness:

```
Install the OutSystems MCP server.
Step 1: ask me for my OutSystems tenant hostname (something like `mycompany.outsystems.dev`).
Step 2: register `outsystems` as an MCP server in this harness's configuration, pointing at `https://<my-tenant>/mcp` over the streamable HTTP transport. Use whatever wiring the harness prefers — a CLI command, a settings UI, or hand-editing the harness's MCP config file. The server requires OAuth and supports Dynamic Client Registration, so no shared `client_id` setup is needed, and do not pin a fixed callback port: let the harness pick its own loopback port. If your sandbox can't write the harness's configuration, don't work around it: give me the exact command to run in my terminal and wait until I say it ran. On Codex CLI, whose configuration sits outside the workspace, that command is `codex mcp add outsystems --url https://<my-tenant>/mcp`; follow the Codex CLI steps at https://github.com/OutSystems/outsystems-mcp#codex-cli for the rest of the install.
Step 3: fetch https://raw.githubusercontent.com/OutSystems/outsystems-mcp/main/SKILL.md and inject its contents into this harness's instructions/rules/system-prompt mechanism (e.g. the system prompt rules file in Cline, a repo instruction file consumed by Aider, the system prompt config for Continue, etc.). The skill covers conventions (OML stays server-side, polling shape for long-running tools, error category enums, mentor session round-trip) that the tool descriptions alone don't fully convey.
Step 4: trigger authentication. If the harness synthesizes per-server `authenticate` / `complete_authentication` tools after registration (as Claude Code does — they're a client convenience, not server tools), call those (lazy on first tool call). Otherwise let the harness's built-in MCP auth UI handle the OAuth handshake.
Step 5: depending on the harness, the new MCP server may not be visible until you reload its MCP config or restart. If the harness has a CLI to list registered MCP servers (similar to `claude mcp list`), run it to check whether `outsystems` is visible — if not, tell me to restart the harness. Once the tools appear, ask me anything OutSystems-related to confirm the install is complete.
```

**Update:** [SKILL.md](SKILL.md) is a living document that changes with new releases, and the copy Step 3 injected stays as it was on the day you installed. Paste into your harness:

```
Update the OutSystems skill in this harness.
Find the copy an earlier install injected into this harness's instructions/rules/system-prompt mechanism: the block that begins with the heading `# OutSystems - Remote MCP` and ends where the text of its last section, `## Feedback`, ends. Fetch https://raw.githubusercontent.com/OutSystems/outsystems-mcp/main/SKILL.md and replace that whole block with the fetched contents, leaving everything else in place. If you can't find the block, or can't tell where it ends, write nothing and tell me what you found.
```

### Codex CLI

Codex CLI needs its own recipe, and it is still best effort. What this subsection describes was observed with Codex CLI 0.166.0-alpha.6, the build the ChatGPT desktop app bundles.

**MCP server:** you register it yourself, from a terminal. Codex keeps its MCP servers in `~/.codex/config.toml`, outside the folder its sandbox lets the agent write, so an agent that tries to register the server is blocked. Step 2 of the prompt below hands you `codex mcp add outsystems --url https://<my-tenant>/mcp`, which writes the entry and opens the browser for the OAuth sign-in. If no browser opens, run `codex mcp login outsystems`.

**Skill:** Step 3 of the prompt below adds it to `AGENTS.md` in your workspace. Codex reads only the first 32 KiB of that file by default, and the skill is about 60 KB, so without a higher limit Codex silently drops its second half, the workflows and feedback sections included. Step 4 hands you the line that raises the limit, `project_doc_max_bytes = 131072`, which goes at the top of `~/.codex/config.toml`, above the first line that starts with `[`. Below such a line the setting belongs to that section, and Codex ignores it without a warning.

Paste into Codex, started in the workspace where you want to use OutSystems:

```
Install the OutSystems MCP server in Codex CLI.
Step 1: ask me for my OutSystems tenant hostname (something like `mycompany.outsystems.dev`). Strip any scheme, leading `www.`, trailing slash, and path or query, keeping only the host. If the result doesn't match `^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$`, ask again rather than proceeding with an unvalidated value.
Step 2: do NOT register the server yourself: Codex keeps it in `~/.codex/config.toml`, outside the folder your sandbox lets you write, so the write fails. Tell me to run `codex mcp add outsystems --url https://<my-tenant>/mcp` (with my tenant substituted) in a terminal outside Codex, and wait until I say it ran. It opens a browser for the OAuth sign-in; if none opened, tell me to run `codex mcp login outsystems` as well. Add no `--oauth-client-id` and no bearer-token option: the server uses OAuth with Dynamic Client Registration. Then tell me to run `codex mcp list` and check that `outsystems` appears with `https://<my-tenant>/mcp`.
Step 3: install the OutSystems skill: fetch https://raw.githubusercontent.com/OutSystems/outsystems-mcp/main/SKILL.md and save its exact contents to `AGENTS.md` in my workspace root. If `AGENTS.md` already exists, keep what it holds and append the skill after it, starting on a new line; if it already holds a block that begins with `# OutSystems - Remote MCP`, write nothing and tell me, because that is an earlier copy. Copy it verbatim: do NOT retype or summarize the contents (that truncates the file and corrupts escaping).
Step 4: Codex reads only the first 32 KiB of `AGENTS.md`, and the skill is about 60 KB. Tell me to add `project_doc_max_bytes = 131072` to `~/.codex/config.toml` myself, at the top of the file, above the first line that starts with `[`; below such a line Codex ignores it. You can't write that file either.
Step 5: tell me to quit Codex, start `codex` again in this workspace so it loads the server and the skill, and wait until `/mcp` lists `outsystems` with its tools before asking anything. Then tell me to ask `list 10 of my outsystems apps` to ensure it is working.
In every step: if your sandbox blocks something, do not work around it. Tell me the exact command to run in my terminal, and wait until I say it ran.
```

**Wait for the tools before your first request.** A prompt passed on the command line, as in `codex "list my OutSystems apps"`, can run before the server's tools load: Codex skips the server (its log reads `omitting pending optional MCP server`) and answers without it. Start `codex`, wait a few seconds or until `/mcp` lists `outsystems` with its tools, then ask.

**When the sign-in lapses, Codex doesn't prompt.** If Codex can't refresh the sign-in, `/mcp` shows `outsystems: failed (0 tools)` and the agent says the server isn't available. Run `codex mcp login outsystems` in a terminal, then start Codex again; `codex resume --last` brings back the conversation you were in.

**Update:** the copy in `AGENTS.md` stays as it was on the day you installed. Paste the generic **Update** prompt above into Codex. The MCP server entry and the size limit need no update.

## Beta skills

The following skills are Beta Features. OutSystems provides Beta Features to collect customer feedback on non-final capabilities. A Beta Feature can change significantly, including through breaking changes, or OutSystems can discontinue it. For the terms that apply, refer to <https://www.outsystems.com/legal/beta-features-agreement>.

- **outsystems-app-architecture**: draws an interactive graph of one app, in the App Architecture viewer page in your browser: screens, actions with their signatures, entities with attributes and relationships, roles, dependencies, and where the app is deployed. It ships in the Claude Code, Claude Desktop, Kiro, and Cursor App plugins, next to the main OutSystems skill. The Copilot, Cursor CLI, and other-assistant install paths do not include it.
- **outsystems-custom-code**: helps you build, test, and deploy a C# External Logic library for ODC: the SDK attributes and supported types, project layout, unit and container tests, packaging, and the upload and publish through the OutSystems MCP. It ships in the Claude Code, Claude Desktop, Kiro, and Cursor App plugins, next to the main OutSystems skill, but builds with the .NET SDK in a shell, so Claude Desktop's Chat tab, which has no shell, can't run it. The Copilot, Cursor CLI, and other-assistant install paths do not include it.
- **outsystems-dependency-impact**: shows who depends on a library, agent, or connection, from the platform's deletion-impact analysis (read-only: nothing is deleted), in the Dependency Impact viewer page in your browser. It ships in the Claude Code, Claude Desktop, Kiro, and Cursor App plugins, next to the main OutSystems skill. The Copilot, Cursor CLI, and other-assistant install paths do not include it.
- **outsystems-design-to-app**: builds a draft OutSystems app through Mentor from a design source: a Figma URL, a screenshot, an HTML mockup, or front-end code. It ships in the Claude Code, Claude Desktop, Kiro, and Cursor App plugins, next to the main OutSystems skill. The Copilot, Cursor CLI, and other-assistant install paths do not include it.
- **outsystems-spec-driven-build**: builds a draft OutSystems app through Mentor from a text-only spec: your own markdown spec, a short interview, or the bundled example. It checks the spec first (a defined role for every screen and the entities, with warnings when relationships or integrations are missing), then has Mentor build it in two parts, each published: the data model, with sample data loaded by a timer when the app is published, and then the screens. It ships in the Claude Code, Claude Desktop, Kiro, and Cursor App plugins, next to the main OutSystems skill. It runs no script, but it reads its own files and writes a working folder, and running it in Claude Desktop's Chat tab has not been validated. The Copilot, Cursor CLI, and other-assistant install paths do not include it.
- **outsystems-tenant-architecture**: draws an interactive graph of every asset in your tenant, in the Tenant Architecture viewer page in your browser, where each one is deployed, a 7-day Production traffic and error overlay, and an AI governance view (model providers, Trial vs Customer entitlement). It ships in the Claude Code, Claude Desktop, Kiro, and Cursor App plugins, next to the main OutSystems skill. The Copilot, Cursor CLI, and other-assistant install paths do not include it.

The three architecture skills (`outsystems-tenant-architecture`, `outsystems-app-architecture`, and `outsystems-dependency-impact`) load in Claude Code when a request matches them. Cursor and Kiro receive the same folders, but running them there has not been validated yet. None of them runs a script. The agent fetches the data with its own MCP connection, saves it to an `outsystems-skills/<skill>/<id>/` folder in your workspace, and then gives you that folder and the address of the skill's viewer page:

- Tenant Architecture: <https://outsystems.github.io/outsystems-mcp/outsystems-tenant-architecture/>
- App Architecture: <https://outsystems.github.io/outsystems-mcp/outsystems-app-architecture/>
- Dependency Impact: <https://outsystems.github.io/outsystems-mcp/outsystems-dependency-impact/>

Open the page and pick or drop the folder. The page reads it in your browser and sends none of it anywhere. The two graph pages load a graph library from unpkg or jsDelivr, and the tenant page also loads fonts from Google Fonts; the dependency-impact page loads nothing from another site. **Save as HTML** writes a copy of the report that opens offline. A large result that Claude Code saved outside your workspace is listed on the page for you to add (in the macOS file dialog, Cmd+Shift+G takes a folder path).

The skills need a harness that can write and search files in your workspace, so Claude Desktop's Chat tab cannot run them. The plugin pre-approves no tool, so Claude Code asks before each tool call, under your usual permission settings. A folder made the same day is reused, and nothing in it is deleted: delete `outsystems-skills/` when you no longer need it, and keep it out of Git (the tenant skill writes an `outsystems-skills/.gitignore` for that). Versions before the viewers kept a cache in `~/.cache/outsystems-skills`, which nothing uses any more; delete it. The skills have been checked against recorded responses, not yet against a live tenant.

`outsystems-design-to-app` is validated on Claude Code; Cursor and Kiro receive the same folder, but running it there has not been validated yet. It runs no script: the agent sends the design, the spec it writes and the sample data to your tenant's Mentor, uploading the design's screenshots and source files, and the screenshots and defect notes of its fix pass, as Mentor attachments; reads Figma frames through your own Figma MCP server when the source is a Figma URL; and keeps its build files in a `design-to-app` folder in your workspace. It asks before it creates an app and before every publish, and after publishing it opens the app in a local browser to compare it with the design, asking you to sign in when the screen needs it. The apps it builds include a sample-data timer (`BootstrapTimer`) that runs on every publish, deployment and automatic patch, in whichever stage the app is in, and refills any empty sample-data table; the skill says so at the end of each build and offers to remove it.

`outsystems-spec-driven-build` is validated on Claude Code; Cursor and Kiro receive the same folder, but running it there has not been validated yet. It runs no script: the agent checks the spec and writes the Mentor prompts and a build report from the skill's templates with its own file tools. The agent sends the spec text to your tenant's Mentor and keeps the spec, the filled Mentor prompts, the saved Mentor results and the report in a `spec-driven-build` folder in your workspace. It asks before it creates an app and before every publish. Unless the spec skips sample data, the apps it builds include a sample-data timer (`BootstrapTimer`) that runs on every publish, deployment and automatic patch, in whichever stage the app is in, and refills any empty sample-data table; the skill says so at the end of each build and offers to remove it.

`outsystems-custom-code` is validated on Claude Code; Cursor and Kiro receive the same folder, but running it there has not been validated yet. It runs no script of its own: the agent builds and tests the library in your workspace with the .NET 10 SDK, and Docker for the container integration tests, so it needs a shell. It uploads the library package to your tenant and publishes it through the OutSystems MCP, and asks before each of the two.

## Legacy modernization plugin

The `legacy-modernization` plugin, in the `legacy-modernization/` folder, adds commands, skills and subagent roles for moving legacy applications (Lotus Notes, AS/400, COBOL, Java and others) onto OutSystems: extract the requirements from the legacy sources, then design, build and verify the replacement app through Mentor, and hand over the client documents and a test pack your team can re-run. It is in limited availability: access is per tenant, and on a tenant without it the agent says so and stops. It ships in the same marketplace as the `outsystems` plugin and uses that plugin's MCP server and its Mentor build skills, so install `outsystems` first. On Claude Code: `claude plugin install legacy-modernization@outsystems`. On the Cursor App (Team/Enterprise plans only, imported by a team admin), enable it from the same Team Marketplace import. See [legacy-modernization/README.md](legacy-modernization/README.md) for the commands, the dependencies and the other hosts.

## Troubleshooting

| Symptom | Cause and fix |
| :-- | :-- |
| Tool calls fail with `403` and `tenant_not_allowed` | Your tenant is not yet enabled for the MCP server. This is a server-side allowlist and no amount of reinstalling changes it. Ask your OutSystems contact to have the tenant enabled, or open an issue here with the tenant hostname. |
| The agent works on ODC when you meant OutSystems 11 (O11), or asks which platform you mean | Both OutSystems MCP servers are connected. Name the platform in the request ("in ODC …", "in the O11 module open in Service Studio …"). If the O11 tools are missing, start the MCP server in Service Studio first. See [Use OutSystems MCP in ODC alongside O11](https://success.outsystems.com/documentation/outsystems_developer_cloud/agentic_development/outsystems_mcp/use_outsystems_mcp_in_odc_alongside_o11/). |
| The `authenticate` tool isn't loaded (Claude Code) | The MCP server isn't loaded, or the session started before it was. Run `claude mcp list`. Expect `plugin:outsystems:outsystems` (or a user-scope `outsystems` from an earlier install) with your tenant URL; if it's there, restart Claude Code. If the plugin is installed (`claude plugin list` shows `outsystems@outsystems`) but the list prints `No MCP servers configured` (ignore its `claude mcp add` hint) or has no `outsystems` line, the `tenant_hostname` option is unset: see the next row. If the plugin isn't installed, re-run the Claude Code recipe from Step 2. |
| The plugin's server is missing from `claude mcp list`, `claude --debug` prints `Plugin option "tenant_hostname" isn't set`, or the server URL reads `https://https://...` (Claude Code) | The plugin builds its server URL from your tenant hostname and nothing validates the value you give it. Set or fix it with `claude plugin install outsystems@outsystems --config tenant_hostname=<my-tenant>` (a bare hostname, no scheme prefix, no path; on an installed plugin the command only updates the option) or with `/plugin configure outsystems@outsystems` inside Claude Code, then restart Claude Code. Claude Desktop and the VS Code extension may not prompt for the option when installing the plugin ([anthropics/claude-code#89749](https://github.com/anthropics/claude-code/issues/89749)); use the terminal command above. |
| The `status-watcher` agent stops at once, reporting that a status tool is missing (Claude Code) | The session reaches OutSystems through a server named neither by the plugin nor `outsystems` (for example one added as `outsystems-dev`), so the agent's tools, which are named `mcp__plugin_outsystems_outsystems__<tool>` and `mcp__outsystems__<tool>`, don't exist in the session. Nothing breaks: the assistant polls in the main conversation as before, without the saving. Use the plugin's server, as the Claude Code install describes, or register the server as `outsystems`. |
| Auth fails with `OAuth callback port <port> is already in use ...` (Claude Code) | An earlier setup step pinned a fixed callback port, and the pin sits in your own config, so updating the plugin does not clear it. The plugin's own server never pins a port, so if the pin is in your MCP config at all it is in a user-scope `outsystems` entry from an earlier install. Run `claude mcp get outsystems`; if it reports no server named `outsystems`, skip to the environment and port checks at the end of this row. Otherwise note the reported URL, which you need to re-add. If it reports a `callback_port`, unpin it in the reset below. If it does not, the pin is not in your MCP config: check for a callback-port override in your environment, then for another process holding the port with `lsof -nP -iTCP:<port> -sTCP:LISTEN`, or `netstat -ano \| findstr :<port>` on Windows. |
| Auth never triggers in a non-interactive session | The OAuth flow needs a browser and a loopback callback, so it cannot complete in a headless or piped session. Authenticate once in an interactive session first; that sign-in is reused afterwards. |
| The agent can't register the server because `~/.codex/config.toml` is outside the writable workspace (Codex CLI) | Codex's sandbox blocks writes outside the workspace. Run `codex mcp add outsystems --url https://<my-tenant>/mcp` in a terminal yourself; see [Codex CLI](#codex-cli). |
| `/mcp` shows `outsystems: failed (0 tools)`, or the agent says the OutSystems server isn't available (Codex CLI) | Codex couldn't refresh your sign-in, and it doesn't prompt for a new one. Run `codex mcp login outsystems` in a terminal, then start Codex again; `codex resume --last` brings back the conversation you were in. |
| Codex answers a prompt given on the command line without the OutSystems tools (Codex CLI) | The prompt ran before the server's tools loaded, and Codex logs `omitting pending optional MCP server`. Start `codex` without a prompt, wait until `/mcp` lists `outsystems` with its tools, then ask. |
| No browser window opens (Claude Desktop), or you can't tell if one did | The `mcp-remote` local proxy may need a moment before it opens the sign-in window on the first tool call, or after a sign-in expires. Retry the request once. If a window still never appears, check the `npx` PATH row below first — a proxy that can't resolve `npx` never opens a window at all. If that isn't it, remove and re-add the `outsystems` entry in your MCP config, restart Claude Desktop, and try again; if it persists, open an issue here. |
| "Server Disconnected" or "failed authorization" | Usually a stale or partial OAuth grant. Run the reset below. If it persists, the tenant hostname is likely wrong: confirm it resolves and that `https://<my-tenant>/mcp` returns `401` rather than `404`. |
| Nothing connects on Windows, or `npx` is "not found" | Applies to the Claude Desktop local-proxy install only. Claude Desktop launches processes with a minimal PATH, and a broken, stale, or mistyped `"command"` value looks identical to Desktop. macOS/Linux: replace whatever the `"command"` value currently is with the full path from `which npx`. Windows: if the entry is `cmd`-shaped (its `args` begin with `/c`), ensure `"command"` is `"cmd"` — restore it if it is anything else — then replace whatever text stands in for `npx` inside the `/c` argument string with the `.cmd` path from `where npx` (the line ending in `.cmd`), quoting it if it contains a space (e.g. `"C:\Program Files\nodejs\npx.cmd"`); if instead the entry invokes `npx` directly (its `args` begin with `mcp-remote`), apply the macOS/Linux remedy above using the `.cmd` path from `where npx` as the `"command"` value, without converting it to the `cmd`-shaped form. Restart Claude Desktop again after any change and retry. |
| Browser windows keep reopening, and the proxy log shows `EADDRINUSE` | Applies whenever you reach the server through the `mcp-remote` proxy, which is the Claude Desktop install above and any harness you wired up that way. On `mcp-remote` versions before 0.13.5, the proxy reused the callback port saved in its own client registration and exited before sign-in completed, so the host restarted it and no sign-in was ever stored; installing the pinned 0.14.3 (`npm install -g mcp-remote@0.14.3`, which also clears the `IssuerMismatchError` row below) and pinning the same version in the entry's `args` resolves this unless you pinned a specific port yourself, in which case a conflict on that exact port still fails. Clear the saved registration, in the reset below. |
| Sign-in fails and the proxy log shows `IssuerMismatchError: Issuer mismatch in authorization response (RFC 9207)` ending in `received undefined` | Applies whenever you reach the server through the `mcp-remote` proxy. Releases 0.9.0 through 0.13.5 check the `iss` parameter of the sign-in callback but drop it before the check, so every sign-in fails on any tenant; 0.14.0 fixed it. An entry that runs `npx mcp-remote` without a version uses your global install when there is one, so an old global copy keeps failing until you replace it. Run `npm install -g mcp-remote@0.14.3`, confirm `npm ls -g mcp-remote` reports 0.14.3, change the entry's `mcp-remote` argument to `mcp-remote@0.14.3`, then restart the host (Claude Desktop, or whichever harness launches the proxy) and sign in again. Do not pin an older release such as 0.8.7 instead: it predates the check, so it signs in only by dropping the protection the check provides. |
| The Cursor agent ignores the OutSystems skill | An earlier version of the Cursor CLI recipe saved the skill to `.cursor/rules/outsystems.md`. Cursor's rules loader only enumerates `.mdc` files carrying rule frontmatter, so a plain `.md` there never loaded. Move it to `AGENTS.md` in your workspace root, which Cursor loads verbatim, and delete the old copy. |
| Tools are listed but greyed out (Visual Studio) | MCP tools are disabled by default. Enable them in the Tools picker. |
| Nothing appears at all on a Copilot Business or Enterprise plan | An admin must enable the "MCP servers in Copilot" policy. |
| No "Add custom connector" button in Claude Desktop | The native connector flow is not a working install path today regardless of button visibility; use the local-proxy steps in the Claude Desktop section. |
| Can't find a plugin-install option in Claude Desktop | Plugins require a paid plan (Pro, Max, Team, Enterprise); on Free there is no plugin install surface. On a paid plan, an Enterprise admin may also restrict which plugins install. |
| The agent isn't asking for confirmation before a destructive tenant operation on Claude Desktop | Usually the plugin isn't installed, or you're on the Free plan where plugins aren't available: install the plugin above, or read [SKILL.md](SKILL.md) manually and apply its rules yourself. If the plugin is installed and this still happens, Desktop's Chat tab may not be applying the skill's rules; open an issue here with what you observed. |

### Reset

For a routine skill update, use the **Update** step in your harness's section. When an install is wedged and updates don't stick, do a clean cycle rather than reinstalling on top:

1. Write down the whole `outsystems` entry first, on any harness, because removing it destroys the only record of your tenant URL and of any extra proxy arguments, and later steps need both. On Claude Code, `claude mcp get outsystems` prints the URL and the scope. Then remove the server: `claude mcp remove outsystems`, or delete the `outsystems` entry from the relevant config file on other harnesses. Removing it is also what drops a callback port pinned by an earlier setup step. Omitting `-s` clears whichever scope holds the entry; if the name exists in more than one the command removes nothing and lists them, so repeat it per scope with `-s <scope>`, and leave a `project` scope alone if the config is shared with other people. If the server comes from the plugin instead (`plugin:outsystems:outsystems` in `claude mcp list`), there is no entry to remove, but write down the hostname that line shows before step 2: uninstalling the plugin also deletes the option, and the reinstall in step 6 needs the value again. To change the tenant without a reset, run `claude plugin install outsystems@outsystems --config tenant_hostname=<new-tenant>` (bare hostname, no scheme prefix, no path) or `/plugin configure outsystems@outsystems`.
2. Uninstall the plugin or Power, if you installed one.
3. Clear the host's cache (in Claude Desktop: **Help > Troubleshooting > Clear cache**). If you reach the server through the `mcp-remote` proxy, also do the following before restarting.

   <details>
   <summary>Clear the saved proxy registration, only if you reach the server through the mcp-remote proxy</summary>

   The proxy saves its own OAuth client registration under `~/.mcp-auth`, and that record pins the callback port it reuses on every later launch. You do not need to touch that folder to clear it: give the proxy a different port on the command line and it discards the stale registration itself.

   1. Quit the host, so it stops relaunching the proxy while you work.
   2. Pick a port nothing is using. `lsof -nP -iTCP:<port> -sTCP:LISTEN` on macOS or Linux, `netstat -ano | findstr :<port>` on Windows, should print nothing for it.
   3. Add that port as the last argument of the `outsystems` entry in the host's config, after the URL, for example `{"command": "npx", "args": ["mcp-remote@0.14.3", "https://<my-tenant>/mcp", "<free port>"]}`.
   4. Continue with step 4 of the reset. On the next launch the proxy sees a port that disagrees with its saved registration, deletes that registration, and registers again on the port you gave it.

   The proxy always records some port, so this replaces a stuck one rather than switching pinning off; that is an upstream limitation rather than a setting. Removing the argument again later just makes the proxy reuse the port it last recorded. Expect one extra sign-in, because the saved sign-in belonged to the registration that was replaced.

   If a different port does not help, the folder itself can be removed: it is `~/.mcp-auth` (or the folder the proxy is configured to use). Removing it makes every server you reach through this proxy sign in again, so prefer the port change above, and never delete it to work around a port conflict you have not confirmed.

   None of this is a permanent fix for a pinned port: it stays mandatory once you've added it as an argument, so a genuine conflict on that exact port still fails outright. The underlying orphaned-proxy failure returns if the host exits without shutting the proxy down, leaving an orphaned proxy still running and holding the port. When that happens you do not need this block at all: find the orphan with `lsof -nP -iTCP:<port> -sTCP:LISTEN`, or `netstat -ano | findstr :<port>` on Windows, and stop it. A second proxy started while the first is still running normally waits for it, but only while the first one's lock is under 30 minutes old; past that the wait is skipped and a fresh proxy tries to bind the held port. On Windows the proxy never waits at all. mcp-remote 0.13.5 fixed that bind to fall back to a random port instead of crashing, per [mcp-remote PR #262](https://github.com/punkpeye/mcp-remote/pull/262); an older, cached `mcp-remote` still crashes there, so replace it with the pinned 0.14.3 (`npm install -g mcp-remote@0.14.3`) before working through this block.

   </details>

4. Restart the host.
5. Refresh the plugin or Power source so you get the current recipe, if you installed from one: `claude plugin marketplace update outsystems` (Claude Code), refresh the marketplace source from Claude Desktop's plugin management UI if it exposes one, or otherwise uninstall the plugin, remove and re-add the marketplace, and reinstall (Claude Desktop), or update the Power from Kiro's Powers panel (`git pull` in your clone if you installed from a local registry file). Reinstalling from a stale source re-applies the old setup command.
6. Reinstall from the recipe above.

### Getting logs

Attach these when opening an issue; they are what makes a report actionable.

- **Claude Code**: `claude mcp list` output, plus `claude --debug` for a failing session.
- **Claude Desktop**: `~/Library/Application Support/Claude/logs/` on macOS, `%APPDATA%\Claude\logs\` on Windows, `~/.config/Claude/logs/` on Linux. There is a per-server log file alongside the main one.
- **VS Code**: the MCP server output channel, via `MCP: List Servers` then **Show Output**.
- **Kiro**: the Powers and MCP output channels.

Remove your tenant hostname and any sign-in data from the logs before posting.

## Support and privacy

### Support

Customers with an active OutSystems subscription can report issues with the MCP Server through the [OutSystems Support Portal](https://success.outsystems.com/support/home/), handled under the support terms and SLAs of their subscription. GitHub Issues in this repository are intended for community discussion, bug reports, and feature requests, and are addressed on a best-effort basis.

When you open an issue in the [outsystems-mcp issue tracker](https://github.com/OutSystems/outsystems-mcp/issues), attach the logs listed under [Getting logs](#getting-logs). For security vulnerabilities, follow [SECURITY.md](SECURITY.md) instead of opening a public issue.

### Privacy policy

The OutSystems privacy policy is the [OutSystems Privacy Statement](https://www.outsystems.com/legal/terms-of-use/privacy-statement). It describes how OutSystems processes personal data.

OutSystems hosts the MCP server. It signs you in through your own OutSystems tenant, takes your user and tenant identity from that sign-in, and acts on that tenant's apps and environments on your behalf. How OutSystems processes the data in your tenant is governed by your organization's agreement with OutSystems. For customers on the OutSystems Master Subscription Agreement, that includes the [Data Processing Agreement](https://www.outsystems.com/legal/outsystems-msa/data-processing-agreement/). Feedback that you send through the feedback tool goes to OutSystems so that the maintainers can act on it.

The Cursor setup and the Kiro Power send their version number to the MCP server in a request header; that header carries nothing else about you. The Claude Code plugin sends no version header.
