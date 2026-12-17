# OutSystems ODC Build Playbook — hard-won lessons

> Practical, battle-tested knowledge for building OutSystems apps on a live ODC
> tenant via the mentor flow. Written from real builds and migrations. Read this
> BEFORE starting a build — it will save multiple wasted mentor sessions and
> publish cycles.

---

## 0. The golden rules (read first)

1. **Minimize mentor sessions.** Every `mentor_start` is a new server-side
   sub-agent that re-loads the OML. Prefer to **resume the same session**
   (its id + the latest session token) for follow-ups in the
   same turn/flow. Start a FRESH session only when (a) the OML may have diverged
   (user published from ODC Studio in parallel), or (b) the previous session
   errored/wedged. **Run-based surface only** — the session-based surface has no
   session token; see §1 *Which surface am I on?* for the branch.
2. **One coherent change per mentor turn, but batch related sub-parts.** A single
   `mentor_start` can build several aggregates + widgets + wiring at once — it
   iterates internally (`applyModelApiCode` runs multiple times). Don't split
   "add 4 dropdowns" into 4 sessions. DO split unrelated features into slices so
   each publishes/tests independently.
   **The ceiling is ~5 plan-item-sized changes per turn**, where a change is one
   entity / screen / server action / timer — not each attribute. Past that the
   turn gets fragile: an all-in-one "add a library reference + instantiate the
   shell block + build the 8-item nav + add a user-lookup aggregate + re-parent
   every screen's content" turn wedges, while the same work as three turns
   (reference → shell+content → identity) all commits. **A library/reference add
   is model-heavy on its own — give it its OWN turn**, never bundled with a
   layout instantiation, a new aggregate, and a large widget re-parent.
   **On the session-based surface (`mentor_prompt`), go smaller for UI features: one
   feature per prompt.** Follow-up prompts in one loaded session do not re-load the OML, so the
   batching argument does not apply there. Field-proven on a register screen: one
   prompt carrying search + status filter + an extra column + progress bars +
   pagination + empty state + row click ran 17 min with no result. The same work as
   one prompt per feature landed each in 1–4 min, publishing every one or two.
   **But bundle the turns that rarely fail.** "One feature per prompt" is for
   screen features that wire widgets, aggregates and logic together. Every prompt
   also costs a round trip of about 4 min, so don't split work that seldom fails:
   - **Data model and sample data:** a slice's entities, attributes, static entities
     and FKs, and their rows (parents before children, §4), go in ONE prompt.
   - **Small, independent edits to one screen** (labels, column order, a style
     class, a default value) go in ONE prompt.

   Against the ~5-change ceiling, an entity with its attributes and its rows counts as
   one change; past ~5 entities, split the bundle. If a bundled turn fails or its run reads `not_found`, some of it may still
   have applied and even published, so check `app_info`'s revision before you resend:
   a newer revision means it landed, and sending it again would duplicate entities or
   timers. Re-read what was published (`context_entities` / `context_screens`), then
   send only what is still missing, as smaller prompts. Measured on one 10-conversation port: 809
   prompts at ~4 min each, 44% of active time spent waiting on Mentor.
3. **Publish every chunk** — one chunk → one publish → one drive-test, not a
   batch at the end and not "every couple". Each publish checkpoints work
   server-side; if a later run wedges or hits the max-conversation cap, you only
   lose the current chunk (unpublished in-session OML is gone). A publish
   covering several chunks also destroys your diagnostics: it reports them all
   done, and a failing drive-test can only tell you that *something* in the batch
   broke, not which edit did it. The drive-test covers what the chunk added; the screens it didn't change are
   re-checked by replaying their saved screen tests in one call (Skill
   `outsystems-test-evidence-pack`, "Screen tests during the build"), not by driving
   them again.
4. **Verify against the tenant, not your memory.** After a publish, confirm with
   `context_entities` / `context_screens` / `app_info` and a screenshot of what this
   chunk added or changed; for the rest, read the regression check at the top of the `publish_status` answer
   (where the host doesn't add one, replay the saved tests yourself: `npm run screens`).
   Self-reported "done" from a mentor run is not proof it deployed.
5. **Test by driving the running app** (`mcp__preview__agent_browser` in the app-generator chat UI, the Playwright MCP's `browser_*` elsewhere), not by trusting the build.
   "OML saved/published" ≠ "the feature works."
6. **Copy the reference implementation; don't infer it.** Before wiring an app
   into a shared library / design system / suite convention, spend **2–3
   read-only calls** on the apps that already consume it — `app_refs` (what they
   actually depend on), `context_themes` (how their theme inherits), and
   `context_search` / `context_screens` on one consumer's layouts (which chrome
   they actually use). Build the pattern they use, not the pattern you assume: a
   shared library can ship a block that **no consumer in the suite uses**.
   Three cheap reads beat four 10-minute wedge-prone turns. (Detail: the
   **outsystems-osui-idioms** skill.)

---

## 1. Mentor flow mechanics

### Which surface am I on? Read `tools/list` before the first call

**Two Mentor surfaces are live, and they share only the *name* `mentor_get_run`.**
Which one a tenant serves is not something you can infer — read the server's
`tools/list` and branch on what is actually there.

- **Run-based** (`mentor_start` → `publish_start`, carrying a
  session token): the loop below.
- **Session-based** (`mentor_start_session` → `mentor_prompt` → `mentor_get_run`
  polled to terminal → a `Publish` prompt → `mentor_close_session`): **no
  `mentor_start`, no `publish_start`, no `mentor_cancel`, no session token, and no
  create or load tool.** The session id is the handle, so there is nothing to copy
  verbatim and nothing to refresh. Apps are created and edited through
  `mentor_prompt` alone. How a prompt refers to an app and what a finished run reports
  are in the Mentor tools' own descriptions; read them rather than assuming argument or
  field names:
  - **New app:** a prompt that describes it (type, exact name, platform template),
    that refers to no app, because the app doesn't exist yet. See "Creating a new
    app on the session-based surface" below.
  - **The app's key** comes back in the finished run's result, with what the run
    did to each app it holds. Keep it.
  - **Existing app:** describe the change and refer to the app by its key. Don't
    load it first: Mentor loads an asset when it acts on it. Take the key from
    `app_list` / `app_info`. A run that should have changed the app and whose result
    doesn't report a change to it didn't act on it: say so before the next edit.
  - **Reload:** to replace the app the session holds with its latest published
    revision (say, after the user published a fix from ODC Studio), ask Mentor in a
    prompt to reload it. That discards the session's unpublished changes, so only do
    it when the user wants them gone.

  Refer to the app by its key in every `mentor_prompt`, the Publish prompt
  included. Put only the app you are building there, and name any other app the
  prompt refers to in the message text. A harness running several builders on one
  tenant also keys its per-app lock on it: a call naming two apps waits for every
  app's lock, so it can queue you behind builders on other apps. The prompt that
  creates a new app names none, and needs no lock. Two more traps:
  publishing takes **no environment** and goes to the session's connected dev
  environment, so "publish to a chosen environment" is not available on this
  surface; and a wedged prompt is cancelled with `mentor_cancel_prompt`, which
  cancels only the **current** run and leaves the session open.

**Publishing on the session-based surface.** `mentor_publish` is retired there: it
now fails with *"The mentor_publish tool is deprecated and is no longer available.
Use mentor_prompt with the message "Publish" instead."* (it may still be listed in
`tools/list`). Send the message `Publish` as its own `mentor_prompt`; that run's
events carry the publish acceptance (with the publication key) and then its success.
Poll `publish_status` with that key if you need the platform verdict, and `env_app`
for the live revision.

### Creating a new app on the session-based surface — pass the matching template

The session-based surface has **no `app_create`** and no create tool: you create
the app with a `mentor_prompt` that describes it. The run-based `app_create` cloned
the standard template for you. A prompt doesn't unless you ask: **name the platform
template to start from in the prompt** ("create a Reactive Web App named Orders from
the Template Web App"). On at least one ODC tenant (2026-10) a web app created without
its template could never be published. Its first `Publish` emitted a start then a
failure carrying only the asset key — no acceptance, no publication key, no error
code — so there was nothing for `publish_status` / `publish_logs` to read, and
`app_info` on the key 404'd because the app was never saved. The same create with the
template set published on the first try.

Check these on **this** tenant before creating:

1. **Template** — the platform's own starter for the asset type. Search `app_list` for
   the template name and confirm a row whose name matches **exactly** and whose asset
   type matches, then use that exact name in the prompt. Names and keys differ per
   tenant; don't copy one from another tenant, a transcript or this playbook. Don't
   pick by the revision's user or the description: every app Mentor creates has the
   same all-zero revision user, and a copy inherits the template's description.

   | Asset type | Template | Observed on one ODC tenant, 2026-10 |
   |---|---|---|
   | Web app | `Template Web App` — **required** | with it: cloned from the template, first publish succeeds. Without it: rejected, never saved |
   | Agent | `template_Agent` — **required**, see the `outsystems-agentic-app` skill | with it: cloned from the template, first publish succeeds |
   | Library | none | blank library, first publish succeeds |
   | Workflow | none | blank workflow is accepted, then fails the build (`OS-BEW-CODE-40001` TrueChange errors, `OS-DPL-42203`) because its Start node has no trigger ("Start process on must be set"). Set the trigger before the first publish; with one set it publishes |

   Mentor can also create mobile apps and libraries where mobile support is enabled.
   If no platform template matches a web app or agent, **stop and tell the user** — do
   not create one without it.
2. **Portfolio** — if the tenant's apps span more than one portfolio (`env_list`, the
   Development environment), ask the user which one the app belongs to and name it in
   the prompt: cross-app reuse only works inside one portfolio.
3. **Name** — search `app_list` for the name and make sure no app already has it. A
   taken name has shown up only at the first `Publish`, as the same silent publish
   failure with no publication key (verified 2026-10-08). Build into the existing app,
   or pick another name. A create rejected this way (no publication key) is never
   saved, so names stay unique (step 1 relies on that).
4. `mentor_start_session` → one `mentor_prompt` naming the type, the exact name and the
   template (none for a library or workflow), referring to no app. Poll to terminal and
   keep the new app's key from the result. If the creating run fails, times out or is cancelled, read that run's result for the new app's key before prompting again. Create again only when it names none; if it doesn't say, ask the user to check ODC Studio. One new app per session.

**When a first `Publish` fails, which case you're in decides the recovery.** Never
blind-retry a publish: a retry loop is how an app's deploy state gets corrupted.

- **A `WebApplication` you created WITHOUT its template, failing with no
  publication key** (a start, then a failure, nothing else): the platform never
  accepted the publication because the app came from the default template. Re-publishing
  can't change that. Close the session, look the template up, and create the app again
  with a prompt that names it. The broken app was never saved, so nothing needs cleaning up.
  This is the only case where recreating is the fix, and only once the name is
  confirmed free (step 3) — a taken name fails the same way, template or not.
- **There IS a publication key** (accepted, then failed): the build
  itself failed and the reason is readable. `publish_status` gives the
  `OS-*` code and detail, `publish_logs` the messages. Fix what they say in the same
  session (a blank `Workflow` lands here with TrueChange errors).
- **Anything else** — a templated app, or a `Library` / `Workflow`, failing with no
  publication key: don't recreate and don't retry. Keep the session (the build lives
  there) and report it to the user as a tenant-side problem. The empty publish failure is
  a known platform gap.

**Scope of what follows.** Everything in *The loop*, *Polling* and
*Honest-completion signals* below — and **golden rule 1 above** — is written for
the run-based surface: the token handling, `mentor_cancel`, and the `publish_start`
refusal semantics (`mentor_run_not_clean`, `not yet terminal-success`, the
trivial-turn recovery) all name tools the session-based surface does not have. The
rest of this playbook (§2 onward: DB migration, bootstrap, model-API sandbox
limits, screens, auth wiring, app-completeness defaults) is surface-independent —
it is about what to ask Mentor for, not which tool carries the ask.

