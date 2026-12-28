---
name: outsystems-app-build
description: '[Beta] The playbook for building a substantial OutSystems app, or a large new feature area, through Mentor: how to spend Mentor turns and publishes well, slicing so the first chunk ends in a screen the user can open, getting the data model and attribute types right, per-entity sample data, screens, publish discipline, and verifying by driving the running app. The flows that build an app (outsystems-spec-driven-build, outsystems-design-to-app) and any agent building or extending an app consult it; it is a reference, not an entry point. Not for: starting a new app from a written spec -> outsystems-spec-driven-build; from a design, mockup or front-end code -> outsystems-design-to-app; one UI feature on an existing screen -> outsystems-ui-recipes; shared header, menu or footer -> outsystems-block-editing; CSS that will not apply -> outsystems-css-theming; sign-in, logout or deploy-time OS-DPL errors -> outsystems-auth-and-deploy. Not for OutSystems 11 (O11) or Service Studio.'
license: MIT
compatibility: Ships for Claude Code, Cursor and Kiro. Requires the `outsystems` MCP server connected and authenticated, with the session-based Mentor tools available, and builds on the main `outsystems` skill for session, polling, publish and confirmation rules. Mentor must be enabled on the tenant. Verifying by driving the app needs a browser automation tool in the harness.
metadata:
  version: "1.0.0"
  author: outsystems-r-and-d
  maturity: beta
---

**Beta Feature.** This skill is a Beta Feature: a non-final OutSystems capability provided to collect customer feedback. It can change significantly, including through breaking changes, or be discontinued. The first time you use this skill in a conversation, tell the user it's a Beta Feature and share <https://www.outsystems.com/legal/beta-features-agreement>.

# OutSystems App Build Playbook

Building an OutSystems app on a live ODC tenant means asking **Mentor** to change the
app's model, publishing it, and proving it works by driving the running app. Mentor
writes, validates and saves the model changes itself; your job is to **spend Mentor
turns and publishes well, and to catch the traps that pass validation silently and
then cost a whole turn at publish or deploy.** Read this before starting a build.

**Load the main `outsystems` skill first.** It owns the mechanics: the live tool
catalog, one Mentor session per task, one turn at a time, polling and completion
signals, app creation, publishing by a Mentor turn, confirming every tenant write, and
feedback. This skill adds only build strategy and gotchas; where the two seem to
differ, the main skill wins.

**Starting a new app?** From a written spec, use `outsystems-spec-driven-build`; from a
design, mockup or front-end code, use `outsystems-design-to-app`. Those flows own the
order of the build; this skill is what they (and you) consult on how to slice the work,
what to put in each Mentor prompt, and what to check after each publish. Other routes:
one UI feature on an existing screen -> **outsystems-ui-recipes**; shared chrome ->
**outsystems-block-editing**; widget choice -> **outsystems-osui-idioms**; CSS that won't
apply -> **outsystems-css-theming**; sign-in, logout, `OS-DPL-50205` ->
**outsystems-auth-and-deploy**; an AI assistant in the app -> **outsystems-agentic-app**;
read-only discovery -> the `context_*` lookups.

**Confirm the tenant before the first write.** The server is registered per tenant, so
name the tenant you are about to change and, unless it is obviously the one the user
meant, get their confirmation before the first `mentor_prompt`.

## Three rules every turn follows

- **OutSystems UI first.** Use OutSystems UI widgets and patterns (native widgets,
  OutSystems UI blocks, the documented utility classes) wherever one fits; custom markup
  or custom CSS only where none does, and then only to style an OutSystems UI element.
  Order: **OSUI -> Theme variables -> custom CSS last -> a Block if reused.** The
  block-mapping table is in **outsystems-osui-idioms**; building to a design, also load
  **outsystems-ui-exactness** (and **outsystems-figma-design-source** for Figma) and give
  Mentor measurable claims (hex, px, radius), never invented widget trees.
- **Reuse before adding.** Change what already exists before creating anything, and add
  only what the request needs. In the app: reuse the existing Theme and stylesheet,
  blocks, screens, actions, entities (also other apps' public ones, §5), structures and
  client variables; no new Theme, stylesheet, block or screen unless the request needs
  it. For you: no working files, notes or scratch copies unless the task needs them;
  prefer editing one existing file over adding another.
- **Code quality from the first prompt.** ODC Code Quality analyses every app, and most
  of what it finds is cheap to avoid while building and risky to clean up later. Ask for
  it in each prompt, and check the revision you hand back (§15).

Every Mentor prompt states all three (the standing line in §10).

**Overlap the waiting with other work.** While a turn builds, write the next prompt,
plan the next screens, or test a screen already published. Another app, or a design
stream, can have its own session; their tenant writes still take turns, and each
publish is still confirmed.

---

## 0. The golden rules (read first)

1. **One session for the task.** Reuse the same Mentor session for every turn of a
   build (main skill). Start a fresh one only when the main skill says to, and publish
   first so nothing is stranded in the old one.
2. **Size each turn: one feature per prompt for screen work, bundle what rarely fails.**
   - **Screen features** that wire widgets, aggregates and logic together go one per
     prompt. Field-proven: one prompt carrying search + status filter + an extra column
     + progress bars + pagination + empty state + row click ran 17 min with no result;
     one prompt per feature landed each in 1-4 min.
   - **Bundle the turns that rarely fail** (each prompt costs a round trip of about
     4 min): a slice's whole data model (entities, attributes, static entities, foreign
     keys) with its sample rows (parents before children, §4) in ONE prompt; small,
     independent edits to one screen (labels, column order, a style class, a default) in
     ONE prompt.
   - **Ceiling: about 5 plan-item-sized changes per turn** (one entity / screen / server
     action / timer each; an entity with its attributes and rows counts as one). An
     all-in-one "library reference + shell block + 8-item nav + user lookup + re-parent
     every screen" turn wedges; the same work as three turns lands. **A library or
     cross-app reference add gets its OWN turn.**
   - **If a bundled turn fails, or its run can no longer be found**, part of it may have
     applied and even published: check the app's revision history before resending (a
     newer revision means it landed; resending duplicates entities or timers), re-read
     (`context_entities` / `context_screens`), then send only what is missing, smaller.
     On one large build, 44% of active time was waiting on Mentor: turn sizing is the
     biggest lever you have.
