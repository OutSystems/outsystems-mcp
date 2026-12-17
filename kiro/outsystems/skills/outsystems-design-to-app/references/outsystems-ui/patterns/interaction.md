---
name: osui-interaction-patterns
description: OutSystems UI interaction patterns — DatePicker, DropdownSearch, DropdownServerSide, Carousel, Sidebar, BottomSheet, Notification, OverflowMenu, RangeSlider, StackedCards, etc. Use when adding overlays, pickers, dropdowns, gestures, or animated/live controls to a screen.
---

# Interaction Patterns

> **Category:** Interaction — overlays, inputs, gestures, and live controls.
> **Module:** OutSystemsUI
> **Official cards:** each block's inputs, defaults, allowed values, placeholders and events are published at https://outsystems-ui.outsystems.com/llms-blocks.txt. This file adds which block to pick and how to compose it; where an input here differs from the official card, the card wins.

Patterns covered: `ActionSheet`, `Animate`, `AnimatedLabel`, `BottomSheet`, `Carousel`, `DatePicker`, `DatePickerRange`, `DropdownSearch`, `DropdownTags`, `DropdownServerSide`, `FloatingActions`, `InputWithIcon`, `LightboxImage`, `MonthPicker`, `Notification`, `OverflowMenu`, `RangeSlider`, `RangeSliderInterval`, `ScrollableArea`, `Search`, `Sidebar`, `StackedCards`, `TimePicker`, `Video`.

For the widget hierarchy and reference entity values, see `../ui-reference.md`. `Dropdown` and `Popup` are platform widgets, not OS UI blocks.

## Requirement → block

| Requirement | Block |
|---|---|
| Side panel that slides in | `Sidebar` |
| Bottom panel that slides up | `BottomSheet` |
| Bottom-anchored action menu (≤5 buttons) | `ActionSheet` |
| Floating action button (FAB) with sub-actions | `FloatingActions` |
| Pop-up notification at a screen position (Top by default; auto-close through its `OptionalConfigs`) | `Notification` |
| Single-date picker | `DatePicker` |
| Date-range picker | `DatePickerRange` |
| Month/year picker | `MonthPicker` |
| Time picker | `TimePicker` |
| Searchable single-select | `DropdownSearch` |
| Searchable multi-select with tags | `DropdownTags` |
| Server-side / very large option list (single or multi-select) | `DropdownServerSide` + `DropdownServerSideItem` |
| Single-value slider | `RangeSlider` |
| Two-handle interval slider | `RangeSliderInterval` |
| Carousel / image slideshow | `Carousel` |
| Tinder-style swipe cards | `StackedCards` |
| Scrollable region with custom scrollbar | `ScrollableArea` |
| Click-thumbnail-to-zoom | `LightboxImage` |
| "⋯" / popover menu of actions anchored to a trigger | `OverflowMenu` |
| Input with leading/trailing icon | `InputWithIcon` |
| Search input | `Search` (or `InputWithIcon` with a search icon) |
| Input with floating animated label | `AnimatedLabel` |
| Entrance/exit animation wrapper | `Animate` |
| HTML5 video player | `Video` |

## Opening and closing overlays

Sidebar / BottomSheet / Notification / Popup share one shape:

1. **Initial state** — `Sidebar.StartsOpen` / `Notification.StartsOpen` set whether the block starts open. `BottomSheet` has no open input. `Popup` (platform widget) is bound to a Boolean local variable through `ShowPopup`.
2. **Open / close at runtime** — triggers (buttons elsewhere on the screen) call the block's OutSystems UI client action: `SidebarOpen` / `SidebarClose`, `BottomSheetOpen` / `BottomSheetClose`, `NotificationOpen` / `NotificationClose`, each taking the block's widget id as `WidgetId`. For `Popup`, assign the bound variable `True` / `False`. `ActionSheet` is the exception: it opens and closes through its bound `IsOpen` input.
3. **Keep state in sync** — handle the block's `OnToggle` event when the screen needs to know whether it is open.

This pattern applies to every overlay below unless noted otherwise.

## Sidebar

Slide-out side panel.

## BottomSheet