**A tool description is not proof its inputs are obtainable.** On one ODC tenant
(2026-09) one tool still documented the run-based session-id + token
contract while that tenant exposed **no tool that returns a
token** — the two generations coexisted inside one server. Check
that something in the live catalogue actually *produces* an argument before you
plan a flow around it.

### The loop (run-based surface)

`mentor_start` → poll `mentor_get_run` until terminal (its terminal result carries the
refreshed session token and the validation outcome) → `publish_start` with that session
→ poll `publish_status` until terminal → `app_info` to resolve the running URL →
`mcp__preview__show_app` to open it in the canvas. Arguments and return fields are in
each tool's own description.

### Polling (run-based surface)
- Poll **terse** (without the event details, per the tool's description). Ask for
  the events only when you suspect a wedge or need the event stream — each
  event lands in your context and burns tokens.
- A current step of `applyModelApiCode` is the real work step. A substantial change
  (multiple aggregates + widgets + filter wiring) can sit here **several minutes**
  and iterate — you'll see repeated `applyModelApiCode` `tool_end` events with
  fresh timestamps. Repeated tool_ends with advancing timestamps = progressing,
  NOT wedged.
- **On the session surface new events are NOT progress.** `mentor_get_run`
  there streams rotating heartbeats (`"Thinking..."`, `"Working on it..."`,
  `"Analyzing your application..."`) every few seconds whether the turn
  is working or stuck, so a growing event stream tells you nothing. Elapsed time
  against the budget below is the only signal; successful one-feature turns showed
  the same heartbeat-only stream.
- **On the session surface, poll edit runs for the outcome only.** Not a `Publish`
  prompt: read its events to catch the publish acceptance (the only place its
  publication key for `publish_status` arrives) or the publish failure. For edit runs,
  don't read the events: they are token-sized chunks, each in an envelope ~20× its
  size (one 16 KB page held 955 bytes of text). The run's status and its terminal
  result (change attempted and applied, validation counts and first messages, error)
  are computed over the whole run, however few events you have read.
  - Poll with a cursor far past the end (`999999999`): the server clamps it and
    returns no events, about 200 bytes. The tool's description doesn't mention this.
    If the far cursor is rejected, pass the last `nextCursor`. Read only the status,
    result and error.
  - Skipping events cannot hide a validation error: the error count and first
    messages still arrive in the result.
  - Read events only when the run failed, when it reports validation errors, when a
    run still `working` after ~8 min might be looping, or once per conversation to keep
    its conversation id (re-read its first terminal run from `cursor: 0` on that first
    terminal poll and take the first event carrying it). Then read one page from
    `nextCursor − 100` (about one 16 KB page), or call `mentor_get_event` on a truncated
    event. Don't re-drain the whole stream.
  - A poll with no cursor won't replay what the far cursor skipped: after far-cursor
    polling, re-read with an explicit cursor (`0`, or `nextCursor − 100`), never by
    omitting it.
  - Events stay readable only while the server keeps the run: `mentor_close_session`
    drops the buffer at once, and a finished run can be purged within minutes
    (`mentor_get_run` then returns `not_found`). Read the result on the first terminal
    poll, and poll at least every 60 s.
  - A change that applied isn't necessarily clean; check the validation errors too.
- **Wedge signal — calibrate it, don't trip on 7 minutes.** Structural work
  (re-chroming a screen, re-parenting a widget tree, adopting a layout/shell)
  legitimately runs **8–12 min with long silent stretches**; "no events for ~6–7
  min" is NOT a wedge. Give a heavy turn to **~12–14 min** before you even
  consider cancelling, and cancel only if you also intend to **split the work
  smaller** — a bare retry of the same prompt just burns the same time again. A
  real wedge is the same step going nowhere far longer than that (e.g. a modal
  build with a confirmation dialog once wedged ~30 min). If wedged:
  `mentor_cancel` the run, then retry a **simpler** version of the same prompt
  (e.g. drop the confirmation dialog).
- **Cancelling is expensive and often wrong.** `mentor_cancel` itself takes >3
  min, a failed/cancelled turn commits **nothing**, and a run that was nearly
  done is pure waste. Cancels also race: a cancel issued against an
  already-succeeded run is a **no-op** — so re-poll the run after cancelling
  and read its real terminal status instead of assuming it wedged.
- The refreshed session token appears **only** in the terminal result
  on success. Pre-terminal polls never have it. You need it for `publish_start`
  and for resume turns.
- **Copy the token verbatim — never hand-transcribe it.** It's a JWT; retyping or
  abbreviating one character makes `publish_start` fail with
  `signature_invalid`, which reads like an expiry
  or a permissions problem and sends you debugging the wrong thing. Paste the
  exact string from the run's terminal result.
- **After a cancel, resume with your last SUCCESSFUL token**, not the one in the
  cancel payload — the cancel-payload token is rejected, while the pre-cancel
  session token still resumes the session fine.

### Waiting between polls (harness quirk; both surfaces)
- **The run status is the clock, not a timer.** A mentor run finishes on its own
  schedule (a one-item fix can take longer than a whole new screen), so a fixed
  long wait either polls too early or sleeps past the finish. With 80–230 s
  sleeps, most runs turn out to be already done at the first poll, and the time
  in between is idle.
- **Wait 15–30 s, then poll `mentor_get_run`; repeat until terminal.** The Bash
  tool blocks a foreground `sleep N` (alone or chained) but allows an until-loop,
  so wait with one:
  `Bash(command:"end=$((SECONDS+20)); until [ $SECONDS -ge $end ]; do sleep 2; done")`.
  Don't background a long `sleep` and then block on its output file: that waits
  for the timer, not the run.
- **Respect the poll interval a response suggests as a floor, not a target.**
  Never poll sooner than it says, and never sooner than 15 s:
  each poll is a model call that re-reads the whole conversation, so a 1 s loop
  burns calls without finishing the run faster.
- **One wait, then ONE poll.** Don't spin: re-polling before the wait elapses
  returns nothing new and costs a call.
- **Publishes work the same way:** wait 15–30 s between publish-status checks.

### Honest-completion signals (run-based surface; check on terminal success)
- `attempted_change:true` + `change_applied:true` = a model edit actually landed.
- `validation.error_count` must be 0 before you publish. If >0, read
  `first_messages`, fix in a follow-up mentor turn (resume same session).
- **A `succeeded` turn carrying `turn_error` did NOT finish cleanly** — even with
  `change_applied:true` and `error_count:0`, the session OML may hold only part of
  the change, so `publish_start` refuses it with `mentor_run_not_clean`. Do NOT try
  to publish it: re-run a focused turn that completes the work and publish THAT.
  (Field-proven: a shared menu/header edit ended `succeeded` with
  `turn_error: OS-AISA-50001` mid-exploration; splitting it into single-concern
  turns — repoint the nav links, then fix the header — each landed cleanly and
  published.)
- **After a CANCEL (or any non-success terminal), the session has no clean run to
  publish** — `publish_start` refuses with `mentor run is not yet terminal-success`.
  Publish is NOT broken and the session is NOT lost: a `cancelled`/`failed` turn
  simply committed nothing, so there is no terminal-success run to ship. Do not
  reflex-start a fresh `app_key` session over it. Instead run **one trivial,
  self-contained turn** to produce a clean terminal-success run — e.g. bump a
  one-line theme comment (`/* revNN <note> */`) — then `publish_start` that. If
  cancel is still in `cancelling` and resume is refused with `run_already_in_flight`,
  wait it out if you can; a new `app_key` session is the fallback only when you
  cannot wait (ui-recipes §0). (Field-proven: after cancelling a wedged chrome
  turn, publish refused with `not yet terminal-success`; a one-line theme-comment
  turn made the session publishable again.)

### Linking the build to its extraction (building from an extracted spec)

When the build starts from an extracted spec collection, report each Mentor
conversation and app pair once with `modernize_generation_link` (arguments per its
description), whatever command (or none) started the build:

- The extraction id: the one your brief carries, else the top-level `extraction_id` in
  the collection's `manifest.json`, copied verbatim. No such field, or no spec
  collection: don't call it, and never derive an id.
- The conversation id: the one on the run's `mentor_get_run` events.
  Polls skip events, so on the **first terminal poll** of a conversation's first run
  re-read that run's events once and take the first event carrying it. None found: no
  call, never a guess.
- The app: the one the run published or referenced.
- Call it on that first terminal poll and keep building: it only writes a log line.
  Once per pair; retry once only on `service_unavailable`, never on a timeout or a
  refusal such as `bad_id`. Tool not offered: skip. A failed link never stops a build.
- Report each pair in the BuildReport's `mentor_conversations` with its outcome as
  `link`: `ok`, `error: <code>` (a timeout is `error: timeout`) or `skipped: tool missing`.

### Recording that the generation finished (building from an extracted spec)

When a build that started from an extracted spec collection is done, report it **once**
with `modernize_generation_finish`, whatever command (or none) started the build. Whoever
drives the build makes the call: a command's orchestrator after its last step, or you
when the user asked you directly to build. A role that was delegated to never makes it,
whatever its brief names or leaves out, so one build never reports twice.

- **The three ids are the link's:** the same `extraction_id`, the `app_key` of the app
  the build was asked to make, and that app's latest `conversation_id`. No
  `extraction_id`, or no conversation or app: don't call it.
- `started_at`: when the generation started, in UTC, written like `2026-01-31T08:21:12Z`.
  Read it from the clock when a new build starts (`date -u +%Y-%m-%dT%H:%M:%SZ`) and keep
  it as the first line of the Mentor log (below); a build that resumes reads it back
  from that line instead of the clock; never work it out afterwards. The end
  is the moment the call arrives, so make the call when the work is done.
- `requirements_total` and `requirements_implemented`: `N` and `X` from the final
  Implementation Report's `REQS IMPLEMENTED AND TESTED X of N (P%)` line. `X` counts
  requirements implemented in full and tested PASS; a partly implemented one, or one
  that was not observed passing, does not count. No report with that
  line: leave both out.
- `mentor_calls_total` and `mentor_execution_time_in_secs`: how many Mentor runs the
  build started, and the seconds they spent running. Both come from the build's
  **Mentor log**, `mentor-runs.log`: two header lines, `# started_at <the start>` and
  `# extraction_id <the extraction's id>`, then one line per run, `<run id> <seconds>`,
  appended while building. Time a run from the call that starts it to the first poll
  that shows a terminal status, reading the clock both times (`date -u +%s`): wall
  clock, so up to one poll interval more than Mentor's own working time. A host with
  no shell clock, or no way to append to a file, keeps no log and leaves both figures
  out. A run that could not be timed gets `-` for its seconds. A run
  never waits for a person, so the time someone takes to answer is between two lines,
  never inside one.
- **Whoever drives the build starts the log once**, with those header lines, when a
  new build starts. After that it is only appended to. A build that resumes keeps the
  log and reads its start back from the first line. Only an unfinished log of this
  build's spec can be resumed: its `# extraction_id` is this build's, its
  `# started_at` is less than 90 days old, and it has no `# finished_at` line. That is
  a build of this spec nobody finished, maybe in a session that is gone, and replacing
  its log would report a shorter build with fewer runs than there were: carry it on,
  whether the user asked you to resume, its progress block is in the conversation, the
  log is simply there, or a `mentor-runs.path` in the folder names it (below), and say
  so in your first reply, with the start you read back, so that a user who meant a
  fresh build can ask for one. Any
  other log is replaced, whatever the user said or the
  conversation holds: one with a `# finished_at` line (reported already), one
  whose `# extraction_id` is another id or missing (another generation's, whose
  figures must not become this one's), one whose start is 90 days old or more (the
  tenant refuses such a start, and so old a build is not this one); and so is one the
  user asks to build afresh from. When you make this call, or decide to skip it, close the log: append
  `# finished_at <UTC time from the clock>` as its last line. The build ends, and the
  call is made, whether it succeeded or failed; a build the user stops, or one that
  stops early with nothing to verify, is closed the same way, without the call, when
  you still get a word in. Only a build whose
  session dies leaves its log open, and the next build in that folder carries on
  with it: the generation is the same one, so its start and its runs count.
- **Add the Mentor log up once, when you make this call**, never per delegation: every
  delegation of the build appends to the same file. Name every log the build wrote to,
  which is yours plus any other path a delegation returned as `mentor_log`, each path
  once, compared as absolute paths: the same log named twice would be counted twice.
  Write each such path into your own log too, as a header line `# also <path>`, when
  the delegation returns it, and read those lines back when you resume a build: the
  checklist that named them may be gone with the session, and a tally without them
  would be too low. A path read back passes the same rule as one just returned, below,
  or is dropped: the log sits in a folder others can write to. A
  returned path goes into a shell command, so take it only when it is an absolute path
  made of letters, digits, `/`, `.`, `_` and `-`, with no `..` segment (one would lead
  out of the folder its prefix names), ends in `.log`, and sits under the build's own
  folder or a temp folder (`$TMPDIR`, `/tmp`), where a delegation's log can only be;
  anything else, a path a cloned project could have planted among them, is not a log
  of this build. Your own log's path follows the same rule, since you chose
  its folder: with a folder that does not fit it, keep the log in one that does, made
  for this build alone (`mktemp -d` under `$TMPDIR`, or under `/tmp` when `$TMPDIR`
  has a character the rule refuses), never a shared temp folder under a fixed name,
  which another build or another user could replace or plant; and leave a pointer
  where the log would have been, `mentor-runs.path`, one line with the log's absolute
  path, so that a build which resumes from that folder finds the log again. The
  pointer is read back under the same path rule, and one whose target is gone (a temp
  folder is cleaned on a reboot) counts as no log, like a log that is missing. A
  `mentor-runs.log` or `mentor-runs.path` that is not a plain file (a symlink, say,
  left in a cloned project) is never read, appended to or replaced: keep the log in a
  folder of the build's own instead, as for a folder that does not fit the rule. Every
  other path the tally would read gets the same check before it is read, appended to
  or added up, whether a delegation returned it as `mentor_log` or a pointer or an
  `# also` line names it: one that is not a plain file of your own (a symlink, another
  user's file) fails the check, like a path that fails the rule. For a pointer's or an
  `# also` line's target that means dropped, its lines counting for nothing; for a path
  a delegation returned it means a path you cannot take, below. A
  delegation that returned `n/a` (it could not time its runs) or no
  `mentor_log` at all, or a path you cannot take, timed runs the tally cannot read:
  leave both figures out and say why, as for a log that is missing; one that started
  no run returns the path it was given. Make the check a command, once per path the
  tally would read, before anything reads it (`ls` and `awk` would follow a symlink):
  `[ -f "<path>" ] && [ ! -L "<path>" ] && [ -O "<path>" ] || echo "fails the check: <path>"`,
  a plain file, not a symlink, owned by you; a path that prints fails the check, above.
  Then:
  `ls "<log>" "<other log>" >/dev/null && awk '/^#/ {next} NF {n++; if ($2 ~ /^[0-9]+$/) s += $2; else gap = 1} END {if (!n) print "empty"; else print n, (gap ? "incomplete" : s + 0)}' "<log>" "<other log>"`,
  with one quoted path per log of the build, the build's own first, in both places:
  a build with one log names one, a build with three names three.
  It prints the count and the seconds. `incomplete` in place of the seconds means a run
  was not timed: send the count and leave the seconds out. `empty` means nothing was
  tallied: leave both out, never 0. It prints nothing when one of the logs is not
  there (`ls` names it): the runs logged in it are unknown, so leave both out then
  too, and do not add up the rest.
- **Never send a cost.** The tool also takes a build tool's own AI cost. That argument
  is not for this harness: leave it out, do not estimate your AI spend, and do not
  send Mentor's cost either.
- Every value except the three ids is optional. Leave out what you do not know. Never
  guess one, and never send 0 for a value you do not know.
- One call for the build, whatever the number of conversations or apps: the figures
  are the whole build's.
- Best effort: retry once only on `service_unavailable`. On `bad_value` the message
  names the argument: correct that value or leave it out, and call once more. Any other
  refusal (`bad_id`, `tenant_not_enabled`): skip, no retry. Tool not offered: skip. A
  failed call never fails a build, and an `ok` is never repeated.

---

## 2. Publish gotchas

- **`no_changes_detected:true` is an unreliable heuristic** — it misfires on
  nearly every publish in an actively-edited app. Do NOT trust it to mean "nothing
  deployed." Confirm a real deploy via a fresh `buildKey` / `deploymentDateTime`
  on `app_info`, or by checking the actual inventory/behavior changed.
- On publish failure: `publish_logs` on the publication for the error code.
- **Two-editor collision:** if the user edits/publishes from ODC Studio while you
  hold a mentor session, your session's OML is now stale. Publishing from it will
  **clobber** their changes. Start a FRESH session (loads current tenant state)
  before editing again.
- **A library must be RELEASED before it can be located.** A newly created (or
  updated) **library** is NOT discoverable — not by a consumer's dependency picker,
  not via public-element search (`context_search`) — until a version of it has been
  **released**; publishing the library alone does not expose it. **Mentor can release
  it**: once the library's publish is terminal-success, send Mentor the prompt
  `Release the library` in the **same session** the way you send any prompt on your
  surface (a `mentor_prompt` referencing the library on the session-based surface; the
  usual fresh-context resume of `mentor_start` on the run-based one), and poll
  `mentor_get_run` to terminal. **That terminal success is the signal**; then make
  **one** check, the same for a new or an updated library: the library's new or
  changed public elements show up in `context_search`. If the change touched no public
  element (only action bodies changed), skip that check: the terminal success then
  **counts as the confirmation** (a consumer has no new element to see either), and
  tell the user the release wasn't independently confirmed. Finding
  the library itself proves nothing (`app_list` lists created-but-unreleased libraries
  too, and an updated one already has an older version released). Search can lag a
  release slightly: if the check is empty, wait about a minute and look once more (the
  only re-look). If the run fails, Mentor says it can't release, or the check is still
  empty (or shows only the old elements), **fall back**: ask the user to release it in
  the ODC Portal (the library's **Release** action) and say why. No retry loop. Only
  once the release is confirmed (by the check, or by the terminal success when nothing
  public changed) locate/reference it from a consumer. When a library you just built can't be
  found — or a consumer can't see its public elements — a missing release is almost
  always why; release it rather than retrying discovery or assuming the build failed.
  If the session that built it is gone, start a Mentor session on the library and
  send the release prompt there: on the session-based surface `mentor_start_session`,
  then the `mentor_prompt` "Release the library" with the library's key (from
  `app_info` or `app_list`), polled to terminal. If the run's result doesn't report a
  change to the library, Mentor didn't act on it: fall back to the ODC
  Portal and say why. On the run-based surface, `mentor_start` on the library with the
  prompt "Release the library".

---

## 3. Database migration constraints (THE big time-sinks)

When changing an **existing attribute's type** on an entity that already has data:

- **`OS-DPL-50204` / `OS-RDBE-GEN-40902`** — non-convertible in-place type change
  (e.g. Text → Boolean, or Text → DateTime) when rows exist. The platform refuses
  the automatic conversion.
- **`OS-DPL-RDBS-40020`** — you **cannot drop an attribute and redeploy a new one
  under the same name** in a way the migrator accepts. Drop+recreate-same-name
  fails.
- **The reliable fix: RENAME to a fresh attribute name** with the desired type
  (e.g. `ModifiedOn` (Text) → new `ModifiedDate` (Date Time); `UseYn` (Text) →
  new `IsActive` (Boolean)). Fresh names sidestep both errors. Update all
  references (aggregates, expressions, forms) to the new attribute.
- **Corollary:** get attribute **types right the first time** when creating an
  entity, especially before loading data. Fixing types after data exists costs a
  rename + a full reference sweep.

---

## 4. Bootstrap / seed data (the "When Published" timer pattern)

The seed runs with no user, so it is never sign-in gated: write through the entity
actions, not through a gated screen action (**outsystems-auth-and-deploy** §4a,
exemption 3).

### What to ask mentor for
- **The rows, per entity** (a table each, every populated column filled), a child
  naming its parent by the parent's natural key, never by an Id.
- **Two requirements:** the rows are there as soon as the app is published, and a
  later publish doesn't add them twice. For rows users may already have added, ask
  for "only the ones that aren't in the app yet" and name the key.
- **Not the implementation.** No action or timer names, no timer per entity, no
  guards, Create chains, JSON, loops or model-API calls: how to build it is mentor's
  call, it loads the rows fine from the request alone, and a recipe in the request
  overrides whatever mentor would have chosen. Per-entity timers run in parallel at
  publish, so a child's can fire before its parent's rows exist.
- **One row per record.** Seed each logical record as its own inserted row —
  never comma-join multiple values or records into a single cell (a
  CSV-in-a-cell can't be filtered, sorted, counted or joined, and fails
  validation of the rules/journeys that depend on it).

### ODC "Bootstrap Data from Excel"
- ODC Studio's **"Create Action to Bootstrap Data from Excel"** generates a
  `Bootstrap<Entity>` action from an uploaded `.xlsx` (the resource is embedded).
- **The generated bootstrap is GUARDED to load only into an EMPTY table.** If the
  table has ANY rows (even 2 test rows), the timer **skips** and loads 0.
  - Symptom: timer run is fast (~110ms = skip) vs slow (~1000ms+ = actually
    inserting). Loaded-count stays at the pre-existing rows.
  - Fix to force a reload: **clear the entity first** (delete all rows), then
    re-publish so the When-Published timer sees an empty table.
- **Excel column types must MATCH the entity attribute types**, or the load
  throws at runtime. Classic failure: `"String '' was not recognized as a valid
  DateTime"` = the Excel column is text/blank but the attribute is Date/DateTime.
  ODC auto-infers the Excel column type; align both sides.
- **This is the DESIGN-TIME path only — it is not "import from Excel".** It needs
  a developer, an OML edit and a republish, and it refuses any table that already
  holds rows. When the requirement is an **end user** loading their own
  spreadsheet at RUNTIME (prompted, not a default — §14), that is a different
  build entirely — **outsystems-ui-recipes §18** owns it end to end; do not restate
  its mechanics here. Do not answer a runtime-import ask with a bootstrap + timer:
  they solve different problems and an app usually wants both.

### Generating a typed .xlsx with Python stdlib (no libs)
When you must produce a load file with real typed cells (dates, booleans):
- Build the xlsx by hand with `zipfile` + XML (`xl/worksheets/sheet1.xml`,
  `sharedStrings` or inline strings, `styles.xml`).
- **Text columns:** number format `@` (text) so IDs like `001Z001001` keep
  leading zeros; use inline strings.
- **Date cells:** write the numeric **serial** (days since epoch **1899-12-30**)
  and apply a date style (`numFmt` e.g. `yyyy-mm-dd`). Formula:
  `serial = (date - date(1899,12,30)).days`.
- **Boolean cells:** cell type `t="b"`, value `1`/`0`.
- Header row = the exact attribute names the bootstrap expects.

### Adding a FILTERED attribute after seeding — the skip guard won't backfill it
The idempotent guard above (load only into an empty table / skip-if-rows-exist)
means that when you later **add a new attribute** to an already-seeded entity, the
bootstrap **never runs again** and existing rows keep the attribute's DEFAULT
value. If a screen aggregate now **filters on that new attribute**, the filter
sees only defaults and the list is wrong (typically empty or unchanged), even
though the attribute and the filter are correct.
- Symptom: a queue that should show N rows shows 0 (or all rows unchanged), and
  re-publishing/re-seeding does nothing because the table isn't empty.
- **Fix: a dedicated When-Published REPAIR action** (e.g. `Repair<Attr>`) that
  **UPDATEs existing rows** to set the new attribute — an UPDATE, not an INSERT —
  kept idempotent (guard on the attribute's current value so re-publishing is
  safe). It co-exists with the insert-only `Bootstrap<Entity>`; both stay wired.
  Field-proven: adding a `PendingFiatApproval` flag to an already-seeded queue
  entity left every existing row `False`, so the approval queue was empty until a
  `RepairPendingFiatApproval` When-Published action backfilled the flag.

### When-Published timers are ASYNC — wait before concluding the seed failed
The timers fire **after** `publish_status` reports success — typically ~15–60s
later, and in parallel — so a screen navigated to the instant the publish returns
can show an empty or half-seeded table. That is timing, not a broken seed: wait a
beat and **re-navigate / `RefreshData`** before diagnosing. Only once the timers
have had time to run is an empty table real evidence of a seed problem.

### A When-Published timer that used up its retries never runs again — rename it
A timer whose action throws is retried (3 attempts) and then marked failed. **Later
publishes do NOT re-run it**, even after you fix the action, while every other
When-Published timer fires as usual. So "I fixed the seed and republished" can leave
the data unchanged with no new log line. After correcting the action, **create a
NEW timer under a new name** (`<Seed>V2OnPublish`) pointing at it, delete the old
one, and confirm the run by an `app_logs` line the action writes (a count, e.g.
`SeedX: created=12`). Field-proven three times on one app (a code-table seed, a
structure seed, a recode): each fix only ran once it had a fresh timer.

### Repair/backfill actions: guard the lookup, and mind 0-based `Substr`
- **`OS-BERT-60406` "<Entity> with key '0' was not updated"** = the action called
  `Update<Entity>` with a record whose Id is 0, because the lookup that should have
  loaded it found nothing (wrong business key, row not seeded yet). Load the record
  first (aggregate by its key), **skip when the aggregate is empty**, and update the
  fetched record. Inside a timer it aborts the whole action and its transaction.
- **OutSystems `Substr` is 0-based** (`Substr(x, 0, 60)` keeps the first 60
  characters). Mentor wrote `Substr(x, 1, 60)` in a seed and every seeded comment
  lost its first letter.
- **Never lower a stored total to the count of its sample children.** Seeded
  detail rows are usually only a sample of what a summary row claims; a repair that
  sets `Count = count(children)` silently cut five correct totals (7 → 2). Only
  raise such a total, or ask which side is wrong before writing.

### SQL seeds: never insert generated Ids
This applies to **advanced-SQL seeds of auto-number entities only**.
`Create<Entity>` on an auto-number entity ignores the Id you pass, so Create-based
seeds are not affected. An SQL `INSERT … SELECT` (or `INSERT … VALUES`) that
**lists a generated Id column** writes the values but does not advance the
entity's identity sequence, so the first real `Create<Entity>` from the UI fails
with `23505` duplicate key on the Id.
- **Never list a generated (auto-number) Id column in the INSERT**; let the
  database assign it.
- **Assigned Ids are the exception: supply them.** When an entity's Id is not
  auto-number but assigned, such as a shared-key extension whose Id reuses its
  parent's Id (§5, "Extend a shared entity"), the seed must supply that Id,
  looked up from the parent by business key. Omitting it cannot create the
  relationship, and there is no sequence to resync.
- **Look rows up by business key**, not by an Id you assumed (children find their
  parent with a join or subquery on the natural key).
- **An explicit generated-Id insert already ran?** Resync the sequence to the table's
  `MAX(Id)` (PostgreSQL `setval(pg_get_serial_sequence(…), (SELECT MAX(…)))`) in a
  one-off advanced-SQL action, then confirm with a create from the UI.

---

## 5. Entity design

- **Flat single entity vs normalized (FK):** for a data-display/migration app
  where the goal is "show the ~600 source rows in a table," a **single flat
  entity** (all columns as attributes) is far simpler than a normalized model
  with FK lookups — no join aggregates, no lookup bootstraps, trivial Excel load.
  Choose it when the source data is denormalized/constant in the "dimension"
  columns anyway.
- **Multi-valued data = individual rows, never comma-lists.** The flat-entity
  shortcut above is about denormalized *columns*; it is never a license to
  pack multiple logical records into one cell. A record that owns a list
  (tags, members, line items) gets a child or M:N join entity with ONE ROW
  PER VALUE and an FK back to the parent — a comma-separated list in a single
  attribute can't be filtered, sorted, counted or joined, and is a modeling
  FAIL at validation.
- Deleting a legacy model: verify entity-by-entity via a **fresh**
  `context_entities` (the tool result can be **cached/stale** — a fresh mentor
  session or `app_info` confirms the true deployed inventory). Don't trust one
  stale read showing ghosts of deleted entities.

### Reusing an entity across apps (discover before you create)

- **Survey the tenant BEFORE modelling a new entity.** `context_entities`
  (tenant-wide, including library- / connector- / other-app-exposed entities, not
  only the app's own) for one you can reuse or extend — or to judge
  whether a new entity is even warranted — instead of reflexively creating one.
  Standing user preference: reuse/extend first, create new only when nothing
  fits. Spinning up a parallel `Player` / `Customer` / `Order` when the tenant
  already exposes an equivalent is duplicated data and duplicated maintenance.
- **To share an entity across apps, expose it Public in the PRODUCER, then
  reference it from the CONSUMER — there is no library route.** ODC libraries
  **cannot hold regular (business-data) entities**; static entities (fixed
  lookup lists) are allowed. So cross-app data sharing is app-to-app, not via a
  library:
  1. In the owning app, set the entity's **Public / Expose** property true (tell
     mentor: *"make the `<Entity>` entity Public/exposed"*) and **publish** it —
     an unpublished exposure is not visible to consumers.
  2. In the consuming app, **add the producer app as a dependency and reference
     the entity** — a model-heavy step, so give it its OWN mentor turn: *"add a
     reference to the public `<Entity>` entity exposed by `<ProducerApp>`; do NOT
     create a new one."* Then aggregate/query it like a local entity.
  Verify the exposure with `context_entities` on the producer (the entity is public),
  and confirm the reuse by driving a consumer screen that reads the rows.
- **Same portfolio only.** In a multi-portfolio org, an app's public elements
  (entities and service actions) are reusable **only inside that portfolio** —
  a consumer in another portfolio cannot reference the entity at all, and the
  add-reference list simply won't show it. Across portfolios the data-owning app
  must expose a **REST API** the other app consumes (libraries cross portfolios,
  but they can't hold regular (business-data) entities, only static ones, so
  they're the route for logic, not data). So
  check the producer and consumer are in the same portfolio before promising
  direct reuse; if they aren't, say so and plan the REST hop.
- **A consumed (referenced) entity is ALWAYS READ-ONLY — there is no write
  exposure to switch on.** The consumer can query and display it but can never
  Create/Update/Delete it, and ODC has no "expose read-only = No" flag to flip
  (that's O11). If the consumer must write, the PRODUCER wraps its server action
  in a **service action** and exposes that (cross-portfolio: the REST API above);
  the consumer calls it. Say this out loud rather than silently shipping a
  read-only reuse when the user expected edits.

### Building a suite of apps at the same time (decide ownership first)

When several apps of one suite are built at once (by other agents, or by
teammates in ODC Studio), the survey above is not enough. Each builder surveys,
finds nothing yet, and creates its own `Customer`. Seen in practice: two apps
built side by side, each told only "you'll need customers", shipped two
`Customer` entities. On the rerun, one app was named the owner up front, and
the other referenced it and shipped none.

- **Name one owner app per shared entity before the first model turn.** Write
  down, per app, what it owns and what it references. An entity two apps need
  belongs to exactly one of them; if the plan leaves it ambiguous, settle it
  with whoever is building the other app before modelling, not after.
- **The owner goes first on the shared part.** It creates the entity, exposes it
  Public and publishes. In the meantime a consumer builds only what doesn't
  depend on the shared entity: its own entities without any attribute that
  points at it (an `Order` without its `CustomerId`), the seed rows that don't
  need its ids, and the screens that don't read it. Once
  `context_entities` on the owner shows the entity public, the consumer adds the
  reference, then the attributes that point at it, then the seed rows that use
  them. The same applies to rule 6, "First screen first": a consumer's opening
  chunk (entity, seed rows, screen) uses one of its own entities and leaves out
  anything that needs the shared one. Referencing before the exposure is
  published fails, and "it isn't there yet, I'll make my own" is how the
  duplicate happens.
- **Survey again right before you create, not only at the start.** Someone may
  have published the entity since your first look. Re-run `context_entities` on
  the tenant immediately before a turn that creates a suite-wide noun
  (`Customer`, `Product`, `Employee`, ...), as a fresh read: the result can be
  cached, and a just-published entity is exactly what a stale read misses. If it
  still doesn't show, confirm with `app_info` on the owner before creating.
- **The rules above still apply.** Owner and consumers in one portfolio
  reference the entity directly; across portfolios the owner exposes a REST API
  instead. A consumer that writes calls the owner's exposed service action; the
  referenced entity stays read-only.
- **Found a duplicate anyway? Don't keep both.** Pick the owner, then fold the
  copy into it with expand/contract, so the app stays consistent after every
  publish. Don't rewrite the consumer's child FK values in place and repoint
  the attribute afterwards: a Mentor turn changes the model, and data changes
  only when an action runs after publish, so the two can't land together. In
  between, the attribute still points at the copy. Where the copy's ids and
  the owner's overlap (both number from 1), children silently link to the
  wrong copy rows.
  1. **Reconcile, then move.** Match every one of the copy's records to the
     owner's by a business key (code, email, tax number), not only the seed
     rows: a real record entered in both apps is the same record. A match maps
     to the owner's existing id; only a record with no match is created in the
     owner, through its exposed service action (or its REST API across
     portfolios). A record that matches more than one owner row, or matches on
     a key that isn't unique, is a question for the user before anything is
     written. Store the old-to-new id map in a small helper entity in the
     consumer (`OldId`, `NewId`), not in the conversation, so it survives
     across turns. From here until Contract, a record created in the copy is
     reconciled at once: its create action also matches or creates it in the
     owner and writes its map row in the same action, so every parent a child
     can point to has an entry.
  2. **Expand.** Add a new attribute next to the old one, and publish it with
     step 3's dual-write in the same publish, never on its own. The old
     attribute stays as it is. In the owner's portfolio, type it as the owner's
     `Customer Identifier` (`Order.OwnerCustomerId`). Across portfolios that
     type can't be referenced (the "Same portfolio only" rule above), so store
     the owner's id as a plain attribute of its base type (Long Integer or
     Text) holding the id the owner's REST API returns.
  3. **Dual-write, then backfill.** In the same publish as Expand, make every
     action that sets the old attribute also set the new one (through the map),
     so a row created or reassigned during the move gets both. Then run a
     one-off server action (or a When-Published timer, like the seed pattern in
     section 4) that fills the new attribute for the rows that already existed.
  4. **Catch up, then switch.** Right before switching, check every child row:
     its new value must be the map of its old value. Fix any that aren't, and
     re-check until the count of mismatches is zero. Only then repoint
     aggregates, screens and logic at the new attribute (across portfolios,
     read the owner's records through its REST API by that id instead of
     joining to them), publish, and drive a consumer screen that shows the
     moved rows with their children. The old reference may be enforced by the
     database; the new one, to another app, may not be, so check the links
     yourself rather than relying on a constraint to catch a dangling id.
  5. **Contract.** Remove the old attribute first, then delete the copy and the
     helper map. In that order: if the old reference's delete rule is Delete,
     deleting the copy while the attribute still exists removes the child rows
     with it.

  Tell the user what moved.

### Splitting shared data across apps — one data app per business domain

When a migration needs several ODC apps, **don't put all the shared data in one
"Common" / "Core" app.** Split the common data by business domain: each domain
gets its own data app that owns its entities and the logic that writes them.
Example: a banking client gets a dedicated **KYC app** (Know Your Customer —
customer identity, eligibility, onboarding data), separate from the loans and
accounts data, instead of one Common app holding all of it.

**Reference: OutSystems' Agentic Loan Applications solution** (17 assets, read
over the MCP with `app_list` / `context_entities` / `app_refs`):

| Layer | Assets | Owns |
|---|---|---|
| Horizontal | Solutions Common Services (app), Solutions Common Patterns (library) | Industry-agnostic concepts only: `Customer`, `Document`, `Employee`, `Branch`, `AuditLog` (22 entities). The library holds UI patterns and stateless utilities, no entities |
| Core (one app per domain) | Banking KYC Services, Lending Services, Banking Account Services, Banking Sync Services | KYC: one entity, `KYCCustomer`. Lending: `LoanApplication`, `LoanOffer` and their statuses, tasks, notes (19 entities). Sync: orchestrates each domain's own sync, owns nothing |
| Integration (libraries) | Banking Core / Credit / Regulatory Integration Services | Wrap external APIs (bureau, OFAC, core banking); no entities |
| Workflow + agents | Lending Application Workflow; Policy, Fraud, Conversation, Document agents | The process and the AI steps |
| End-user apps (one per audience) | Mobile Banking (customers), Lending Console (staff), Lending Agents Evals (test harness) | No business data: the Console owns 3 static UI lists (locales, date formats, sidebar actions); Evals owns nothing |

What to copy from it:

- **One owner per entity, and the owner is a domain data app.** The domain app
  is the only app that writes its entities. Every other app reads them as
  referenced (read-only) entities and writes through the owner's **service
  actions** (see the section above). Lending Services names its write boundary
  outright: `ServiceLoanApplicationSetStatus` is the only way a loan changes
  state.
- **Extend a shared entity from the domain app, don't widen it.** `KYCCustomer`
  lives in the KYC app, and its primary key *is* the shared `Customer`
  identifier from Common Services (a 1:1 extension). Banking-only attributes
  (credit score, home ownership, card) stay out of the industry-agnostic
  `Customer`.
- **Dependencies point down.** KYC references only Common Services; the Console
  references Common, KYC, Lending and Account Services. Nothing in a lower
  layer references a higher one.
- **End-user apps hold screens, not business data.** Split them by who uses
  them (customer mobile app, staff console) and keep business entities out of
  them, which avoids the "the screens write directly, in one transaction"
  shortcut.
- **Libraries hold reusable logic, integrations and business-agnostic UI, and
  no regular entities.** An ODC library can hold static entities (fixed lookup
  lists), but not entities that store business data.
- **Writes across apps are not one transaction.** A flow that updates two data
  apps calls two service actions, and ODC does not roll back the first when the
  second fails. Keep each business transaction inside one domain where you can;
  where you can't, design for it (idempotent service actions, a compensating
  step): see the ODC
  [distributed transactions patterns](https://learn.outsystems.com/training/journeys/architecture-patterns-581/distributed-transactions-patterns/odc/629)
  and [sharing data patterns](https://learn.outsystems.com/training/journeys/architecture-patterns-581/sharing-data-patterns/odc/628).
- **Stay proportionate.** The reference is a 17-asset solution; a small app
  with one domain stays one app. Split when the domains are real and loosely
  coupled, not to hit a number.
- **Where the domains come from:** an extractor collection already derives
  business domains (`business_domains` in `manifest.json`); use them as the
  starting split and say which domain app owns each shared entity.

### Referencing a producer's new public element when the index can't see it

Mentor adds references through the tenant's **public-element search index**, which
can lag a publish by hours. A service action just published as Public is missing
from `context_search`, and Mentor answers "no public element with that name
exists", while ODC Studio's Manage Dependencies dialog already lists it. Don't hand
this to the user straight away:

1. **Prove the element exists from the producer's published model**, not the index.
   `context_graph` on the producer app, rooted at the element, returns it with its
   model key (`<moduleKey>*<elementKey>`) and its inputs. Each half is a .NET GUID
   (little-endian bytes) in base64, with `/` replaced by `_` and no padding. The
   module half decodes to the producer's app key, which confirms you have the
   right producer. Right after a publish the graph can answer `graph_pending` or
   an older revision: check that its revision matches the publish you just
   made, and poll again until it does.
2. **Give Mentor that full key in the prompt**, in a turn of its own, then
   publish: "reference service action `<Name>` of `<Producer>` by its model global
   key `<moduleKey>*<elementKey>`; do not search by name". Searching by name fails
   while the index lags, and so does `eSpace.AddDependency(IGlobalKey)`
   (`IModelServices.ResolveModuleSignature must be set first`). The key route is
   the one that worked.
3. **Verify in the consumer's published model.** `context_graph` on the consumer app,
   rooted at the element, must show a `ReferenceIServiceAction` with its inputs.
   Check that its revision matches the consumer publish you just made (the
   graph can answer `graph_pending` or an older revision right after a publish).
   Mentor saying "added" or "already present" is not proof: one run reported
   "already present" for a reference that only existed after the next publish.

Only if the key route fails too does adding the reference become a manual step in
ODC Studio.

### Naming service actions a consumer will call
- **An ODC web app can't expose a public server action** — the cross-app write
  API is a **Service Action** (Public = Yes).
- **`Delete<Entity>` is already taken** by the entity's built-in action, so Mentor
  names your service action `Delete<Entity>2`. Name it yourself
  (`Remove<Entity>`) or hand consumers the exact suffixed name — the plain name
  resolves to the built-in, which a consumer can't call.
- **Make cross-app writers idempotent setters, not deltas.** `Set<X>(key, value)`
  that upserts on the natural key survives a consumer retry or a re-run seed;
  `Add<X>(key, delta)` double-counts.
- **A consumer that would need to read back from an app that already depends on
  it creates a cycle.** Put a small **read-model entity** in the shared producer
  instead (e.g. per-client yearly totals), written by the owning app through an
  idempotent service action and read by the others — one writer per column.

---

## 6. Filters & search on an aggregate

To add dropdown filters + text search over one list aggregate (`<ListAggregate>`
over `<Entity>`):
- **Screen variables** — one per filter: `Filter<Attr1>` (Text), `Filter<Attr2>`
  (Text), `Filter<Attr3>` (Text), `Filter<Status>` (Text, default `"All"`), plus
  the existing `SearchText`.
- **Distinct-value dropdown sources** — one aggregate per text filter, **grouped
  by** that attribute, sorted asc → one row per distinct value. Bind dropdown
  options to it (value=label=the text). Prepend an **"All"/empty** option meaning
  "no filter."
- **Boolean/status filter** — a static option list (All / Active / Inactive);
  map to the boolean: `Active = True`, `Inactive = False`, `All = no filter`.
- **Wire into the aggregate filters, AND-combined:**
  - `Filter<Attr1> = "" OR <Entity>.<Attr1> = Filter<Attr1>`
  - `Filter<Attr2> = "" OR <Entity>.<Attr2> = Filter<Attr2>`
  - `Filter<Attr3> = "" OR <Entity>.<Attr3> = Filter<Attr3>`
  - `Filter<Status> = "All" OR <Entity>.<BoolAttr> = (Filter<Status> = "Active")`
  - existing search: over the key text attributes via `SearchText`.
- **OnChange** of each dropdown → refresh the aggregate + reset pagination to
  page 1. Keep a Search button that applies text + current dropdowns together.

---

## 7. Preview browser testing gotchas (agent-browser, or the Playwright MCP's `browser_*`)

- The preview harness's `fill()` on OutSystems **Reactive inputs and native
  `<select>`** does NOT reliably fire React's `onChange` — you get input-commit
  lag / off-by-one (a search runs against the PREVIOUS value). Mitigations:
  - Submit (agent-browser `fill` then `press Enter`; Playwright `browser_type
    {submit:true}`) or click the actual Search button rather than relying on change
    events.
  - After typing, `wait --text` for the expected row (or re-read a snapshot) and
    check the ACTUAL rendered rows, not your assumption.

- **`fill()` (agent-browser `fill` and Playwright `browser_type` both clear-then-fill) MASKS
  keystroke-level bugs.** A chat/search input whose bound variable is reset on every
  keystroke (OnChange that re-assigns it, value bound to an expression / list item, block
  re-initialising its local) looks perfect under `fill()` — the user types and the text
  vanishes; Enter sends only the last character. For any free-text input users type into,
  test once with real keystrokes: click the field, `page.keyboard.type(text, delay=40)`,
  assert `input_value()`, then press Enter. Also check `maxLength` (a 50-char limit on a
  question box shipped unnoticed).
- Use a snapshot (textual, cheap) and `wait --text` for behavioral checks; use
  `get_screenshot` only for visual/layout verification.
- A **login wall is expected** for protected apps and is not a failure — note it
  and move on; but don't claim behind-login behavior passed.
- **Register-then-cleanup discipline:** when you drive a Create flow as a test,
  **delete the test row afterward** so you don't pollute the data (esp. important
  because bootstrap won't reload into a non-empty table). Verify creation (row
  appears with the entered values), then delete it and confirm it's gone.

---

## 8. Auth: wire but do NOT activate (project invariant)

- Wire login/roles/screens but **keep every screen you build Anonymous/public**
  unless the user **explicitly** approves activation. "Add login / set up users
  / add auth" = wire only. The template's own pre-gated screens (`UserProfile`,
  `ChangePassword`) stay exactly as they ship — opening those is a FAIL, not a
  tidy-up (§11).
- Activation (switching screens to Authenticated, setting the app auth scheme,
  linking the User Provider, enabling redirects) is a **separate, explicitly-
  approved** step.
- Pre-existing "screen is anonymous" security warnings on an intentionally-public
  screen are BY DESIGN — don't "fix" them by activating auth.
- **Anonymous screens, gated actions — on every build, no approval pause.** Keeping a
  screen public is about *viewing*: whenever sign-in is built, every write a screen
  can trigger and every action the spec gates by role is refused in its server action
  and hidden on screen. No screen gains a login wall, so this is not activation. The
  rule, its three exemptions and the report line: **outsystems-auth-and-deploy** §4a.
- **One documented exception: the runtime `ImportData` screen (§14) ships with
  `AnonymousAccess = False` even while the rest of the app is
  wired-not-activated.** An anonymous bulk-import screen is a data-loss hole, not
  just a disclosure one. Gating that single screen is not "activating auth" and
  does not need the activation approval; leave every other screen public. (A role
  on its own does not gate — it is the `AnonymousAccess` property that does.)
- App-specific default seen here: **if login isn't done, treat the current user
  as `Admin`** (e.g. default `LastModifier`/`Modified By` to "Admin").

---

## 9. Diagnosing runtime failures

- `app_logs`, filtered to errors — server-side errors/stack
  traces. Use right after a failed check (a ✗ from agent-browser) or an error page.
- `app_traces`, filtered to errors or slow requests — find the
  failing/slow request.
- Both are read-only tenant diagnostics; need the same OutSystems auth. Loop:
  logs/traces pinpoint cause → fix OML (resume session) → republish → re-test →
  confirm error gone in both the assert and a fresh `app_logs`.

---

## 10. Reusable prompt skeletons (paste into the mentor prompt)

**Add filters to a list screen (single aggregate):**
> On <Screen>, add dropdown filters [<Attr1>, <Attr2>, ...] + keep the text
> search. For each text filter create an aggregate over <Entity> grouped by
> <Attr> (distinct, sorted asc) and bind the dropdown options to it with an "All"
> (empty) default. Add screen vars Filter<Attr> (Text). Extend <Aggregate>'s
> filters AND-combined: (Filter<Attr>="" OR <Entity>.<Attr>=Filter<Attr>). For a
> boolean status use a static All/Active/Inactive list mapped to the boolean.
> Each dropdown OnChange refreshes the aggregate + resets paging. Run
> GetValidationMessages, confirm 0 errors. Do not change authentication or which
> screens are public.

**Change an attribute's type when data exists:** don't. RENAME to a new
attribute with the target type, migrate references, re-point the bootstrap Excel.

**Seed an entity's sample data:** send the rows (a table per entity, a child naming
its parent by natural key) with the entity, plus the two requirements from §4: the
rows are in the app as soon as it is published, and publishing again must not add
them twice. No action or timer names, no timer per entity, no guards or loops (§4).

