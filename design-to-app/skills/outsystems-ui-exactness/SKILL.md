---
name: outsystems-ui-exactness
description: >-
  [Beta] Reference for design-to-screen parity on an OutSystems app, whatever the design tool: literal hex/px/radius claims read off the design and cited in every Mentor prompt, inspecting the live OutSystems UI DOM before writing CSS for its chrome, a per-screen claim table (design pack) before any UI turn, and one Mentor turn, one confirmed publish, then a check of every claim. Use while building or editing screens, Theme or chrome against a design (a design-tool frame, code mockup or supplied export), or when checking a built screen against it. A reference used during a build, not an entry point for "build me an app". Not for: starting a new app from a written spec -> outsystems-spec-driven-build; starting a new app or screen from a design -> outsystems-design-to-app (it owns that end-to-end flow); reading values out of Figma -> outsystems-figma-design-source; picking widgets with no design to measure against -> outsystems-osui-idioms; a layout that clips at narrow widths -> outsystems-css-theming.
license: MIT
compatibility: Requires the `outsystems` MCP server connected and authenticated, with the session-based Mentor tools available, and builds on the main `outsystems` skill for session, polling, publish and confirmation rules. Mentor must be enabled on the tenant. Whatever design tooling the session has (a Figma MCP, code mockups or supplied exports), plus a browser tool to check the live app.
metadata:
  version: "1.0.0"
  author: outsystems-r-and-d
  maturity: beta
---

**Beta Feature.** This skill is a Beta Feature: a non-final OutSystems capability provided to collect customer feedback. It can change significantly, including through breaking changes, or be discontinued. The first time you use this skill in a conversation, tell the user it's a Beta Feature and share <https://www.outsystems.com/legal/beta-features-agreement>.
# UI Exactness

The reference for making a built OutSystems screen match its design, in every
design medium. When a design is in scope, the **visual result and structure** of
the built app must match it: the design is a **specification**, not inspiration.
Other skills and prompts **point here** rather than restate a second checklist.

**Design source of truth (SOT)** is whichever artifact the design comes in: a
design-tool frame (for Figma, Skill **`outsystems-figma-design-source`** has the
extraction mechanics), a code mockup (HTML/CSS), or a supplied export (screenshot /
PDF) with its stated values. The rules don't change with the medium; only the
*extraction* does.

**How this fits the other skills.**

- **Load the main `outsystems` skill first.** Session lifecycle, polling,
  publishing, confirmations and app creation come from it; where this skill seems
  to differ, the main skill wins. Every publish below is a Mentor turn that asks
  Mentor to publish, confirmed with the user first.
- **Building a new app or screen from a design?** Skill
  **`outsystems-design-to-app`** owns that end-to-end flow: its `spec.json` carries
  the tokens and acceptance items, its batch prompts are used as written, and its
  Step 6b visual check and fix passes (at most two) are the loop. Use this skill
  there as the detail (how to write claims with literal values, which OutSystems UI
  DOM to inspect, how to check each claim) and put the claims inside that skill's
  spec and fix-turn items rather than replacing its prompts with the skeleton below.
- Outside that flow (a Theme, chrome or screen edit against a design on an existing
  app), this skill is the procedure: claim table, one Mentor turn, one confirmed
  publish, claim check.

## Core rules

1. **Literal numbers from the design SOT** in Mentor prompts and claim tables
   (hex, px, radius, type), never "teal-ish" or "closer to the design".
2. **DOM before CSS** on OutSystems UI chrome (LoginInfo, Menu, Search, Table,
   Pagination).
3. **One Mentor turn, one publish, then check every claim**; a follow-up fix turn
   lists only the failed claim ids. Each publish is confirmed with the user first.
4. **Product rules and interactions the design lacks** get an explicit written
   contract before implementation.