Slide-up panel from the bottom of the screen. Opened/closed through the OutSystems UI client actions (see [Opening and closing overlays](#opening-and-closing-overlays)) — there is no `IsOpen` input.

## ActionSheet

Bottom-anchored action menu with up to 5 button slots. Open and close it through its `IsOpen` input, bound to a Boolean local variable.

Event `ActionSheet.OnClose` (no payload): set the bound variable back to `False` in it.

## FloatingActions

Speed-dial floating action button group. Shows/hides sub-actions on hover/click of the main FAB.

## Notification

Toast-style notification.

Compare: **`Alert`** is inline; **`Notification`** pops up at a screen position (`Position`, Top by default); **`Popup`** is a modal.

## Carousel

Horizontal slide gallery.

- `Carousel.ItemsPerSlide` (Desktop / Tablet / Phone) defaults to one item per slide: set it whenever the design shows several. `Carousel.OptionalConfigs` (AutoPlay, Loop, …) has no items-per-slide field.

For slides bound to data, place a `List` inside `Carousel.CarouselItems` — each list iteration becomes one slide.

## DatePicker

Single-date picker. The bound `Input` (Date or DateTime) goes in the `Datepicker` placeholder.

## DatePickerRange

Date-range picker. The bound `Input` goes in the `Datepicker` placeholder.

Use `DatePickerRange` (single block) for ranges — never two `DatePicker`s.

## MonthPicker

Month/year selector. The bound `Input` goes in the `MonthPicker` placeholder.

## TimePicker

Time selector. The bound `Input` goes in the `Timepicker` placeholder.

## DropdownSearch

Searchable single-select dropdown bound to an aggregate. No placeholders.

**Composition**

- `OptionsList` is a `DropdownOption List` (OutSystems UI's own structure, with `Value` and `Label`): map the aggregate's records into it; a Structure of your own is refused (see the error below).
- Maintain selection in a LocalVariable matching the `Value` type.

### Dropdown widget vs DropdownSearch block

These are different things — don't confuse them:

| | `Dropdown` (platform widget) | `DropdownSearch` (OutSystems UI block) |
|---|---|---|
| Data source | `List` = `<Aggregate>.List` | `OptionsList` = a `DropdownOption List` |
| Variable type | MUST be Identifier (e.g. `ProductId`) | Any matching the option `Value` |
| Use for | Simple entity selection | Searchable, complex dropdown |

If you see error `'OptionsList' requires a value of 'DropdownOption List' data type`, you've mixed the two — pick one.

## DropdownTags

Multi-select dropdown rendering selected values as removable chips.

Same arguments and event shape as `DropdownSearch`. The `OnChanged` payload contains the full list of currently-selected options.

## DropdownServerSide

Use when the option list is too big to fetch upfront, or each option needs custom content. Options are `DropdownServerSideItem` blocks (typically inside a `List`), not an `OptionsList`.

Filtering / loading more is your own logic: the search input's `OnChange` refreshes the aggregate that feeds the items.

## RangeSlider

Single-value slider. No placeholders.

## RangeSliderInterval

Two-handle interval slider — pick a range with `From` and `To` handles.

Use `RangeSlider` for a single value; `RangeSliderInterval` for a range. Its `OnValueChange` is mandatory: assign `IntervalStart` and `IntervalEnd` to the bound variables.

## ScrollableArea

Scrollable container with customizable scrollbar.

- `ScrollableArea.Height` needs a fixed value for vertical scroll.

## InputWithIcon

Input with a leading or trailing icon.

## AnimatedLabel

Input with a floating label that animates on focus.

## Search

Search input block (current, not deprecated). Put the bound `Input` in its `Input` placeholder; handle filtering in the input's `OnChange`.

## LightboxImage

Click-thumbnail-to-zoom.

## OverflowMenu

"⋯" menu / popover-style panel of actions anchored to a trigger. There is no `Popover` block — use this, or a `Tooltip` with `Trigger=Entities.Trigger.OnClick` for short info.

## StackedCards

Swipeable card stack (mostly a phone pattern).

## Animate

Wraps content in an entrance animation.

## Video

HTML5 video player.

**Programmatic control** via the OutSystemsUI client actions `VideoPlay` / `VideoPause` — a Button's `OnClick` calls the client action.

## Cross-cutting rules

1. **Overlays follow one open/close pattern** — see [Opening and closing overlays](#opening-and-closing-overlays). Don't reach into the block's internal DOM.
2. **Pickers wrap a bound `Input`.** `DatePicker` / `DatePickerRange` (`Datepicker` placeholder), `MonthPicker` (`MonthPicker`), `TimePicker` (`Timepicker`) hold the `Input` bound to your variable; read the chosen value in `OnSelected`. `RangeSlider`, `RangeSliderInterval` and `DropdownSearch` are argument-only (`OnValueChange` / `OnChanged`).
3. **`Tooltip.Content` is the anchor, `Tooltip.Tooltip` is the popup body** — see [`content.md#tooltip`](./content.md#tooltip).
4. **`DropdownSearch` / `DropdownTags` need an `OptionsList` of type `DropdownOption List`** (OutSystems UI's structure, with `Value`/`Label`); map entity records into it. `DropdownServerSide` has no `OptionsList` — its options are `DropdownServerSideItem` blocks.
5. **`DropdownSearch.OnChanged` is mandatory.** Without a handler the selection isn't propagated.
6. **`RangeSlider.OnValueChange` and `RangeSliderInterval.OnValueChange` are mandatory.** Without a handler that assigns the payload (`Value`, or `IntervalStart` / `IntervalEnd`) to your variables, the new value isn't propagated.
7. **`Carousel.CarouselItems` accepts a flat list or a `List`.** For dynamic data, use a `List`.

**Accessibility:** give each `Carousel` slide an `aria-label` (for example "Slide 2 of 5: <title>").