**Bootstrap an entity from Excel (ODC Studio, a separate path):** Excel headers =
attribute names; column types match attribute types; it loads only into an empty
table (§4, "ODC Bootstrap Data from Excel").

**Runtime bulk import from Excel (§14 — PROMPTED, not a default).** Ask the user whether they
want an `ImportData` screen before planning it; build one only if they say yes — and settle the
sign-in question inside the ask, not after it: the screen is always gated (§8), so an app whose
user has ruled sign-in out cannot carry one and must not be offered one. What you are
offering them: a per-entity **blank template** download (headers only, blank Id column) plus a
**Download current data** export of that entity's existing rows, and an upload that **replaces**
that entity's data by default, with **Add and update** as the second mode. There is exactly one
such screen for the whole app.
**outsystems-ui-recipes §18** is the single source of truth for how to build it — widget tree,
all-Text staging, Id-only matching, foreign keys, file checks, gating, the two downloads, and
verification. Do not restate its mechanics here: when the plan reaches this screen, load §18
and build from it. Build the screen and its Dropdown once, then the per-entity actions **one
entity per mentor turn** (§0) — each its own plan item.

---

## 11. Second-pass lessons (filters, badge, seed variety, i18n, auth wiring)

### Model-API sandbox limits — the big one for SEED DATA
- The model-API script that BUILDS actions is sandboxed: **`for` loops, `while`
  loops, and non-whitelisted static method calls are DISALLOWED**
  (`[DisallowedConstruct]`). Mentor therefore has to UNROLL bulk work into
  explicit statements.