3. **First screen first: build down, not across.** The **first chunk ends in a screen
   the user can open**: the app, the one entity that screen reads and its sample rows,
   then a confirmed publish of that data model (the main skill publishes the data model
   before any screen turn), then the screen and its own publish. Built in
   layers instead (every entity, then every seed, then the screens), nothing is
   navigable until the end. Report **time to first screen** and which screen it was. The
   data does not wait for a design; only the theme and the screens need its values, and
   a screen is never built to a guessed design and remolded later: build screens in the
   order their designs land.
4. **Publish every chunk.** One chunk -> one publish -> one drive-test, not a batch at
   the end. Each publish is a tenant write you confirm first (main skill). It
   checkpoints the work (unpublished work lives only in the session), and a publish
   covering several chunks tells you only that *something* in the batch broke. Re-run
   the checks you kept for earlier screens rather than driving each again by hand.
5. **Verify against the tenant, not your memory.** After a publish, confirm the live
   revision (main skill), re-read what the chunk added with `context_*`, and screenshot
   it. Mentor's "done" is not proof it deployed.
6. **Test by driving the running app** with your harness's browser tool. "Saved and
   published" is not "the feature works", and a sub-agent reporting every chunk done is
   not evidence. Click the real button and assert on the rendered rows (§7 for the
   `fill()` traps). **Drive each computed field's undefined case**: a missing guard does
   not throw, it returns the type's default (a calculator shipped `8 / 0` as `0`, and
   every happy-path check passed). Feed empty, zero and out-of-range input.
7. **Get attribute types right the first time, and ask for sample rows, not seed
   logic.** Anything numeric or temporal that will be sorted, range-filtered or
   aggregated is Decimal/Integer or Date/Date Time, never Text: Text sorts
   `-6, 0.36, 1, 10, 12, 2.33`, and changing a type once data exists forces a rename and
   a reference sweep (§3). Sample data: send the rows and two requirements (§4); check
   the row count on the first screen that lists them.
8. **Copy the reference implementation; don't infer it.** Before wiring an app into a
   shared library / design system / suite convention, spend **2-3 read-only calls** on
   the apps that already consume it: `app_refs`, `context_themes`, `context_search` /
   `context_screens` on one consumer's layouts. Build the pattern they use: a shared
   library can ship a block that **no consumer uses**. Building several apps of a suite
   at once, name one owner per shared entity first (§5); a just-published public element
   Mentor says "doesn't exist" needs its model key (§5).

---

## 1. Mentor turn mechanics (on top of the main skill)

The main skill's "Mentor session round-trip" is the contract. What builds add:

### Refer to the app you are building

Put the key of the app you are building in each prompt's asset references, the publish
prompt included, and name any other app the prompt mentions in the message text. A run
that should have changed the app and whose result reports no change to it did not act
on it: say so before the next edit.

### Creating a new app: ask for the matching template

App creation is a confirmed Mentor turn (main skill): give the kind, the exact name and
the portfolio, and ask for the kind's standard application template. A web app created
without its template was observed never to publish (a start, then a failure carrying
only the asset key: nothing in `publish_status` or `publish_logs`); the same create with
the template published first time. Check on **this** tenant before creating:

1. **Template.** Search `app_list` for the template's name; confirm a row whose name and
   asset type match **exactly**, and use that name. Names and keys differ per tenant;
   don't pick by revision user or description (Mentor-created apps share the revision
   user, and a copy inherits the template's description).

   | Asset type | Template | Observed on one ODC tenant |
   |---|---|---|
   | Web app | `Template Web App`, **required** | with it: first publish succeeds. Without it: rejected, never saved |
   | Agent | `template_Agent`, **required** | with it: first publish succeeds |
   | Library | none | blank library, first publish succeeds |
   | Workflow | none | accepted, then fails the build (`OS-BEW-CODE-40001`, `OS-DPL-42203`): its Start node has no trigger. Ask Mentor to set the trigger before the first publish |

   If no template matches a web app or agent, **stop and tell the user**.
2. **Portfolio.** If the tenant's apps span several portfolios, ask which one and name
   it: cross-app reuse works only inside one portfolio (§5).
3. **Name.** Make sure no app in `app_list` has it: a taken name shows up only at the
   first publish, as the same silent failure. Build into the existing app, or rename.

Keep the new app's key from the run's per-app facts; never create the app a second
time while the first may exist (main skill).

**When a first publish fails, the case decides the recovery** (never blind-retry):

- **A web app created WITHOUT its template, failing with no publication key**: the
  platform never accepted it and never saved the app. Create it again naming the
  template (confirmed) only when the run's per-app facts show no app was created; if
  they don't settle it, ask the user to check ODC Studio first (a new app isn't listed
  until its first publish, main skill).
- **There IS a publication key**: the build failed and the reason is readable
  (`publish_status` for the `OS-*` code, `publish_logs` for messages). Ask Mentor to fix
  it in the same session.
- **Anything else** (a templated app, a Library or Workflow, no publication key): don't
  recreate or retry; keep the session and report a tenant-side problem.

**A tool description is not proof its inputs are obtainable.** Check that something in
the live catalog produces an argument before planning a flow around it.

### Reading a run: outcome first

- **Status and terminal result cover the whole run**, however few events you read:
  attempted / applied, validation error count with first messages, turn-level error.
  Read those first; skipping events cannot hide a validation error.
- **A growing event stream is not progress**: rotating "Thinking..." lines stream either
  way. Elapsed time against the budget below is the signal.
- **How much of the run to read, and when, follows the main skill** (after a status
  watcher returns, read the run from its first event). Read it before releasing the
  session: releasing drops the events.
- **Applied isn't clean**: an applied change can still leave validation errors.
- **A turn-level error means it did not finish**, even if applied with zero errors: the
  session may hold part of the change. Don't publish it; send a focused turn that
  completes the work. Field-proven: a shared menu-and-header edit split into single-
  concern turns landed cleanly.

