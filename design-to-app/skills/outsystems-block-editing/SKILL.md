---
name: outsystems-block-editing
description: >-
  [Beta] Reference for editing an OutSystems app's shared UI blocks (top nav, header, menu, footer, reusable blocks) through Mentor: where the blocks live in the model, how to word a Mentor prompt so it edits the right block without looping, the StyleSheet-first restyle and rebuild patterns, the layout traps that silently blank the whole header, logo embedding, and the app icon versus browser favicon. Use while building or editing an app when you restyle, rebrand or restructure shared chrome, or embed a logo or icon. Not an entry point for building an app.
  Not for: starting a new app from a written spec -> outsystems-spec-driven-build; from a design -> outsystems-design-to-app; a CSS rule that will not take or Theme-level CSS -> outsystems-css-theming; a per-screen feature -> outsystems-ui-recipes; matching a design's exact values -> outsystems-ui-exactness.
license: MIT
compatibility: Ships for Claude Code, Cursor and Kiro. Requires the `outsystems` MCP server connected and authenticated, with the session-based Mentor tools available, and builds on the main `outsystems` skill for session, polling and publish rules. Mentor must be enabled on the tenant. No scripts, pure guidance.
metadata:
  version: "1.0.0"
  author: outsystems-r-and-d
  maturity: beta
---

**Beta Feature.** This skill is a Beta Feature: a non-final OutSystems capability provided to collect customer feedback. It can change significantly, including through breaking changes, or be discontinued. The first time you use this skill in a conversation, tell the user it's a Beta Feature and share <https://www.outsystems.com/legal/beta-features-agreement>.

# OutSystems Block-Editing Playbook

Editing an app's **shared UI blocks** (top nav / header / menu, footers, reusable blocks) is a
Mentor task: you describe the change in a `mentor_prompt` turn, and Mentor writes, validates and
saves the Model API code itself. Your job is to **point Mentor at the right block, tell it the
constraints up front so it doesn't loop, and check the result at runtime**, because the layout
traps below break the whole header without any validation error. Every trap here was hit and
resolved live on a real nav/header rebuild (the `Menu` block in the `Common` flow).

**Session lifecycle, polling, publishing and confirmations come from the main `outsystems`
skill**; this skill adds only what is specific to shared blocks. Where the two seem to differ,
the main skill wins.

## Core rules (apply to every block edit, and say them in every Mentor prompt)

- **OutSystems UI first.** Build the block from OutSystems UI: native widgets (Container, Link,
  Expression, Image), OutSystems UI blocks and patterns, and documented utility classes, whenever
  one fits. Custom markup or custom CSS only where none fits, and then only to style an
  OutSystems UI element. The block-mapping table is in **outsystems-osui-idioms**.
- **Reuse before adding.** Change what exists before creating anything: the app's existing Theme
  and the block's own StyleSheet, the existing blocks (`Menu`, `LayoutTopMenu`), screens,
  actions, entities, structures and client variables. No new Theme, stylesheet, block or screen
  unless the request needs it; add only what the request needs. For you: create no working
  files, notes or scratch copies unless the task needs them, and edit one existing file rather
  than adding another.

---

## 0. TL;DR — the 10 rules that save the most time

1. The shared top nav is the **`Menu` block in the `Common` flow**. Screens are in `MainFlow`.
   The chrome wrapper is **`LayoutTopMenu` in the `Layouts` flow**. Name them in the prompt.
2. **`IMobileWidget` has NO `.Name`.** Tell Mentor to cast to a concrete
   `ServiceStudio.Plugin.NRWidgets.*` interface first (`IContainer`, `ILink`, `IExpression`,
   `IAdvancedHtml`). Without this, Mentor loops on the same compile error for minutes.
3. **Mentor's code sandbox rejects `for`/`while` loops, `System.IO`, regex and most static
   calls** (`DisallowedConstruct`). Tell it up front to use LINQ + `string.IndexOf/Substring/Replace`.
4. **Ask for all custom styling in the block's existing `StyleSheet` (CSS classes on OutSystems UI
   widgets).** Don't fight per-widget inline styles. Editing one CSS rule is an `IndexOf`/`Substring`/`Replace`, no loop.
5. **Never hide `.header`** or any element that *wraps* your custom bar — it nukes the whole header.
6. **Never set `Visible=False` on a container that also wraps the Menu block placeholder** — same effect.
7. **Never use `height:100%`** on the bar — the parent has no fixed height, it explodes to ~640px.
   Use the base header's fixed height: **`var(--header-size, 56px)`**.