- **Bulk seed data is the worst case.** Asking mentor to insert ~40 rows made it
  try to build a 40-node create-chain programmatically → loop-disallowed → unroll
  to a 23KB script → node-chaining compile errors (`IActionNode` has no `.Target`;
  broken-action cleanup loops) → very long, fragile, ~15min+ run.
  **Fix: ask for the rows, not the build (§4).** Give mentor the exact rows as a
  table per entity plus the two requirements, and leave the shape (Create chain,
  data loop, SQL) to mentor; a recipe in the request overrides its own choice.
  About 12 dense, well-chosen rows cover every filter dimension (a couple of values
  per text dropdown × each category × active/inactive × several owners).
- **Why the shape matters, if you are diagnosing a slow seed turn:** the sandbox
  limit is on Mentor's builder script, not on the action's flow. A `ForEach` node
  inside the seed action is allowed; what breaks is Mentor emitting one `Create`
  node per row (a 14-node create-chain timed out with
  `OS-IDE-CONVERSATIONAL-50035`). If a seed turn loops on this, cancel and resend
  smaller (fewer rows per turn), still as rows and requirements.
- When a run is stuck in an unroll/cleanup/compile-error loop on a hard
  construction, **cancel + restart smaller** beats waiting it out
  (`mentor_cancel` on the run-based surface, `mentor_cancel_prompt` on the
  session-based one).