### Turn budgets, and when to cancel

- **Structural work runs 8-12 min with long quiet stretches** (re-chroming a screen,
  re-parenting a widget tree, adopting a shell). Give a heavy turn **12-14 min** before
  considering a cancel (`mentor_cancel_prompt`), and cancel only to **send the work
  smaller**: a bare retry burns the same time. A real stall goes nowhere far longer (a
  modal with a confirmation dialog once ran about 30 min); retry a **simpler** version.
- **Cancelling is expensive**: it takes time to settle, may leave part applied, and
  races a run that already succeeded. Re-poll for the real terminal status and re-read
  the app before resending.
- **Use the model tier the main skill recommends** for multi-screen and data-model turns.

---

## 2. Publish gotchas

The publish itself (a confirmed Mentor turn, conflicts and merges, never re-publishing
on a timeout or an indeterminate result, confirming the live revision) is the main
skill's. On top:

- **Never trust `no_changes_detected: true`.** It has misfired on nearly every publish
  of an actively edited app. Confirm by the live revision and by behaviour changing.
- **On publish failure**: `publish_logs` for the code. When the publication succeeded but
  **deploy** failed, read the deploy messages (§12).
- **Someone edits the app in ODC Studio while you hold a session**: Mentor merges
  non-overlapping changes at publish and stops on a conflict; follow the main skill, and
  never reload the app in the session unless the user wants the session's changes gone.
- **A library must be RELEASED before consumers can find it**; publishing is not enough.
  Release the published revision as the main skill describes (confirmed, with a version
  the user agrees), then check once that its new or changed public elements show in
  `context_search` (wait about a minute and retry once if empty; `app_list` lists
  unreleased libraries too, so finding the library proves nothing). If only action
  bodies changed, the release's success is the confirmation; say it wasn't independently
  confirmed. If you can't release from here, ask the user to release it in the ODC
  Portal. A library or its public elements that can't be found is almost always a
  missing release.

---

## 3. Database migration constraints (THE big time-sinks)

When changing an **existing attribute's type** on an entity that already has data:

- **`OS-DPL-50204` / `OS-RDBE-GEN-40902`**: a non-convertible in-place change (Text ->
  Boolean, Text -> Date Time) with rows present.
- **`OS-DPL-RDBS-40020`**: you **cannot drop an attribute and redeploy one under the same
  name**; ODC also refuses any name ever deleted on that entity (`OS-RDBS-GEN-40003`).
- **The fix: a fresh attribute name** with the desired type (`ModifiedOn` (Text) ->
  `ModifiedDate` (Date Time); `UseYn` -> `IsActive` (Boolean)), and ask Mentor to update
  every reference (aggregates, expressions, forms, any Excel bootstrap). Prefer additive
  names once a redeploy has failed on a name.
- An attribute holding ids as plain numbers can stay a Long Integer soft reference
  rather than become an Identifier once data exists.

---

## 4. Seed / sample data (the When-Published timer pattern)

The seed runs with no user, so it is never sign-in gated: it writes through the entity
actions, not through a gated screen action (**outsystems-auth-and-deploy**).

### What to ask Mentor for
- **The rows, per entity**: a table each, about **12 dense rows** covering every filter
  dimension (a couple of values per dropdown x each category x active/inactive x several
  owners), every required field filled (empty ones poison later save tests). A child
  names its parent by the parent's natural key, never by an Id. **One row per record**:
  never comma-join values into a cell.
- **Two requirements:** the rows are there as soon as the app is published, and a later
  publish doesn't add them twice. Rows on a NON-empty table: "only the ones that aren't
  in the app yet", naming the key that makes a row new.
- **Not the implementation.** No action or timer names, no timer per entity, no guards,
  Create chains, JSON, loops or model-API calls: a recipe overrides what Mentor would
  have chosen, and per-entity timers run in parallel, so a child's can fire before its
  parent's rows exist.

### Why a recipe makes it worse (diagnosing a slow seed turn)
Mentor's model-change script is sandboxed (no `for` / `while`, no non-whitelisted
static calls), so it unrolls bulk work: about 40 rows as a create chain built a 23 KB
script and ran 15+ minutes; a 14-node chain timed out with
`OS-IDE-CONVERSATIONAL-50035`. A `ForEach` node inside the seed action is fine; one
`Create` node per row is what breaks. If a seed turn loops, cancel and resend fewer
rows, still as rows and requirements.

### ODC "Bootstrap Data from Excel" (design-time, ODC Studio)
- ODC Studio's **"Create Action to Bootstrap Data from Excel"** generates a
  `Bootstrap<Entity>` action embedding the `.xlsx`; headers = attribute names.
- **It loads only into an EMPTY table**: any row makes the timer skip (~110 ms) instead
  of inserting (~1 s+). To reload, clear the entity and republish.
- **Excel column types must match the attribute types**: `"String '' was not recognized
  as a valid DateTime"` = a text or blank column on a Date attribute.
- **Design-time only**: a developer, a model edit and a republish. An end user loading a
  spreadsheet at runtime is **outsystems-ui-recipes** §18; an app usually wants both.

### Building a typed .xlsx by hand
An `.xlsx` is a zip of XML (`xl/worksheets/sheet1.xml`, inline strings, `styles.xml`).
Text columns use number format `@` (keeps leading zeros); dates are the numeric
**serial** (days since **1899-12-30**) with a date style; booleans are `t="b"` with
`1` / `0`; the header row is the exact attribute names.

### Adding a FILTERED attribute after seeding: the seed won't backfill it
An insert-only seed never runs again once rows exist, so an attribute added later keeps
its DEFAULT on existing rows (NULL, not `0` / `""`, so `Attr = 0` misses them unless it
allows NULL). If a screen filters on it, the list is wrong. **Fix: a When-Published
REPAIR action** that UPDATEs existing rows, idempotent (guard on the current value),
next to the seed. Field-proven: an approval flag left a queue empty until backfilled.

### When-Published timers are ASYNC
They fire 15-60 s **after** the publish reports success, in parallel: wait a beat and
reload before concluding the seed failed.