5. **OutSystems UI first.** Reach parity with OutSystems UI widgets and patterns
   (native widgets, OutSystems UI blocks, documented utility classes) styled with
   Theme values. Custom markup or custom CSS only where no OutSystems UI element
   fits, and then only to style an OutSystems UI element. Never replace a fitting
   widget with custom markup to match pixels. Which widget fits which design
   element: **`outsystems-osui-idioms`** (its block-mapping table). Order:
   [Implementation ladder](#implementation-ladder-exact-look-disciplined-app-model).
6. **Reuse before adding.** Change what exists before creating anything: the app's
   existing Theme and stylesheet, Blocks, screens, actions, entities, structures and
   client variables. No new Theme, stylesheet, Block or screen unless the request
   needs it. For you: no working files, notes or scratch copies the task doesn't
   need; prefer editing one existing file over adding another.

The closed loop is in [Agent enforcement](#agent-enforcement-1-for-1-is-a-closed-loop).

## When to use

- Any Mentor turn that changes Theme CSS, Layout, Menu, LoginInfo, filters or
  inputs against a design.
- Writing the token and acceptance claims of a design build, and checking a built
  screen against its design.

## When NOT to use

- Non-UI / data-only Mentor turns with no design in scope.
- Starting a new app from a design → **outsystems-design-to-app**; from a written
  spec → **outsystems-spec-driven-build**.
- Reading or authoring **Figma** files → **outsystems-figma-design-source**; come
  back here for the claims and checks.
- OutSystems UI widget choice with no design to measure against →
  **outsystems-osui-idioms**.
- A layout that clips or misaligns at narrower widths → **outsystems-css-theming**.

## Contract

- **Role of the design SOT:** binding contract for look + structure (regions,
  components, tokens, copy, states). Not a moodboard.
- **Banned soft language:** "close enough", "inspired by", "approximate the
  layout", "make it closer to the design", planned multi-turn remold loops, and
  accepting a known visual gap up front as a limitation. (A claim still failing
  after the fix-pass budget is reported to the user as a gap by its claim id; that
  is honest reporting, not acceptance.)
- **Banned in Mentor prompts:** invented widget trees, mystery CSS class names,
  Container piles that reinvent OutSystems UI, fake Block names, tokens that are not
  in the claim table.
- **Build method:** read literal values from the design SOT (Figma: design context,
  metadata and variables; code mockup: the file's own CSS/markup; export: the stated
  values) → write the **design pack** claim tables (or the equivalent tokens and
  acceptance items in a design-to-app spec) → Mentor prompts **cite concrete values
  and named OutSystems UI blocks / existing Blocks**. Parity is reached with
  OutSystems UI widgets and Theme values (core rule 5), not by swapping widgets for
  custom markup. Forbidden Mentor prompt: "make Home look like the design."
- **Verify method:** re-read the design SOT; assert each **measurable claim**
  against the Theme CSS and the live UI. Screenshots attach as **evidence that a
  claim passed**, and as the side-by-side view the user reviews; they are never the
  definition of fidelity on their own (no PNG-to-PNG as the only check).
- **First shot:** incomplete claim set → **do not build** that screen. A failed claim
  means the claim table or the Mentor citation was incomplete; fix that in one
  scoped fix turn, not a planned multi-turn remold loop.

## Viewport policy

Two widths are not two laws:

1. **Design authoring frame**: often wide (e.g. 2560×1440 or ~2320). Use it to
   *read* layout, insets and tokens.
2. **App measure widths**: what the claims actually assert. Record them in the
   screen's Viewport table (commonly `@1200` and `@1440`). A browser tool may cap
   its window below the design width; note the gap, and the user may re-check at
   full width.

"Fill the frame" means use the main content column with **design-measured
insets**: not zero padding, not an arbitrary `max-width` (~1200) unless the frame
shows a contained column, not stripping gutters to hide dead space. Dead space
under short tables → drop min-height / flex-grow on wrappers.

Every chrome claim that can wrap states which measure widths apply.

## One-shot Mentor protocol (mandatory)

Mentor cannot see pixels unless you attach them, and a soft prompt burns a full
publish cycle. Every UI / chrome / Theme turn follows this order, **no exceptions
for "small" polish**:

```text
1. Design numbers  → the design SOT (Figma: design context; mockup: its own
                     CSS); copy hex / px / radius / type
2. Live UI DOM     → with a browser tool, read the target region's HTML + computed
                     styles and the existing Theme rules (required for LoginInfo,
                     Menu, Search, Table, Pagination, or any OutSystems UI wrapper)
3. Claim table     → update tokens.md / screens/<Name>.md with measurable claims
4. Mentor prompt   → the claims, literally (skeleton below; no soft language)
5. Publish once    → confirmed with the user; check each claim; only then a
                     scoped fix turn if a claim failed
```

### Hard rules

1. **Paste the design's numbers, don't paraphrase.** Height `64px`, bg `#0b2149`,
   underline `3px #00a38a`, avatar `34px #1966b4`, input border `#e0e5ed` /
   radius `10px`: write those literals into the Mentor prompt and the claim table.
2. **DOM before CSS on OutSystems UI chrome.** Design-tool layers are not the
   OutSystems DOM. UserInfo / Menu / Search wrappers often nest Log out or inputs
   inside `if-widget` / `.margin-left-s` / `span.input-search`. CSS that targets the
   design's mental model will miss. Inspect the live HTML and the existing Theme
   rules **before** the first Mentor turn for that chrome, and quote what you found
   in the prompt.
3. **One Mentor turn per chrome concern.** Top bar + avatar menu + shared inputs
   can share one Theme turn **if** the prompt lists every claim. Do not ship
   "avatar-only, hide Log out" and then rediscover logout later without a written
   interaction contract.
4. **Product rules override the design when they are stated.** Example: a spec
   rule "no Archive item in the main nav" wins over a nav link in the design. Record
   the override in the claim table; do not silently oscillate.
5. **Interactions missing from the design need an explicit contract.** If the
   design shows an avatar only but the app needs Log out, write the contract first
   (click opens a panel with username + Log out) in `screens/*.md`, then implement:
   do not try hover, then click, then always-visible across three publishes.
6. **No soft Mentor prompts.** Ban: "closer to the design", "polish the header",
   "improve inputs". Require: numbered claims with hex/px + selectors + a pass/fail
   checklist.
7. **Verify against claims, not impressions.** After the publish lands, check each
   claim in the live DOM (computed style / presence). A miss → one scoped fix turn
   citing the failed claim id, not a broad remold.

### Mentor prompt skeleton (for a standalone Theme / chrome / screen turn)

Send it as the `mentor_prompt` message. Inside an `outsystems-design-to-app` build,
use that skill's batch and fix-turn prompts instead, with these claims as their
items. Ask Mentor not to publish in this turn; publish in its own confirmed turn.

```text
SCOPE: ‹screen or Theme chrome› — 0 new validation errors. Do not publish.

DESIGN SOURCE: ‹Figma file + node / mockup file / export› (claim table screens/‹Name›.md)

CLAIMS (must all pass after publish):
C1. ‹element› ‹property› = ‹exact value›  (e.g. top bar height 64px, bg #0b2149)
C2. …
Cn. …

LIVE DOM (from inspection; omit only if no OutSystems UI chrome):
- wrapper: ‹selector / outerHTML summary›
- target nodes: ‹.user-info / .app-menu-link / span.input-search …›
- pitfall: ‹e.g. Log out inside if-widget .margin-left-s; CSS must reach it›

OUTSYSTEMS UI FIRST: use OutSystems UI widgets, blocks and documented utility
classes, styled with Theme values; custom markup/CSS only where none fits, and
only to style an OutSystems UI element. Never swap a widget for custom markup to
match pixels. Order: OutSystems UI → Theme CSS → custom last → Block if reused.
REUSE FIRST: change the existing Theme, stylesheet, Blocks, screens and actions;
create nothing new the request doesn't need.
Theme comment marker: /* revN-‹slug› */

CHECKLIST (checked on the live app after publish):
- [ ] C1 …
- [ ] C2 …
Do not approximate. Do not "match the design" without the values above.
```

When the design is a file, attach it to the turn as the main `outsystems` skill
describes for attachments, alongside the claims (never in place of them).

### Anti-patterns (learned the hard way)

| Anti-pattern | Do this instead |
|--------------|-----------------|
| Soft prompt → publish → screenshot → soft prompt | Claims + DOM → one Mentor turn → claim check |
| Hide Log out with CSS for an "avatar-only design" | Write the interaction contract; implement the click menu once |
| Assume `.user-info > a` reaches Log out | Inspect the live UserInfo HTML first |
| Active underline "teal-ish" | `::after` 3px `#00a38a !important` (and remove the OutSystems UI border) |
| Replace an OutSystems UI widget with custom markup to hit the pixels | Style the widget with Theme values; see core rule 5 |
| Reuse a previous turn's CSS assumptions | Re-read the claim table + live DOM for this turn |
| Several publishes "getting closer" on the same header | Treat as a process failure; rewrite the prompt with claims |
| PASS on `.pill-selected` / `.is--active` class only | Assert the **computed** selected bg/text/border hex (PillGroup defaults often win without a Theme `!important`) |
| Re-running every old check after several fix turns | Keep one canonical claim list per screen; retire superseded checks |
| Extra live chrome (5th tab, CTA) with no claim-table update | Record it the same turn as a product override / unclaimed extension in `screens/*.md` |
| Claims on a Detail screen for Edit-only controls | Name the screen that edits (`*CreateEdit`); Detail is often read-only Tags |
| "Theme change shipped" = PASS without re-measuring | Re-assert each claim after the new revision is live; include the viewport |
| A summary score overriding the per-screen claim tables | The claim tables win; regenerate or delete the summary |
| "The app works" used as "matches the design" | Report functional checks and design claims separately |
| Soft fix "improve Admin table chrome" | Fix turn lists failed claim ids only (`RA-12`, …) |
| Measure only at 1440 when the design frame is ~2320 | Claim viewport row: measure @1200 and @1440 |

## Agent enforcement (1-for-1 is a closed loop)

An agent cannot eyeball a design. Fidelity only counts when this loop closes:

```text
design SOT values → claim table (id'd) → live DOM inspection
  → Mentor turn with LITERAL hex/px + selectors + checklist
  → one confirmed publish → assert each claim on the live app → scoped fix turn for failed ids
```

Screenshots are evidence that a claim passed. They are not the spec.

### Checks

1. **No Mentor UI / Theme turn without claims.** At least one literal hex or px per
   claim, read off the design SOT. Ban prompts that only say "match design node X."
2. **Score claims, not impressions.** Pass rate = `#claims PASS / #applicable`. A
   screen is not PASS while its `screens/<Name>.md` still has open FAILs. A summary
   score never overrides the claim tables.
3. **Failed claims → one scoped fix turn.** The fix prompt lists the failed claim
   ids and their exact values. Broad "make it closer" is a process failure. Within
   `outsystems-design-to-app`, its fix-pass limit applies; what still fails after it
   is reported as a gap, by claim id.
4. **Functional and visual checks are separate.** Journeys working does not mean
   the design matches; report both.
5. **Viewport is part of the claim.** When the design frame width differs from the
   test width, every chrome claim states its measure widths (e.g. `@1200` and
   `@1440`). Toolbar wrap at a narrow width is a claim, not a surprise.
6. **Product overrides are first-class.** Surfaces that exist only because of a
   documented override or extension are **excluded** from the denominator. Record
   them in the claim table; do not pass them off as "close enough to the design".
7. **Check after the change is live.** Assert claims only after the publish is
   terminal and the environment shows the new revision (main `outsystems` skill).
   Point the browser at the target app's URL (host + path) before each measurement:
   a tab left on another app measures the wrong thing.

Anything you cannot yet measure, mark in the claim table as `NOT OBSERVABLE` rather
than rounding it up.

### Geometric alignment has no computed-style equivalent

Control-to-control alignment (a toolbar of dropdowns beside native date inputs) is
the one claim you cannot assert from computed values. Measure it from a screenshot:
take a **1px pixel column** through each control's white box and note the first and
last white row (r, g, b > 245) with an image tool. **Equal tops AND bottoms =
aligned.** Bounding boxes from the browser tool (`getBoundingClientRect`) give the
same answer where the visible box is the element's box. This is evidence for a
measured claim, never a substitute for asserting computed values. The fix ladder
lives in **outsystems-css-theming** §11.

## After functional fixes

A fix turn for behaviour can move chrome. Re-check the screen's claims before calling
its visual check held.

## Component-detail checklist (single copy)

Use this list when writing claims **and** when checking them. Do not paste a
divergent checklist into prompts.

- **Tables:** header select-all checkbox when the design shows one; per-column sort
  affordance (present where designed, not doubled); row error/selected states
  (left border + tint / highlight).
- **Pills / tags:** the design's style (dot + light pill vs solid fill); computed
  selected hex when interactive.
- **Pagination:** first/last + prev/next, ellipsis, page-size selector, button
  weight matching the design.
- **Search / filters:** search icon; dropdown placeholder ("All", never a literal
  `"0"`); button placement.
- **App-wide consistency:** every table (and peer chrome: pills, toolbars) shares
  one implementation; an odd one out is a FAIL even if it looks fine alone.
- **Content / data:** representative rows as the design shows; no empty required
  cells; no `"0 of 0"` where the design is populated.
- **Parity both ways:** every screen in scope has a design and every designed screen
  exists. A screen with no design → get one in the same design medium before
  claiming it (ask the user, or draw it in that medium, e.g. Figma via
  `outsystems-figma-design-source`, or a mockup file beside the others); never mix
  a second medium into one design.
- **Gratuitous custom:** FAIL when OutSystems UI + Theme CSS would land the same
  look; custom that the design requires is fine (core rule 5).

## Implementation ladder (exact look, disciplined app model)

```text
1. OutSystems UI widget / block / screen template / stock pattern that can land the SAME visual result
2. Style it (Theme CSS / screen CSS / documented utility classes) to match tokens and density
3. Custom widgets / structure ONLY if nothing in (1)+(2) can produce the design
4. Custom used on more than one screen → reuse an existing Block; create one only if none exists
```

- Name real blocks in Mentor prompts (`CardSectioned`, `Table` + `Pagination`,
  `Columns2`, …); only names that exist (see `outsystems-osui-idioms`), only tokens
  from the claim table, only Blocks that exist or that this turn creates.
- Styling is the normal way to hit the design's tokens on stock patterns. Use the
  app's existing Theme stylesheet (add a stylesheet only if none exists); ask Mentor
  to use only class names defined in the Theme or screen CSS in the same turn.
- A stock pattern that is only *almost* right is a **FAIL**: style it further. Go
  custom only when no OutSystems UI element can carry the design, never to replace
  a fitting widget. Do not ship the almost.
- No copy-pasted custom widget trees across screens.

## Design pack (required before a Mentor UI turn)

The design pack is the one set of working files this skill needs. Keep it in a
`design-pack/` folder beside the build's other files; in an
`outsystems-design-to-app` build its spec (design tokens and acceptance items)
holds the same claims, so do not create a separate pack there, and do not invent a
softer claim shape.

| File | Contents |
|------|----------|
| `inventory.md` | Screens in scope, their design reference (frame / node id / file), status `ready` / `pending`; stamp the app revision when refreshed |
| `tokens.md` | Colors, type, spacing, radii from the design SOT → Theme CSS names |
| `screens/<ScreenName>.md` | Structure, regions, states, copy claims, **chosen OutSystems UI block / Block per region**, **measurable claims (hex/px)**, **viewport measure widths**, override / extension flags |

A screen's Mentor UI turn must not start until **that screen's** `inventory.md` row
is `ready`. The bar is per screen, not per app: rows may still be `pending` for
screens the build has not reached, which is normal while the remaining designs are
still being drawn (Skill `outsystems-app-build` orders the screens by the order
their designs land). The pack is skipped only when there is **no design artifact at
all** (no design-tool file, no mockups, no export).

Fill the templates from the design's own values (Figma design context / metadata /
variables, a mockup's CSS, an export's stated values), not from screenshots alone.
Where they say "Figma", read "the design source" for a mockup or export.

### inventory.md

```markdown
# Design pack inventory

| Screen | Design reference (Figma node id / mockup file) | Status | Notes |
|--------|---------------|--------|-------|
| Home | ‹1:2› | ready\|pending | |
```

### tokens.md

```markdown
# Tokens → Theme

Every row carries a **literal** value (hex / px / weight); "navy-ish" is not ready.

| Role | Figma value / variable | Theme CSS / token (existing first) |
|------|------------------------|-------------------|
| brand / accent | #… | --… / class … |
| text primary | #… | |
| surface / page bg | #… | |
| border | #… | |
| radius | …px | |
| space scale | … | |
| type (family / sizes / weights) | Inter / 28 Bold / … | |
| top nav height / bg | 64px / #0b2149 | |
| active nav underline | 3px #00a38a | |
| avatar | 34px #1966b4 | |
```

### screens/ScreenName.md

```markdown
# Screen: ‹Name›

- figma_url / node: ‹…›
- purpose: ‹one line›

## Regions (top → bottom)

| Region | Figma structure | OutSystems UI widget / existing Block | Tokens / claims (hex/px) | States |
|--------|-----------------|---------------------|--------------------------|--------|
| Header | … | ‹OSUI name or Block› | h=… bg=#… | |

## Viewport (required when Figma frame width ≠ app test width)

| Measure at | Why |
|------------|-----|
| ‹e.g. 1200› | App / common laptop chrome (toolbar wrap) |
| ‹e.g. 1440› | Default agent browser |
| ‹optional: Figma frame width› | Only if you actually measure there |

## Measurable claims (required — paste into Mentor)

| Id | Claim | Exact value | Viewport(s) | Live selector / note | Result |
|----|-------|-------------|-------------|----------------------|--------|
| C1 | … | … | @1200 @1440 | … | PASS/FAIL |

Screen PASS only if every applicable claim is PASS; rollup scores never override
this table. Override / extension rows: `n/a (override)`, excluded from the denominator.

## OSUI DOM notes (required for chrome: Menu, LoginInfo, Search, Table, Pagination)

- Live inspect date / URL; wrapper HTML summary; pitfalls (if-widget, span.input-search width, …)

## Interaction contracts (when Figma omits a needed control)

- e.g. Avatar click → panel with username + Log out (Figma shows avatar only)

## Spec / product overrides (win over Figma)

- e.g. No Archive item in the main nav

## Copy & data claims

## Implementation ladder notes

- Why custom for any custom row (no OutSystems UI widget fits because …)
- Existing Blocks reused; Blocks created (only where none exists)
```

### Before the Mentor turn (before `mentor_prompt`)

- [ ] `inventory.md` row is `ready`
- [ ] Claims table has literal hex/px (no soft language)
- [ ] **Every claim was read off the design itself, not off a second copy.** For a
      code mockup, take values from its rendered CSS / computed style, never from a
      token legend, comment block or README beside it. A hand-maintained copy
      drifts: one legend read `48px/600 serif` for a display value whose CSS said
      `48px/700` sans, which would have reintroduced a defect the designer had
      fixed. Generate any human legend from the claim values, or delete it.
- [ ] Viewport row filled when Figma width ≠ test width
- [ ] OSUI DOM inspected if chrome/Theme CSS is involved
- [ ] Every region maps to an OutSystems UI widget or existing Block; custom rows justified
- [ ] Prompt uses the [skeleton](#mentor-prompt-skeleton-for-a-standalone-theme--chrome--screen-turn) (CLAIMS + OUTSYSTEMS UI FIRST + REUSE FIRST + checklist), or, in an `outsystems-design-to-app` build, carries these claims in its spec items
- [ ] No "make it look like the design" / "closer to the design" wording
- [ ] Overrides / extension frames flagged `n/a (override)`
- [ ] The publish that follows is its own Mentor turn, confirmed with the user (main `outsystems` skill)