8. **Keep data-URIs small (< ~1500 chars).** A 7,900-char base64 SVG made Mentor spin for ~8 min
   with zero output. Extract just the mark, minify, pair with HTML text for wordmarks.
9. **Small, focused turns (1–2 changes).** Big 4-in-1 turns get stuck on the hardest item and waste the rest.
10. **Verify at runtime after every published change** (open the app in a browser and screenshot
    it). CSS only shows at runtime; a publish that reports nothing new, or a bumped revision
    number, is not proof of what renders.

---

## 1. Where things live (the model map)

This is a Reactive web app, but the Model API exposes it through the **Mobile** namespace. Use
these names in your prompt so Mentor goes straight to the right object instead of exploring.

| Thing | Where it is (the Model API shape Mentor uses) |
|---|---|
| A flow | `eSpace.MobileFlows.Named("Common")` (also `MainFlow`, `Layouts`) |
| Blocks in a flow | `flow.Nodes.OfType<OutSystems.Model.UI.Mobile.IMobileBlock>()` |
| The shared nav | `Common` flow → `IMobileBlock` where `b.Name == "Menu"` |
| Screens | `MainFlow` → `IMobileScreen` (e.g. `Home`, `Login`, …) |
| The layout wrapper | `Layouts` flow → `IMobileBlock` `"LayoutTopMenu"` |
| Themes | `eSpace.GetAllDescendantsOfType<OutSystems.Model.UI.Mobile.IMobileTheme>()` — app theme is named after the app; base theme is `OutSystemsUI` |
| A block's CSS | `block.StyleSheet` (get/set **string**) |
| A block's inputs | `block.InputParameters` (e.g. the `ActiveItem` param) |

**Widget tree:** a block's direct children are `block.Widgets`. Each is an `IMobileWidget`.
Concrete widget interfaces live in **`ServiceStudio.Plugin.NRWidgets`**:
`IContainer`, `ILink`, `IExpression`, `IAdvancedHtml`, …

The `LayoutTopMenu` header structure (discovered):

```text
outerContainer → l1Container → [
  IAdvancedHtml   holds the <header>; its .Content.Widgets are
                  [ ILink "<App wordmark>" logo, IContainer hamburger-toggle, … ],
  IContainer      header row,
]
```

The **`Menu` block placeholder renders inside that structure**, so hiding an ancestor hides the nav.

---

## 2. The sandbox Mentor's code runs in (what to tell it, and how to read its errors)

Mentor's generated code runs in a restricted sandbox. You don't write that code, but these are
the failures Mentor hits most on block edits. Put the relevant constraint in the prompt, and
when a run reports one of these errors, quote the fix back to Mentor in the next turn instead
of asking it to "try again".

### 2a. The `.Name` trap (biggest time sink)
- `IMobileWidget` — the base type from `.Widgets` / `.OfType<IMobileWidget>()` — **does not
  expose `.Name`.** Symptom in the run: `CS1061: 'IMobileWidget' does not contain a definition for 'Name'`.
- ✅ The shape to ask for: cast to a concrete interface that has it, e.g.
  `menuBlock.Widgets.OfType<ServiceStudio.Plugin.NRWidgets.IContainer>().First(c => c.Name == "Topbar")`,
  or pattern-match while iterating
  (`w is ServiceStudio.Plugin.NRWidgets.IContainer c ? c.Name : w is ServiceStudio.Plugin.NRWidgets.ILink l ? l.Name : "?"`).
- ✅ To discover what a widget IS before casting, `w.GetInterface().Name` is safe on the base type.

### 2b. Disallowed constructs (hard failures)
| Construct | Error Mentor reports | What to tell it instead |
|---|---|---|
| `for (...)` | `DisallowedConstruct: for loops are not allowed` | LINQ (`Select`, `First`, `Where`); `foreach` is allowed |
| `while (...)` | `DisallowedConstruct: while loops are not allowed` | LINQ / string operations |
| `new byte[N]` (sized array) | `DisallowedConstruct: Array creation with size specifiers is not allowed` | a `new byte[] { … }` initializer — and ONLY that form. `new byte[0]` is still a size specifier, and `new[] { 137, … }` infers `int[]`, which the binary APIs reject |
| `Convert.FromBase64String(…)` / `Convert.ToBase64String(…)` / `Encoding.*` / any static call | `Static method calls are not allowed unless explicitly whitelisted` | carry the bytes as a literal `new byte[] { … }` that you supply (see section 6) |
| `using System.IO;` / `using System.IO.Compression;` | `Imports from disallowed namespaces: System.IO` | nothing in-sandbox: Mentor can't read files or build a PNG, so you supply pre-encoded bytes |
| `using System.Text.RegularExpressions;` | disallowed | `string.IndexOf` + `Substring` + `Replace` |

