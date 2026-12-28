---
name: osui-utilities-patterns
description: OutSystems UI utility patterns — AlignCenter, ButtonLoading, CenterContent, InlineSVG, MarginContainer, Separator, SwipeEvents, TouchEvents, MouseEvents. Use for small layout helpers, gesture detection, or visual dividers.
---

# Utility Patterns

> **Category:** Utilities — small building-block helpers used inside other patterns or screens.
> **Module:** OutSystemsUI
> **Official cards:** each block's inputs, defaults, allowed values, placeholders and events are published at https://outsystems-ui.outsystems.com/llms-blocks.txt. This file adds which block to pick and how to compose it; where an input here differs from the official card, the card wins.

Patterns covered: `AlignCenter`, `ButtonLoading`, `CenterContent`, `InlineSVG`, `MarginContainer`, `MouseEvents`, `Separator`, `SwipeEvents`, `TouchEvents`.

## Requirement → block

| Requirement | Block |
|---|---|
| Center content (1D) | `AlignCenter` |
| Top/center/bottom layout in fixed height | `CenterContent` |
| Loading spinner inside a button | `ButtonLoading` |
| Constrain content width on wide screens | `MarginContainer` |
| Inline SVG (custom icon, illustration) | `InlineSVG` |
| Visual divider | `Separator` |
| Detect swipe gestures | `SwipeEvents` |
| Detect touch drag | `TouchEvents` |
| Detect mouse drag | `MouseEvents` |

## AlignCenter

Centers content along one axis.

For both-axis centering, use `CenterContent` instead.

## ButtonLoading

Wraps a `Button` to swap its content for a spinner while loading.

**Composition**

- Assign `IsLoading = True` at the start of the server call; assign it back to `False` when the call ends (including the failure path).
- Always pair with disabling the button click (`Enabled = not IsLoading`) to prevent double-submit.

## CenterContent

Three-zone vertical layout in a fixed-height container.

Use for login screens, empty-state cards, and any "vertical center with header/footer" layout.

## InlineSVG

Renders raw SVG markup inline.

No placeholders. Use for custom icons or illustrations that need to be inline (rather than image files), e.g. for runtime color theming via CSS `currentColor`.

## MarginContainer

Wraps content with responsive horizontal margins so it doesn't span 100% on wide screens.

Use at the top of `MainContent` on landing/marketing screens.

## Separator

Horizontal or vertical visual divider.

No placeholders. Self-contained.

## SwipeEvents

Invisible event listener that detects swipe gestures on a target widget.

Place anywhere on the screen — placement doesn't matter, the binding is via `WidgetId`.

## TouchEvents

Continuous touch-drag detection.

## MouseEvents

Continuous mouse-drag detection (desktop equivalent of `TouchEvents`).

## Cross-cutting rules

1. **Gesture event blocks (`SwipeEvents`, `TouchEvents`, `MouseEvents`) are invisible.** Don't try to style them — they emit no DOM beyond a script handle.
2. **`WidgetId` must match an existing widget's `Name` exactly.** If the name is misspelled, the event handler never fires.
3. **`Separator` and `InlineSVG` have no placeholders.** They're entirely argument-driven.
4. **`AlignCenter` is one-axis only.** For both-axis centering, use `CenterContent` (with header/footer empty if not needed).
5. **`MarginContainer` has a placeholder named `MarginContainer`** — the placeholder name matches the block name. This is unusual; double-check it in the anatomy.

**Accessibility:** gesture blocks (`SwipeEvents`, `TouchEvents`, `MouseEvents`) need a Button or Link that does the same thing, for keyboard and screen-reader users. An `InlineSVG` that carries meaning gets `role="img"` and an `aria-label` inside its `SVGCode`; a decorative one gets `aria-hidden="true"`.
