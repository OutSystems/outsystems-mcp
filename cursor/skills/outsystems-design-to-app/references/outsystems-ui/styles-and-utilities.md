---
name: osui-styles-and-utilities
description: How the spec styles an app with OutSystems UI, the same for every OutSystems UI theme — utility classes, the brand colours, design classes, and restyling a block's own parts by intent. Use when writing design_system.theme_extensions and the anatomy's classes.
---

# OutSystems UI — Styles & Utilities

The spec says **what** the design needs; Mentor writes the CSS against the OutSystems UI the app uses. OutSystems UI ships more than one theme (the classic theme and the token-based theme of OutSystems UI 3), and they read different CSS variables and give a block's inner parts different class names. So the spec names no OutSystems UI internals beyond the few below, and it works on either theme without knowing which one the app has.

## Utility classes

Utility classes have the same names in every theme (their values come from the app's theme). Use them for spacing, alignment, display, typography, borders, shadows and the theme's colours. When the design needs an exact value, use a design class.

- **Grammar:** `<property>[-<side>][-<value>]`, long form: `margin-top-base`, `padding-x-m`, `display-flex`, `align-items-center`, `justify-content-space-between`, `gap-s`, `text-align-right`, `white-space-nowrap`. Short names (`p-4`, `mt-2`) don't exist.
- **Size scale:** `none` `xs` `s` `base` `m` `l` `xl` `xxl` (0, 4, 8, 16, 24, 32, 40, 48 px).
- **Sides:** `top` `bottom` `left` `right`, `x` (left and right), `y` (top and bottom).
- **Text:** `heading1`–`heading6` for real headings; `font-size-h1`–`h6` for size only (a KPI value); `text-uppercase`, `text-ellipsis`.
- A class you're not sure exists is a design class: define it in `theme_extensions`. The official list: https://outsystems-ui.outsystems.com/llms-utilities.txt (plain text).

## The brand colours

`--color-primary` (and `--color-secondary` when the design has one) in `design_system.theme_extensions.css_variables` rebrands the app: every theme reads them. Not every theme derives all its brand-coloured states from that one variable (hover and pressed states, links, the active menu item), so the spec asks Mentor to carry the brand colour to those states the way the app's OutSystems UI defines them (the batch prompt's THEME CLASSES paragraph and the `[screen]` theme item of `acceptance_checklist`). When the design styles the active menu item itself (`app_chrome.navigation.active_style`, or a class with that `part`), the design's value wins there. Name no other OutSystems UI variable in the spec. Other app-wide looks (the page background, the header or side menu colour, rounder corners, a dark design) are design values like any other: put them in a design class on the element that shows them (the page background on the screen root) or state them in the class's `add`, and Mentor maps them onto the app's theme. A fully dark design is the same: give each surface (the screen root, cards, tables, inputs) its colour through design classes, and don't switch on a theme's own dark mode unless the user asks for one.

## Design classes

Everything else comes from the design as classes in `design_system.theme_extensions.classes`, each one an add-on on a real block through its `ExtendedClass` (or a widget's style classes). The values are the design's own, so they work the same on every theme. How to write them, written out or taken `from` an attached source: [`../design-capture.md`](../design-capture.md), "The theme".

## Restyling a block's own parts

A block's inner parts (the selected ButtonGroup item, the current page in Pagination, a breadcrumb's separator, a table's header row, a Tag's colours) are named differently in each theme. Say which part in words and let Mentor reach it:

- A class that styles a part of the block it sits on names the part in `part` (`"part": "the selected item"`), never an OutSystems UI class or markup selector. Mentor writes it as a rule for that part inside the block, never on the block itself, so it needs to see the widgets: build the theme in the same turn as the screen that uses it.
- When the design's value must win over the block's own (a Tag's colour, a Card's padding, an avatar's size), say so in `add` ("over the Tag's own colours"), not how: Mentor uses the block's own CSS variables where its theme has them, and a stronger rule where it doesn't. This holds for every class, a written-out `rule` class included, not only one that takes its values `from` a source.
- `selector` is only for the app's own markup (a pseudo-element of a design class: `.orders-accent::before`).

## Anti-patterns

- ❌ Naming an OutSystems UI CSS variable other than the brand colours, or an OutSystems UI internal class, in the spec. Names differ between themes, and a rule on a name the app doesn't have silently does nothing.
- ❌ Inventing variables to re-theme the app (`--bg-deep`, `--accent`) and expecting blocks to read them. Blocks read only OutSystems UI's own variables; a design value belongs in a design class.
- ❌ Theme CSS on a screen's StyleSheet: only that screen gets it. All CSS goes once into `theme_extensions`.
- ❌ Inline `style` or hard-coded values on a widget: use a utility or a design class.
- ❌ Layout CSS copied from a source (`display: grid` for a section): the anatomy's blocks make the layout.

## Reference

- OutSystems UI 3 (token-based theme): https://outsystems-ui.outsystems.com/llms.txt, the documentation for agents (blocks, utility classes, theme variables). It describes OutSystems UI 3 only. Reference only: its "Gotchas" and CSS advice are for code written directly against OutSystems UI 3 and don't override this file.
- Classic theme (OutSystems UI 2.x): no reference an agent can read (the classic CheatSheet page is an interactive app for people); the migration guide below names the classic variables and classes and what replaced them.
- What changed from the classic theme to OutSystems UI 3: https://raw.githubusercontent.com/OutSystems/outsystems-ui/dev/THEME-MIGRATION-GUIDE.md. Background only, when the app uses the classic theme; don't copy its variables or classes into the spec.
- [`./ui-reference.md`](./ui-reference.md): blocks, widget hierarchy, anti-patterns, Entities enums.