### A timer that used up its retries never runs again: rename it
A failing timer is retried 3 times, then marked failed, and **later publishes don't
re-run it**, even after the fix. Ask for a **NEW timer under a new name** on the action,
delete the old one, and confirm by an `app_logs` line the action writes (e.g.
`SeedX: created=12`). Field-proven three times on one app.

### Repair and backfill actions
- **`OS-BERT-60406` "<Entity> with key '0' was not updated"**: the lookup found nothing.
  Load by key, **skip when not found**, update the fetched record; in a timer this error
  aborts the whole transaction.
- **`Substr` is 0-based**: `Substr(x, 1, 60)` dropped the first letter of every comment.
- **Never lower a stored total to the count of its sample children** (a repair setting
  `Count = count(children)` cut five correct totals, 7 -> 2). Only raise it, or ask.

### SQL seeds: never insert generated Ids
For advanced-SQL seeds of auto-number entities only (`Create<Entity>` ignores the Id):
an `INSERT` listing the Id column doesn't advance the sequence, so the first UI create
fails with `23505`. Let the database assign it (a shared-key extension, §5, is the
exception), look rows up by business key, and if one already ran, resync the sequence
to `MAX(Id)` in a one-off action (PostgreSQL
`setval(pg_get_serial_sequence(...), (SELECT MAX(...)))`), then test a UI create.

---

## 5. Entity design

- **Flat vs normalized:** for "show these ~600 rows in a table" with denormalized
  dimension columns, a **single flat entity** beats lookups and joins.
- **Multi-valued data = a child or join entity, one row per value**, never comma-lists.
- **Deleting an old model:** verify entity by entity with a **fresh** `context_entities`.

### Reusing an entity across apps (discover before you create)

- **Survey the tenant BEFORE modelling**: `context_entities` tenant-wide (libraries,
  connectors, other apps). Reuse or extend first; a parallel `Customer` next to an
  existing one is duplicated data.
- **Share by exposing it Public in the PRODUCER and referencing it from the CONSUMER.**
  ODC libraries **can't hold regular entities** (static ones are fine).
  1. In the owning app, ask Mentor to make the entity Public, and publish (confirmed).
  2. In the consumer, in a turn of its OWN: *"add a reference to the public `<Entity>`
     entity exposed by `<ProducerApp>`; do NOT create a new one."*
  Verify with `context_entities` on the producer and by driving a consumer screen.
- **Same portfolio only.** Across portfolios the owning app exposes a **REST API**.
- **A referenced entity is ALWAYS READ-ONLY.** If the consumer must write, the producer
  exposes a **service action** (across portfolios, the REST API). Say so rather than
  shipping a read-only reuse when the user expected edits.

### Building a suite of apps at the same time (decide ownership first)

Builders working in parallel each survey, find nothing yet, and each create their own
`Customer` (seen in practice; naming the owner up front fixed it).

- **Name one owner app per shared entity before the first model turn**, per app what it
  owns and what it references; settle ambiguity with the other builder first.
- **The owner goes first on the shared part** (create, expose, publish). Meanwhile a
  consumer builds only what doesn't depend on it (an `Order` without `CustomerId`, its
  own screens; its first-screen chunk uses one of its own entities). Once the owner
  shows it public, the consumer adds the reference, then the attributes pointing at it,
  then the rows using them.
- **Survey again right before you create** (fresh read; `app_info` on the owner).
- **Found a duplicate anyway? Fold it into the owner with expand / contract**, so the
  app stays consistent after every publish (model and data changes can't land together;
  overlapping ids silently mislink children):
  1. **Reconcile** each copy record to the owner's by business key (code, email, tax
     number); create only unmatched ones in the owner through its service action (or
     REST API); ask the user about multi-matches. Keep an `OldId` -> `NewId` map entity
     in the consumer.
  2. **Expand**: a new attribute next to the old (same portfolio: the owner's
     `Customer Identifier`; across: the id type the REST API returns), published with
     step 3's dual-write.
  3. **Dual-write, then backfill** existing rows (one-off action or timer, §4).
  4. **Catch up, then switch**: check every child's new value equals the map of its old
     one until zero mismatches; then repoint aggregates, screens and logic, publish, and
     drive a screen showing moved rows with their children.
  5. **Contract**: remove the old attribute first, then the copy and the map.

  Tell the user what moved.

### Splitting shared data across apps: one data app per business domain

When a solution needs several apps, **don't put all shared data in one "Common" app.**
Each business domain gets a data app owning its entities and the logic that writes them.
Example, a 17-asset loan-origination solution:

| Layer | Assets | Owns |
|---|---|---|
| Horizontal | Common Services (app), Common Patterns (library) | Industry-agnostic concepts only: `Customer`, `Document`, `Employee`, `Branch`, `AuditLog`. The library holds UI patterns and stateless utilities, no entities |
| Core (one app per domain) | KYC Services, Lending Services, Account Services, Sync Services | KYC: `KYCCustomer`. Lending: `LoanApplication`, `LoanOffer` and their statuses, tasks, notes. Sync orchestrates and owns nothing |
| Integration (libraries) | Core banking / credit bureau / regulatory | Wrap external APIs; no entities |
| Workflow + agents | Lending workflow; policy, fraud, conversation, document agents | The process and the AI steps |
| End-user apps (one per audience) | Customer mobile app, staff console, an evals harness | No business data, only static UI lists |

- **One owner per entity, a domain data app.** Others read by reference and write
  through its **service actions** (e.g. one `ServiceLoanApplicationSetStatus`).
- **Extend a shared entity from the domain app, don't widen it** (`KYCCustomer`'s key
  *is* the `Customer` identifier, a 1:1 extension).
- **Dependencies point down**; end-user apps hold screens, not business data; libraries
  hold logic, integrations and business-agnostic UI, no regular entities.
