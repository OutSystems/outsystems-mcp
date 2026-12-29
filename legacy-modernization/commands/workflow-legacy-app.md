---
description: Migrate a legacy app to OutSystems via the Mentor MCP — agent → validator → design_qa → victory_lap → report, with the functional and design-fidelity gates. Out-of-app port of the named workflow.
argument-hint: spec paths + target app name (optional figma URL, tenant, run slug)
---

<!-- steps: agent, validator, design_qa, victory_lap, report -->
# /workflow-legacy-app

Same workflow id, **same node ids**, and same gate policy as `workflow-legacy-app` in
**`${CLAUDE_PLUGIN_ROOT}/app/lib/workflows.py`**. **That file is the source of truth: `Read` it first** and
follow each node's `instructions` and each gate's `instructions` as written — the
preamble's input contract, the item-granularity law, the checklist derivation and the
verdict accounting all live there and are not restated here. This command carries only
the delta for running **outside the app-generator chat UI**: no canvases, no in-process MCP
servers, and the six roles as real Claude Code subagents. Design on its own, with no
build, is `/generate-design-options`.

**Then `Read` the orchestrator's delegation rules** before preflight: the section
"Delegating: time budgets, approvals, secrets and test accounts" in
**`${CLAUDE_PLUGIN_ROOT}/app/prompts/agent.md`**. Apply it to every brief you write
here: the time budget on each `developer` and `tester` brief, the user's approvals
forwarded word for word, no secrets in briefs or reports, the early test-account
request, and what a partial `BuildReport` passes to the next `developer`.

**In the same file, also `Read` the section "Feedback to the OutSystems team"**, and follow
it instead of the main `outsystems` skill's feedback consent. Keep the `tooling_notes` of
every `BuildReport`, and never call `submit_feedback` during the run. Once `report` has
ended, ask the user once, as that section says: show the exact text, and send only what
they approve. With nothing worth reporting, don't ask.

If `${CLAUDE_PLUGIN_ROOT}` doesn't resolve (Cursor doesn't set it), `Glob` for
`**/legacy-modernization/app/lib/workflows.py`: first in your cwd, then under the host's plugin
directory (`~/.cursor/plugins`, `~/.claude/plugins`), since the plugin is usually
installed outside your cwd. Read every plugin file named here under the root you find.

## Limited availability

