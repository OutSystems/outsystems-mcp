---
name: osui-content-patterns
description: OutSystems UI content patterns — Accordion, Alert, BlankSlate, Card, CardItem, CardBackground, CardSectioned, ChatMessage, FlipContent, FloatingContent, ListItemContent, Section, SectionGroup, Tag, Tooltip, UserAvatar. Use when adding surfaces, grouping containers, or contextual feedback to a screen.
---

# Content Patterns

> **Category:** Content — surfaces, grouping, and presentational containers.
> **Module:** OutSystemsUI
> **Official cards:** each block's inputs, defaults, allowed values, placeholders and events are published at https://outsystems-ui.outsystems.com/llms-blocks.txt. This file adds which block to pick and how to compose it; where an input here differs from the official card, the card wins.

Patterns covered: `Accordion`, `AccordionItem`, `Alert`, `BlankSlate`, `Card`, `CardBackground`, `CardItem`, `CardSectioned`, `ChatMessage`, `FlipContent`, `FloatingContent`, `ListItemContent`, `Section`, `SectionGroup`, `Tag`, `Tooltip`, `UserAvatar`.

For the widget hierarchy, anti-patterns and `Entities` values, see `../ui-reference.md`.

## Requirement → block

| Requirement | Block(s) |
|---|---|
| Generic surface to wrap content | `Card` |
| List row with avatar + title + body + action | `CardItem` (standalone) or `ListItemContent` (inside `List`) |
| Hero card with background image | `CardBackground` |
| Image-on-top card | `CardSectioned` (vertical) |
| Image-on-side card | `CardSectioned` (horizontal) |
| Collapsible sections (FAQ, settings groups) | `Accordion` + `AccordionItem` |
| Titled grouped section | `Section` |
| Multiple `Section`s with sticky titles | `SectionGroup` (for a side index use `SectionIndex` + `SectionIndexItem`, navigation.md) |
| Inline contextual feedback | `Alert` |
| Empty state ("no results") | `BlankSlate` |
| Hover/focus tooltip | `Tooltip` |
| Floating panel pinned to a screen position | `FloatingContent` |
| Inline label / chip | `Tag` |
| Chat message bubble | `ChatMessage` |
| Flip card animation | `FlipContent` |
| User photo with initials fallback | `UserAvatar` |

## Accordion + AccordionItem

Vertically stacked collapsible sections.

**Composition**

- `Accordion.Content` MUST contain `AccordionItem` children — nothing else.
- Don't nest an `Accordion` inside another `Accordion`.
- For lazy-loading expensive content, handle the item's `OnToggle` (keep a per-item `IsExpanded` local variable) and gate the inner content with an `If`.

## Alert

Inline contextual feedback (success/warning/error/info).

**Use Alert vs `Notification` vs `Popup`:** Alert sits inline in the page (use for "your password is too short"); Notification pops up at a screen position (Top by default) and can auto-close through its `OptionalConfigs`; Popup is modal (blocks the page).

## BlankSlate

Empty-state block: shown when an aggregate returns no rows or before a user has done something.

**Composition**

Wrap inside an `If` (`<Aggregate>.IsDataFetched and <Aggregate>.List.Empty`) to show only after the fetch completes — otherwise it flashes during loading.

## Card / CardItem / CardBackground / CardSectioned

Four card variants for different layouts.

| Block | When |
|---|---|
| `Card` | Generic content surface, single placeholder. |
| `CardItem` | Row layout: Left (icon/avatar) · Title · Content · Right (action). Standalone. |
| `CardBackground` | Hero with background image and overlay content. |
| `CardSectioned` | Image + Title + Content + Footer with vertical or horizontal split. |

`CardItem` has one placeholder per zone, and all four exist.

## ChatMessage

Chat bubble.

## FlipContent

Flippable two-sided card.

## FloatingContent

Content that floats over the page at a fixed screen position (no backdrop). For a panel anchored to a trigger element, use `OverflowMenu` or `Tooltip` (see [`interaction.md#overflowmenu`](./interaction.md#overflowmenu)).

## ListItemContent

Use **inside** a `List` (or `ListItem`) — it's the row content, not a standalone surface.

For a standalone card row outside a list, use `CardItem`.

## Section

Titled grouping container.

## SectionGroup

Groups multiple `Section` blocks (in its `Sections` placeholder) and keeps their titles sticky; the index is `SectionIndex`.

## Tag

Inline label / chip. The label goes in the `Tag` placeholder.

Tag vs `Badge`: Tag is a labelled chip ("Active", "Beta"); Badge is a numeric count ("12 unread").

## Tooltip

Hover/click popup with extra info.

- `Tooltip.Trigger` (`OnHover` / `OnClick`) is an input, not a placeholder.

Tooltip body should be short. For a click-open menu of actions, use `OverflowMenu` (see [`interaction.md#overflowmenu`](./interaction.md#overflowmenu)).

## UserAvatar

User photo with initials fallback. No placeholders — entirely argument-driven.

## Cross-cutting rules

1. **`*.Content` is the usual placeholder name** for the main slot of single-slot blocks — exceptions: `Alert.MessageText`, `Tag.Tag`, `SectionGroup.Sections`.
2. **Card variants are not interchangeable.** `CardItem` and `ListItemContent` look similar but `CardItem` is standalone, `ListItemContent` only goes inside a `List`.
3. **Don't put a card inside a card.** Pick one variant.
4. **Tag and Badge are inline.** Place them inside table cells, list rows, or beside text — not as block-level page sections.
5. **Tooltip's names are easy to confuse:** `Tooltip.Content` holds the *anchor*, `Tooltip.Tooltip` holds the *popup body*, and `Trigger` is an input (`OnHover` / `OnClick`).

**Card shape:** `border-radius-rounded` and `border-radius-circle` are for chips, pills, round buttons and avatars. On a content `Card` they produce a warped "teardrop" shape; give a card the design's exact radius through a design class.

**Accessibility:** always bind `UserAvatar.Name`, even when an image shows: it is the avatar's text alternative.