- **Writes across apps are not one transaction**: keep each business transaction in one
  domain, or design for it (idempotent service actions, a compensating step). See the
  ODC [distributed transactions](https://learn.outsystems.com/training/journeys/architecture-patterns-581/distributed-transactions-patterns/odc/629)
  and [sharing data](https://learn.outsystems.com/training/journeys/architecture-patterns-581/sharing-data-patterns/odc/628)
  patterns, and **outsystems-app-architecture**.
- **Stay proportionate**: one domain stays one app. A spec grouped by domain is the
  starting split; say which app owns each shared entity.

### Referencing a producer's new public element when the index can't see it

Mentor adds references through the public-element search index, which can lag a publish
by hours ("no public element with that name exists", while ODC Studio lists it):

1. **Prove it exists**: where the catalog has `context_graph`, query the producer rooted
   at the element for its model key (`<moduleKey>*<elementKey>`); if it answers
   `graph_pending` or an older revision, look again.
2. **Give Mentor that key**, in a turn of its own: "reference service action `<Name>` of
   `<Producer>` by its model global key `<moduleKey>*<elementKey>`; do not search by
   name." Publish (confirmed).
3. **Verify in the consumer's published model** (`context_graph`, new revision); Mentor's
   "added" is not proof. Only if this fails is it a manual ODC Studio step.

### Naming service actions a consumer will call
- **A web app can't expose a public server action**: the cross-app API is a **Service
  Action** (Public = Yes); `Public = true` on a server action fails `OS-BLD-40409`.
- **`Delete<Entity>` is taken** by the built-in, so Mentor names yours `Delete<Entity>2`:
  name it yourself (`Remove<Entity>`).
- **Idempotent setters, not deltas**: `Set<X>(key, value)` upserting on the natural key
  survives a retry; `Add<X>(key, delta)` double-counts.
- **A read-back that would create a dependency cycle** gets a small **read-model entity**
  in the shared producer, written by the owner through an idempotent service action.

---

## 6. Filters & search on an aggregate

For dropdown filters + text search over one list aggregate (`<ListAggregate>` over
`<Entity>`), ask Mentor for:
- **Screen variables**: `Filter<Attr>` (Text) per filter, `Filter<Status>` (Text,
  default `"All"`), plus the existing `SearchText`.
- **Distinct-value dropdown sources**: one aggregate per text filter **grouped by** the
  attribute, sorted ascending, value = label, with an "All" / empty option.
- **Boolean / status filter**: a static All / Active / Inactive list.
- **AND-combined aggregate filters**: `Filter<Attr> = "" OR <Entity>.<Attr> =
  Filter<Attr>`; `Filter<Status> = "All" OR <Entity>.<BoolAttr> = (Filter<Status> =
  "Active")`; the existing `SearchText` search.
- **OnChange** of each dropdown refreshes and resets pagination to page 1; keep a Search
  button that applies all together.

The ready prompt is in §10; detail and the "stray 0 in a dropdown" trap:
**outsystems-ui-recipes** §5.

---

## 7. Browser-testing gotchas (whatever browser tool your harness has)

- A scripted `fill()` on **Reactive inputs and native `<select>`** does NOT reliably fire
  `onChange` (a search runs against the PREVIOUS value), and hand-dispatched DOM events
  don't drive Reactive inputs at all. Fill then press Enter, or click the real button,
  and wait for the expected rows.
- **`fill()` masks keystroke-level bugs**: a variable reset on every keystroke looks fine
  under `fill()` while a user's text vanishes. Test free-text inputs once with real
  keystrokes, and check `maxLength` (a 50-character question box shipped unnoticed).
- Text snapshots for behaviour, screenshots for visuals. Images over about 2000 px reach
  the model scaled down: viewport shots for detail, full-page only for layout.
- A **login wall is expected** on protected screens: note it; don't claim behind-login
  behaviour passed.
- **Register-then-clean-up**: after driving a Create, verify the row's values, then
  **delete it** and confirm it's gone (a bootstrap won't reload a non-empty table).
- **Test at the widths users use.** A grid that stacks as cards at desktop width is the
  app's CSS (**outsystems-css-theming**). Say what you couldn't test.

---

## 8. Sign-in: wire it, activate it only on request

- **Activating sign-in is the user's decision.** "Add login / users / auth" means wire
  it: screens, roles, the logout. Switching screens to Authenticated, setting the auth
  scheme, linking the user provider and enabling redirects happens only when the user
  explicitly asks. Until then, the screens you build stay Anonymous; an "anonymous
  screen" warning on them is by design.
- **The template's pre-gated screens stay as they ship** (`UserProfile`,
  `ChangePassword`: `AnonymousAccess = False`).
- **Anonymous screens, gated actions**: whenever sign-in is built, every write and every
  role-restricted action is refused in its server action and hidden on screen. No screen
  gains a login wall, so this is not activation (**outsystems-auth-and-deploy**).
- **Exception: the runtime `ImportData` screen ships `AnonymousAccess = False`**: an
  anonymous bulk import lets anyone with the URL overwrite the data. (A role alone does
  not gate; the property does.)
- **Without active sign-in, audit fields take a literal user**, e.g. `"Admin"`.

### What "wire the login" concretely means in ODC
- **Reuse the template's auth screens** in the **`Common` flow** (`Login`,
  `ChangePassword`, `RecoverPasswordRequest` / `Reset`, `UserProfile`,
  `InvalidPermissions`); don't build new ones. Point `Login`'s success path at your home
  screen, add a real **Logout** link (`DoLogout` -> Login), show invalid credentials
  inline. Nothing more.
- Verify after publish: the home screen loads with **no login wall** and, signed out,
  offers no write or role-gated control. Real sign-in and role checks that deploy:
  **outsystems-auth-and-deploy**.

---

## 9. Diagnosing runtime failures

`app_logs` (errors) for server errors and stack traces; `app_traces` (errors or slow)
for the failing request. Loop: pinpoint -> a Mentor fix turn in the same session -> a
confirmed publish -> re-test -> the error gone in the browser and in a fresh `app_logs`.

---

## 10. Reusable prompt skeletons (paste into a `mentor_prompt`)

