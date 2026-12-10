# REVIEW.md

Review rules for this repository, for human reviewers and for review agents. A review agent reads this file as
authoritative, at the base branch of the change under review, and applies the severity each rule states. `AGENTS.md`
and `CONTRIBUTING.md` hold how to make a change; this file adds what a reviewer checks on a pull request and how hard
to push. Recurring findings from this repository's own reviews, with the cases behind each rule, are in
`.claude/review-patterns/<category>/` (`consistency`, `docs`, `test-quality`). The critics in `.claude/agents/` are the CI review's contracts
(`.github/workflows/ai-review.yml`); they comment and block nothing, so a reviewer does not skip a check because they
cover it.

Severities (a rule's own heading severity wins over these definitions): **MUST** names a harness, an input or a
user that gets a wrong result; **SHOULD** is right today and
wrong after a plausible change; **COULD** changes nothing a user or an agent can observe.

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
- **The MCP server ships separately.** It is deployed from another repository, ring by ring, on its own schedule.
  A skill doc that a user installs today talks to whatever server their tenant runs.
- **Not every check runs in CI.** `CONTRIBUTING.md` (Testing) says which suites CI runs (the version check and the
  directory edition suite among them) and that no CI runs `.github/tests/run.sh` itself.

## Rules

### 1. Run the local suites against the current `main` (MUST when one fails)

Run `.github/tests/run.sh` at the PR head. For the version check, fetch `pull/<n>/merge` and run
`.github/tests/plugin-version-bump.sh origin/main FETCH_HEAD`, as CI does on the merge checkout: a branch that is
behind `main` is not failed for `main`'s own bump, and a version that was above `main` when the branch was cut and
equals it now is caught. CI runs the bump check on each push to a pull request, but its result is for the base as of
that run and nothing re-runs it when `main` moves, so the local run is the current one. Say in the review
which suites ran and which could not.

### 2. Behavioural text changes in all five skill docs (SHOULD; MUST for a `## Rules` bullet)

`AGENTS.md` ("Skill docs must stay in lockstep across hosts") is the rule and gives the grep that checks it. Count a
distinctive phrase of every changed behavioural sentence in the five docs, and report any count that is not what the
exceptions there allow. A bullet in `## Rules` that differs between hosts, beyond the two wording drifts `AGENTS.md`
lists, makes one harness's agent behave differently from the others: **MUST**.

### 3. An instruction works on every harness that loads it (SHOULD)

Walk each changed instruction through the harnesses in `AGENTS.md`'s table that load that file: the calls it makes,
the agent and tool names it uses, the tools its role has, how it waits. The cases that broke before are in
`.claude/review-patterns/consistency/instructions-on-every-harness.md`. Where the PR could not try a harness, it says
so; the review asks for it rather than assuming.

### 4. Text about the server holds for servers that do not have the change yet (SHOULD)

A skill sentence that describes server behaviour (an argument it accepts, an error it returns, a tool it lists) is true
for the server the tenant runs, which may predate the server change it relies on. The PR names the server change and
says what an older server does with the new instruction (an argument it refuses as unknown, for example). A sentence that is only true after a server release
that has not reached every ring needs a fallback, or the PR waits for the release.

### 5. The main `outsystems` skill wins (SHOULD)

`AGENTS.md` (The legacy-modernization plugin) makes the main skill the contract where a plugin's text differs. Plugin
agents, commands and playbooks that tell the agent to do what the main skill forbids or gates (feedback filed without
the user's consent, a publish or an app creation without confirmation, a different polling pace) are findings, even
when the plugin's text is older.

### 6. Shipped scripts are run, not read (MUST when a check reports a pass it did not earn)

The plugins ship checkers and builders (`check_report_ids.py`, `check_pack.py`, `scaffold_pack.py`, the test evidence
pack's Node scripts, the viewers). Run them against crafted inputs; the shapes that fooled them before are in
`.claude/review-patterns/test-quality/checks-that-cannot-fail.md`. A check that reports a failure as a pass is a
**MUST**. One bad row that stops the whole check and hides every other mismatch is a **SHOULD**.

### 7. A pin test can fail (SHOULD)

The `.github/tests/*.test.sh` pins and the pytest suites exist to fail on drift. For each check a PR adds, name the
edit to the pinned file that it would miss (`.claude/review-patterns/test-quality/checks-that-cannot-fail.md` lists the shapes seen).

### 8. Frontmatter describes this plugin (SHOULD)

A skill's `description` and `compatibility` describe what this repository's plugin does on the harnesses it supports,
not the upstream project the content came from. The Beta skills declare no `allowed-tools` at all; the main skill docs declare no MCP tools there and nothing
beyond `Read`, `Grep`, `Glob` and `LS`. The agent files (`claude/agents/`, `legacy-modernization/`) list their MCP
tools, each in both forms `AGENTS.md` gives.

### 9. Public content (MUST)

`AGENTS.md` (The legacy-modernization plugin, Content) applies to every file: no customer, engagement, tenant, person
or internal-tool names, and no internal links. Examples use invented names. A disclosure note (what a harness sends,
what is logged) names every harness that does it.

## Not findings here

- What the suites CI runs already fail on (`CONTRIBUTING.md`, Testing, lists them).
- Wording, tone and length of skill text, unless it is false, ambiguous between two actions, or missing what the agent
  needs to act.