**Limited availability: check access first.** Legacy modernization isn't generally
available yet. Before anything else, sign in to the OutSystems MCP (see the plugin
README's [Authorize before you run](../README.md#authorize-before-you-run)) and read
its tool list. If `modernize_session_start` isn't listed, tell the user, word for
word: *"Legacy modernization is in limited availability and isn't enabled for your tenant yet. Contact OutSystems if you'd like access."* Then stop.

## User input

```text
$ARGUMENTS
```

Read it for: spec/analysis paths, the target `app_name` (or `app_key`), tenant hint,
`figma_url`, and a run slug for the report filenames. Pin anything missing from the
attached specs; if a required one can't be pinned, mark `agent` `failed` in the Progress
checklist, say exactly what to attach, and stop.

Also pin the **`extraction_id`**: the top-level field of the spec collection's
`manifest.json` (the folder is usually `generated-specs/<customer>/<extraction_id>/`). A
spec with none (a local CLI run, or one written by hand) still builds the same; only the
link and finish steps below are skipped.

## Preflight

0. **Frontier model recommended.** If this session is not already on the
   strongest model the harness offers, say so once and recommend switching
   before the first Mentor turn — mid-tier/fast models finish the workflow but
   cost more retries and cleanup. See the plugin README. Do not refuse to run
   on a cheaper model; just make the trade-off explicit.
1. **Discover the session's MCP servers and use those** — never register new ones.
   OutSystems Mentor missing → **stop** (nothing can be built). Figma missing with a
   `figma_url` in scope → ask for exports or mark `design_qa` skipped with the reason.
   Playwright missing → you cannot drive; checks become `NOT OBSERVABLE (tooling)`.
   When a server is missing, don't just stop silently — hand the user its install
   line. For OutSystems MCP, point at the plugin README section
   **If OutSystems MCP is not installed** (and
   https://github.com/OutSystems/outsystems-mcp). For the others: Figma is
   `https://mcp.figma.com/mcp`, and a Playwright MCP is
   `npx @playwright/mcp@latest` (needs Node; first run downloads browsers).
2. Authenticate on the user's OutSystems MCP before the first mentor call; on
   `AuthError`, re-auth once and retry.
3. Decide where run artifacts go — the user's project or a path they name. There is no
   Files tab: **print absolute paths**.
4. **Note when the generation starts, and start the run's Mentor log, once per run.**
   Only for a run whose `extraction_id` is pinned: a run without one will not record a
   finish (see the **Skip** rule in "Record that the generation finished"; its second
   condition, the app's `conversation_id`, is only known at the end, so it is checked
   there, not here), so it keeps no log and skips this step.
   **First look for a log to carry on, before you read the clock**: an unfinished
   `mentor-runs.log` of this spec, in the artifacts folder or named by a
   `mentor-runs.path` there, as "The Mentor log" below defines it. Found one: keep it
   as it is, even when the user did not ask to resume, and do not read the clock;
   `started_at` is its first line, read back; its `# also` lines name the extra logs
   to put back on the checklist, each under the path rule of "The Mentor log"; and
   your first reply says so, with that start. The one override is a user who asks to
   build afresh, whose log is replaced. Any other log is replaced too.
   **Otherwise this is a new run.** Run `date -u +%Y-%m-%dT%H:%M:%SZ` and keep the
   value as `started_at` in the Progress checklist. It comes from the clock: never
   reconstruct it later. With no way to read the clock on this host, keep no log at
   all: `mentor_log: n/a` on the checklist, and both Mentor figures stay out of the
   finish. Then start `mentor-runs.log`, with two header lines,
   `# started_at <that value>` and `# extraction_id <the pinned id>`, in the run's
   artifacts folder when its path fits the path rule of "The Mentor log", else in a
   folder of the run's own, with a `mentor-runs.path` pointer left in the artifacts
   folder.
   Either way, keep the log's absolute path as `mentor_log`, and give it to every
   `developer` you delegate to (see "Record that the generation finished").

## Substitution table (in-app name → here)

| In-app tool | Here |
|---|---|
| `mcp__plan__update_plan` / `get_plan` | **`TodoWrite`** — one todo per individually-identified item (requirement, rule, story, screen, entity, check), published *before* the work starts |
| `mcp__workflow__update_workflow` | the **Progress checklist** below, repeated in your reply on every step/gate transition |
| `mcp__preview__agent_browser` / `get_screenshot` / `set_viewport` | the user's **Playwright MCP**, bare names: `browser_navigate`, `browser_snapshot`, `browser_click`, `browser_type`, `browser_select_option`, `browser_take_screenshot`, `browser_resize`. `open <url>` is `browser_navigate`; `fill @eN <text>` is `browser_type`; `press Enter` is `browser_press_key` (`Enter`); `get url` / `get text` read a fresh `browser_snapshot`; `wait --text` is `browser_wait_for {text}`; `is visible` has no equivalent — check by re-reading a snapshot and stating the check + result |
| `mcp__preview__show_app` | no built-in canvas — **print the published URL**, and when this host has a canvas-equivalent surface (an IDE simple browser / preview panel, a browser MCP page, an artifact-publishing tool), **open the running app there too** so the user sees it without leaving the harness |
| `mcp__preview__show_file` | no built-in canvas — **print the absolute path** so the user can open it, and render the artifact on the host's canvas-equivalent when one exists (e.g. publish the report as an artifact page, or open it in the IDE preview) |
| `mcp__preview__render_pdf` | Playwright print-to-PDF, or local `mmdc`/`pandoc` via `Bash`; if neither exists, deliver the markdown and **say so** |
| `mcp__outsystems__*` | the user's own **OutSystems MCP** — discover at runtime, call **bare** names (for example `mentor_start_session`, `mentor_prompt`, `mentor_get_run`, `app_list`, `context_*`; publishing is whatever the catalog advertises), with the arguments each tool's own description gives |
| `mcp__figma__*` | the user's own **Figma MCP**, bare names (`get_design_context`, `get_metadata`, `get_variable_defs`, `use_figma`) |
| `mcp__extractor__*` | not part of this run. If specs are missing, run `/extract-requirements` first: it extracts through the **`modernize_*`** tools on the user's OutSystems MCP |

Never hunt for an `mcp__preview__*` / `mcp__plan__*` / `mcp__workflow__*` /
`mcp__extractor__*` tool — they exist only inside the app. When a
*substitute* is also missing: degrade and **tell the user**, never silently skip and
never report PASS for behaviour you could not drive.

## Roles: what this plugin actually ships

`agents/` carries **six** subagents — `planner`, `designer`, `developer`,
`reviewer`, `tester`, `reporter`. They are plugin-namespaced: launch each as
**`legacy-modernization:<role>`** (`Task(subagent_type: "legacy-modernization:planner")`);
the bare role name doesn't resolve. Every "`Task` the `<role>`" below means that name.

- **A role run inline is not its subagent.** An inline `reviewer` or `tester` has
  `Write`/`Edit`, so it is not the read-only gate: report that gate as **degraded**
  (inline, not read-only) in the checklist and the reports.
- **Delegate `planner` and `reporter` too.** If `Task(subagent_type:
  "legacy-modernization:planner")` or `"legacy-modernization:reporter"` fails to
  launch on your host, fall back to running that role
  **yourself on the main thread** from `app/prompts/planner.md` /
  `app/prompts/reporter.md` (`Read` them, apply the substitutions above) — and
  say which mode you used. Note `app/prompts/reporter.md` opens with "only when
  the user explicitly asks" — that's the ad-hoc-chat rule; in this workflow the
  `report` node **always** runs. The rest of that playbook applies unchanged.
- **Only `developer` writes app-run files** (`reviewer` and `tester` run with
  `Write`/`Edit` denied — that read-only-ness *is* the gate; `designer` may write
  ONLY its own design-mockup files in the code-mockup medium). So every report
  file (`progress-report-rev-<n>.md`, `design-qa-report-rev-<rev>.md`,
  `victory-lap-report-rev-<rev>.md`, the implementation report) is written by
  the role that owns it (`reporter`, or you) from the subagent's returned
  `handoff` block. Never grant the read-only gates write access to "fix" this.
- If a delegated `tester` reports it cannot reach `browser_*`, the tool was
  unavailable in that delegation context (the agent has no `tools:` allowlist —
  it inherits the session's) **or** the server is genuinely absent. Verify on
  the main thread: re-drive those checks yourself with `app/prompts/tester.md`
  applied inline; if the browser MCP truly isn't registered, record
  `NOT OBSERVABLE (tooling)` honestly and tell the user the install line. Say
  in the reports which of the two it was.
- **A subagent's completion message is a claim about its work, not evidence of
  it.** Before you act on a `handoff`, list the files it says it produced and
  confirm they exist at the paths given; for a scoring handoff (`reviewer`,
  `tester`), check a sample of its verdicts against the thing it scored. A
  handoff can read as successful while the files it names are missing or hold
  less than it claims: a populated report, an existing file and a file holding
  what was claimed are three different facts.

`<rev>` in every filename is the app's current published revision number.

## Approval before the first build

The `developer` stops before each app creation and each publish unless its brief
carries the user's approval for that change (`agents/developer.md`), and the main
`outsystems` skill doesn't count a generic "go ahead" as one. So before the first
`developer` dispatch, name to the user the app(s) the run will create (name, tenant)
and the publishes it will make (one per chunk, and one per fix loop, up to the
loop limit), and ask. Quote their answer in every `developer` brief. Ask again
before anything beyond it: another app, a rollback, publishing over a revision
someone else made. A run with nobody to ask stops at the first creation and says so.

## Steps — run in this order, keep these node ids

1. **`agent`** — build the app from the specs (+ design pack when Figma is in scope) via
   the Mentor flow. A supplied design (Figma or files) is built as given: no options and
   no design-selection pause; `design_qa` still scores it. The user saying to skip the design
   (no design, build straight away) skips it too: no `designer`, no pick and no pre-build
   design gate, and every screen builds on the app's own theme. With no design, `Task` the
   real roles: `designer` → design-selection pause for the
   user (no QA before the pick) → **mandatory pre-build design gate** on the **picked**
   option (`reviewer` for spec/screen coverage and UX principles, *and* `tester` for
   visual QA, looping fixes back to `designer`; code mockups go to them over
   localhost, see "Code mockups over localhost") →
   **`planner` (delegate; inline fallback)** → `developer` (**one at a time, never in parallel** —
   single tenant, one mentor session), then loop `reviewer`(app) → `tester`(app). This
   step owns all fixes: smoke it yourself before marking it done, and that includes ODC
   Code Quality: the `developer` analyses the revision it hands back
   (`code_quality_analysis_submit`, then `code_quality_analysis_request_status`) and fixes
   every finding in what the run built or changed, Critical and High first ("Code Quality before handoff" in
   `app/prompts/developer.md`). **Screens before rules:**
   when the `developer` hands back with every screen published and the rules pending, tell
   the user they can click through every screen and say what's wrong or missing, then
   delegate the rules without waiting, with whatever they sent.
   **Get a screen in front of the user early — the registry's `agent` node has the
   full rule; here is what it means with no canvases.** The chain above is a
   dependency order, not a queue: dispatch the **design-independent slice** (app
   create, the entities the data-model slice defines, their seed rows) to the
   `developer` while the pick and the design gate are still open, and have the
   `designer` cover only a **representative set** of screens per option so the pick
   arrives sooner — the rest of the chosen design is drawn while the build runs.
   Then **first screen first** (Skill `outsystems-app-build`, rule 3): the data
   model's publish comes first, then the first screen that opens and navigates, and
   every chunk after it publishes too. **Print the app URL the moment that first screen is live** — not at the end
   of the step — and open it on the host's canvas-equivalent as the substitution
   table describes. Step 2 is briefed with that URL; the user should have had it in
   hand long before.
2. **`validator`** — **read-only** scoring, clean context: `Task` a fresh `tester`
   briefed with only the **spec file paths** and the **app URL**. It reads every spec
   file itself, derives the combined checklist, publishes it via `TodoWrite` before the
   first `browser_navigate`, and drives each item. You compute `pass_rate_pct` from its
   `TestReport` and record it in the checklist. Then delegate `reporter` (inline
   fallback) in INTERMEDIATE mode for the **intermediate Implementation Report**
   `<AppName>-r<revision>-intermediate-report.md`, from that `TestReport` and the
   `BuildReport`: the final report itself, same skeleton, status vocabulary, spec ids,
   page-1 KPI cards and appendix Z, titled "… (intermediate, validator loop <n>)", its
   lead opening *"Intermediate report: the validator gate's scoring of revision <rev>;
   the final report is this one, made final."* (see "Intermediate reports" in
   `app/prompts/reporter.md`). When the input has a `requirements.json`, run the
   handover-docs skill's `check_report_ids.py <requirements.json> <that report> --figure`
   (`<requirements.json>` is `pinned_requirements.json` when one is pinned, the same
   inventory the Test Evidence Pack is built from; else the extraction's) with the same `--business-spec` / `--spec` arguments the reporter guide gives it, until
   it prints `OK`; its `REQS IMPLEMENTED AND TESTED X of N (P%)` line is the report's
   "REQs validated" card: the spec ids whose appendix-Z row answers
   Implemented Yes AND Tested Yes, over every expected spec id (NOT OBSERVABLE, FAIL,
   PARTIAL, NOT TESTED and unbuilt rows stay in it as not passing). Without a `requirements.json` there is no figure, and the gate
   keeps your `pass_rate_pct`. Render it and surface it the way the substitution table
   says for `render_pdf` and `show_file`. Write one on every validator pass, including each
   loop.
3. **`design_qa`** — **read-only** design-artifact scoring: `Task` `reviewer` with the
   claim tables + app URL (in the code-mockup medium, plus the mockups' localhost URLs:
   see "Code mockups over localhost" below), scoring via Skill **`outsystems-ui-exactness`** (claim files are the
   source of truth; screenshots are evidence). In the code-mockup medium the chosen
   option's mockup files are the design artifact — derive the claims from them and score
   the built app against them the same way. You write `design-qa-report-rev-<rev>.md`
   from its `ReviewReport`. When the user skipped the design, score each screen against the
   app's own theme instead (app-wide consistency and the component-detail checklist) and
   say so in the report. Otherwise, no design artifact in scope at all (no Figma AND no mockups)
   → `skipped` with the reason, and the design gate is skipped with it.
4. **`victory_lap`** — **always runs, pass or fail.** `Task` a fresh `tester` to re-drive
   the app screen by screen and re-check tenant state against the validator's checklist;
   you write `victory-lap-report-rev-<rev>.md` with what stands, what doesn't, and every
   discrepancy.
5. **`report`** — **always runs.** First write and run the **Test Evidence Pack**
   yourself (Skill `outsystems-test-evidence-pack`): scaffold it from
   `pinned_requirements.json` when one is pinned (the inventory the validator judged,
   Business Spec rules included; without a pin, the extraction's `requirements.json`),
   write one test per flow from the tester's `pack` entries (each
   keeping the entry's `test_id` as its `testId(...)` tag, unless another pack test
   already has that id: that test keeps it, and the new one takes the next free id
   `check_pack.py` prints) plus
   the signed-out `@ACCESS` checks, run `check_pack.py --requirements <that same file>`
   (never the extractor's when a pin exists) and `npm test`, and hand the
   reporter its `summary.json` and matrix (its section 5 names each requirement's tests
   by those test ids). Then delegate `reporter` (inline fallback):
   `<AppName>-r<revision>-report.md` is the **last intermediate report, made final**:
   copy it, drop the intermediate title suffix and lead line, keep its ids and statuses,
   and add the victory lap's findings and the evidence links. Its
   `check_report_ids.py --figure` line may not show fewer requirements implemented and tested than
   the intermediate report's: a status the victory lap overturns goes back through the
   `validator` gate (a loop, then a new intermediate report), never quietly into the final
   report. It keeps the shared 0–9 + A skeleton and the document
   family's look (the same as the Business Spec's): the page-1 KPI cards, the data-model
   diagrams, site map and (with two or more apps) app landscape drawn the way the spec
   draws them, the per-item requirements list in the fixed status vocabulary (tested? why
   not?), the pass-rate progression across any
   loops, gaps and next steps. Print its absolute path. A reporter that cannot produce
   the report (its handoff fails, or the file cannot be written) makes `report` `failed`
   on the checklist, with the reason said. Either way, then record that the generation
   finished (the section of that name, below).

## Code mockups over localhost

A Playwright MCP refuses `file://` pages unless it was started with
`--allow-unrestricted-file-access`, and neither the `designer` nor the `tester` can
start a server (no `Bash`, or read-only `Bash`). So in the code-mockup medium you serve
them: once the `designer` has written the options, run
`python3 -m http.server <port> --bind 127.0.0.1` in the background from the options
folder, and brief the `tester`, `reviewer` and any later `designer` round with
`http://127.0.0.1:<port>/<option>/<screen>.html` URLs instead of file paths. Stop it
when the run ends.

## Link the build to its extraction

Pass the pinned `extraction_id` in **every** `developer` brief. The developer links each
new `conversation_id` + `app_key` pair with **`modernize_generation_link`** as soon as it
has it, early in the build, so even an abandoned run is traced, and reports each pair's
outcome in its `mentor_conversations` (`link`). It lets a migration be traced end to end.

- **After each handoff** (delegated, or the inline fallback on a host without subagents),
  tally the `link` outcomes into `links`. For an entry the developer never sent (no
  `link`, or `skipped: tool missing`, since a delegation can lack a tool the main thread
  has), call the tool yourself once for that pair, bare name, same rules. Never repeat an
  `ok`, `error` or timeout: the call was made, and each one writes a line.
- **Best effort:** a missing tool (a tenant whose gateway or extractor does not serve it
  yet), an error or a timeout is noted in `links` and the run carries on. Retry once only
  on `service_unavailable`; never on a timeout or a named refusal such as `bad_id`, since
  each call writes a line.
- **Skip** when no `extraction_id` was pinned, or an entry has no `conversation_id`.

## Record that the generation finished

When `report` is `done` or `failed`, call **`modernize_generation_finish`** **once** for
the whole run, bare name. It records how the generation went, next to the link: when it
started and ended, how many of the spec's requirements were built, and how long Mentor
ran. No source, spec text, prompt, name or cost is sent. A run that failed early still ends here,
since the victory lap and the report always run; a report step that could not produce
the report is `failed` on the checklist and ends here too. A run with nothing to verify,
which stops without them, has no link and makes no call, but still closes the log
(below), so that no later run carries it on. You make this call, never a `developer`
you delegated to, whatever its brief names or leaves out, so one run never reports
twice. This command lists no tools of its own, so nothing here has to allow the tool; a
tenant that does not serve it yet does not list it, and the call is skipped.

| Argument | Where this run takes it from |
|---|---|
| `extraction_id` | The pinned id, the same one the links carry. |
| `app_key` | The app the run was asked to build: the one on the checklist's `app:` line. A run that built several apps still names that one, and the others are found through their links. When no single app was asked for, it is the first built app in `app_landscape`. |
| `conversation_id` | That app's latest Mentor conversation: the last `mentor_conversations` entry that carries its `app_key`. |
| `started_at` | The `started_at` noted in Preflight, unchanged: UTC, written like `2026-01-31T08:21:12Z`. |
| `requirements_total`, `requirements_implemented` | `N` and `X` from the **final** report's `REQS IMPLEMENTED AND TESTED X of N (P%)` line. `X` counts requirements implemented in full and tested PASS; a partly implemented one, or one that was not observed passing, does not count. No `requirements.json`, so no such line: leave both out. |
| `mentor_calls_total` | The count the add-up command (below) prints for the logs on the checklist's `mentor_log` line. |
| `mentor_execution_time_in_secs` | The seconds that same command prints. |
| `app_screens_total`, `app_tables_total`, `app_batch_processes_total`, `app_integrations_total`, `app_roles_total` | What was built, counted as "The size of what was built" (below) says. |

- **Every value except the three ids is optional.** Leave out what you do not know.
  Never guess one, and never send 0 for a value you do not know.
- **One call for the run**, whatever the number of conversations or apps: the figures
  are the whole run's.
- **Never send a cost.** The tool also takes a build tool's own AI cost. That argument
  is not for this harness: leave it out, do not estimate your AI spend, and do not send
  Mentor's cost either.
- **Call it when the report is written.** The end of the generation is the moment the
  call arrives, so do not leave it for later in the session.
- **Best effort, like the link.** Retry once only on `service_unavailable`. On
  `bad_value` the message names the argument: correct that value or leave it out, and
  call once more. Any other refusal (`bad_id`, `tenant_not_enabled`) or a timeout: skip,
  no retry, since a call that timed out may still have written its row. Tool not listed:
  skip. A failed call never fails a run, and an `ok` is never
  repeated. Note the outcome in `finish`, `recorded` or `skipped` with the reason, and
  the run is still done.
- **Skip** when no `extraction_id` was pinned, or the app has no `conversation_id`.

### The size of what was built

Five counts, over **every** app the run built, so the result can be read against the
size of the legacy application. Only the counts are sent, never a name.

- **Only when the tool takes them.** Look at the arguments `modernize_generation_finish`
  lists on this tenant. When `app_screens_total` is not one of them, skip this section:
  a tenant that does not know an argument refuses the whole call.
- **Count from the tenant's lists, not from memory** or from the plan. Per app, with
  `app` set to its key and `limit` 100, following `next_offset` until there is none:

| Count | Call | Leave out |
|---|---|---|
| Screens | `context_screens` | Rows whose `additionalData.uiFlowName` is `Common`: the app template's login, password recovery and profile |
| Tables | `context_entities` | Rows with `isStatic` true |
| Batch processes | `context_search`, `query` `*`, `search_type` `full-text`, `objects` `["timers"]` | Timers that only load starting data when the app is published, such as `BootstrapOrders` or `SeedStatusesOnPublish`. In doubt, count it |
| Integrations | `context_search`, the same with `objects` `["restIntegrations"]` | Rows whose `additionalData.restIntegrationTypeStr` is not `RestConsume` |
| Roles | `context_search`, the same with `objects` `["roles"]` | The row whose `key` is `ab2a6b39-1f30-4f20-a069-cf5d18b076f4`: the app template's role, the same key in every app, named `Template_WebApp` or after the app |

- **Leave out rows with `isReferenced` true** in all five: they belong to a library. A REST
  row does not carry the field; count it.
- **Integrations are consumed REST APIs only.** A connector or an external library is not
  counted, so 0 does not mean the app has no integrations.
- **Write the names you count, numbered, before you give a total**, or count with a
  command when the host saved a long result to a file. Do not estimate.
- **Add up over the apps, except roles.** An app is one entry, however many conversations
  built it. For roles, count the different names across all the apps, ignoring case: an
  `Admin` role in three apps is one.
- **All five or none.** When a list fails, stops part way, or an app you published comes
  back with no screens and no tables (its lists are not ready yet), leave all five out
  and say so in `finish`. A 0 is sent only when the lists were read and hold nothing.
- One attempt, once, after the report. It never holds up the call or fails the run.

### The Mentor log

Both Mentor figures come from the run's **Mentor log**, `mentor-runs.log`: two header
lines, `# started_at <the start>` and `# extraction_id <the extraction's id>`, then one
line per Mentor run, `<runId> <seconds>`, which the `developer` appends while building
(`app/prompts/developer.md`, "Time every Mentor run"). A host with no shell clock, or no
way to append to a file, keeps no log and leaves both figures out.

- **You start the log once**, in Preflight, when a new run starts. After that it is only
  appended to. A run that resumes keeps the log and reads its start back from the first
  line. Only an unfinished log of this run's spec can be carried on: its
  `# extraction_id` is this run's, its `# started_at` is less than 90 days old, and it
  has no `# finished_at` line. That is a generation of this spec nobody finished, maybe
  in a session that is gone, and replacing its log would report a shorter build with
  fewer runs than there were: carry it on, whether the user asked you to resume, its
  progress block is in the conversation, the log is simply there, or a
  `mentor-runs.path` in the folder names it, and say so in your first reply, with the
  start you read back, so that a user who meant a fresh build can ask for one. Any other
  log is replaced, whatever the user said or the conversation holds: one with a
  `# finished_at` line (reported already), one whose `# extraction_id` is another id or
  missing (another generation's, whose figures must not become this one's), one whose
  start is 90 days old or more (the tenant refuses such a start, and so old a build is
  not this one); and so is one the user asks to build afresh from.
- **The path rule.** A log's path goes into a shell command, so take one only when it is
  an absolute path made of letters, digits, `/`, `.`, `_` and `-`, with no `..` segment
  (one would lead out of the folder its prefix names), ends in `.log`, and sits under
  the run's own folder or a temp folder (`$TMPDIR`, `/tmp`), where a delegation's log
  can only be; anything else, a path a cloned project could have planted among them, is
  not a log of this run. Your own log's path follows the same rule, since you chose its
  folder: with an artifacts folder that does not fit it, keep the log in a folder that
  does, made for this run alone (`mktemp -d` under `$TMPDIR`, or under `/tmp` when
  `$TMPDIR` has a character the rule refuses), never a shared temp folder under a fixed
  name, which another run or another user could replace or plant; and leave a pointer
  where the log would have been, `mentor-runs.path`, one line with the log's absolute
  path, so that a run which resumes from that folder finds the log again. The pointer is
  read back under the same rule, and one whose target is gone (a temp folder is cleaned
  on a reboot) counts as no log, like a log that is missing.
- **Plain files of your own only.** A `mentor-runs.log` or `mentor-runs.path` that is
  not a plain file (a symlink, say, left in a cloned project) is never read, appended to
  or replaced: keep the log in a folder of the run's own instead, as for a folder that
  does not fit the path rule. Every other path the tally would read gets the same check
  before it is read, appended to or added up, whether a handoff returned it as
  `mentor_log` or a pointer or an `# also` line names it. Make the check a command, once
  per path, before anything reads it (`ls` and `awk` would follow a symlink):
  `[ -f "<path>" ] && [ ! -L "<path>" ] && [ -O "<path>" ] || echo "fails the check: <path>"`,
  a plain file, not a symlink, owned by you; a path that prints fails the check. For a
  pointer's or an `# also` line's target that means dropped, its lines counting for
  nothing; for a path a handoff returned it means a path you cannot take, below.
- **After each handoff, compare its `mentor_log` with the run's.** A handoff that names
  another file appended its runs there, because its brief missed the path. Add that path
  to the checklist's `mentor_log` line, so the tally reads it too, unless the line
  already has it: every path is on the line once, compared as absolute paths, or the
  tally would count that log twice. Append it to the run's own log as well, as a header
  line `# also <path>`, so that a session which resumes from the folder finds it again
  when the checklist is gone. Take such a path, returned or read back from an `# also`
  line, only when it passes the path rule and the check above. A handoff whose
  `mentor_log` is `n/a` (it could not time its runs) or missing, or a path you cannot
  take, timed runs the tally cannot read: leave **both** Mentor figures out of the call
  and say why in `finish`, as for a log that is missing on disk. A delegation that
  started no Mentor run returns the path it was given, and costs nothing.
- **Add the logs up once, when you make the call, and never per handoff.** Every
  `developer` delegation of the run, gate loops included, appended to them. With one
  quoted path per log of the run, the run's own first, in both places:
  `ls "<log>" "<other log>" >/dev/null && awk '/^#/ {next} NF {n++; if ($2 ~ /^[0-9]+$/) s += $2; else gap = 1} END {if (!n) print "empty"; else print n, (gap ? "incomplete" : s + 0)}' "<log>" "<other log>"`.
  A run with one log names one, a run with three names three. It prints the count and
  the seconds. `incomplete` in place of the seconds means a run was not timed: send the
  count and leave the seconds out. `empty` means nothing was tallied: leave both out,
  never 0. It prints nothing when one of the logs is not there (`ls` names it): the runs
  logged in it are unknown, so leave both out then too, and do not add up the rest.
- **Close the log when you have made the call, or decided to skip it:** append one line,
  `# finished_at <UTC time from the clock>`. A later run in this folder then knows the
  log is done with and starts its own. The run ends, and the call is made, whether it
  succeeded or failed. Close it the same way, without the call, when the user stops the
  run, or it stops early with nothing to verify, and you still get a word in. A run
  whose session dies leaves it open on purpose: the next run in that folder carries on
  with it, and reports the whole generation, its start and its Mentor runs included.

## Gates

Two gates, **separate counters**, both re-running the same step. Full text:
`_migration_gates()` in `app/lib/workflows.py`.

| Gate | After | Passes at | Re-runs | Max re-runs |
|---|---|---|---|---|
| Functional | `validator` | **≥95%** of the validator's combined checklist PASS **and** ≥95% "REQs implemented and tested" in the intermediate report | `agent` | **5** |
| Design fidelity | `design_qa` | **≥95%** of built screens PASS `outsystems-ui-exactness` claim scoring | `agent` | **5** |

- **The functional gate's pass rate is the LOWER of** your `pass_rate_pct` and the
  intermediate report's `REQS IMPLEMENTED AND TESTED` percentage (when the input has a
  `requirements.json`). So a report reading 5% can never follow a passed gate.
- Score by the file's verdict accounting — `PASS` only in the numerator, every expected
  item in the denominator: a `PARTIAL` is **never** rounded up, and `NOT OBSERVABLE`
  stays in as not passing, with its reason in the report.
- **Scope cuts are agreed with the user and logged when they are made.** An id leaves
  scope only with the user's yes, and only from that moment: write it to
  `scope-decisions.md` (id, one-line reason, who agreed, when) at the time, never after
  scoring. Out-of-scope ids stay in the denominator, so the report still counts every
  expected id, but each progress report states the gate's **reachable ceiling**: the
  share of ids still in scope. A ceiling under the threshold does not end the loops
  early: the 5 loops still run, and the gate ends `exhausted`, never `passed`.
- **Below the threshold with loops remaining you MUST loop back.** "Close enough",
  "effort already spent" and "diminishing returns" are workflow violations: the budget
  is exhausted only at `reruns_used` = 5.
- **A loop counts only once it is re-scored.** A loop is the `agent` re-run, its
  publish, then a fresh `validator` (or `design_qa`) scoring of the new revision.
  `reruns_used` goes up only then: a re-run nobody re-scored is not a loop.
- **The Test Evidence Pack checks the validator before the functional gate passes.**
  When a `validator` pass reaches the threshold, write and run the pack
  (`outsystems-test-evidence-pack`) on that revision before marking the gate `passed`.
  When a pack test fails on an id the validator scored PASS, read its trace: a trace
  that shows the app failing makes the id a FAIL, so re-score with it and loop if that
  drops the rate under the threshold; a trace that shows the test is wrong gets the test
  fixed (never weakened to pass) and re-run before the gate is scored. The `report` step
  re-runs the same pack.
- **Before each loopback:** (a) write `progress-report-rev-<reruns_used+1>.md` with the
  scored checklist, the pass rate, what failed and the scope of the re-run, and print its
  path; (b) set `agent: running` and the scorer back to `pending` in the checklist;
  (c) re-run `agent` scoped to **only** the failing items / claim ids.
- Fixes happen **only** inside the `agent` re-run — `validator` and `design_qa` never fix,
  edit, publish or start a mentor run.
- `reruns_used` starts at 0 and increments by exactly 1 per completed loop. After the
  **5th** completed loop, proceed with the residual gaps recorded in the reports.

## Progress tracking (no canvases here)

Two surfaces, both yours to maintain:

- **`TodoWrite`** replaces the Plan canvas and carries the granularity law — one todo per
  individually-identified thing, titled with its source id (`BR-07 — Overdue loans block
  new checkouts`). A bucket todo ("Implement the business rules", "Test the app") is a
  bug. Every check a scoring step is about to drive must be listed **before** it drives.
- **The Progress checklist** replaces the Workflow canvas. Re-emit this block in your
  reply on every transition:

```markdown
## /workflow-legacy-app progress
- run: ‹slug› | app: ‹app_name / app_key› | url: ‹published URL›
- started_at: ‹UTC time noted in Preflight› | mentor_log: ‹absolute path of mentor-runs.log, and any other log a handoff named›
- first_screen: ‹screen name @ HH:MM, or not yet› — the first publish the user could open
- figma: ‹url | none› | roles: ‹which of the six were delegated vs run inline›
- agent: pending|running|done|failed
- validator: pending|running|done|failed — pass_rate_pct=… reruns_used=…
- gate_functional: open|passed|exhausted
- design_qa: pending|running|done|failed|skipped — pass_rate_pct=… reruns_used=…
- gate_design: open|passed|exhausted|skipped
- victory_lap: pending|running|done
- report: pending|running|done|failed
- links: ‹n recorded› | skipped: ‹no extraction_id / tool missing / error / timeout›
- finish: pending | recorded | skipped: ‹no extraction_id / tool missing / error / timeout›
```

Never mark a gate `passed` without a measured `pass_rate_pct` meeting its threshold (or a
stated skip reason).

## Done when

`victory_lap` is `done` and `report` has ended (`done` with the report path printed, or
`failed` with the reason said), each gate is `passed`, `exhausted` with the residual gaps
recorded, or `skipped` with the reason, and `links` and `finish` are each recorded or
skipped with the reason.