**Allowed imports:** `System`, `System.Linq`, `OutSystems.Model`, `OutSystems.Model.UI.Mobile`,
`OutSystems.Model.UI.Mobile.Widgets`, `ServiceStudio.Plugin.NRWidgets`.

### 2c. Property-access gotchas (tell Mentor not to go there)
- `IContainer.Style` / `ILink.Style` return an **`IExpression`**, not a string, so inline styles
  can't be read back (`IExpression has no 'Value'`). Styles are set with
  `widget.SetStyle("\"my-css-class\"")` (the value string is quoted). For anything non-trivial,
  ask for the change in the **block `StyleSheet`** instead.
- `ILink.OnClick.Destination` is an **`IObjectSignature`**; reading `.Name` on it fails. It can be
  set (`link.OnClick.Destination = loginScreen;`), not printed.
- `IAdvancedHtml` has **`.Content.Widgets`** (a placeholder), not `.Widgets`, plus a `.Tag`.

---

## 3. The reliable editing patterns (what to ask for)

### 3a. Restyle → edit the block StyleSheet
Ask Mentor to change the CSS rule in the `Menu` block's `StyleSheet`, giving it the full new rule
text. The shape that works without loops (quote it if Mentor struggles):
```csharp
var mb = eSpace.MobileFlows.Named("Common")
    .Nodes.OfType<OutSystems.Model.UI.Mobile.IMobileBlock>().First(b => b.Name == "Menu");
string css = mb.StyleSheet ?? "";
int si = css.IndexOf(".app-topbar");
int bi = css.IndexOf('{', si);
int ei = css.IndexOf('}', bi);
string oldRule = css.Substring(si, ei - si + 1);
string newRule = ".app-topbar { display:flex; align-items:center; width:100%; height:var(--header-size,56px); ... }";
mb.StyleSheet = css.Replace(oldRule, newRule);
```
> Only works cleanly for rules with **no nested braces** (`@media`/keyframes need more care — so
> avoid those in a block stylesheet). Brand-new rules are appended by string concatenation.

### 3b. Structural change → **replace the widget tree wholesale**
When you need to *restructure* (not just recolor), ask Mentor to **clear the block's widgets and
rebuild** rather than introspect and patch in place. This is how the initial nav succeeded and
is the cleanest way to strip unwanted chrome. Give the target tree in the prompt: each widget's
type, name and CSS class, and each link's destination screen.

### 3c. Convert a Container to a navigating Link (e.g. avatar → Login)
Ask Mentor to delete the container, create an `ILink` with the same name in its place, give it
the CSS class, set its destination to the `Login` screen, and re-create the inner expression
with the original value. The shape, if Mentor needs it:
```csharp
var avatar = topbar.Widgets.OfType<IContainer>().First(c => c.Name == "Avatar");
var textExpr = avatar.Widgets.OfType<IExpression>().First();
string val = /* keep its value */;
avatar.Delete();
var link = topbar.CreateWidget<ILink>("Avatar");
link.SetStyle("\"app-avatar\"");
link.OnClick.Destination = loginScreen;
foreach (var d in link.Widgets.ToList()) d.Delete();   // foreach is OK; for/while are NOT
var e = link.CreateWidget<IExpression>("AvatarText");
e.SetValue(val); e.SetStyle("\"app-avatar-text\""); e.Example = "AB";
```
> **Ask Mentor to check its work in a separate step after the edit, not in the same code.** A
> single compile error in a verification print (e.g. `.Name` on an `IObjectSignature`) aborts
> the whole script, so the edit never runs.

---

## 4. CSS / layout pitfalls that cost real time (whack-a-mole log)

These produce no validation error; you only see them at runtime. Put the relevant "do not" in
the prompt, and check for them in the screenshot.

- ❌ `.header { display:none !important }` → `.header` is the OutSystemsUI wrapper **containing** your
  bar. It hid the entire header (blank banner). **Never target `.header` or any ancestor.**
- ❌ `Visible=False` on the LayoutTopMenu **hamburger-toggle IContainer** → that container also wraps
  the Menu placeholder, so the whole nav vanished. Restore with `SetVisible("True")`.
