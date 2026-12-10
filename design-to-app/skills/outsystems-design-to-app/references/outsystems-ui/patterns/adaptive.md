---
name: osui-adaptive-patterns
description: OutSystems UI adaptive layout patterns — Columns2-6, ColumnsMediumLeft/Right, ColumnsSmallLeft/Right, DisplayOnDevice, Gallery, MasterDetail. Use when building responsive multi-column layouts, device-aware content, card grids, or split views.
---

# Adaptive Patterns

> **Category:** Adaptive — device-aware layout primitives.
> **Module:** OutSystemsUI
> **Official cards:** each block's inputs, defaults, allowed values, placeholders and events are published at https://outsystems-ui.outsystems.com/llms-blocks.txt. This file adds which block to pick and how to compose it; where an input here differs from the official card, the card wins.

Patterns covered: `Columns2`, `Columns3`, `Columns4`, `Columns5`, `Columns6`, `ColumnsMediumLeft`, `ColumnsMediumRight`, `ColumnsSmallLeft`, `ColumnsSmallRight`, `DisplayOnDevice`, `Gallery`, `MasterDetail`.

For built-in screen layout placeholders (`Header`, `MainContent`, `Title`, etc.), see [`layouts.md`](../layouts.md). For utilities like `AlignCenter` and `Separator`, see [`utilities.md`](./utilities.md).

## Requirement → block

| Requirement | Block |
|---|---|
| 2/3/4/5/6 equal columns | `Columns2`, `Columns3`, `Columns4`, `Columns5`, `Columns6` |
| 60/40 split, wider left | `ColumnsMediumLeft` |
| 40/60 split, wider right | `ColumnsMediumRight` |
| 33/67 split, narrower left | `ColumnsSmallLeft` |
| 67/33 split, narrower right | `ColumnsSmallRight` |
| Show different content per device | `DisplayOnDevice` |
| Responsive product/card grid (1–8 per row) | `Gallery` |
| List-pane / detail-pane split view | `MasterDetail` |

## Column blocks

`Columns2`–`Columns6`, `ColumnsMediumLeft`, `ColumnsMediumRight`, `ColumnsSmallLeft` and `ColumnsSmallRight` share the same inputs.

> The enum is `Entities.GutterSize` (not `Entities.Space`) for column gaps — even though the values match `Space`. Use `Entities.GutterSize.Base`, etc.

**Placeholders** are `Column1`, `Column2`, … up to the column count. Asymmetric variants:

| Block | `Column1` size | `Column2` size |
|---|---|---|
| `ColumnsSmallLeft` | narrow (~33%) | wide (~67%) |
| `ColumnsSmallRight` | wide (~67%) | narrow (~33%) |
| `ColumnsMediumLeft` | wide (~60%) | narrow (~40%) |
| `ColumnsMediumRight` | narrow (~40%) | wide (~60%) |

**Composition**

- Use Column blocks as the OUTER structure of any multi-column section. Don't use raw HTML or CSS grid.
- Set `PhoneBehavior = Entities.BreakColumns.All` for desktop-first layouts that must stack on phones. `Entities.BreakColumns.None` keeps them side-by-side; `First`, `Middle` or `Last` breaks only that column to full width.
- Style a column block through its `ExtendedClass`; it takes no `Width` / `Style` / `Margin`. Wrap it in a `Container` only to set width or margin.

## DisplayOnDevice

Renders different content per device class. Each placeholder shows ONLY on its target device.

**Use for** truly different layouts per device. **Don't use for** simple responsive reflow — Column blocks handle that.

Omit a placeholder to render nothing on that device.

## Gallery

Responsive item grid. Auto-distributes children into rows based on the per-device row size.

**Critical pattern** — when items come from an aggregate:

```
Gallery
└─ Content
   └─ List (Source = <Aggregate>.List)
      └─ <Card> / <CardSectioned> / etc.
         └─ Bound expressions on .List.Current.<Entity>.<Attribute>
```

For static items (e.g., a fixed set of features), put the widgets directly in `Gallery.Content` without a `List`.

**Don't** put cards directly in `Gallery.Content` when the data is dynamic — the grid won't know to repeat them.

## MasterDetail

Side-by-side list/detail on desktop, drill-down on phone.

**Event** `MasterDetail.DetailClose` — fires when user dismisses the detail pane on phone. Handler assigns `OpenedOnPhone = False`.

**Composition**

- On phone tap of a list item, set `OpenedOnPhone = True` to slide in the detail.
- The detail pane re-uses the same `OpenedOnPhone` LocalVariable to show a back button.
- Bind `RightContent` widgets to a `SelectedId` LocalVariable that is set when the user picks a list item.

## Cross-cutting rules

1. **Column blocks are layout structure, not content.** Use them for the outer skeleton; put `Card`/`Counter`/etc. inside.
2. **Gallery + List is the canonical card-grid pattern** for data-bound layouts. `List` alone (no Gallery) gives you a vertical list, not a grid.
3. **Don't combine `DisplayOnDevice` with an `If` on `IsPhone()`** for the same content — pick one approach. `DisplayOnDevice` is purely visual; `IsPhone()` lets you branch behavior, too.
4. **`MasterDetail.LeftPercentage`** only applies on desktop/tablet — phone collapses to drill-down regardless.