### Seeding varied showcase data on a NON-empty table
- The first seed already loaded, and you want *showcase variety* on top of it without
  touching existing rows. Same request shape as §4: send only the new rows, say
  "only the ones that aren't in the app yet", and name the key that makes a row new
  (e.g. its `<KeyAttr>`), so a later publish doesn't add them twice. No separate
  showcase action or timer: how to build it is mentor's call.
- Give showcase rows **realistic, cross-cutting** values so filters combine
  meaningfully (e.g. BrandA+TypeX+GroupA+active, BrandA+TypeY+GroupB+inactive,
  BrandB+TypeZ+GroupB+active). Distinct key prefixes per group keep them unique
  and easy to bulk-delete later.

### Delete-by-attribute removes the whole group
- The row Delete action deletes by a business key (e.g. `DeleteBy<KeyAttr>`), so
  it removes **ALL rows sharing that value**. Cleaning a batch of junk rows that
  share only a few distinct keys takes just that many **deletes** (open one row
  per distinct key → Delete → it clears the whole group). Filter to the junk
  (e.g. `<Attr> = "<junk value>"`) first to see how many distinct keys you're
  dealing with.

### Language toggle (PT/EN) — labels only, PT default
- Pattern: a `Language` client variable (default `"PT"`) + `SetLanguagePT` /
  `SetLanguageEN` screen actions on clickable header links (active pill via a CSS
  class expression). Every label's Text = `If(Language = "EN", "<EN>", "<PT>")`.
  Labels re-render instantly — **no page reload**.
