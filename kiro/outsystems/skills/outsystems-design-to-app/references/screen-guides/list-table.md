# List / Data Table Screen

## Anatomy

A list screen displays a collection of records with search, filtering, sorting, and pagination. Expected sections:

1. **Page header**: Title (`AdvancedHtml Tag="h1"` in the Layout's `Title` placeholder) + optional "Add New" button (primary action, top-right)
2. **Filter bar**: Responsive row containing:
   - Search input with search icon (`Search` block, or `InputWithIcon` with a search icon)
   - Status dropdown filter
   - Category or type dropdown filter
   - Optional: date range picker, additional filters in a collapsible "Advanced Filters" section
3. **Data table** (TableRecords): Sortable columns with header click-to-sort. Columns typically:
   - Name/title (primary identifier, often a clickable link to detail view)
   - Status (displayed as colored tag/badge)
   - Key attributes (date, category, owner, value)
   - Action column: Edit, Delete, or "Details" links
4. **Pagination** (Pagination block): Below the table, showing page numbers or prev/next navigation
5. **Empty state**: BlankSlate block, displayed when no records match filters — icon + message + "Clear filters" or "Add first item" action
6. **Optional bulk actions**: Select-all checkbox in header, bulk delete/export buttons above or below table
7. **Optional export**: PDF and CSV export buttons

## Variant: Card Grid / Gallery

For image-heavy content (products, assets, team members), replace the table with a `Gallery` block (a `Card` per item). Each card: thumbnail/image + title + key metadata + action button. Set `RowItemsDesktop` 3-4, `RowItemsTablet` 2, `RowItemsPhone` 1.

## Layout

- Filter bar: responsive columns (ColumnsSmallLeft, 33/67, or Columns2) — search on left, dropdowns on right. Stack on phone (`PhoneBehavior = All`)
- Table: full-width with horizontal scroll on narrow screens if many columns
- Pagination: centered below table with margin-top-base
- Empty state: centered in the table area with generous padding

## Styling

- Table: striped rows for readability, compact rows for data-dense views (the table's own options, or a design class with a `part` such as "every other row")
- Status column: use tag/badge pattern with semantic background color (success for active, warning for pending, error for blocked, neutral for draft)
- Action links: small buttons or text links. Destructive actions (delete) visually separated or confirmable
- Filter bar: margin-bottom-base between filter row and table
- Search input: full-width within its column, with clear/reset capability

## Data Patterns

- Main aggregate with dynamic filters (search keyword, status, category), sorting, and pagination (MaxRecords + StartIndex)
- Separate aggregate or static entity query for filter dropdowns (status options, category options)
- Count query or total count from main aggregate for pagination display
- Sort by: default to name or date ascending; allow column header sort toggle

## Responsive Behavior

- Desktop: filter bar as horizontal row, full table with all columns
- Tablet: filter bar stacks to 2 rows, table may hide lower-priority columns
- Phone: filter bar stacks vertically, table switches to card-based list layout or horizontal scroll
