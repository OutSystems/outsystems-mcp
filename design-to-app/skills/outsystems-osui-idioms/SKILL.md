---
name: outsystems-osui-idioms
description: '[Beta] The block-mapping gate for OutSystems UI screens built through ODC Mentor: every visual maps to a real OutSystems UI block, native widget or documented utility class; ThemeValues and theme variables before custom CSS; and a per-screen widget-type audit before sign-off. Bundles OutSystems UI reference pages and screen guides. A reference skill used while building or editing an app, not an entry point. Use before building the first screen, at design review, and before marking a screen done, especially with no design file to measure against. Not for: starting a new app from a written spec -> outsystems-spec-driven-build; from a design -> outsystems-design-to-app; parity against a supplied design -> outsystems-ui-exactness; wiring sort, filters or wizards -> outsystems-ui-recipes; shared chrome edits -> outsystems-block-editing; CSS that will not apply -> outsystems-css-theming. Not for OutSystems 11 (O11) or Service Studio.'
license: MIT
compatibility: Ships for Claude Code, Cursor and Kiro. Pure guidance, no scripts. Requires the `outsystems` MCP server connected and authenticated, with the session-based Mentor tools available, and builds on the main `outsystems` skill for session, polling and publish rules. Mentor must be enabled on the tenant.
metadata:
  version: "1.0.0"
  author: outsystems-r-and-d
  maturity: beta
---

**Beta Feature.** This skill is a Beta Feature: a non-final OutSystems capability provided to collect customer feedback. It can change significantly, including through breaking changes, or be discontinued. The first time you use this skill in a conversation, tell the user it's a Beta Feature and share <https://www.outsystems.com/legal/beta-features-agreement>.

# OutSystems OSUI Idioms

The **block-mapping gate** (every visual element is an OutSystems UI widget, block or
utility class, never a `Container` + custom CSS approximating one) is the highest-impact
lesson from production builds. This skill owns that rule (§2); other skills point here.