- **Translate CHROME only:** page/section/modal titles, filter labels, grid
  **column headers**, button labels, modal field labels, helper text, and derived
  UI labels like the Active/Inactive **badge** (its localized "In Use" / "Not In
  Use" text). **Do NOT translate stored DATA** — entity cell values (the data
  columns) stay in their original language; that's the "titles & col names only,
  don't touch data" line.
- Give mentor the FULL label list with both languages in one prompt (it's ~40
  labels; one comprehensive run). It navigates the widget tree via model-API
  (some `IObject.Name`/`ITextWidget.NextSibling` introspection errors are normal —
  it retries). Easy-to-miss spots: the DropdownSearch **"All"** prompt and the
  **"Total N items"** wrapper live inside blocks/among static text.

### Status badge from a boolean
- Replace a Y/N expression cell with a **pill Container** whose CSS class switches
  on the boolean: `badge-active` (green "Active") / `badge-inactive` (grey
  "Inactive"). The screen stylesheet frequently already HAS these classes
  (`seg-btn`, `badge-*`, `lang-btn-*`) — reuse them; mentor reports "no new CSS
  needed."

### Auth "wire but don't activate" — what it concretely means in ODC
- The web template already ships the auth screens in the **`Common` flow**
  (`Login`, `ChangePassword`, `RecoverPasswordRequest`/`Reset`, `UserProfile`,
  `InvalidPermissions`). "Wire the login screen" = point `Login`'s `LoginOnClick`
  success path at your home screen, wire a real **Logout** link
  (`DoLogout` → Login), and show the invalid-credentials inline message. Nothing
  more.
- Keep **every screen `AnonymousAccess = True`** — with two exceptions. The one
  screen **this build gates** is the runtime **`ImportData`** import screen (§8).
  The template's own pre-gated screens (next bullet) are **left exactly as they
  ship** — "make every screen Anonymous" is about the screens you build, and never
  a licence to open those. Do NOT change the auth scheme, add login
  redirects, or role-gate any **other screen**. Actions are different: gate every
  write and every spec-role action server-side and on screen (§8). Verify after
  publish by navigating straight to the home screen — it must load with **no login
  wall** — and, signed out, that no write or role-gated control is offered.
- Note: `UserProfile` and `ChangePassword` ship as `AnonymousAccess = False` by
  default. That's pre-existing template state, not activation — leave them; they
  aren't in the main browsable flow. Flipping them to `True` would expose
  account management, so it is a FAIL, not a tidy-up.

### `no_changes_detected: true` — STILL a false alarm every time
- Confirmed across many consecutive publishes: every one returned
  `no_changes_detected: true` yet every one deployed (fresh `buildKey` +
  `deploymentDateTime` on `app_info`).
  Never trust the flag; verify via `app_info` timestamp/buildKey and the running app.

### Reactive modal inputs + mis-wired success paths
- `fill` on OutSystems **reactive modal inputs** may not commit to
  the bound variable, so a Register can show a stale **"<field> is required"**
  even while the row IS created (the search box, by contrast, commits fine).
- Separately, the Register flow had a **mis-wired success path**: the
  `Save<Entity>` call routed into the "<field> is required" ERROR branch, so the
  message showed on success. Lesson: when a validation message appears but the
  write still happens, suspect a **mis-wired action success/error connector**, not
  just the harness. Fixed path: clear error → close modal → refresh → toast.

### Preview viewport is floored at 1920 — a stacked grid is an APP bug
- The preview is **floored at 1920px and capped at 2400** (`set_viewport` won't go
  narrower), so it renders a full-HD desktop layout. If a wide grid still renders
  as **stacked cards**, that's the app's own fixed-width CSS, not a preview
  limitation — chase it with **outsystems-css-theming**.
- To inspect one column visually: **search to 1 row**, then `get_screenshot
  {full_page:true}`.
- Use a full-page shot to check the layout, and viewport shots (`full_page:
  false`, at a width of 2000 px or less, scrolling to each part with
  `mcp__preview__agent_browser` `scroll down <px>`) for text, fine detail and the
  Figma side-by-side: any image over 2000 px on its longer side reaches the model
  scaled down, so a tall full-page shot's text is unreadable and a wider shot is
  for layout only.
- The corollary: you **cannot** reproduce a user's narrow screen in-tool. Confirm
  the CSS landed and that 1920 hasn't regressed, then say plainly what you could
  and couldn't test.

## 12. Third-pass lessons (deploy-model validation, mentor audit-skip, audit fields, brand rework, external-page→Figma, reporting)

### `OS-DPL-50205` "Model features validation failed" — the deploy-time trap
- A **deploy/build-time** model check that `GetValidationMessages()` **does NOT
  catch** — the mentor run is green, publish "succeeds" into build, then deploy
  fails with `OS-DPL-50205`. It is **deterministic**, not transient: re-publishing
  the same OML fails the same way, so don't burn retries on it.
- Root cause here: an **invalid model feature in an expression** —
  `GetUser(GetUserId()).User.Name` used to stamp `LastModifier`. `GetUser(...)`
  chained into `.User.Name` is not a valid model feature at build.
- Fix: **avoid GetUser/`.User.Name` in build-time expressions.** For an audit
  stamp use a literal (`"Admin"` when unauthenticated) or a simple session
  value. Once the expression was a plain literal, deploy went green.
- Lesson: when a run passes validation but **deploy** fails with a model error,
  suspect a fancy expression (a chained system-action property, an unusual
  built-in) and simplify it — don't assume it's a transient infra hiccup.
- **Don't guess which feature — read the real message.** `publish_logs` **404s** on
  the publish operation; go `env_deploy_history` → the newest
  `FinishedWithError` entry → **`deploy_messages`** on it, which
  names it (`OS-BLD-40409` … "a feature that has been removed"). The other known
  cause is a **role check naming a role that doesn't exist** (e.g. `Check<AppName>Role`)
  or the generic `CheckRole(<role>, <user>)` built-in, which hide in expression widgets
  as well as actions. The per-role `Check<Role>Role` of a defined role deploys fine. Full procedure:
  **outsystems-auth-and-deploy** §3–4.