- ❌ `height:100%` on the bar → parent has no fixed height ⇒ resolved to full viewport (~640px), content
  floated in the middle of a huge white box. ✅ Use **`height: var(--header-size, 56px)`** (fixed).
- ✅ **Base header height = `--header-size` (56px)** in OutSystemsUI. Match it exactly. A design's 64px
  overflows the 56px slot and the slot's (darker) background shows as a strip.
- ✅ **Align with content** by using the same spacing token the content uses: **`padding:0 var(--space-l,32px)`**.
  In the default theme both header and content are **full-bleed (no max-width)**. Don't invent
  a `max-width` the content doesn't have, or you'll *create* a mismatch.
- ✅ The OutSystemsUI responsive CSS **auto-hides the hamburger at desktop width**. Leaving the stock
  toggle `Visible=True` is harmless — don't spend a turn trying to delete it.

---

## 5. Images / logos in a block

- **Embed as a base64 `data:image/svg+xml;base64,…` URI** in a CSS `background-image` on a sized div/class.
  No external dependency, and it can be checked in a browser.
- **Keep it SMALL (< ~1500 chars).** A 7,934-char lockup data-URI made Mentor reason for ~8 min and never
  apply anything. A 1,470-char mark-only data-URI applied first try. Extract only the paths you need
  (e.g. the logo *mark*, not the full mark+wordmark lockup), minify (`>\s+<`→`><`), and render the
  wordmark as plain HTML text next to it. Build the data-URI yourself and paste it into the prompt.
- **External hotlinks are risky:** some public image hosts block datacenter IPs or rate-limit
  thumbnail rendering. If you must hotlink, verify it renders in a real browser, not just with a
  plain HTTP fetch.