**The standing line, closing every prompt below:**
> Use OutSystems UI widgets, blocks and utility classes wherever one fits; custom markup
> or CSS only to style an OutSystems UI element where none does. Change what already
> exists (Theme, stylesheet, blocks, screens, actions, entities, structures, client
> variables) before creating anything, and add only what this request needs.
> Keep it clean for ODC Code Quality: aggregates rather than SQL where one can do it; no
> query inside a loop; one query with a join instead of a chain where each needs the one
> before; a record limit on every query that doesn't need all its rows (Max. Records on
> an aggregate, LIMIT in the statement of a SQL node); List.Empty to test for an empty
> list, never a count; validation and database writes in server actions, one server call
> per client action; the role a screen checks is checked again in the server logic it
> calls, with the user read on the server; statuses and fixed lists in static entities;
> CSS in the Theme; a description on each server action; flows under 50 nodes, with
> comments on the main steps from 20 up; nothing left unused.

**Add filters to a list screen (single aggregate):**
> On <Screen>, add dropdown filters [<Attr1>, <Attr2>, ...] and keep the text search.
> For each text filter create an aggregate over <Entity> grouped by <Attr> (distinct,
> sorted ascending) and bind the dropdown options to it with an "All" (empty) default.
> Add screen variables Filter<Attr> (Text). Extend <Aggregate>'s filters AND-combined:
> (Filter<Attr>="" OR <Entity>.<Attr>=Filter<Attr>). For a boolean status use a static
> All/Active/Inactive list mapped to the boolean. Each dropdown OnChange refreshes the
> aggregate and resets paging. Confirm 0 validation errors. Do not change
> authentication or which screens are public. <standing line>

**Change an attribute's type when data exists:** don't. Ask for a NEW attribute with the
target type and every reference migrated (§3). <standing line>

**Seed an entity's sample data:** the rows (a table per entity, a child naming its
parent by natural key) with the entity, plus the two requirements from §4; no action or
timer names, no timer per entity, no guards or loops. <standing line>

**Bootstrap an entity from Excel (ODC Studio, not a Mentor prompt):** headers =
attribute names, matching types, empty table only (§4).

**Runtime bulk import from Excel (offered, never a default).** When the app manages
data users bring in, ask first and settle sign-in in the same question: the screen is
always gated (§8), so if sign-in is ruled out it doesn't ship, and say so. What they
get: one `ImportData` screen from a single top-menu entry, a per-entity blank template
(headers only, blank Id column), a **Download current data** export, and an upload that
**replaces** the entity's data by default, with **Add and update** as the second mode.
**outsystems-ui-recipes** §18 is the single source of truth; build the screen and its
dropdown once, then each entity's actions in its own turn. <standing line>

**Make Mentor apply a change it thinks is already there (§12):**
> Set <X> to exactly <Y>. Apply this change even if it looks already set. Do not just
> audit. <standing line>

---

## 11. Second-pass lessons (seed variety, i18n, badges, modal inputs)

### Seeding varied showcase data on a NON-empty table
Same request shape as §4 ("only the ones that aren't in the app yet", naming the key).
Give rows **cross-cutting** values so filters combine meaningfully
(BrandA+TypeX+GroupA+active, BrandA+TypeY+GroupB+inactive, ...); distinct key prefixes
per group keep them unique and easy to delete.

### Delete-by-attribute removes the whole group
`DeleteBy<KeyAttr>` removes **ALL rows sharing that value**. To remove one stray row,
target its primary key or unique business key.

### Language toggle: labels only, one default language
- Switch on the built-in **`Client.UILanguage`** (it persists across reloads); don't add
  a custom client variable. Two header-link screen actions set it (active pill via a CSS
  class expression); every label = `If(Client.UILanguage = "EN", "<EN>", "<other>")`,
  re-rendering without a reload.
- **Translate the chrome, not the data**: titles, filter labels, column headers,
  buttons, field labels, helper text, derived labels like a badge's text; also
  validation messages, toasts and the pagination count (§13). Stored data stays put.
- Give Mentor the FULL label list in both languages in one prompt (about 40 labels);
  some widget-tree lookup errors along the way are normal. Easy to miss: the
  DropdownSearch **"All"** prompt and the **"Total N items"** text inside blocks. Recipe:
  **outsystems-ui-recipes** §6.

### Status badge from a boolean
Replace a Y/N cell with OutSystems UI's **Tag / Badge** widget whose colour class
switches on the boolean (**outsystems-osui-idioms**); reuse classes the stylesheet
already has, and add one only if none exists.

### Reactive modal inputs + mis-wired success paths
- A scripted `fill` on **Reactive modal inputs** may not commit, so Register can show a
  stale "<field> is required" while the row IS created.
