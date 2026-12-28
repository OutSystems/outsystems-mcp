---
name: osui-navigation-patterns
description: OutSystems UI navigation patterns — Tabs, Wizard, Breadcrumbs, Pagination, BottomBarItem, SectionIndex, Submenu, TimelineItem. Use when adding tabbed views, multi-step flows, paginated lists, breadcrumb trails, or app navigation.
---

# Navigation Patterns

> **Category:** Navigation — moving around within or between screens.
> **Module:** OutSystemsUI
> **Official cards:** each block's inputs, defaults, allowed values, placeholders and events are published at https://outsystems-ui.outsystems.com/llms-blocks.txt. This file adds which block to pick and how to compose it; where an input here differs from the official card, the card wins.

Patterns covered: `BottomBarItem`, `Breadcrumbs`, `BreadcrumbsItem`, `Pagination`, `SectionIndex`, `SectionIndexItem`, `Submenu`, `Tabs`, `TabsHeaderItem`, `TabsContentItem`, `TimelineItem`, `Wizard`, `WizardItem`.

For the widget hierarchy and `Entities` values, see `../ui-reference.md`.

## Requirement → block

| Requirement | Block(s) |
|---|---|
| Switch between sibling views on one screen | `Tabs` + `TabsHeaderItem` + `TabsContentItem` |
| Multi-step ordered flow | `Wizard` + `WizardItem` |
| Breadcrumb trail on a detail screen | `Breadcrumbs` + `BreadcrumbsItem` |
| Page through a long list | `Pagination` (with paginated aggregate) |
| Side anchor links to scroll to sections | `SectionIndex` + `SectionIndexItem` |
| Mobile bottom-bar navigation | Part of the mobile app layout (`BottomBarItem`), not a screen block — see [BottomBarItem](#bottombaritem) |
| Collapsible nested menu group | `Submenu` |
| Vertical event/activity timeline | `TimelineItem` |

## Tabs + TabsHeaderItem + TabsContentItem

Tabbed switcher between 2–6 sibling content panels.

**Composition**

- Header item count MUST equal content item count and they must be in the same order. Index 0 of headers maps to index 0 of content.
- To switch tabs from logic, bind `StartingTab` to an Integer local variable and update it in `OnTabChange`.
- Avoid nesting `Tabs` inside `Tabs` — restructure into separate screens or use a sidebar.
- Don't use `Tabs` for ordered/sequential steps — use `Wizard`.

## Wizard + WizardItem

Step indicator for multi-step flows. **`Wizard` is a visual indicator only** — the actual step navigation buttons live elsewhere on the screen and update a `CurrentStep` local variable.

**Composition**

- Track current step in a local variable (`CurrentStep` Integer, default `1`).
- Drive each item's `Status` from `CurrentStep`:
  ```
  If(CurrentStep > N, Entities.Steps.Past,
    If(CurrentStep = N, Entities.Steps.Active,
       Entities.Steps.Next))
  ```
- Step navigation buttons (Next/Previous) update `CurrentStep` and conditionally render the relevant step content (an `If` chain on the same screen).

## Breadcrumbs + BreadcrumbsItem

Hierarchical link chain shown above the screen title.

**Composition**

- Place at the top of `MainContent` (or in the layout's `Breadcrumbs` placeholder if it has one).
- Last crumb is plain text, no link.

## Pagination

Page-through controls for a paginated screen aggregate.

- `Pagination.ShowGoToPage`: set it only when the design shows a "go to page" input.

> ⚠️ **Glyph rule: the `Previous` / `Next` placeholders ONLY swap the icon glyph.** They do NOT restyle the button chrome (background, border, shape, size) — the icon lives INSIDE the block's own button, so an `ExtendedClass` on a wrapper Container around the icon cannot recolor it. To restyle the prev/next buttons, see "Styling the buttons" below.

**Composition**

- The aggregate MUST have `MaxRecords` and `StartIndex` set to local variables (not literals) so refresh repaginates correctly.
- Place `Pagination` immediately below the data widget (`TableRecords`, `List`, `Gallery`).
- Bind `TotalCount` to the aggregate's `Count` (the total rows, not the page), or the page count is wrong.
- `Previous` / `Next` ship a default chevron: delete it before adding a custom glyph (see "Default children to strip" in `../ui-reference.md`).

### Styling the buttons (icon-only prev/next, custom colors)

When the prev/next or page buttons have a custom background, border or shape, put a design class on the Pagination's `ExtendedClass` and name the part it styles in words (`"part": "the previous and next buttons"`, `"part": "the current page"`); see [`../styles-and-utilities.md`](../styles-and-utilities.md), "Restyling a block's own parts". Style prev/next separately from the page numbers: a rule for "the buttons" restyles every page number too.

The class on `Pagination.ExtendedClass` sits on the block's root, so on its own it doesn't reach the buttons: with a `part`, Mentor styles that part inside the class's scope, the way the app's OutSystems UI marks it up. A class without a `part` is for root-level adjustments only (margins, alignment).

## SectionIndex + SectionIndexItem

Sticky side-anchor navigation that scrolls the page to a target widget.

**Composition**

Place `SectionIndex` in a sidebar column (e.g. `ColumnsSmallRight.Column2`) beside the main content. Each target section needs a unique `Name`.

## Submenu

Collapsible navigation group (typically used inside a Menu block).

## TimelineItem

A single chronological event. Stack multiple `TimelineItem` blocks vertically — there is no `Timeline` parent block.

For a data-bound timeline, render `TimelineItem` inside a `List` over a chronological aggregate.

## BottomBarItem

A single tab in a mobile app's bottom navigation bar. It belongs to the mobile app layout (the bottom bar the layout renders), not to an individual screen's anatomy — there is no `BottomBar` block, and don't hand-build one from a styled `Container` on a screen.

## Cross-cutting rules

1. **Order matters in Tabs and Wizard.** Header item N maps to content item N, and `WizardItem` order defines step sequence.
2. **`Pagination.Previous` / `Next` only swap the icon glyph** — see the glyph rule under [Pagination](#pagination).
3. **`Pagination` requires aggregate-level binding.** The aggregate's `StartIndex`/`MaxRecords` must be local variables, and `OnNavigate` must update `StartIndex` and refresh.
4. **Wizard is visual only.** It doesn't render or hide step content — gate that yourself with an `If` (`CurrentStep = N`).
5. **`SectionIndex` requires `Name` on each target widget.** The `ScrollToWidgetId` matches the widget's `Name` exactly.