Session, polling, publishing, confirmations and app creation follow the main
`outsystems` skill; where this skill seems to differ, the main skill wins. This skill
only says what to ask Mentor to build and how to check the result. Canonical
references are bundled in `references/outsystems-ui/` and `references/screen-guides/`
(source: the [OutSystems UI repo](https://github.com/OutSystems/outsystems-ui)). When a
supplied design is in scope, also invoke **outsystems-ui-exactness**.

## Core rules

1. **OutSystems UI first.** For every element, use a native widget (`Button`, `Link`,
   `Input`, `Dropdown`, `Popup`, `Table`, …), an OutSystems UI block or pattern
   (`LayoutTopMenu`, `Tag`, `Counter`, `Sidebar`, `Tabs`, …) or a documented utility
   class (`padding-*`, `gap-*`, `Columns2`–`6`) whenever one fits; the §2 table says
   which. Custom markup or custom CSS only where none fits, and then only to *style* an
   OutSystems UI element (its `Style` / `ExtendedClass`), never to build one. Widgets
   stay inspectable and editable in ODC Studio; a container that behaves like a widget
   only through CSS is opaque there, and a CSS overlay (`position: fixed`, a backdrop
   class, a high `z-index`) blocks selecting anything under it. If nothing fits, tell
   the user and ask before hand-rolling.
2. **Reuse before adding.** Change what the app already has before creating anything:
   the existing Theme and stylesheet, blocks, screens, actions, entities, structures and
   client variables. No new Theme, stylesheet, block or screen unless the request needs
   one. For yourself: no working files, notes or scratch copies the task doesn't need;
   edit one existing file rather than add another.
3. **Theme at the source** on day zero (§1); the template's default color leaks otherwise.
4. **Audit each screen** (§4) before marking it done, and **verify every publish** (§5).

**Put these two lines in every Mentor prompt** that adds or changes UI:

```text
Use OutSystems UI first: native widgets, OutSystems UI blocks/patterns and documented utility classes wherever one fits; custom CSS only to style an OutSystems UI element, never to build one. <name the blocks from the §2 table>
Reuse before adding: change the existing Theme, stylesheet, blocks, screens, actions and variables; create a new one only if none exists that fits, and add only what this request needs.
```

**Use** on day 0 before any screen (with **outsystems-app-build**), at design review,
for an idiom-compliance pass before functional testing, and for remediation when visual
fidelity passed but idioms failed. Routes elsewhere: see the description's "Not for".

## §1 Day 0 — before any screen

1. Read `references/screen-guides/design-system.md` (or use **outsystems-ui-exactness** with a design).
2. Set brand on the app's existing Theme via **ThemeValues** (`PrimaryColor` /
   `SecondaryColor`) and `:root` OSUI variables in its existing stylesheet:
   `--color-primary` (+ `-hover` / `-selected`), `--color-secondary`,
   `--color-background-body`, `--header-color`, `--header-size`,
   `--border-radius-soft`, semantic success/warning/error.
3. Screenshot-verify **no template default color** (green on many templates) on buttons, radios, links, active states.
4. Use **LayoutTopMenu** when the design has an app header (replace the template layout, don't add a second).
5. Brand auth screens (`Login`, `ChangePassword`, …) even when auth is wired-not-activated.

## §2 Block-mapping gate

Every visual element → a native widget, OSUI block or documented utility (core rule 1).
**FAIL** if you would use `Container` + `Expression` + custom CSS where one exists.

| UI element | Use | Never |
|------------|-----|-------|
| App header | `LayoutTopMenu` (or the app's existing layout) | Hand-built header container |
| Status chip | `Tag` / `Badge` | Container pill |
| KPI number | `Counter` | Raw `Expression` in a card |
| Card / panel | OSUI `Card` / `CardItem` | Container with border + shadow CSS |
| Data list / grid | native `Table` / `List` | Repeated containers laid out with CSS |
| Search | `Search` / `SearchInput` | Custom search container |
| Text entry | `Input` / `Text Area` (native) | Styled `Container` posing as a field |
| Single-select | `Dropdown` (native); `DropdownSearch` (OSUI) for searchable / long lists | Hand-rolled repeater-in-popup dropdown |
| Boolean toggle | `Checkbox` (native) / OSUI `Switch` | Clickable container with state CSS |
| Date pick | OSUI `DatePicker` | Bare text `Input` + manual parsing |
| Breadcrumb | OSUI `Breadcrumb` | Hand-rolled markup |
| Primary action | `Button` (`btn btn-primary`, keep `btn` base) | Link styled as button |
| Navigation | `Link` (see `widget-link-slot` gotcha) | Button for navigation |
| Section layout | `Columns2`–`6`, `Gallery`, `MasterDetail` | `display-flex` / `display-grid` CSS |
| Modal / dialog / confirmation | native `Popup`, opened by a Boolean local bound to `ShowPopup` | `Container` + CSS backdrop (`position: fixed`, `z-index`) shown by toggling a class |
| Side panel / drawer | OSUI `Sidebar` | Fixed-position container slid in with CSS |
| Toast / transient notice | OSUI `Notification` | Absolutely positioned container on a timer |
| Tooltip | OSUI `Tooltip` | Hover container shown with CSS |
| Tabs | OSUI `Tabs` | Buttons swapping which container is visible |
| Expandable section | OSUI `Accordion` + `AccordionItem` | Clickable header toggling a container |
| Anything not listed | the closest block in `references/outsystems-ui/ui-reference.md` + `patterns/*.md`; custom CSS only on that block | A new hand-rolled widget without asking the user |

**Breadcrumbs:** non-current segments = clickable links (no underline); current page = plain emphasized text.

**Reserved class names** (`main-content`, `sidebar`, `header`, `content`, `footer`) — app-prefix them (`<app>-header`).

**No card-in-card:** inner `Form`/`Container` with default border inside a `Card` — clear border/background or place form on card directly.

**Design-name → block (non-negotiable):** when a design frame or layer is *named*
`Carousel` / `Carrousel` / `Slider`, `Gallery`, `Tabs`, `Wizard`, `Accordion`,
`Sidebar`, or `Stepper`, map it to THAT block — do NOT substitute `Columns3`
because the screenshot happens to show the items side by side. The layer name is
the author's intent; look the block's args/placeholders up in
`references/outsystems-ui/ui-reference.md` + the matching
`references/outsystems-ui/patterns/*.md` and name the block in the Mentor prompt.

**The one legit `display-flex`:** on a widget's `Style`, ONLY for inline alignment
INSIDE a single block placeholder — icon + text in a `CardItem` slot, or "title left,
action right" inside one `Card.Content`. NEVER for section- or screen-level layout of
independent blocks; that is always `Columns2`–`6` / `Gallery` / `MasterDetail`.

## §3 Consuming a shared UI library — read the reference apps FIRST

Before you wire an app into a shared UI library / design system / suite theme,
spend **2–3 read-only calls** on the apps that already consume it. "Consume the
shared UI library" almost never means what you'd guess from the library's contents.

- `app_refs` on a sibling consumer — what it *actually* depends on.
- `context_themes` on it — whether its theme **inherits (base-theme)** the shared theme.
- `context_search` / `context_screens` on one consumer's layouts — which chrome it actually renders.

**A shared library can ship a block that no consumer uses.** One suite's library exposed
an app-shell layout block; the siblings ran stock OSUI `LayoutSideMenu` (the layout the
app already had) and got the shared look only because **their theme inherited the shared
theme**. The fix was a one-turn base-theme change on the existing Theme, not several
re-chroming turns.

**The tell that you guessed wrong:** the shell/layout adopts but renders **completely
unstyled** (nav dumped as a full-width band) — the library theme's CSS isn't loaded on
that screen. Don't patch it with more CSS; revert and re-read the reference apps.

## §4 Per-screen widget-type audit (before sign-off)

- [ ] Every element is a native widget, OSUI block or utility class from §2; custom CSS only styles one (no `Container` + CSS posing as a widget)
- [ ] Nothing new beyond the request: no extra Theme, stylesheet, block or screen where an existing one fits
- [ ] Theme via ThemeValues / OSUI vars — no template default color leak
- [ ] Header is `LayoutTopMenu` (or the app's existing layout) if design has app chrome
- [ ] Chips are `Tag` / `Badge`; KPIs are `Counter`; search is `SearchInput`
- [ ] Form fields are native `Input` / `Text Area` / `Dropdown` / `Checkbox` (or OSUI `DropdownSearch` / `Switch` / `DatePicker`) — no hand-rolled controls
- [ ] Modals are `Popup`, drawers `Sidebar`, tabs `Tabs`, expanders `Accordion` — no CSS overlays
- [ ] Breadcrumbs use OSUI `Breadcrumb`
- [ ] Actions are `Button`; navigation is `Link`
- [ ] No reserved theme class names without prefix
- [ ] Labels are human-readable (no raw DB attribute names)
- [ ] Auth screens match theme

## §5 Publish verification

Publish per the main `outsystems` skill (confirmed with the user, as a Mentor
turn). After every publish — **never trust Mentor's own signals alone**:

1. **Look at the running screen** — open the deployed app's URL with whatever
   browser or screenshot tool your session has, and drive the changed screen.
2. **Re-read the structure** — `context_screens` / `context_actions` for the app.
3. **Deploy proof** — confirm the live revision per the main skill. A run that
   says "no changes detected" can be wrong, and a run's `changeApplied` proves a
   change happened, never that it is the one you asked for or that it is clean.

If these checks fail, treat the change as not persisted and send a fix turn naming
what is missing; if Mentor describes widgets that are not there, reset the
conversation per the main skill rather than retrying in place.

## §6 Platform limits (ODC Reactive)

| Limit | Workaround |
|-------|------------|
| No `Split()` in server expressions | Client-side JS for delimited strings |
| Date inputs show time unless typed `Date` | Type attribute as `Date` |
| `EscapeContent=No` on Expression ignored | Small JS `innerHTML` container — trusted text only; model output or user text stays plain text |
| `EmptyValue=NullIdentifier()` → raw `"0"` in Dropdown | Data all-row + cleared EmptyValue, both together — `outsystems-ui-recipes` §5 (EmptyText is ignored) |
| Screen aggregates not reactive | `RefreshData`; reference filter var in aggregate |
| Input commits after `OnChange` | Read live DOM value before `RefreshData` or use Search pattern |

## §7 Adversarial data checks (alongside functional testing)

- **Every stat/counter/badge/KPI is bound to a query, not a literal.** After a
  mockup-based build, sweep them all and confirm each *moves* when the data moves.
  An oddly specific value ("209,431 total") over a 219-row table is a design
  sample number that was never wired. Rebind per **outsystems-ui-recipes** §16.
- Same filter definition drives **KPI count and list count**.
- Filter flags actually constrain (e.g. `AnnualReview`).
- Dates use local `CurrDate()` — watch off-by-one.
- State-clearing actions clear dependent fields (e.g. `Reactivate` clears `Enddate`).
- Greeting/avatar from `GetUserId()` — never unfiltered aggregate first row.

## §8 Design-tool import set

When loading OutSystems UI as a design system into a design tool, import from this skill's `references/`:

- `references/outsystems-ui/ui-reference.md`, `styles-and-utilities.md`, `layouts.md`, `design-tokens.md`
- `references/screen-guides/design-system.md`
- the theme-collision and reserved-class-name rules in Skill `outsystems-css-theming`

Score each design direction against the §2 table before user selection.