- A message showing while the write still happens can also be a **mis-wired success /
  error connector** (a save's success path routed into the "required" branch). Fixed
  path: clear error -> close modal -> refresh -> toast.

---

## 12. Third-pass lessons (deploy-time validation, audit-skip, audit fields, rebrand)

### `OS-DPL-50205` "Model features validation failed": the deploy-time trap
- A deploy-time model check Mentor's validation does **not** catch: clean turn, accepted
  publish, failed deploy. It is **deterministic**: don't burn publishes re-trying it.
- A cause seen: **an invalid model feature in an expression**
  (`GetUser(GetUserId()).User.Name` stamping `LastModifier`); a literal or simple session
  value fixed it. Another: a role check naming a nonexistent role, or the generic
  `CheckRole(<role>, <user>)`, in expression widgets as well as actions.
- **Read the real message, don't guess**: `env_deploy_history` -> the newest errored
  entry -> `deploy_messages` names the feature (`OS-BLD-40409` ... "a feature that has
  been removed"); `publish_logs` may have nothing. Procedure:
  **outsystems-auth-and-deploy**.

### Mentor "audits and skips" when the model already looks right: be directive
- Mentor may audit and decline a change that *appears* done: use the §10 "apply even if
  it looks already set" prompt.
- A turn works on the **session's current model, unpublished edits included**; when in
  doubt, ask Mentor to report the current state and validation messages.
- **A fix that publishes without changing behaviour: don't resend it.** Send **INVESTIGATE
  THEN FIX**: STEP 1 read-only, specific questions (what each input binds to, where it's
  initialised, the save action's full flow and the server action it calls); STEP 2 fix
  ONLY what the report shows. Field-proven on a "Save draft" that reloaded old values.

### Audit fields (Modified On / Modified By): stamp server-side, never edit
- **Remove their inputs** from the form and set them **inside the save server action**
  (`ModifiedDate = CurrDateTime()`, `LastModifier` = session user or a literal); keep the
  attributes and the action signature.
- **Give the explicit left-to-right column order**: it is a real requirement.
- Verify: register with only required fields; the row shows today's date and the user.

### Rebranding a stock screen (e.g. Login)
Change the existing Theme's **colour variables** (primary -> the brand hex) rather than
restyling widgets, and **reuse the app's existing logo asset**; exact values from a
design per **outsystems-ui-exactness**. Restyling doesn't activate sign-in.

### Localized-UI test gotchas
- **Substring button collision**: a localized Register label can be a substring of
  New-item's; select by id or exact match.
- A mis-fired empty submit can create a **stray row**: delete it by primary key (§11).

---

## 13. Fourth-pass lessons (sorting, page size, deep i18n, auto-code UX, DropdownSearch, SPA timing)

### Server-side column sorting on a paged aggregate
- Text `SortColumn` (default `"<Entity>.<PK>"`) + Boolean `SortDescending`; replace the
  aggregate's static sort with one **dynamic sort** on `SortColumn` (+ `" DESC"`), so
  the database sorts **before paging**.
- `OnSortColumn(SortBy)`: same column -> flip; different -> ascending; always
  `StartIndex = 0`, refresh; leave search and filters alone.
- **Sort indicators are OutSystems UI Icon widgets, NOT unicode glyphs** (`▲▼↕` render
  as boxes): three conditionally visible icons per header.
- **Sortable headers are Links and inherit the theme's link colour**; an empty style
  class doesn't override it. Reuse a header class the Theme stylesheet already has, or
  add one there (`color:#000 !important; text-decoration:none !important` on `a` and
  `a:hover`), on non-sortable headers too. Recipe: **outsystems-ui-recipes** §2.

### Rows-per-page (page-size) control
Bind **Max. Records** to an Integer `PageSize` (default 12) and a DropdownSearch over a
10 / 12 / 25 / 50 / 100 list built on initialize; `OnChangePageSize`: `PageSize =
TextToInteger(Selected.Value)`, `StartIndex = 0`, refresh. Recipe:
**outsystems-ui-recipes** §3.

### Deep localization: messages and pagination, not just chrome
- Real bugs: a validation message and the save/delete toasts stayed in one language.
- **OSUI Pagination's built-in count is single-language**, class **`.pagination-counter`**
  (a guessed `.pagination-count` does nothing: check the widget tree). Hide it, show a
  bilingual "x-y of N items" expression, and lay the footer out as a row (pager left,
  count right).

### Auto-generated record code (a computed business key): the UX trap
- `Generate<Entity>Code(<Category>)`: max numeric suffix + 1 for the category,
  zero-padded, as a server action (MAX aggregate + `FormatText`).
- **The trap**: a required, editable code input whose check fired before generation
  blocked every save. In create mode make it **read-only** ("Auto-generated"), **skip
  its required check**, generate before save (optionally preview on the category's
  OnChange); edit mode keeps the code read-only.

### Driving a DropdownSearch (virtual-select) in a browser test
Open it by the **combobox** role (the Nth when several say "Select an option") and pick
by the **option** role; plain text matching can hit a grid cell and open an edit modal
whose backdrop then eats every click. Verify by the pagination summary ("1-25 of 608").

### Navigation and timing quirks (Reactive single-page apps)
- The app URL often returns `net::ERR_ABORTED` (the app intercepts navigation, and right
  after a publish the module is swapping): go to `about:blank`, then the **base** URL,
  waiting 15-30 s after a publish. Deep links to `/<Screen>` also abort: open the base.
- **Async grid refresh**: right after sort / page size / search the snapshot shows the
  old rows; wait for the settled count.
- `Client.UILanguage` persists across a reload: click the switch to change it.

### Sign-in expiry mid-build
Re-authenticate per the main skill's "Authenticating" (stop and say so if it needs the
user). **A Mentor run keeps running server-side while you are signed out**: poll the
**same run** afterwards rather than resending the prompt.

---

## 14. App-completeness defaults: propose these even when unasked

Propose them when you plan; leave one out only when the user rules it out.

- **Entity (ER) diagram**: entities and relationships (foreign key, many-to-many,
  parent-child) spelled out: the cheapest check of the model before the first model turn.
- **MainFlow as a grid, not a line**: ask Mentor to arrange screen nodes in rows of 3-4,
  one entity's list / detail / edit per row, in the turn that creates the screens or
  once later.
- **Login / Logout**: unless the user says no sign-in, wire the template's Login and a
  Logout, styled like the app, not activated (§8). Signed in, the header shows the
  user's name and role; an initials avatar uses the **first and last letter** of the
  name ("Sofia" -> "SA"): `ToUpper(Substr(Name, 0, 1) + Substr(Name, Length(Name)-1, 1))`.
  Header recipe: **outsystems-ui-recipes** §8.
- **Building to a design, every screen has a design first**: a screen that surfaces
  mid-build (a dead-end link, a user ask) is designed in the same source and tokens
  before it is built (**outsystems-ui-exactness**).
- **Sample data by default** (§4), and the **runtime bulk import offer** (§10) when users
  bring their own data.

### The minimum drive-test matrix
- **A table row that leads somewhere is clickable across its whole width** (the row's
  OnClick, `cursor:pointer`, hover background, keyboard reachable, event stopped on
  nested buttons); per-cell links only for different destinations or destructive
  actions. Recipe: **outsystems-ui-recipes** §2.
- On every app, drive:
  - **navigation**: every menu entry, link and row click (click a row on **blank space,
    not the link cell**);
  - **search, filters, dropdown filters**: each actually narrows the rows;
  - **pagination**: forward, back, page size;
  - **sorting**: each sortable column, both directions, across pages;
  - **every CRUD action**: assert the row's values, not just a toast;
  - **every dropdown, at rest and after a round trip**: none ever shows a literal "0";
    each ships with a labelled placeholder or "All" (**outsystems-ui-recipes** §5).
- **An `ImportData` screen** is checked by when each check can run
  (**outsystems-ui-recipes** §18, "gate it from the first publish"). It is gated from
  its first publish: **signed out**, it bounces to Login. **Signed in with the role** (a
  session the user provides or authorizes; without one, report these unverified):
  the menu entry reaches it, the dropdown lists every importable entity, picking one
  shows the downloads, upload and Import button, and **both downloads** are right off
  disk (template headers-only with a blank Id; export with every row, its Id, foreign
  keys as numbers, same columns and order). **The upload round trip** needs file upload; if your browser tool can't, say a
  person must test it.

### The spec is the contract: requirements, rules and stories per item
- **Everything in the spec is scope**: each identified item is implemented or a recorded
  gap with its reason; a section that fed nothing into build, tests or hand-off is a
  coverage bug. Overview, non-functional and open-question sections are context: honour
  them and surface the open questions.
- **Business rules**: implement each, trace it to what enforces it, and **drive-test it
  individually** (trigger the condition, assert the outcome).
- **A gate that reads an OPTIONAL related record treats "no record" as NEUTRAL.** An
  empty aggregate over a registration or credit check must not route to the block
  branch; block only a record present AND failing. Field-proven: a missing registration
  blocked every order.
- **User stories**: each story's journey driven end to end against its acceptance
  criteria, one verdict per story.

### Handing the app over
- What was built and what wasn't (with reasons), and what was tested versus not.
- **Code quality** (§15): the revision analysed, what was fixed and what is left with the
  reason, or why it wasn't checked. Without this line the hand-over is incomplete.
- **Size in Application Objects (AOs)**: currently each screen, entity and API method is
  1 AO (ODC also counts custom Events; blocks, actions, roles, timers and processes
  don't). The definition changes, so verify it:
  <https://success.outsystems.com/support/licensing/application_objects/> (client-side
  rendered; if a fetch is empty, use the source
  <https://raw.githubusercontent.com/OutSystems/docs-support/master/src/licensing/app-object-count.md>).
- **How real data gets in.** With an `ImportData` screen: sign in, open it, pick entity
  and mode, download the template or data, upload, read the counts; state the account
  and role needed and who grants it, which mode is assumed (Replace overwrites the
  entity, Add and update deletes nothing), and that seed timers retire once real data is
  in. Without one, say so and give the developer routes: which timer seeded each entity,
  how to clear samples, ODC Studio Bootstrap from Excel (§4), the app's forms or an API,
  and disabling the seed timers. Never describe an import route the app doesn't have.

---

## 15. Code quality: ask for it up front, check it before handing over

The main skill's "Check code quality after a build" workflow owns the analysis: when to
run it, how to read it, what to fix and what to report. Field-proven: six apps built
without these rules had 313 findings besides the ones their public screens cause. The most
frequent were the first five rows below, and a clean-up afterwards removed two thirds.

### What to ask for, and where to be careful

| Ask Mentor for | Careful |
|---|---|
| `List.Empty` to test for an empty list, not `Count` | A count the user sees stays a count |
| Comments on the main steps of a flow of 20 to 50 nodes; a split into smaller actions above 50, where comments no longer clear the finding | A split must stay in the same transaction. Say why a step is there, not what the node is |
| One query with a join instead of a chain of queries | Keep a left join where the related record can be missing. Separate checks with their own messages stay separate |
| A record limit: Max. Records on an aggregate, a `LIMIT` in the statement of a SQL node | On a SQL node Max. Records only cuts what is returned: the database still reads every row, and the finding stays. A limited SQL query needs its own count query for paging. No limit where all rows are needed: totals, exports, a comparison of counts |
| No query, and no action that queries, inside a loop: read the data once before it | See below: this rewrite is the one that breaks results |
| One server action per save or per client action, holding the validation and the writes | The form's own checks stay, for the message next to the field |
| Screen data from aggregates and data actions, not server calls in On Initialize, On Ready, On Render or On After Fetch | Leave a call that must run first, such as one that refreshes statuses the screen then reads |
| The role a screen checks, checked again in the server action, data action or aggregate filter behind it; `GetUserId()` on the server, never sent from the client | A screen or action the user wants open to everyone stays open. An action meant for one role keeps its server check even when its screen is public (§8) |
| Statuses and fixed lists in static entities, configuration in settings | Rename nothing that already holds data (§3) |
| CSS in the Theme, not inline or in a screen's style sheet; images up to 1024 px and 500 KB | - |
| A REST API consumed through a library that wraps it | A library is a separate asset with its own release: agree it with the user first |

The full list, with the fix for each finding, is in the ODC documentation:
<https://success.outsystems.com/documentation/outsystems_developer_cloud/monitoring_and_troubleshooting_apps/manage_technical_debt_in_odc/>.

### Rewrites that pass validation and still go wrong

Validation can't see these. Name them in the prompt, and test the numbers afterwards:

- **Two lists walked side by side.** After "remove the query from the loop", Mentor may
  read parents and children as two lists and match them by position. One parent missing
  from either list blocks the walk, and every later row reads as empty (paid invoices
  became unpaid). Ask for **one** query with a left join, sorted by the parent's Id.
- **A lost lock.** A counter read with `Get<Entity>ForUpdate` inside a loop must still be
  locked, once, before the loop, or two runs can hand out the same number.
- **A limit on a query that feeds a total.** The page looks right and the total is short.
- **A grouped aggregate ignores a dynamic sort.** The header icon changes and the rows
  don't. Use a plain aggregate for the list, and a second one for the grouped value.
- **A paged list whose sort isn't unique** repeats some rows and never shows others. End
  every sort with the record's Id.
- **`LIKE` in a SQL node** fails at runtime on text attributes. The column needs its
  collation set inside the function: `caseaccent_normalize({Entity}.[Attr] collate
  "default") LIKE caseaccent_normalize(@Pattern)`. An aggregate filter needs none of this.

After a clean-up turn, compare before and after: the same rows, order and totals on each
screen that reads a changed query, and one real run of each changed action.
