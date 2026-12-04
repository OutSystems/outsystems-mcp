# Report diagram layouts: data shapes

Each layout is `DiagramKit.render("<layout>", data, element)`. Fields marked
optional can be left out. Every layout takes the shared header fields:

| Field | Meaning |
|---|---|
| `eyebrow` | small caps line above the title, e.g. `Northwind Orders · Data model` |
| `title`, `subtitle` | the picture's claim and its one-line context |
| `stat` (optional) | top-right card: `{ value: "86/96", label: ["requirements", "implemented · 90%"], pct: 90 }` |
| `source` (optional) | footer note, e.g. `Source: Implementation Report · section 3.4` |

Status keys (anywhere a `status` or `result` is taken): `implemented, tested`,
`implemented, not tested`, `changed`, `partial`, `deferred`, `not built`,
`pass`, `fail`, `not observable`, `not tested`, `not read` (a result nobody
read: the default where a QA `result` is missing). Badges: `static`, `new`,
`service`, `captured`.

## landscape

```js
{
  personas: [{ name: "Approvers", uses: ["orders"] }], // pills on top; one arrow per app a persona
                                                 // `uses`, in any row, each persona on its own lane;
                                                 // no `uses`: no arrows (access nobody verified isn't
                                                 // drawn); a NOT BUILT app never gets one
  personasNote: "one sign-in across all apps",   // optional
  waves: [{ name: "Wave 1", label: "foundations", apps: ["users", "orders"] }],
  apps: [{ id: "orders", name: "Order Desk", subtitle: "Customers, orders",
           kind: "app",                          // app | mobile | workflow | agent
           revision: 12, done: 52, total: 58,    // requirements, from section 5's App column;
                                                 // leave both out when not read: the card says NOT READ
           entities: ["Customer", "Order"], screens: 11, tests: "31 screen tests pass",
           status: "not built", note: "..." }],  // status/note only for a planned app not delivered
  refs: [{ from: "orders", to: "users", label: ["UserAccount", "for the header"],
           weak: false, unconfirmed: false }],   // weak = both ways, unconfirmed = app_refs coverage unknown
  libraries: [{ name: "Northwind Theme", version: "v1.0.3", subtitle: "...",
                usedBy: ["orders", "users"], facts: [["Screens", "20"]] }] // no usedBy: no lines;
                                                 // a NOT BUILT app in usedBy draws no line
}
```

Up to two apps sit in one row (the portrait width); more makes one row per
wave, a wave of more than two is split into rows of two, and apps no wave names
go in a last row.
Adjacent apps' references run between the cards; the others take a lane of
their own under a row (the gap grows to hold them), and one that spans more
than one row runs down a gutter no card sits in. Dashes follow the flags, not
the route: only `weak` or `unconfirmed` references are dashed, and a `weak`
one has an arrowhead at both ends. Libraries sit side by side in one band, each
reached by its own lane. For the *Implemented architecture* comparison (the
recommended apps, with `status: "not built"` and `unconfirmed: true` where the
build differs), see SKILL.md and `kit/examples/implemented-architecture.html`.

## er

```js
{
  chips: ["5 foreign keys", "2 cross-app references"],
  apps: [{ name: "Order Desk", note: "4 entities · seed 20 customers", cols: 2,
           entities: [{ name: "Order", col: 1, badge: "new",
                        fields: [{ name: "Id", type: "Long Int", key: "PK" },
                                 { name: "CustomerId", type: "Customer Id", key: "FK" },
                                 { name: "RegionId", type: "Region Id", key: "ID" }] }],
           relations: [{ from: "Customer", to: "Order", label: "places" }],
           notes: [{ title: "Cross-app ids are plain Long Integers.", text: "..." }] }],
  crossRefs: [{ from: "User Access.Region", to: "Order Desk.Customer", label: "RegionId" }],
  loadOrder: ["Region, Product", "Customer", "Order"], loadNote: "..."
}
```

`key` is `PK`, `FK` (same app) or `ID` (a cross-app id, drawn dashed red).
`col` places an entity in a column; put related entities in neighbouring
columns so relations stay short.

## mapping

```js
{
  apps: [{ name: "Order Desk", note: "4 entities",
           rows: [{ legacy: { name: "frmOrder", fields: [{ name: "State", type: "Keywords" }] }, // null = new entity
                    transform: "split",
                    built: { name: "Order", badge: "new", fields: [...] }, // null: dropped, drawn as "not carried over"
                    changes: ["State keywords → Status"] }] }],
  typeChanges: ["Number → Currency (CustLimit)"]
}
```

## drilldown

```js
{
  app: "Order Desk",
  screens: { groups: [{ audience: "Sales",
                        screens: [{ name: "Orders", detail: "訂單 view", status: "implemented, tested",
                                    captured: true, app: "User Access" }] }] }, // app = screen lives in another app
  logic: { actions: [{ name: "Order_Get", service: true, status: "implemented, tested" }],
           inset: { title: "Validation checks", items: ["..."] } },
  data: { entities: [/* as in er */], relations: [{ from: "Customer", to: "Order", label: "places" }] },
  uses: ["User Access · UserAccount"], provides: ["Order_Get → Shipments"],
  open: ["Approval e-mail not sent yet (UNK-004)"]
}
```

## sitemap

```js
{
  apps: [{ name: "Order Desk", note: "11 screens",
           flows: [{ name: "MainFlow",
                     screens: [{ name: "Order detail", detail: "訂單 form", status: "changed",
                                 captured: false, depth: 1,  // depth = tree indent
                                 back: ["Orders"] }] }] }],  // back paths: screens of this flow it
                                                             // returns to, drawn dashed on the right
                                                             // (the tree only shows the way in)
  signin: { chains: [{ name: "Sign in", steps: ["Any app", "Login", "Back to the app"] }],
            kept: ["InvalidPermissions"] },
  qa: [{ name: "Round 1", result: "fail", note: "3 findings" }],
  gaps: ["Pack list screen not built"]
}
```

## journeys

```js
{
  groups: [{ name: "Sales", side: "left",        // right = admins, packed into two columns
             journeys: [{ id: "J1", title: "...", steps: ["...", "..."], outcome: "...",
                          result: "pass", apps: ["Order Desk"] }] }],
  coverage: ["Create: 6 of 7 entities"],
  next: ["Build the Pack list screen, then re-drive J4"]
}
```

## states

```js
{
  states: [{ id: "draft", label: "Draft", app: "Order Desk", status: "optional sub-line" }],
  start: "draft", end: ["shipped", "rejected"],
  transitions: [{ from: "draft", to: "await", label: "Submit", by: "Sales" },
                { from: "draft", to: "draft", label: "Save", by: "Sales" },        // self-loop
                { from: "rejected", to: "shipped", label: "Ship refused", refused: true }],
  calledBy: ["Order_Submit"],
  workflows: [{ name: "Approval routing", trigger: "On Order_Submit", steps: ["..."], app: "Order Desk" }]
}
```

Cycles are fine: return paths are found and drawn dashed round the left side.
A transition that skips a row runs down a lane on the right. States narrow as
the widest layer grows; a layer of more than six wraps onto a second row.

## Data problems

A reference to an id the data doesn't define (a wave's app, a ref, a
library's `usedBy`, an ER relation or cross-app reference, a drill-down
relation, a transition, `start`, `end`) or a status / badge outside the keys
above is never dropped silently: the kit logs it and prints it in red under
the picture, and `DiagramKit.problems()` returns the list.