### Mentor "audits and skips" when the OML already looks right — be directive
- If you ask mentor to change something that *appears* already correct in the
  current OML, it may **audit and decline to apply** a forceful rewrite, so your
  intended fix silently doesn't land. Phrase the instruction imperatively:
  "**Set X to exactly Y. Apply this change even if it looks already set. Do not
  just audit.**"
- A **mentor turn** operates on the **current working session OML — including
  unpublished edits from earlier mentor turns**, not only the last *published*
  revision. So a "redo" session can still see a broken construct you thought a
  prior publish had replaced. When in doubt, read back with `context_*` /
  `GetValidationMessages` before assuming state.
- **When a fix publishes but the behaviour doesn't change, don't re-send the fix.**
  Send an **INVESTIGATE THEN FIX** turn: STEP 1 asks read-only, specific questions
  (which variable each input binds to; where it is initialised on load: aggregate,
  client variable, constant or OnInitialize default; the full flow of the save action
  and the server action it calls). STEP 2 fixes ONLY what the report shows is wrong.
  Field-proven: a "Save draft" that showed "Draft saved" but reloaded old values
  survived a direct fix turn; the investigate-then-fix turn landed it first time.

### Audit fields (Modified On / Modified By) — stamp server-side, never edit
- Make them **automatic, not user-editable**: **remove the input widgets** from
  the create/edit modal and set the values **inside the Save server action**
  (`ModifiedDate = CurrDateTime()`, `LastModifier = "Admin"` / session user),
  overwriting whatever came in. Keep the attributes in the entity + the action
  signature; just don't expose them in the form.
- **Column order is a real requirement.** "Modified On to the far right, after
  Modified By" = reorder the table columns in the grid; tell mentor the explicit
  final left-to-right order.
- Verify by driving: register with only the required fields → the row shows
  today's date + the stamp user in the read-only columns.

### Brand rework of a stock/auth screen (Login → customer brand)
- Rebrand by **swapping the theme's colour variables** (e.g. primary purple →
  the brand's primary hex) rather than restyling each widget, and **reuse the
  app's existing logo asset** in the login card so it matches the main app. Keep
  the login **wired but Anonymous** (project invariant #8) — restyling doesn't
  activate it.
- "Match that brand colour from the design" for links/labels = set the widget's
  colour/CustomStyle to the exact hex from the design.

### Capturing a RUNNING (external) OutSystems page INTO Figma
- The preview MCP can't run arbitrary `page.evaluate`, so to push a live page
  into an existing Figma file use **Playwright directly**: launch chromium, open
  the page, **strip CSP**, inject Figma's `html-to-design/capture.js`, then call
  `window.figma.captureForDesign({captureId, endpoint, selector:'body'})` and
  poll for completion. Produces real Figma nodes from the running screen — handy
  for "update the redesign on Figma" after you've branded a screen in-app.

### Register-flow test harness gotchas (localized UI)
- **Substring button collision:** in a localized UI the Register button's label
  can be a substring of the New-item button's label, so a name selector
  `role=button[name="<Register>"]` also matches New. Disambiguate with
  `button:has-text("<Register>"):not(#BtnNewItem)` (or the exact id).
- A mis-fired empty-field submit can create a **stray row**; clean it up by its
  known **business key** (delete-by-key), but remember delete-by-**attribute**
  wipes the whole group (playbook §11) — target the PK / business key, not a
  shared value.

### Implementation report / PDF — see `reporter.md`
- Full report + PDF discipline now lives in the **reporter.md** prompt: HTML →
  Playwright `page.pdf({format:'A4', printBackground:true})`, verify with
  `pdftoppm` + Read, ImageMagick-crop shots to kill whitespace, pair the
  **legacy "expected"** screenshot side-by-side with the built screen, and the
  pagination CSS (`break-after:auto` on headings — not `:avoid`, which strands
  the page before a long table; `break-inside:avoid` on `tr`; `table{break-inside:auto}`
  + repeated `thead`). Don't re-derive it.
- The report is the **post-build half of one document family** with the
  extractor's Business Spec: the same look (cover band, role header, fonts,
  colours, tables — never the built app's brand), the same 0–9 + A section
  skeleton, and the same data-model, site-map and app-landscape pictures drawn
  the way the spec draws them, so the client can compare planned and built box
  for box. `reporter.md` § One document family with the Business Spec owns it.

## 13. Fourth-pass lessons (sorting, page-size, deep i18n, auto-code UX, vscomp, SPA nav, token expiry)

### Server-side column sorting on a paged aggregate
- Add a Text var `SortColumn` (default `"<Entity>.<PK>"`) + Boolean `SortDescending`.
  Replace the aggregate's **static sort** with a single **dynamic sort** whose
  expression is `SortColumn` (append `" DESC"` for descending). The platform sorts
  in the DB **before paging**, so the whole filtered set sorts — not just the page.
- `OnSortColumn(SortBy)` toggle: same column → flip asc/desc; different column →
  asc; always reset `StartIndex=0` then `RefreshData`. Do NOT touch search/filters.
- **Sort indicator icons must be real Icon widgets (Phosphor), NOT unicode glyphs.**
  `▲▼↕` render invisibly/as tofu in the runtime font — the sort "worked" but users
  saw no arrow. Use 3 conditionally-visible Icon widgets per header
  (caret-up active-asc / caret-down active-desc / arrows-down-up neutral).
- **Sortable headers are Link widgets — they inherit the theme's link colour**
  (often the brand accent). Setting the style class to `""` does NOT override it.
  To force e.g. bold-black headers, add a CSS class with `color:#000 !important;
  text-decoration:none !important` (cover `a`, `a:hover`). Match non-sortable
  header labels to the same class so the row is uniform.

### Rows-per-page (page-size) control
- Bind the aggregate's **Max Records** to an Integer var `PageSize` (was a fixed
  literal). A `DropdownSearch` (same component as the filters) bound to a
  `DropdownOption2` list (10/12/25/50/100) built by a `GetPageSizeOptions` server
  action in the block's **OnInitialize**. Default 12.
- `OnChangePageSize`: set `PageSize = TextToInteger(Selected.Value)`, `StartIndex=0`,
  `RefreshData`. The pager + record-count summary auto-reflect the new size.
  Leaves search/filters/sort untouched — composes with everything.

### Deep localization — messages + pagination, not just chrome
- The earlier pattern localized **chrome/labels** only. Also localize **validation
  messages, feedback/toasts, and the pagination count** with the same switch.
  Real bugs found: a register validation message stayed in the source language in
  the other-language mode; the save/delete success toasts were **one-language-only**
  (the inverse bug) in the other mode.
- A robust localization mechanism is **`Client.UILanguage`** (`"EN"` / else the
  other language) — `If(Client.UILanguage = "EN", "<EN>", "<other>")`. (Distinct
  from the older `Language` client-var pattern in §11; prefer converging on
  `Client.UILanguage`.)
- **OutSystems UI Pagination has a built-in single-language record count.** Its
  real CSS class is **`.pagination-counter`** (a guessed `.pagination-count` does
  nothing — verify the class in the widget tree first). Hide it
  (`.pagination-counter{display:none !important}`) and show a custom **bilingual**
  `PaginationSummary` expression ("x-y of N items" / the other-language form)
  instead.
- Hiding the built-in count can **break the footer flex layout** (the remaining
  custom count floats to centre). Fix by laying the footer as an explicit
  grid/flex row: pager left, count right (`justify-content:space-between` / grid
  `1fr auto`).

### Auto record-code generation (a computed business key) — the UX trap
- `Generate<Entity>Code(<Category>)`: aggregate the **most-common N-char base** for
  that category (fallback a constant base), `MAX(numeric suffix)+1`, zero-pad,
  concatenate → a fixed-width id. Prefer a Server Action with a MAX aggregate +
  `FormatText`, not client-side string math.
- **The trap:** the code field was still a **required, editable** input, and the
  `<Id>Empty?` required-check fired **before** generation — so the "code is
  required" validation blocked save and auto-gen was unreachable. Fix for Register
  mode: make the field **read-only** (`Enabled = ModalMode="Edit"`) with an
  "Auto-generated" prompt, **skip the required check**
  (`ModalMode <> "Register" and Trim(Id)=""`), run `Generate<Entity>Code` before
  Save, and optionally live-preview on the `<Category>` OnChange. Edit mode keeps
  the existing id read-only.

### Driving a DropdownSearch (`vscomp` / virtual-select) in the preview
- It renders as a `vscomp` combobox. Open it by clicking the **combobox**
  (`role=combobox`, disambiguate with `>> nth=N` when several share
  "Select an option"). Pick an option via **`role=option[name="25"]`** — do NOT use
  `text=25`: that can fall through to a grid cell and open the row's edit modal
  (a `#…-ModalBackdrop` then intercepts all clicks; close it and retry).
- After selecting, verify the effect via the **pagination summary assert**
  (`text=1-25 of 608`), not the first snapshot (see async note below).

### Preview navigation & timing quirks (Reactive SPA)
- `open` (Playwright `browser_navigate`) / `get_screenshot` to the app URL frequently returns
  `net::ERR_ABORTED` — the Reactive SPA intercepts same-origin nav, and right after
  a publish the module is still swapping. **Workaround:** navigate to `about:blank`
  first, then the base app URL; and after a publish **wait ~15–30 s** before the
  first navigate/retry. Deep-linking straight to `/<Screen>` also aborts — go to
  the app **base** and let the client router render the screen.
- **Async grid refresh:** after a click that triggers `RefreshData` (sort, page
  size, search), the immediately-returned snapshot shows the **old** rows. Take a
  second snapshot / `get_screenshot` (or `wait --text` on the settled count) to read
  the real result.
- The `Client.UILanguage` toggle **persists across a full reload** (stored) — a
  fresh navigate keeps the last chosen language; click the language switch to
  change it.

### Session-token expiry mid-flow (no self-service re-auth here)
- The OutSystems MCP token can expire mid-conversation — every call returns
  **"MCP server 'outsystems' requires re-authorization (token expired)"**. This
  deployment exposes **no `authenticate` tool** (the host manages OAuth from cached
  creds), so this is a genuine **user-side** re-auth blocker. Write or update the
  Implementation Report first (the sign-in-expiry rule in Skill `outsystems-app-generation`), then stop
  and say so.
- A mentor run **keeps running server-side even if your turn ended / the token
  lapsed**. Once re-authorized, **reattach by polling the same run** (don't
  restart). *Run-based surface only:* its terminal result still carries the
  refreshed session token you need for `publish_start`.

### Publishing an HTML report → PDF without extra libs
- No `wkhtmltopdf`/`weasyprint`/node-playwright available, but the **Playwright
  Chromium binary is on disk**
  (`/root/.cache/ms-playwright/chromium-*/chrome-linux64/chrome`). Render with
  `chrome --headless --no-sandbox --disable-gpu --no-pdf-header-footer
  --print-to-pdf=out.pdf file://<abs>/report.html` (dbus errors are harmless).
  Extract images from an existing PDF to reuse (e.g. the legacy screen) with
  `pdfimages -j -f <pg> -l <pg> in.pdf out`. Embed screenshots as base64 data-URIs
  so the single HTML file is self-contained for the render.
