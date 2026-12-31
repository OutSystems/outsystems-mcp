# REVIEW.md

Review rules for this repository, for human reviewers and for review agents. A review agent reads this file as
authoritative, at the base branch of the change under review, and applies the severity each rule states. `AGENTS.md`
and `CONTRIBUTING.md` hold how to make a change; this file adds what a reviewer checks on a pull request and how hard
to push. Recurring findings from this repository's own reviews, with the cases behind each rule, are in
`.claude/review-patterns/<category>/` (`consistency`, `docs`, `test-quality`). The critics in `.claude/agents/` are
the CI review's contracts (`.github/workflows/ai-review.yml`); they comment and block nothing, so a reviewer does not
skip a check because they cover it.

Severities (a rule's own heading severity wins over these definitions): **MUST** names a harness, an input or a
user that gets a wrong result; **SHOULD** is right today and wrong after a plausible change; **COULD** changes nothing
a user or an agent can observe.

The line below is read by review agents that support review scopes; nothing in this repository reads it. It turns on
their checks for text a model acts on (`agent-facing`). The other scopes (`service`, `governance`, `counterparts`) do
not fit this repository: it deploys nothing and keeps no governance records.

Review scopes: agent-facing

## What this repository is, for a reviewer

- **Almost everything here is text a model acts on.** The skill docs, the agent and command files and the playbooks
  are instructions an LLM agent follows on a user's machine, often without a person reading them first. Review them
  like code: "the agent is told X, so it does Y, and the server or the harness does Z".
- **Every harness in `AGENTS.md`'s table loads it differently.** A sentence that works in Claude Code can be wrong in
  Claude Desktop, Kiro, Copilot or Cursor.
- **The MCP server ships separately.** It is hosted separately, on its own schedule. A skill doc that a user installs
  today talks to whatever server their tenant runs, which may be older than the server change the PR relies on.
- **Not every check runs in CI.** `CONTRIBUTING.md` (Testing) says which suites CI runs (the version check and the
  directory edition suite among them) and that no CI runs `.github/tests/run.sh` itself.

## Rules

### 1. Run the local suites against the current `main` (MUST when one fails)

Run `.github/tests/run.sh` at the PR head, and the suites `CONTRIBUTING.md` (Testing) names for the folders the PR
touches: the pytest and Node suites in `tests/skills` and `tests/viewer`, and the offline suites in
`tests/legacy-modernization` for the legacy-modernization skills' scripts (`AGENTS.md`, The legacy-modernization
plugin, Tests). `skills-tests.yml` runs them only for some
paths, so a PR that touches only `legacy-modernization/agents/`, `commands/` or `app/` gets none in CI, and a skipped
suite is not a pass. For the version check, fetch `pull/<n>/merge` and run `.github/tests/plugin-version-bump.sh
origin/main FETCH_HEAD`, as CI does on the merge checkout. GitHub refreshes that ref only when it recomputes
mergeability, and leaves it as it was when the PR has conflicts, so check that its first parent is the current
`origin/main` before trusting the result. A branch that is behind `main` is not failed for `main`'s own bump, and a
version that was above `main` when the branch was cut and equals it now is caught. CI runs the bump check on each push
to a pull request, but its result is for the base as of that run and nothing re-runs it when `main` moves, so the
local run is the current one. Say in the review which suites ran and which could not.

### 2. Behavioural text changes in all five skill docs (MUST if an agent acts differently; SHOULD for wording)

