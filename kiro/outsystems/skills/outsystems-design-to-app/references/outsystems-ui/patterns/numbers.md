---
name: osui-numbers-patterns
description: OutSystems UI numeric/status patterns — Badge, Counter, IconBadge, ProgressBar, ProgressCircle, Rating. Use when adding KPI cards, count badges, progress indicators, or star ratings.
---

# Numbers Patterns

> **Category:** Numbers — visual representation of counts, progress, and ratings.
> **Module:** OutSystemsUI
> **Official cards:** each block's inputs, defaults, allowed values, placeholders and events are published at https://outsystems-ui.outsystems.com/llms-blocks.txt. This file adds which block to pick and how to compose it; where an input here differs from the official card, the card wins.

Patterns covered: `Badge`, `Counter`, `IconBadge`, `ProgressBar`, `ProgressCircle`, `Rating`.

## Requirement → block

| Requirement | Block |
|---|---|
| Inline numeric pill ("12 unread") | `Badge` |
| Icon with count overlay (bell + 5) | `IconBadge` |
| Dashboard KPI tile (number + label + icon) | `Counter` (often inside a `Card`) |
| Linear progress 0–100 | `ProgressBar` |
| Circular/radial progress 0–100 | `ProgressCircle` |
| Star rating display or input | `Rating` |

## Badge

Inline numeric pill — no placeholders, entirely argument-driven.

Place inline next to text, inside table cells, or beside menu labels. For a labelled chip ("Active"), use [`Tag`](./content.md#tag) instead.

## IconBadge

Icon with an overlaid count badge (notification bell, message glyph).

## Counter

KPI card displaying a value, label, and icon.

**Counter has only ONE placeholder, `Content`** (the canonical statement of this rule).

There are **no** `Value` / `Label` / `Icon` parameters or sub-placeholders. Don't try to set them.

**Conventional widget order inside `Counter.Content`:**

```
Container (class="font-size-display") → Expression/Text (the number)
Container → Text (the label)
Container (right-aligned) → Icon
```

**Composition**

- Standard pattern: drop a `Counter` inside a `Card` for a dashboard tile, or inside `Columns3.Column1`/`2`/`3` for a row of three KPIs.
- For a row of dashboard counters, wrap in `Columns3` with `PhoneBehavior: Entities.BreakColumns.All` so they stack on mobile.

## ProgressBar

Linear progress indicator (0–100).

## ProgressCircle

Circular/radial progress indicator (0–100).

**Bar vs Circle**

- `ProgressBar` for inline horizontal indicators (form completion, file upload).
- `ProgressCircle` for compact dashboard widgets (KPIs, donut-style displays).

## Rating

Star-based rating display or input.

**Event** `Rating.OnSelect` — payload `RatingId` (Text), `Value` (Decimal). Fires only when `IsEdit = True`.

## Cross-cutting rules

1. **`Counter` has one placeholder** — see [Counter](#counter).
2. **`ProgressBar` / `ProgressCircle` `Content` and the `Rating` state placeholders are optional** — the blocks render fully from their arguments.
3. **Don't bind `Progress` to values outside 0–100.** Clamp upstream if needed.
4. **`Badge.Number` is a number only (Long Integer).** For non-numeric labels ("Active", "Beta"), use `Tag`. Badges are always the `Badge` / `Tag` / `IconBadge` block — never a styled `Container`.

**Accessibility:** a `Badge` or `IconBadge` is never the only sign of a state: pair it with text or an `aria-label`.
