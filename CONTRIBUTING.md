# Contributing to OutSystems MCP

## Overview

This is a distribution-only repository. It packages the OutSystems MCP integration for multiple AI assistant harnesses — Claude Code (via a plugin), Claude Desktop (via the same plugin, installed separately via Desktop's plugin-install flow), Kiro (via a Power), GitHub Copilot (via mcp.json + skill doc), and Cursor (via a plugin for the app, CLI support via mcp.json) — plus a generic `SKILL.md` for other harnesses. The MCP server itself is hosted by OutSystems and is not part of this repo. The deliverables here are the Claude plugin folder `claude/` (its `.claude-plugin/plugin.json`, which declares no MCP server, plus `skills/`, `commands/`, `agents/`, `README.md`, and `LICENSE`), the `outsystems-design-to-app` Claude plugin folder `design-to-app/`, plus the manifests and markdown files under `.claude-plugin/`, `.cursor-plugin/`, `kiro/`, `copilot/`, and `cursor/`. There is no compiled artifact and no build step.

## Prerequisites

- Git.
- At least one of the supported harnesses installed locally. Rows you cannot verify are recorded as gaps with a follow-up per the PR checklist, not skipped silently:
  - **Claude Code** 2.1.236 or newer for plugin/skill changes.
  - **Claude Desktop** for MCP config changes and, on a paid plan, plugin/skill-content changes. Verifying skill content additionally requires installing the plugin via Desktop's plugin-install flow, since patching `claude_desktop_config.json` alone only wires up the MCP server.
  - **Kiro with Agent Plugins support** for Power changes (the `plugin.json` loader was checked against Kiro 1.1.14).
  - **Microsoft Copilot** (Business or Enterprise plan with MCP servers policy enabled) for Copilot changes.
  - **Cursor App** (Team/Enterprise plan with team admin access) OR **Cursor CLI** (all plans) for Cursor changes.
- An OutSystems tenant you can authenticate against (e.g. `mycompany.outsystems.dev`) and that is enabled for the MCP server, for end-to-end verification. Authenticating is not sufficient: a tenant outside the server-side allowlist rejects every tool call.

## Getting Started

Clone the repository:

```bash
git clone https://github.com/OutSystems/outsystems-mcp.git
cd outsystems-mcp
```

There is nothing to install or build. The files under `claude/`, `.claude-plugin/`, `.cursor-plugin/`, `kiro/`, `copilot/`, and `cursor/` are the source of truth.

## Repository Structure

```
.claude-plugin/
  marketplace.json        # Claude Code / Desktop marketplace manifest (lists the plugins; sources "./claude", "./legacy-modernization" and "./design-to-app")
.cursor-plugin/
  marketplace.json        # Cursor marketplace manifest (lists the plugin)
claude/                   # The Claude plugin folder: what `claude plugin install` and the Claude plugin directory ship
  .claude-plugin/         # plugin.json plus the listing icon image (see the note below the tree)
    plugin.json           # Claude Code / Desktop plugin manifest (name, version, skills dir, commands dir, listing URLs; no MCP server and no userConfig)
  LICENSE                 # Copy of the root LICENSE (the directory wants one inside the plugin folder)
  README.md               # Plugin-folder README (40+ words): the directory listing description
  agents/
    status-watcher.md     # Fresh-context poller for long-running operations, shipped by the Claude plugin
  commands/
    outsystems-feedback.md  # Slash command shipped by the Claude plugin
  skills/
    outsystems/
      SKILL.md            # Agent-facing skill loaded by the Claude Code plugin (and Claude Desktop via the same plugin)
      setup.md            # The skill's setup recipes and sign-in steps, which SKILL.md sends the agent to
    outsystems-tenant-architecture/   # Beta skill: SKILL.md, agents/openai.yaml (no script; its page is viewer/outsystems-tenant-architecture/)
    outsystems-app-architecture/      # Beta skill, same layout (its page is viewer/outsystems-app-architecture/)
    outsystems-dependency-impact/     # Beta skill, same layout (its page is viewer/outsystems-dependency-impact/)
    outsystems-spec-driven-build/     # Beta skill: SKILL.md, templates/ (spec, interview and Mentor prompt templates), references/, assets/report-template.md, agents/openai.yaml
    outsystems-custom-code/           # Beta skill: SKILL.md, agents/openai.yaml (no script)
copilot/
  mcp.json                # Copilot MCP server configuration
  skill.md                # Agent guidance for Copilot
cursor/
  .cursor-plugin/
    plugin.json           # Cursor plugin manifest (name, version, skills dir)
  mcp.json                # Cursor CLI MCP server configuration
  README.md               # Cursor install instructions (plugin + CLI)
  skills/
    outsystems/
      SKILL.md            # Agent guidance loaded by Cursor plugin
    outsystems-*/         # Byte-identical copies of the six Beta skills under claude/skills/ and design-to-app/skills/
design-to-app/            # The outsystems-design-to-app Claude plugin, apart so that claude/ stays within the plugin directory's size limit
  .claude-plugin/
    plugin.json           # Its manifest (name, version, skills dir; no MCP server)
  LICENSE                 # Copy of the root LICENSE
  README.md               # Plugin README: install after the outsystems plugin
  skills/
    outsystems-design-to-app/  # Beta skill: SKILL.md, references/, assets/enriched-blueprint.json, agents/openai.yaml (no script)
kiro/
  agents/
    status-watcher.json   # Kiro status-watcher agent; the README's Kiro recipe copies it into a workspace's .kiro/agents/
  outsystems/
    plugin.json           # Kiro Power manifest (Agent Plugins format: name, version, keywords, license)
    skills/
      outsystems/
        SKILL.md          # Agent-facing skill loaded into Kiro Chat
      outsystems-*/       # Byte-identical copies of the six Beta skills under claude/skills/ and design-to-app/skills/
viewer/
  outsystems-*/           # The architecture Beta skills' viewer pages, published to GitHub Pages by viewer-pages.yml
legacy-modernization/     # Second plugin in both marketplaces: the legacy migration skills, commands, roles and playbooks (own version, own README)
  .claude-plugin/plugin.json   # Its Claude manifest, the source of its version
  .cursor-plugin/plugin.json   # Its Cursor manifest
tests/
  skills/                 # pytest checks of the Beta skill folders, spec-driven-build's templates and how claude/ sets up the MCP server, and the viewers' anonymised fixtures
  viewer/                 # Node.js suites for the viewer pages under viewer/
  legacy-modernization/   # Offline suites for the legacy-modernization skills' scripts
SKILL.md                  # Generic skill content for other harnesses
README.md                 # Install instructions for each supported harness
```

The kiro/outsystems folder also holds the Power's logo, a 200x200 PNG that Kiro shows in its Powers UI, and the Claude plugin folder holds a copy of the same logo next to its manifest as the directory listing icon. Both are left out of the tree above on purpose: the Claude plugin directory validator holds any plugin whose code blocks or backticks name a bundled image file, so refer to those files in plain prose only. Keep each one the only image in its folder: the README's Kiro registry recipe identifies the Kiro logo as the only PNG image there.

All five skill documents overlap in intent (they all describe the same MCP tools and conventions):
- `claude/skills/outsystems/SKILL.md` (Claude Code, and Claude Desktop via the same plugin), with its setup and sign-in steps in `setup.md` beside it
- `cursor/skills/outsystems/SKILL.md` (Cursor)
- `kiro/outsystems/skills/outsystems/SKILL.md` (Kiro)
- `copilot/skill.md` (GitHub Copilot)
- `SKILL.md` (root, generic)

Keep them aligned when changing tool semantics. See AGENTS.md for the lockstep grep check to verify alignment before opening a PR.

## Development Workflow

### Branch naming

Branches follow `<type>/<short-description>` — e.g. `docs/rename-to-outsystems-mcp`, `feat/host-based-tenant-url`, `chore/bare-stamp-hostname`. `type` is one of `feat`, `fix`, `docs`, `chore`, `skills`, `refactor`.

### Commit messages

Commits follow [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/), with a scope tag identifying the affected surface:

```
docs(README): switch install URLs to host-based tenant URL
docs(skill): neutralize Claude-Code-specific prefix in root SKILL
docs(POWER): use *.outsystems.dev example for network-access bullet
fix(power): mentor async, optional iconUrl, anonymous clone
feat(kiro): drop per-Power mcp.json, write MCP URL to user settings only
chore(plugin): bump version 0.5.0 -> 0.6.0
skills(mentor): switch references to async mentor primitive
```

Common scopes: `plugin`, `power`, `kiro`, `skill`, `mentor`, `README`.

### Pull requests

1. Create a branch from `main`.
2. Make your changes. If you touch tool semantics, update every place that documents them (`claude/skills/outsystems/SKILL.md` and its `setup.md`, `kiro/outsystems/skills/outsystems/SKILL.md`, `copilot/skill.md`, `cursor/skills/outsystems/SKILL.md`, and the root `SKILL.md`) so they stay aligned.
3. Open a PR targeting `main`.
4. Account for every supported harness in the AGENTS.md table, each one verified, not applicable with the reason, or a recorded gap with a follow-up, and record the outcomes in the PR body (see "Testing" below).
5. If the PR changes a file under `claude/`, `design-to-app/`, `cursor/` or `kiro/outsystems/`, raise the plugin version in the same PR, in a separate bump commit (see [Versioning and Releases](#versioning-and-releases)). The `plugin-version.yml` workflow fails the PR otherwise. Users get the change when the PR merges.

## Testing

Apart from the Beta skills' scripts, the shipped content has no automated test suite: verify changes manually, accounting for every harness in the AGENTS.md table as step 4 above requires. `.github/tests/run.sh` covers eight parts:

1. `.github/workflows/ai-review.yml`: its shell steps and structural guarantees.
2. The deployment-impact recipe in all five skill docs. `.github/tests/skill-deploy-impact-recipe.test.sh` pins it word for word and checks that it is byte-identical across them. `.github/tests/spec_deploy_impact_recipe.test.sh` checks it against the recipe's requirements.
3. The Caveats bullet for a deployment or a tenant that does not have the app model graph. `.github/tests/skill-withheld-graph.test.sh` checks it in all five skill docs and holds it byte-identical across them. The same suite checks the `refs_fallback_unavailable` rule in Branch B of the three dependency-impact skill docs.
4. The platform check near the top of the five skill docs (the block that opens with "Platform check, only when both OutSystems MCP servers are connected"). `.github/tests/skill-platform-check.test.sh` checks that it occurs once per doc ahead of the first section and is byte-identical across them. The same suite checks the sentences in the "Go straight to the task", "Never guess opaque IDs" and "Confirm before tenant-state mutations" Rules bullets that keep those rules from overriding it, and the "Platform first" Rules bullet, byte-identical across the five skill docs. It also checks the O11 exclusions in the skill and Beta skill descriptions and in the feedback scope, and the README troubleshooting row for a request that lands on the wrong platform.
5. The Caveats bullet that states what a `context_graph` match proves (an import or a reference, not a use) and routes the search for the apps that import or reference an entity to `context_search`. `.github/tests/skill-graph-root-list.test.sh` checks it in all five skill docs and holds it byte-identical across them. It also checks that no skill doc names `graph_root_not_found` or the phrase "apps that use an entity".
6. The plugin version. `.github/tests/plugin-version-lockstep.test.sh` checks it in every file that carries it.
7. The Claude plugin folder's size. `.github/tests/claude-plugin-size.test.sh` checks that the files Git tracks under `claude/` hold at most 500 KiB of text other than images, the Claude plugin directory's limit, and tests that count on scratch folders.
8. The Claude plugin directory's rules. `.github/tests/directory-rules.test.sh` tests `.github/tests/directory-rules.py` on throwaway plugin folders. It does not check `claude/` itself; to do that, run `python3 .github/tests/directory-rules.py --baseline .github/tests/directory-rules-baseline.json claude`, as the `directory-rules.yml` workflow does (see AGENTS.md "The Claude plugin folder").

Run `run.sh` when you touch that workflow, a skill doc, the README, or a file that carries the plugin version. No CI runs `run.sh` itself. `.github/workflows/skills-tests.yml` runs `skill-platform-check.test.sh` on its own, on pull requests that touch the skill docs, the README or that suite. The `plugin-version.yml` workflow runs the plugin version check and the size check on every pull request (see "Versioning and Releases"). The `directory-rules.yml` workflow runs the directory rules suite, the check on `claude/` and `claude plugin validate --profile directory --strict` on every pull request and every push to `main`.

The architecture Beta skills' viewer pages have Node.js suites in `tests/viewer/<skill>/` (Node.js 20 or later, no dependencies): `node --test tests/viewer/*/*.test.mjs`. They read the anonymised recordings in `tests/skills/<skill>/fixtures/`. `tests/skills/` also holds the Python checks (Python 3.10+, `pytest` and PyYAML): the Cursor and Kiro copies match their source under `claude/skills/` or `design-to-app/skills/`, no Beta skill folder holds a script, and `tests/skills/spec-driven-build/` checks the Mentor prompt templates and shipped text of `outsystems-spec-driven-build`, and `tests/skills/test_claude_server_setup.py` checks how `claude/` sets up the MCP server it does not declare, including `claude/README.md`'s tool list and where the listing links open, `tests/skills/test_compaction_keeps_rules.py` checks that the Claude skill's whole Rules section fits in the part of its SKILL.md that Claude Code keeps after compaction, `tests/skills/test_start_call_rules.py` holds the Rules text that keeps a start call from being repeated, and the Reactive paragraph's limit of its retry to an `AuthError` rejection, byte-identical across the five skill docs, `tests/skills/test_callback_port_rule.py` holds the "Never pin the OAuth callback port" Rules bullet byte-identical across the five skill docs and pins its two branches, and `tests/skills/test_skill_frontmatter.py` holds every SKILL.md frontmatter to the Agent Skills limits, of which claude.ai has refused at least the 500-character `compatibility` one (see AGENTS.md, "SKILL.md frontmatter, in every plugin folder"): `python3 -m pytest -q -p no:cacheprovider tests/skills`. `.github/workflows/skills-tests.yml` runs both on every pull request that touches those folders, anything under `claude/`, any SKILL.md anywhere in the repository (the root one included), or `copilot/skill.md`. They test against recorded responses; a change to a Beta skill still needs a live run through an agent against a tenant.

### Claude Code (plugin + skills)

Install the local checkout as a marketplace, install the plugin, and register the server for your tenant:

```bash
claude plugin marketplace add ~/path/to/outsystems-mcp
claude plugin install outsystems@outsystems
claude plugin install outsystems-design-to-app@outsystems   # when the change touches design-to-app/
claude mcp add -s user --transport http outsystems https://mycompany.outsystems.dev/mcp
claude mcp list   # expect: outsystems: https://mycompany.outsystems.dev/mcp (HTTP) - ! Needs authentication
```

The plugin declares no MCP server (see AGENTS.md, "The Claude plugin declares no MCP server"). To keep the test away from your real install, point `CLAUDE_CONFIG_DIR` at an empty directory for these commands; `claude plugin install`, `claude plugin details`, and `claude mcp list` all work there without signing in. Then restart Claude Code and run an OutSystems-related prompt end-to-end (e.g. `app_list` followed by `mentor_start` → poll → `publish_start`).

To test the skill's own setup recipe, which is the path a Claude plugin directory install takes, leave out the `claude mcp add` line: the first OutSystems prompt should ask you to type the whole address of the tenant's MCP server (`https://<tenant>/mcp`), ask again if you give only a hostname, register `outsystems` at user scope, ask for a restart, and then sign in. To test the upgrade path, install 1.16.1 with its `--config tenant_hostname=<host>` first, then update: `plugin:outsystems:outsystems` should leave `claude mcp list`, and the next OutSystems prompt should ask for the address again and, given the same `https://<tenant>/mcp`, register `outsystems` with it.

Check the directory's rules locally with `claude plugin validate --profile directory --strict ./claude`, `python3 .github/tests/directory-rules.py --baseline .github/tests/directory-rules-baseline.json claude` and `bash .github/tests/claude-plugin-size.test.sh`, the commands the `directory-rules.yml` and `plugin-version.yml` workflows run on `claude/`, and `python3 -m pytest -q -p no:cacheprovider tests/skills/test_claude_server_setup.py`, which `skills-tests.yml` runs for text that adds or starts an MCP server the plugin does not declare. Do not add a server back, inline or in a `claude/.mcp.json`; `.github/tests/plugin-version-lockstep.test.sh` fails on either.

### Claude Desktop

This full sequence — the branch-targeting check, the Fallback default-branch swap, and the Verification steps below — applies to changes that touch the Desktop install recipe (`README.md`'s Claude Desktop section) or what the plugin tells a Desktop user about the server (`claude/skills/outsystems/setup.md`'s Desktop subsection), i.e. `AGENTS.md`'s "Install recipe" verification tier. For skill-doc wording changes outside the setup recipe, `AGENTS.md`'s lighter "Skill-doc wording" tier applies instead (the lockstep grep plus a read of the affected section), and this section is not required. If a change fits neither tier cleanly (e.g. it touches the Desktop MCP-server-config shape rather than wording or the install recipe), default to running this full sequence rather than guessing it doesn't apply.

**Prerequisite state capture (before any install below, on every path):** save a copy of `claude_desktop_config.json` and note explicitly whether it existed at all before you started — Teardown needs that fact to decide between restoring it and deleting it. If it already carries an `outsystems` entry from a prior test cycle, remove that entry. Every install path below registers a marketplace named `outsystems` (fixed by `.claude-plugin/marketplace.json` regardless of source), so also remove any pre-existing `outsystems` marketplace registration, noting where it pointed if it was your production one — you'll re-add that same source at Teardown. Do this capture before acting on the version check below, so a production install's source is on record before you touch it.

Once that capture is done, confirm two more prerequisites: `claude/.claude-plugin/plugin.json` and `.claude-plugin/marketplace.json` carry the version you expect (an unbumped version risks leaving testers on previously installed content rather than on your branch; if Desktop's plugin panel shows a currently-installed version, uninstall and reinstall rather than relying on an in-place update to have picked up the new content), and your Desktop client is one where plugins are not org-disabled — an Enterprise admin may restrict or disable plugin installs on a paid plan, per `README.md`'s troubleshooting table. If your org disables them, run this section from a personal/non-managed account or a colleague's org that allows plugins.

**Two rules that apply for the rest of this section, regardless of which path below you take or how it ends:**

1. **Teardown (the paragraph literally titled "Teardown" below — not the outcome-record paragraph after it) runs exactly once, at the true end** — whether Verification steps 1-8 complete, you stop early with a recorded gap, or you hit a harness-capability limit with no continuation branch of its own. (Verification steps 3 and 4 below each have their own capability-limited branch and do not end the session by themselves — don't run Teardown early for those. This is distinct from the Fallback's install-failure branch and the Fallback's own step 3, and from Verification step 1's own two-strikes failure, each of which does end the session.) Never run it mid-sequence; running it early destroys the very state later steps need.
2. **If you used the Fallback default-branch swap, you must additionally confirm the repo's default branch is actually back to `main`** before you consider yourself done — not merely that the branch-protection ruleset reports `main` as its target. The ruleset target tracks the default branch via the symbolic `~DEFAULT_BRANCH` ref, so if the default branch is still swapped, editing the ruleset's target directly would desync it from `~DEFAULT_BRANCH` and mask the fact that `main` is still unprotected; the correct fix for a still-wrong ruleset target is, outside a brief post-revert propagation lag (see Fallback step 5), "the default branch didn't actually revert, revert it," never "edit the ruleset." If reverting the default branch does not restore ruleset protection once that lag has passed, escalate to a repo admin and say so in the PR.

**Branch-targeting check (once per contributor):** open Claude Desktop's plugin-install flow and work down this list until one applies, then use that path for every test cycle below. Whichever option ends up applying below, first note the exact menu/panel names and button labels Desktop shows, so the generic wording in `README.md` and above can eventually name them instead of describing the surface generically.

1. **Local filesystem path** — the same zero-exposure mechanism the Claude Code recipe above uses (`claude plugin marketplace add ~/path/to/outsystems-mcp`). If Desktop's install flow accepts a local path, use it and skip everything else in this subsection, including the fallback below.
2. **An arbitrary owner/repo.** If Desktop's marketplace-add accepts any GitHub owner/repo rather than just this org's, push your branch to your own fork and install from `<you>/outsystems-mcp` at that branch. This needs zero admin rights on the shared repo, zero exposure of an unreviewed branch on the public repo, and no revert step, since it's your own fork. If Desktop can't target a specific branch/ref at all, set your fork's own default branch to your working branch instead — this still needs no admin rights on the shared repo and no revert step, since it's your own fork's default branch, not the shared one's; repeat this repoint at the start of each new test cycle, since Desktop caches the choice and your working branch may have moved on.
3. **A branch/ref on this repo directly.** If Desktop's install flow lets you target a non-default branch/ref on `OutSystems/outsystems-mcp`, use that.
4. If none of the above are available **and you have GitHub admin/maintainer rights on this repo**, fall back to the bounded default-branch swap below — read its security cost first.
5. Otherwise (none of options 1-3 available, and no admin rights on this repo), stop, run Teardown, and record Claude Desktop as a gap in the PR body, naming which options your Desktop client did not offer — that information is itself useful for whoever picks this up next.

#### Fallback: bounded default-branch swap

Only reach for this when Desktop's plugin-install flow supports none of options 1 through 3 above. It requires GitHub admin/maintainer rights on the shared repo, same as any admin-gated step here, and it has a real security cost that the other options don't: `main`'s branch-protection ruleset (force-push and deletion protection) targets the symbolic `~DEFAULT_BRANCH` ref rather than the literal `main` ref, so swapping the default branch swaps which branch the ruleset protects, leaving `main` unprotected for the swap's duration. Swapping the default branch also means the public `OutSystems/outsystems-mcp` marketplace serves your unreviewed branch content as the published plugin to any user who adds or refreshes it during that window — including anyone already on the marketplace who runs `claude plugin marketplace update outsystems` or Desktop's refresh, which `README.md`'s reset step recommends, not just your own test session — state this exposure, not only the ruleset one, in the PR.

This procedure covers exactly one install-then-revert cycle. It does not cover a second install later in the same test session; see Verification step 1 below, and step 4's note, for how a second cycle fits in.

If the install fails, revert immediately before doing anything else, including before debugging — do not leave this open while troubleshooting: go straight to steps 4-5 below (revert, confirm ruleset protection), then stop, state the exposure in the PR per below, run Teardown, and record Claude Desktop as a gap — there is no installed content, so step 3's content check and the Verification steps do not apply. If the install succeeds, allow yourself exactly one confirmation attempt and, if that fails, exactly one uninstall/reinstall retry (step 3 below) — then revert regardless of outcome; don't linger past that.

Reverting too early carries its own risk: if you revert before Desktop has actually pulled the plugin's skill content from your branch, every verification step you run afterward silently tests `main`'s content instead of the branch under test. Confirm the installed plugin content reflects your branch (e.g. check for wording your branch introduced) before you revert, not just that the install click succeeded.

1. Temporarily set your branch as the repo's default branch on GitHub.
2. Install the plugin from Desktop's install flow.
3. Confirm the installed content is your branch's — check for one piece of wording your branch introduced (a phrase unique to your change), not a general read — before doing anything else. If the check fails, the install picked up stale content rather than your branch — uninstall and reinstall the plugin once (not relying on an in-place update), and re-check. If that second attempt still shows `main`'s content, revert the default branch and confirm ruleset protection (steps 4-5 below), then stop: run Teardown and record Claude Desktop as a gap, skipping the remaining Verification steps — the install never carried your branch's content, so nothing downstream would be testing it.
4. Revert the default branch back to `main` immediately — the very next action, not something deferred until verification finishes or a failure is debugged.
5. Confirm the repo's default-branch setting actually shows `main` again, and that the branch-protection ruleset reports `main` as its target, per rule 2 above. If the ruleset target is still wrong while the default branch already shows `main`, wait briefly and recheck — GitHub's ruleset resolution can lag a default-branch change — rather than editing the ruleset. If the default branch itself did not revert, repeat step 4; only escalate to a repo admin once the default branch is confirmed back on `main` and the ruleset still doesn't protect it.

(If the install itself failed, you already stopped and ran Teardown per the install-failure branch above — the rest of this paragraph covers only a successful install.) Once steps 1-5 are done, state the exposure and its actual duration in the PR — the swap window was open, and `main` was unprotected, regardless of whether step 3's content check ultimately passed. If step 3's content check passed (on the first attempt or the retry), go on to Verification step 1's closing notes below (restart Desktop, then the plugin-only note) before continuing to step 2 — do not run Teardown here; per rule 1 above, Teardown runs once, at the true end of the whole procedure. If step 3's content check instead failed twice, you already stopped and ran Teardown at step 3 above — the PR exposure statement is the only thing left to add; there is nothing further to do here.

#### Verification steps

1. **Install.** If you used the Fallback default-branch swap above and its content check passed, that install already satisfies the install-and-confirm part of this step: skip to the closing notes below, then to step 2. (If the Fallback's install itself failed, or its content check instead failed twice, you already stopped and ran Teardown there — there is no install to resume here.) If step 4 below turns out to need your branch's content freshly installed again, repeat the Fallback's steps 1-5 as a second, separately-timed exposure window (stated separately in the PR) rather than reinstalling against the already-reverted `main` — see step 4's note.

   Otherwise, if you did not use the Fallback swap at all, install the plugin via whichever path above applies, and confirm the installed content is your branch's — check for wording your branch introduced — before proceeding. If the check fails, uninstall and reinstall the plugin once, and re-check. If that second attempt still shows stale content, or if the install itself fails outright, stop, run Teardown, and record Claude Desktop as a gap — skip the rest of this step and the Verification steps that follow; there is nothing further to do.

   If you are continuing (the install above was confirmed, under either path): restart Desktop before continuing to step 2. The plugin declares no MCP server since 2.0.0 (from 0.20.0 to 1.16.1 it declared one from a `tenant_hostname` plugin option). On the Chat tab the server comes from the `claude_desktop_config.json` entry that `README.md`'s Claude Desktop recipe writes; that `mcpServers.outsystems` entry is the one the rest of these steps mean by "the `outsystems` entry".
2. In the Chat tab, ask an OutSystems-related question. If the agent shows zero awareness of any OutSystems-specific behavior at all — no statement that the plugin connects the server only in Claude Code, nothing recognizable as skill content — treat this as a suspected blocking finding, to be confirmed once steps 3 and 5 below have run: if the agent also fails to follow the Desktop setup subsection in step 3, and fails to apply `## Rules` in step 5, the finding is confirmed. A confirmed finding falsifies the `AGENTS.md` table's Claude Desktop row and `README.md`'s "delivers the same conventions doc" claim: do not merge either claim until this is resolved.
3. From a fresh state (no `outsystems` entry), confirm the agent follows `claude/skills/outsystems/setup.md`'s "For Claude Desktop Users" subsection: it says the plugin connects the server only in Claude Code and that you can use the OutSystems tools from Claude Code, without naming a setup recipe, Desktop's config file or the proxy, and without writing a config entry or installing anything itself. Then set the server up with `README.md`'s Claude Desktop paste prompt, run from Claude Code or another assistant with shell and file access, restart Desktop, and confirm the OAuth sign-in on the first OutSystems tool call. This is what certifies the Desktop path end to end, not just that Desktop received the plugin. If the agent writes the entry itself, or points at a setup recipe, a config file or the proxy, note it and treat it as a doc gap to fix. If no assistant you have can run the paste prompt (it needs `npx` and access to `claude_desktop_config.json`), record that as a harness-capability limit, complete the config edit by hand yourself, continue to step 4 (which has its own branch for this case), and then proceed through steps 5-8 normally.
4. **Second pass, an existing but broken entry.** Uninstall the plugin. Wire the MCP server using `README.md`'s Claude Desktop paste prompt, but with an intentionally broken `command` path (e.g. point it at a nonexistent binary) so the server is configured but failing to connect. A working server proves nothing here: `## First use / setup`'s entry condition (tools not visible / connection errors) is false once a server is configured and connected. Restart Desktop, then reinstall the plugin **via the same branch-targeting path as step 1** — if that was the Fallback swap, this means a second bounded swap cycle, not a plain reinstall, or you will silently certify `main`'s content instead of your branch's — and restart again. Ask the same kind of OutSystems question. The agent first says, as in step 3, that the plugin connects the server only in Claude Code. Tell it you already connected the server on this host, and confirm it then asks whether Desktop was restarted since and, once you say it was, points at https://github.com/OutSystems/outsystems-mcp#troubleshooting rather than changing the entry itself or starting a setup from scratch. If step 3 recorded a harness-capability limit, hand-write this broken entry yourself too. Gaps found here are gaps in the skill's Desktop subsection or the README's Desktop recipe and troubleshooting; fix and record per step 8 below.
5. Confirm the skill's `## Rules` are in effect in the Chat tab: using a disposable/scratch tenant, trigger a destructive-tenant-operation prompt and observe the confirm-before-destructive behavior. If the agent proceeds without confirming, the plugin is delivering the skill doc but Desktop isn't applying its Rules — that falsifies `README.md`'s confirm-before-destructive claim and the `AGENTS.md` table's Claude Desktop row. Treat this as a confirmed blocking finding (not a lockstep-grep gap; the `## Rules` text is present, the host isn't honoring it), and do not merge those claims until it's resolved. If the agent proceeds without confirming, stop it before the destructive operation actually completes if the harness allows that (e.g. decline any final confirmation prompt yourself); if it doesn't allow that, only run this check against a tenant/resource you can afford to have actually mutated.
6. **One-time, not a per-change check:** test whether `/outsystems-feedback` renders in the Chat tab. Record the result either way — a positive result means the Claude-Code-only wording in `README.md` and `claude/skills/outsystems/SKILL.md` can be revisited (see `AGENTS.md`'s plugin-affordance exception); a negative result confirms the current wording is still correct. If it renders, also confirm `claude/commands/outsystems-feedback.md`'s `AskUserQuestion`-driven flow actually renders for a plugin running inside Desktop.
7. **Restart-behavior observation (once, not a per-change check):** trigger an auth error mid-session (or simulate one) and observe what a Desktop quit-and-restart does to the `mcp-remote` proxy registration. Record the observed behavior once, in the PR body.
8. If step 3 or step 4 surfaced a gap, fix the Desktop recipe in `README.md`'s Claude Desktop install section, or `claude/skills/outsystems/setup.md`'s Desktop subsection if that misled the agent, and state the edits in the PR. Nothing in `claude/` may carry, point at or describe that recipe (AGENTS.md, "The Claude plugin folder", lists what that rules out; `tests/skills/test_claude_server_setup.py` fails on the forms its rows list), so a recipe change lands in the README only, unless it changes the symptoms that `setup.md`'s `## Authenticating` Desktop paragraphs route. If any step surfaced a wording gap in `## Rules` or another lockstepped section, re-run the lockstep grep from `AGENTS.md` across all five docs before merging — this does not apply to step 5's finding, where the `## Rules` wording is already correct and the gap is the host not honoring it. Then run Teardown.

**Teardown.** If you installed a test plugin or marketplace registration during this cycle, uninstall/remove it now. If you had a production `outsystems` marketplace/plugin before you started (per the prerequisite state capture above), re-add it from the source you noted and reinstall it. Restore your saved `claude_desktop_config.json`; if you noted that the file did not exist before you started, delete it rather than leaving the test's `outsystems` entry behind. Restart Claude Desktop so the restored state takes effect.

Record the outcome (verified, gap, or not applicable with reason) in the PR body.

### Kiro (Power)

Point a local registry file at your checkout (the registry-file alternative under README.md's "Install - Kiro Chat" section), restart Kiro, and run an OutSystems-related prompt in Kiro Chat. Verify the agent walks through the tenant prompt and OAuth flow on first use, and that the Power appears in Kiro's Powers UI.

### GitHub Copilot (VS Code, CLI, or Visual Studio)

Point your local GitHub Copilot installation at the `copilot/mcp.json` file (for VS Code / Visual Studio user config or Copilot CLI config), restart the application or reload the MCP servers, and run an OutSystems-related prompt end-to-end. Verify the agent completes a full task such as listing applications, starting an edit session, or publishing an app.

### Cursor App (Plugin)

Before you start, confirm `cursor/.cursor-plugin/plugin.json` and `.cursor-plugin/marketplace.json` carry the version you expect and match the Claude pair under [Versioning and Releases](#versioning-and-releases). An unbumped version risks leaving testers on previously installed content rather than on your branch.

1. For a Team/Enterprise plan, team admin imports the plugin to the Team Marketplace:
   - Temporarily set your branch as the default branch (or use the PR merge branch if available)
   - Dashboard → **Plugins** → **Team Marketplaces** → **Add Marketplace** → **Import from Repo**
   - Repo: `OutSystems/outsystems-mcp`, Branch: your test branch
   - Review the `outsystems` plugin and save it **Default On** — deliberately *not* Required, unlike the production guidance in `README.md` and `cursor/README.md`. Required is the right default for a released version; here you are pushing an unmerged branch at a live org marketplace, and Required would force it on everyone.
2. Individual user opens Cursor and asks anything OutSystems-related
3. Agent prompts for tenant hostname, configures `~/.cursor/mcp.json`, and completes OAuth
4. Verify the agent completes a full task such as listing applications, starting an edit session, or publishing an app

### Cursor CLI

Copy the `mcpServers.outsystems` block out of `cursor/mcp.json` — the block only, never the whole file, which opens with a `TEMPLATE ONLY - this is not your MCP config` comment that has no business inside a real config — into `~/.cursor/mcp.json` (global) or `.cursor/mcp.json` (project), under the `mcpServers` key and with no `type` field. Run:
1. `agent mcp list` to verify `outsystems` is registered
2. `agent mcp enable outsystems` if it shows "needs approval"
3. `agent mcp login outsystems` to trigger OAuth sign-in
4. Save `cursor/skills/outsystems/SKILL.md` to `AGENTS.md` in the test workspace root (that is the Cursor CLI instructions file of the test workspace, not this repository's own `AGENTS.md`). Nothing above creates it, and step 5 has nothing to verify without it.
5. Run an OutSystems-related prompt end-to-end in a new agent session. Verify the agent completes a full task such as listing applications, starting an edit session, or publishing an app. Also verify that `AGENTS.md` is properly loaded and the conventions are applied.

### M365 Copilot

Never applicable, because it does not support custom MCP servers, so neither the server nor the skill content reaches it.

### Generic harnesses

For changes to the root `SKILL.md`, fetch the raw file from GitHub the way Step 3 of the README's "Install - other AI assistants (best effort)" prompt does (the `https://raw.githubusercontent.com/OutSystems/outsystems-mcp/main/SKILL.md` URL, saved with any download tool) and confirm it parses as plain markdown and doesn't reference Claude-Code-specific, Kiro-specific, Copilot-specific, or Cursor-specific affordances.

## Code Standards

- **JSON manifests** (`marketplace.json`, `plugin.json`, `mcp.json`): two-space indent, trailing newline, sorted alphabetically only where it doesn't reorder a meaningful sequence (e.g. plugin entries in `marketplace.json` should keep listing order).
- **Markdown** (`SKILL.md`, skill files, `README.md`): one sentence per concept; prefer short paragraphs over deep heading nesting. Code fences need a language tag.
- **No internal references** in any file shipped to users: no stage hostnames, no internal Jira projects, no team-internal jargon. The repo is public — assume an external developer is reading.

## Versioning and Releases

This section is the one list of the files that carry the plugin version. The version lives in eleven files: seven versions in six manifests, and six header values in five files. They must stay in sync. The source of truth is `claude/.claude-plugin/plugin.json` → `version`. The `outsystems-design-to-app` Claude plugin shares it: it ships the design-to-app skill that the Cursor and Kiro plugins carry inside their `outsystems` plugin.

**Claude:**
- `claude/.claude-plugin/plugin.json` → `version`
- `design-to-app/.claude-plugin/plugin.json` → `version`
- `.claude-plugin/marketplace.json` → the `outsystems` and `outsystems-design-to-app` entries' `version`

**Cursor:**
- `cursor/.cursor-plugin/plugin.json` → `version`
- `.cursor-plugin/marketplace.json` → the `outsystems` entry's `version`

**Kiro:**
- `kiro/outsystems/plugin.json` → `version`

**Plugin version header** (`X-OutSystems-Plugin-Version`), as a literal value:
- `cursor/mcp.json` → `mcpServers.outsystems.headers` (the template, and the source of the Cursor CLI recipe)
- `cursor/skills/outsystems/SKILL.md` → the "Register the server" block, which the Cursor App and the Cursor CLI use
- `cursor/README.md` → the Cursor CLI block
- `kiro/outsystems/skills/outsystems/SKILL.md` → setup step 4
- `README.md` → Step 2 of the Kiro Chat recipe and Step 2 of the Cursor CLI prompt

The Claude plugin sends no header: it declares no server (see AGENTS.md, "The Claude plugin declares no MCP server"), and a literal value on the server's registration would change at each release, so Claude Code would ask every user to sign in again. The bump commit edits only the files in this list.

The Claude plugin, the Copilot recipes and the other copied-file recipes do not send the header. The value means a different thing on each harness:
- Kiro reports the version of the last setup or refresh. Its default engine sends the GET request on `/mcp` and the sign-in discovery requests without the header. Its POST requests carry it.
- Cursor reports the version of the last Cursor setup or refresh, App or CLI. A project `.cursor/mcp.json` entry can hide the global one.

Bump the six manifests and the six header values in a single commit using the `chore(plugin):` scope (e.g. `chore(plugin): bump version 0.5.0 -> 0.6.0`). `.github/tests/plugin-version-lockstep.test.sh` fails on drift, and on a file that carries the header but is not on this list. The `plugin-version.yml` workflow runs it on every pull request.

Each PR that changes shipped plugin content carries its own bump. Shipped plugin content is every file under `claude/`, `design-to-app/`, `cursor/` and `kiro/outsystems/`, the folders the four plugins install from. On a pull request, `plugin-version.yml` runs `.github/tests/plugin-version-bump.sh`. The check fails when the PR changes such a file and the version in `claude/.claude-plugin/plugin.json` is not higher than on the base branch, by SemVer precedence. The Copilot recipes, the root `SKILL.md` and `kiro/agents/` reach users as copied files, so a change to them needs no bump. If two open PRs bump to the same version, the second one to merge must bump again.

The same lockstep applies to the other shared manifest fields (`description`, `author`, `keywords`, `license`, `homepage`, `repository`, and `displayName` where the host supports it; the Claude manifest's `homepage` opens the `claude/` folder instead), and to the description in both `marketplace.json` entries. See AGENTS.md's "Manifest version lockstep" for the field-by-field rule. Kiro's own Powers-panel details view used to read the description and keywords from `kiro/outsystems/POWER.md`'s frontmatter; now that the file is gone, that panel shows an empty description and no keywords for this Power. That is a cost inside Kiro's own UI, not a doc gap here — see AGENTS.md's "Skill docs must stay in lockstep across hosts" section.

For Claude Code, `claude plugin update` compares the version in `claude/.claude-plugin/plugin.json`. Leave that one behind and users are told "already at the latest version" and never pull the new content, even after `claude plugin marketplace update`. The marketplace entry is what a user browses before installing, so keeping it in step matters for what a release advertises rather than for whether the update fires.

Cursor's resolution has not been verified the same way. Bump both Cursor manifests together and do not rely on one covering for the other.

Claude Desktop installs from the same manifest pair as Claude Code (root `.claude-plugin/marketplace.json` plus `claude/.claude-plugin/plugin.json`), but its in-place update resolution has not been verified either; when testing a bump on Desktop, uninstall and reinstall rather than trusting an update to have picked up new content (see the Claude Desktop testing section above).

Versioning follows [Semantic Versioning](https://semver.org/):

- **MAJOR** — breaking change to install instructions, file layout, or required harness version. 2.0.0 is one: the Claude plugin stopped declaring the MCP server, so each Claude Code user registers it with `claude mcp add`, and `outsystems-design-to-app` moved to a Claude plugin of its own.
- **MINOR** — new skill content, new workflows documented, new install path for an additional harness. An install-recipe change whose previous configuration keeps working is MINOR too (0.20.0 moved Claude Code from `claude mcp add` to the plugin's `tenant_hostname` option; entries written by the old recipe still load).
- **PATCH** — fixes and clarifications that don't change how a user installs or invokes the integration.

There is no automated release pipeline yet. After the version-bump commit lands on `main`, users pick up the change on their next `claude plugin install` or Claude Code auto-update, Claude Desktop plugin install or reinstall, Cursor Team Marketplace refresh, or Kiro Power re-fetch. Cursor and Kiro users then also run the refresh prompt in README.md, so that the plugin version header in their MCP config matches the new version.

The Claude plugin directory reads `claude/` on `main`, so a release there needs no step of its own in this repository: a new version reaches directory users once the directory's scan of `main` picks it up and it passes the directory's checks. Before merging a change to `claude/`, run the local checks in the Claude Code testing section above. The directory does not list the `outsystems-design-to-app` plugin.

### The `legacy-modernization` plugin

The second plugin in both marketplaces has a version of its own, independent of the `outsystems` one, and sends no header. The source of truth is `legacy-modernization/.claude-plugin/plugin.json` → `version`. The version lives in five places, which must stay in sync:
- `legacy-modernization/.claude-plugin/plugin.json` → `version`
- `legacy-modernization/.cursor-plugin/plugin.json` → `version`
- `legacy-modernization/skills/legacy-requirements-extraction/SKILL.md` → the "Plugin version of this copy" line, which the skill compares with the released version to tell the user when their copy is older
- the `legacy-modernization` entry of `.claude-plugin/marketplace.json` → `version`
- the `legacy-modernization` entry of `.cursor-plugin/marketplace.json` → `version`

`.github/tests/plugin-version-lockstep.test.sh` checks them against the source. A PR that changes a file under `legacy-modernization/` raises this version, not the `outsystems` one: `.github/tests/plugin-version-bump.sh` fails it otherwise. The same SemVer rules apply.

## License

By contributing, you agree that your contributions will be licensed under the [MIT License](LICENSE).