- **Verify the asset visually** before wiring it: render the SVG in a browser and screenshot it
  (a scratch `.html` page only if you can't open the SVG directly).

---

## 6. App icon & browser favicon — two DIFFERENT targets

Setting "the app's icon" is two distinct model objects, and the obvious one only changes half of
what users see. Both are Mentor edits, and both hit the sandbox's binary rule (section 2b): **the
only way to get image bytes in is a literal `new byte[] { … }` array** — `new byte[N]`,
`Convert.FromBase64String`, `Encoding.*` and `System.IO*` are all blocked, so Mentor cannot decode
base64 or build/deflate a PNG.

- **`eSpace.Icon` = the application icon** shown in the ODC Portal / Studio to identify the app.
  It does **NOT** change the runtime browser-tab favicon.
- **The browser-tab favicon = a module Resource named `favicon.png`** (RuntimePath
  `/<Module>/favicon.png`, `DeployAction = CopyToApplicationDir`), which ships the default
  OutSystems logo. To change the tab icon, ask Mentor to replace **that resource's content** —
  setting `eSpace.Icon` alone leaves the favicon untouched (verified: two `eSpace.Icon` publishes
  left `favicon.png` byte-identical).

**Generate the PNG yourself; hand Mentor the exact byte literal in the prompt.** Do NOT ask Mentor
to *draw/generate* the icon — with no `System.IO.Compression` it tries to hand-roll PNG encoding
and loops on the sandbox for 10–20 min. Build a small PNG locally and give Mentor the literal
decimal bytes. Keep it tiny so the literal is transcribable and the turn is deterministic — a
flat-palette icon compresses to ~150–600 bytes (a ~400–2000-char `new byte[]{…}` literal); a
gradient or large image balloons the literal (same "keep embedded assets small" rule as section 5).

The shape to ask for:
```csharp
// Replace the favicon.png resource content (delete + recreate keeps it clean):
var existing = eSpace.Resources.Named("favicon.png");
if (existing != null) existing.Delete();
var res = eSpace.CreateResource(new byte[] { 137,80,78,71, /* …full PNG bytes… */ }, "favicon.png");
res.DeployAction = OutSystems.Model.Enumerations.DeployAction.CopyToApplicationDir;
// (imports: OutSystems.Model, OutSystems.Model.Data, OutSystems.Model.Enumerations)
```
Ask for `eSpace.Icon = new byte[] { … };` too if the Portal app icon should match. Keep the
resource **named `favicon.png`** — ODC appends a content-based version token to its URL, so
browser caches bust automatically when the bytes change.

**Verify at runtime — a clean publish does NOT prove the icon changed.** Both `eSpace.Icon`
publishes above succeeded (change applied, revision bumped) yet the favicon never moved; only a
byte comparison caught it. Fetch `<app-url>/moduleservices/moduleinfo`, read the current
`favicon.png` version token from `manifest.urlVersions`, GET `<app-url>/favicon.png?<token>`, and
compare it (SHA-256 or pixels) to your source PNG. If the served bytes match your source (and the
token changed), it landed.

---

## 7. Process learnings

- **One or two changes per `mentor_prompt` turn.** A 4-in-1 header turn got stuck on item 4
  (chrome removal) and the important items 1–3 (logo, login, active-pill) never landed. Order by
  priority so the must-haves go first.
- **Keep the follow-ups in the same Mentor session**, as the main `outsystems` skill says: Mentor
  keeps the block-structure context and goes straight to the right widgets instead of
  re-exploring.
- **A turn with no new events for a long time is stuck.** Cancel it with `mentor_cancel_prompt`
  per the main skill's polling rules, then send a narrower turn that names the block and quotes
  the constraint it was fighting (section 2).
- **Anti-loop guardrail — put this in every block-edit prompt:**
  > "Do NOT enumerate widgets by `.Name` (IMobileWidget has no `.Name`); cast to typed
  > `ServiceStudio.Plugin.NRWidgets` interfaces. No `for`/`while` loops, no `System.IO`/regex. If a probe
  > fails once, change approach — do not repeat the same failing call. Use OutSystems UI widgets and
  > classes; reuse the existing block, StyleSheet and Theme and add nothing the change doesn't need.
  > Put custom styling in the block StyleSheet."
- **Read the turn's result, then check the screen.** A turn can report the change applied and
  still leave a validation error; read the per-app completion signals the main skill describes.
  After publishing, the revision number incrementing is **not** proof: CSS and layout only show
  at runtime, so open the app fresh in a browser, screenshot it, and check the header landmark
  (`banner`) is present in the accessibility tree or DOM.
- **Viewport caveat:** if your browser runs at a fixed wide viewport, **narrow-screen
  misalignment can't be reproduced there.** Resize it, or say so; and if the design implies a
  content max-width, match that exact value rather than guessing.

---

## 8. Ready-to-use Mentor prompt template (shared block restyle)

> **Edit the shared `<BlockName>` block in the `<Flow>` flow.** You know the model: this is a Reactive app
> exposed via the Mobile Model API; the block's children are `IMobileWidget` — **cast to
> `ServiceStudio.Plugin.NRWidgets` interfaces** (`IContainer`/`ILink`/`IExpression`/`IAdvancedHtml`) to read
> `.Name`/edit; use `w.GetInterface().Name` for the type. **No `for`/`while` loops, no `System.IO`, no regex.**
> Put ALL custom styling in the block's existing **StyleSheet** as CSS classes; to change one rule, `IndexOf`/`Substring`/`Replace`
> it (single-brace rules only). Do NOT hide `.header` or any element wrapping the bar; do NOT set `height:100%`
> (use `var(--header-size,56px)`); align horizontal padding to the content with `var(--space-l,32px)`. Keep any
> embedded image data-URI **under ~1500 chars**. Use OutSystems UI widgets, blocks and utility classes wherever
> one fits; custom CSS only to style an OutSystems UI element. Reuse the existing block, its StyleSheet, the app
> Theme, screens and actions; create no new block, stylesheet, Theme or screen unless the change needs one. Make exactly these **1–2 changes**: `<…>`. If any probe errors
> once, switch approach immediately — never repeat the same failing call. Validate and report 0 errors, and
> confirm each change is in the model **in a separate verification step** (so a print error can't abort the edit).

---

## When to use

- Restyling / rebranding / restructuring a shared block (nav, header, menu,
  footer) or its CSS.
- Adding, converting, or rewiring widgets inside an existing block; embedding a
  logo or asset; changing the app icon or the browser favicon.

## When NOT to use

- Starting a **new** app: from a written spec use **outsystems-spec-driven-build**;
  from a design use **outsystems-design-to-app**.
- Building a substantial new feature area (data model + screens + seed data) on
  an app → **outsystems-app-build**.
- Wiring a UI feature (sort/pagination/filters, language toggle, create/edit form
  or wizard, dropdown pre-load, status badge, dynamic header) → the
  **outsystems-ui-recipes** cookbook.
- A CSS/theming problem (a style that renders nothing, a double-arrow dropdown, a
  fix that won't take, or CSS that belongs in the app Theme rather than a block
  stylesheet) → **outsystems-css-theming**.
- Matching a design's exact colors, sizes and spacing → **outsystems-ui-exactness**.
- Read-only discovery ("what screens/blocks exist?") → the context lookups in the
  main `outsystems` skill; no Mentor edit needed.