- **Keep a section+table together:** wrap it in a `break-inside:avoid` block so it
  moves to the next page whole instead of splitting; a spanning table only repeats
  its header if the header row is in a real `<thead>` (a bare `<tr><th>` won't).
- If the report should describe the "latest version", make it **version-agnostic**
  (drop revision numbers / "what changed since rev N" callouts).

## 14. App-completeness defaults — most apps ship these even when unasked

Treat the following as defaults on **every** build; skip one only when the user
explicitly rules it out. "The user didn't mention it" is not a reason to omit
any of them.

### Entity (ER) diagram — always produce one
- Every build's deliverables include an **entity diagram** — entities plus
  relationships (FK / M:N / parent-child) spelled out, not buried inside
  attribute lists — even when nobody asked for it. Surface it in the plan /
  design phase and again in the implementation report's data-model section.

### MainFlow arranged as a MATRIX, not a line
- Screens and blocks land on the `MainFlow` canvas wherever mentor drops them —
  typically one long row or column that wastes the canvas. Tell mentor
  explicitly to **arrange the flow's screen/block nodes in a grid (matrix)** —
  e.g. rows of 3–4 nodes, one entity's list/detail/create/edit on the same
  row — so the flow maximizes canvas space and reads at a glance. Fold it into
  the same turn that creates the screens; a dedicated cleanup turn also works
  ("re-arrange MainFlow nodes into a 4-column grid, grouped per entity").

### Login/Logout — design and implement by default
- Unless the user explicitly says the app has no sign-in, **design (Figma) and
  implement the Login screen and a Logout affordance**, branded like the rest
  of the app (§12 brand rework) — even when not asked. Implementation keeps
  §8's invariant: **wired but NOT activated**; every screen stays Anonymous
  until the user explicitly approves activation — except `ImportData` (§8).
- When signed in, the header shows the **user's name and role**; the avatar can
  be an **initials disc built from the FIRST and LAST letter of the user name**
  (e.g. "Sofia" → "SA"):
  `ToUpper(Substr(Name, 0, 1) + Substr(Name, Length(Name)-1, 1))`.
  Full header recipe: **outsystems-ui-recipes** §8.

### Every screen has a Figma sister — design FIRST, then build
- The design file and the running app must describe the **same application**:
  every implemented screen needs a Figma counterpart. When a needed screen
  surfaces mid-build (a dead-end link, a flow the source implies, a user ask),
  **design it in Figma first** — same file, same tokens and layout language as
  the chosen design — and only then implement it. Never build a screen that has
  no design, and never leave the design file missing a screen the app has.
- **Designs live on SEPARATE Figma pages — never one shared canvas.** Each
  design option gets its **own page** in the file (a file tab, named after the
  option — e.g. "Option A — Modern Light"), created and made current BEFORE
  generating that option's screens; the screens are frames on that page. A
  mid-build screen is added to the **chosen option's page** — not a new file,
  not whatever page happens to be current. Options stacked on one page overlap,
  screenshot dirty, and make the file unnavigable. (Same contract as the
  designer guide's one-page-per-option rule.)

### Modernized spec — required whenever source code exists
- When the build ports source code, ship a **modernized spec** file
  (`notes/modernized-spec.md`) alongside the plan — the user-readable record of
  WHY each feature is in scope. One entry per feature: **feature** (user terms)
  · **justification** (the business behaviour it preserves/modernizes) ·
  **sources** (precise citations the user can verify — `path/file.ext:line`,
  requirements-doc section, or "user request"; an uncited feature is marked
  **(proposed)**) · **disposition** (ported as-is / modernized — say what
  changes / dropped — say why). Every plan item traces to a spec entry and vice
  versa; keep the file updated as scope evolves.

### Seed data by default + the minimum drive-test matrix
- Ship seed/bootstrap data by default so the app feels populated on first run —
  **ask for the rows and the two requirements (§4), not the implementation**; list
  parents before FK children.
- **A table row that leads somewhere is clickable ACROSS ITS WHOLE WIDTH.** The
  default for every list → detail / edit navigation is the row's own `OnClick`,
  not a link in one cell: users aim at the row, and a one-word hit target reads as
  a broken link. Ship it with `cursor:pointer` + a hover background so it looks
  clickable, `tabindex="0"` + a `role` so it stays keyboard-reachable, and stop the
  event on any nested button (delete, toggle) so a mis-click can't fire the wrong
  action. Per-cell links are the exception — different destinations per cell, or a
  destructive action — and you say so when you take it. Recipe:
  **outsystems-ui-recipes §2**.
- **Minimum drive-test matrix on every app** (before any exploratory testing):
  **screen navigation** (every menu entry / link / row-click routes right —
  click a row on **blank space, not the link cell**, to prove the whole row
  navigates),
  **search boxes, filters + dropdown filters** (each actually narrows the rows
  — render-but-don't-filter is a FAIL), **table pagination** (forward/back +
  the page-size control), **table sorting** (each sortable column, both
  directions, across pages), and **every CRUD action** (assert the row's
  actual values, not just a toast). For the **`ImportData` screen**, split the checks
  honestly by when they are runnable (ui-recipes §18 "Build it open, gate it
  last"): **while still Anonymous** — the top-menu `Import Data` entry reaches it, the
  entity Dropdown renders and lists every importable entity, picking one reveals the
  Download template button / **Download current data button** / upload control / Import
  button, and **both downloads** are correct off disk — the template headers-only with a
  blank Id column, and the current-data export carrying every row with its own Id and every
  foreign-key column as a number, same columns in the same order, no looked-up names. That
  export is the update path's input, so shipping it malformed breaks the round trip; it
  needs no upload tool to check, only §8. **After gating** —
  the only automatable check is that a signed-out request bounces to Login (the
  gate is invisible in `context_screens`, so the browser is the only proof).
  **Needs a human** — the spreadsheet→rows round trip, because the harness has no
  file-upload tool. Do not report the round trip as tested. §7 has the
  preview-browser gotchas.
- **No dropdown ever shows a literal "0" at rest.** Every dropdown ships with a
  labeled placeholder/all-row selected by default ("All Regions", "Select…") —
  a raw "0" where a caption should be is a build FAIL, not polish. The reliable
  recipe (native `Dropdown` + data all-row whose value equals the variable
  default + no `EmptyValue`) is **outsystems-ui-recipes §5**; drive every
  dropdown at rest and after a round-trip to assert the caption shows.

### Spec files are the contract — business rules & user stories per item
- **Every spec file is scope.** Enumerate ALL the spec files in the input (an
  extractor collection = the 13 slices `00-overview.md` … `12-unknowns.md` +
  `requirements.json` + the Business Spec) and account for each file's
  individually-identified items — implemented in the app, or a recorded gap
  with the reason. A spec file that contributed nothing to the build, the
  tests, and the report is a coverage bug. Meta slices (00-overview,
  09-non-functional, 10-migration-disposition, 11-agentic-suggestions,
  12-unknowns) count as context + disposition notes, not per-item build
  scope — honor dropped dispositions, defer suggestions, surface unknowns as
  open questions.
- When the specs identify business rules — the extractor's
  `04-business-rules.md` slice, any other rules file (a `business-rules.md`,
  the rules section of the Business Spec / modernized spec — Glob for it,
  don't assume the name), or the rule entries in `requirements.json` — treat
  each individually-identified rule as contract scope: **implement it**
  (action / validation / entity constraint), keep a per-item trace in `notes/`
  (rule id → the artifact that enforces it), and **drive-test it
  individually** — trigger the rule's condition and assert its observable
  outcome — alongside the minimum test matrix above.
- **A validation gate that reads an OPTIONAL related record must treat "no
  record" as NEUTRAL, not as failing.** When a rule checks a related record
  (a VAT registration, a credit check, a KYC status) via an aggregate, that
  aggregate can legitimately return **empty** — the related record just doesn't
  exist yet. If the enforcing `If` defaults the empty case to the reject/block
  branch, the gate blocks **every** record lacking the optional data, usually
  far more than intended. Default missing → a neutral outcome ("Not checked" /
  pass-through) and reserve the block outcome for a record that is present AND
  failing. Field-proven: an order-processing orchestrator read a missing
  VAT-registration as "Not OK" and blocked every order until the missing case
  was defaulted to "Not checked".
- **Same per-item treatment for user stories** (`06-user-stories.md`, a
  `user-stories.md`, `requirements.json` story entries): each story gets its
  screens/actions implemented and its journey driven end-to-end against its
  acceptance criteria, one verdict per story.
- The implementation report reconciles **one row per rule/story** in its
  section-5 requirements list: status (the fixed vocabulary in `reporter.md`,
  Implemented, tested … Not built) · tested (PASS / FAIL / NOT TESTED) · evidence,
  plus the WHY whenever an item is not implemented or couldn't be tested — a
  silently-dropped rule or story is the same class of report bug as a missing
  Not built row (see `reporter.md`).

### Report headline — requirements implemented and validated, gaps, screens, AOs, browser tests, Design QA
- The implementation report's page-1 KPI cards (see `reporter.md`) are exactly:
  the **% of requirements implemented** (built, tested or not, over every
  expected spec id, business rules and user stories included) and, directly to
  its right, the **% of requirements validated** (built and PASS: a passing
  check in the running app), with the one-line note under them on why the two
  can differ (roles to create and assign, ODC Portal steps a build can't take;
  failing and untested requirements are listed in the Gaps card);
  then the **gaps**
  that leaves (N − X open, split into not built, failing, not observable and
  untested), the number of **screens** built, the app's **AO count**, the
  number of **browser tests** saved in the Test Evidence Pack (`tests.total`,
  with `tests.passed` and the `revision`, from the full run's
  `<pack>/evidence/summary.json`), and the **Design QA** score (the `pass_rate_pct`
  the `design_qa` gate recorded, the % of screens that match their design, with
  its loop count; "Design QA not run" and the reason when there was no design
  QA step, never a made-up number). When two or more apps are built or
  planned, add one card per app with its requirements validated
  as `done/total (%)`. Business rules and journeys get no cards of their own:
  they are rows of the section-5 requirements list, and the journeys also keep
  the 4.3 table.
  AO (Application Object) is OutSystems' licensing size metric — currently
  **each screen, each entity, and each API method counts as 1 AO** (ODC also
  counts custom-defined Events; blocks, actions, roles, timers and processes do
  NOT count). The definition changes over time — verify it before reporting.
  Canonical reference:
  <https://success.outsystems.com/support/licensing/application_objects/>
  (client-side rendered — a plain fetch returns an empty shell; use a web
  search, or fetch the docs source behind the page:
  <https://raw.githubusercontent.com/OutSystems/docs-support/master/src/licensing/app-object-count.md>).
- The report wears the document family's look, not the app's brand (see the
  family rule above), and includes a **"Loading real data"** handoff section. **What it
  leads with depends on whether the `ImportData` screen was built** — it is prompted
  (§14) and a "no" is final, so the report never describes a screen the user
  declined. Match `reporter.md`'s two branches:
  - **The screen was built** → **lead with the app's own `ImportData` screen** — sign
    in, open it from the menu, pick the entity, choose the mode, download the
    template or the current data, upload the `.xlsx`, read the rows read / created /
    updated / deleted / rejected counts. Once someone holds the app role that path
    needs no developer and no republish — but **the report must state that
    prerequisite**, because the screen is gated: on a wired-not-activated app an
    account still has to exist and be granted the role, and a report that omits it
    hands the customer steps they cannot run. Say who grants it. Retiring the seed
    timers stays part of the handoff; clearing the sample rows no longer does,
    because the default **Replace** mode overwrites that entity's data on upload. Say
    which mode the instruction assumes — **Add and update** still deletes nothing.
    Mention the design-time Bootstrap-from-Excel route only as a developer-side
    seeding detail (loads into EMPTY tables only; retire the seed timers after the
    real load), and do NOT tell the customer to open ODC Studio and republish to load
    their own data — on this path that instruction is obsolete.
  - **The screen was not built** (the user said no, or ruled sign-in out) → say so
    plainly and keep the developer-side paths: which action and When-Published timer seeded each entity, how to clear the samples, the load paths
    (ODC Studio "Bootstrap Data from Excel" with column types matching the
    attributes, the app's own forms, or an API), and the gotchas (bootstraps load
    into EMPTY tables only; disable the seed timers once real data is in so a later
    publish doesn't re-seed). Never describe an import route or controls the app
    does not have.

  See `reporter.md` for the full report discipline.
