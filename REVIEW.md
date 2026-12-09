# REVIEW.md

Review rules for this repository, for human reviewers and for review agents. A review agent reads this file as
authoritative, at the base branch of the change under review, and applies the severity each rule states. `AGENTS.md` and `CONTRIBUTING.md` hold how to make a change; this file adds
what a reviewer checks on a pull request and how hard to push. Recurring findings from this repository's own reviews are in
`.claude/review-patterns/<lens>/`. The critics in `.claude/agents/` are the CI review's contracts
(`.github/workflows/ai-review.yml`); they comment and block nothing, so a reviewer does not skip a check because they
cover it.

Severities: **MUST** names a harness, an input or a user that gets a wrong result; **SHOULD** is right today and
wrong after a plausible change; **COULD** changes nothing a user or an agent can observe.

The line below turns on a review agent's checks for text a model acts on (`agent-facing`). The other scopes
(`service`, `governance`, `counterparts`) do not fit this repository: it deploys nothing and keeps no governance
records.

Review scopes: agent-facing

## What this repository is, for a reviewer

- **Almost everything here is text a model acts on.** The skill docs, the agent and command files and the playbooks
  are instructions an LLM agent follows on a user's machine, often without a person reading them first. Review them
  like code: "the agent is told X, so it does Y, and the server or the harness does Z".
- **Every harness in `AGENTS.md`'s table loads it differently.** A sentence that works in Claude Code can be wrong in
  Claude Desktop, Kiro, Copilot or Cursor.
- **The MCP server ships separately.** It is deployed from another repository, ring by ring, on its own schedule.
  A skill doc that a user installs today talks to whatever server their tenant runs.
- **Most checks run only locally.** `CONTRIBUTING.md` (Testing) says no CI runs `.github/tests/run.sh`; CI runs the
  pytest suites, the platform-check test and the viewer suites only.

## Rules

### 1. Run the local suites against the current `main` (MUST when one fails)

Run `.github/tests/run.sh` at the PR head, and `.github/tests/plugin-version-bump.sh origin/main HEAD` after fetching
`main`. A version that was above `main` when the branch was cut can equal it by review time (#113: `main` reached
1.14.0 first, and the PR's own CI passed only because nothing in CI runs the bump check). Say in the review which
suites ran and which could not.

### 2. Behavioural text changes in all five skill docs (SHOULD; MUST for a `## Rules` bullet)

`AGENTS.md` ("Skill docs must stay in lockstep across hosts") is the rule and gives the grep that checks it. Count a
distinctive phrase of every changed behavioural sentence in the five docs, and report any count that is not what the
exceptions there allow. A bullet in `## Rules` that differs between hosts makes one harness's agent behave
differently from the others: **MUST**.

### 3. An instruction works on every harness that loads it (SHOULD)

Walk each changed instruction through the harnesses in `AGENTS.md`'s table that load that file. Patterns that broke
before: a "first call of the session" that Claude Desktop cannot make first (#108); an agent type referenced by its
bare name where the plugin namespaces it (`<plugin>:<agent>`, #109); a role that needs to list or search files with
the shell denied and no search tool in its tool list (#109); "poll 20 to 40 times" with no instruction on how to wait,
where a bare `sleep` is blocked (#109); a browser step on a `file://` page the browser tool blocks by default (#109).
Where the PR could not try a harness, it says so; the review asks for it rather than assuming.

### 4. Text about the server holds for servers that do not have the change yet (SHOULD)

A skill sentence that describes server behaviour (an argument it accepts, an error it returns, a tool it lists) is true
for the server the tenant runs, which may predate the server change it relies on. The PR names the server change and
says what an older server does with the new instruction (#108: an argument an older server refuses as unknown, while
the skill says "the server ignores an invalid value"). A sentence that is only true after a server release that has
not reached every ring needs a fallback, or the PR waits for the release.

### 5. The main `outsystems` skill wins (SHOULD)

`AGENTS.md` (The legacy-modernization plugin) makes the main skill the contract where a plugin's text differs. Plugin
agents, commands and playbooks that tell the agent to do what the main skill forbids or gates (feedback filed without
the user's consent, a publish or an app creation without confirmation, a different polling pace) are findings, even
when the plugin's text is older (#109).

### 6. Shipped scripts are run, not read (MUST when a check reports a pass it did not earn)

The plugins ship checkers and builders (`check_report_ids.py`, `check_pack.py`, `scaffold_pack.py`, the test evidence
pack's Node scripts, the viewers). Run them against crafted inputs: an empty or header-only table, a column in another
position, a tag inside a comment, a failing test marked as expected to fail. A check that reports a failure as a pass
is a **MUST** (#109: a `test.fail()` test whose body fails was reported as passed). One bad row that stops the whole
check and hides every other mismatch is a **SHOULD** (#115).

### 7. A pin test can fail (SHOULD)

The `.github/tests/*.test.sh` pins and the pytest suites exist to fail on drift. For each check a PR adds, name the
edit to the pinned file that it would miss: a second literal in a different shape, a value already proven equal by the
line before, a field the self-test never mutates (#108).

### 8. Frontmatter describes this plugin (SHOULD)

A skill's `description`, `compatibility` and `allowed-tools` describe what this repository's plugin does on the
harnesses it supports, not the upstream project the content came from (#109). `allowed-tools` names each MCP tool in
both forms `AGENTS.md` gives.

### 9. Public content (MUST)

`AGENTS.md` (The legacy-modernization plugin, Content) applies to every file: no customer, engagement, tenant, person
or internal-tool names, and no internal links. Examples use invented names. A disclosure note (what a harness sends,
what is logged) names every harness that does it (#108).

## Not findings here

- What `.github/tests/plugin-version-lockstep.test.sh`, the pytest suites, `skill-platform-check.test.sh` and the
  viewer suites already fail on in CI.
- Wording, tone and length of skill text, unless it is false, ambiguous between two actions, or missing what the agent
  needs to act.