`AGENTS.md` ("Skill docs must stay in lockstep across hosts") is the rule and gives the grep that checks it. Run it with
both phrases it asks for (the sentence at 5 of 5, and the setup clause at 4 of 5, with the root `SKILL.md` at 0, as the
common case: count what the phrase really returns in each file, as `AGENTS.md` says), check the PR states both counts,
and report any count that is not what the exceptions there allow. A difference in `## Rules`,
`## Tools at a glance`, `### Caveats`, `## Workflows` or `## Feedback`, beyond the drifts and exceptions `AGENTS.md`
lists (the two wording drifts, setup recipes, host-specific affordances such as the Claude-only slash command and the
Kiro-only pacing bullets, and per-harness Authenticating, except the two sentences of its Reactive paragraph that limit the retry to an `AuthError` rejection and name `tenant_not_allowed`, which stay byte-identical across all five), that changes what one harness's agent does is a **MUST**; a
wording-only difference is a **SHOULD**.

### 3. An instruction works on every harness that loads it (SHOULD)

Walk each changed instruction through the harnesses in `AGENTS.md`'s table that load that file: the calls it makes,
the agent and tool names it uses, the tools its role has, how it waits. The cases that broke before are in
`.claude/review-patterns/consistency/instructions-on-every-harness.md`. Where the PR could not try a harness, it says
so; the review asks for it rather than assuming.

### 4. Text about the server holds for servers that do not have the change yet (SHOULD)

A skill sentence that describes server behaviour (an argument it accepts, an error it returns, a tool it lists) is
true for the server the tenant runs, which may predate the server change it relies on. The PR names the server change
and says what an older server does with the new instruction (an argument it refuses as unknown, for example). A
sentence that is only true after a server release that some tenants do not run yet needs a fallback, or the PR waits
for the release.

### 5. The main `outsystems` skill wins (SHOULD)

`AGENTS.md` (The legacy-modernization plugin) makes the main skill the contract where a plugin's text differs. Plugin
agents, commands and playbooks that tell the agent to do what the main skill forbids or gates (feedback filed without
the user's consent, a publish or an app creation without confirmation, a different polling pace) are findings, even
when the plugin's text is older.

### 6. Shipped scripts are run, not read (MUST when a check reports a pass it did not earn)

The plugins ship checkers and builders (`check_report_ids.py`, `check_pack.py`, `scaffold_pack.py`, the test evidence
pack's Node scripts). Run them against crafted inputs; the shapes that fooled them before are in
`.claude/review-patterns/test-quality/checks-that-cannot-fail.md`. A check that reports a failure as a pass is a
**MUST**. One bad row that stops the whole check and hides every other mismatch is a **SHOULD**. The viewers under
`viewer/` have their own suites in `tests/viewer`.

### 7. A pin test can fail (SHOULD)

The `.github/tests/skill-*.test.sh` and `spec_*.test.sh` pins on skill and lockstep text, and the pytest suites, exist
to fail on drift. For each check a PR adds, name the edit to the pinned file that it would miss. The other shell
suites test a script or a workflow step (`CONTRIBUTING.md`, Testing, separates them): for those, name an input that
must make the script or step fail, and check the test feeds it
(`.claude/review-patterns/test-quality/checks-that-cannot-fail.md` lists the shapes seen).

### 8. Frontmatter describes this plugin (SHOULD)

A skill's `description` and `compatibility` describe what this repository's plugin does on the harnesses it supports,
not the upstream project the content came from. The Beta skills declare no `allowed-tools` at all; the main skill docs
declare no MCP tools there and nothing beyond `Read`, `Grep`, `Glob` and `LS`. The agent files (`claude/agents/`,
`legacy-modernization/`) and the legacy-modernization skills (for example `legacy-requirements-extraction`) list their
MCP tools, each in both forms `AGENTS.md` gives.

### 9. Public content (MUST)

`AGENTS.md` (The legacy-modernization plugin, Content) applies to every file: no customer, engagement, tenant, person
or internal-tool names, and no internal links. Examples use invented names. A disclosure note (what a harness sends,
what is logged) names every harness that does it.

## Not findings here

- What the suites that ran on this PR already fail on (`CONTRIBUTING.md`, Testing, lists them, and which paths run
  them).
- Wording, tone and length of skill text, unless it is false, ambiguous between two actions, missing what the agent
  needs to act, or different between the five skill docs (rule 2).
