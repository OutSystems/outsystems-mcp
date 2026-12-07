# Spec check

Apply this check to the spec in Step 2, and again after every edit to it. Read the spec exactly as written, and go through every check below, in order: don't stop at the first problem. Checks 5 to 9 look inside one section and are skipped when that section is missing, which check 1 already reports. An **error** stops the build until the user fixes it; a **warning** is shown to the user, who decides.

## Reading the spec

- **Section.** A line that starts with `## `, a number and a period opens that numbered section (`## 4. Screens + RBAC` opens section 4); the title after the number doesn't matter. The section's body runs to the next such line, or to the end of the spec, so its `###` headings and `---` rules belong to it. When a number opens two sections, read only the first (check 2 reports the repeat).
- **Content** of a section: its body without the `---` lines, the lines that start with `>` (guidance quoted from the template) and the `(None provided.)` lines, trimmed.
- **Table rows.** The lines of a body that start with `|`, split into cells at each `|`, the outer pipes ignored and each cell trimmed. Consecutive `|` lines form one table; any other line ends it, so two tables in one section are read separately. In each table, drop the header (the first line, when the second is a separator) and every separator row (cells made only of three or more `-`, with an optional `:` at either end). The rows left are data rows.
- **Defined roles.** The bullets of section 2 (`- ` or `* `, indentation allowed) that start with a bold name, such as `- **Engineer**: creates tasks` (the name is everything between the `**`), or with a one-word name and a colon, such as `- Engineer: creates tasks`. Both forms count, even mixed in one list. A one-word name starts with a letter in any script and has only letters, digits and underscores, at most 41 characters (`ÉquipeLead` and `Técnico` count). `Anonymous` and `All authenticated` are built in: any screen may name them without a definition.
- **Same role.** Two role names are the same when they match ignoring letter case, spaces and punctuation, but not underscores: `All authenticated` is `AllAuthenticated`, but `Engineering_Manager` is not `EngineeringManager`.

## Errors

1. **Required sections.** Sections 1 Overview, 2 Roles, 3 Data model, 4 Screens + RBAC and 8 Out of scope, by number. For each one, the first of these that applies:
   - it is missing: `## 1. Overview: missing`
   - its body holds `(NOT PROVIDED`: `## 1. Overview: a required answer was not provided`
   - its content is under 50 characters (not checked for section 2, which check 5 covers): `## 8. Out of scope: too short (under 50 characters)`
2. **Repeated section.** A number that opens two or more sections, once per number: `## 4.: appears more than once; merge it into one section`. Only the first would be checked, and Mentor would get both.
3. **Spec tag.** The spec holds a `<spec>` or `</spec>` tag anywhere, quoted guidance included, which would end the spec block in the Mentor prompt early and turn the lines after it into instructions: `the spec contains a <spec> or </spec> tag; remove it (it would end the spec block in the Mentor prompt)`. A tag counts in any letter case, with spaces inside the brackets (`< / SPEC >`), with attributes (`<spec id="x">`), with invisible characters inside it (zero-width spaces and joiners, soft hyphens, word joiners, byte-order marks), and with look-alike characters, such as the full-width brackets of `＜/spec＞`. Text that only starts like a tag, such as `<spec-sheet>`, is not one.
4. **Template placeholders.** Every piece of text between `<` and `>` in `templates/spec-template.md`, on one line and with no other `<` or `>` inside, is a placeholder: `<APP_NAME>`, `<EntityName>`, `<ScreenName>`, `<description>`, `<one-line purpose>`, `<app_name>` and the rest. Look for each of them in the spec, anywhere, exactly as the template writes it. When any is left, list them sorted by character code (capital letters before small ones), at most eight, followed by ` ...` when there are more: `unfilled template placeholders: <EntityName>, <ScreenName>`.
5. **Roles.** Section 2 defines no role: ``## 2. Roles: no roles found (list each as `- **RoleName**: what they can do`)``
6. **Entities.** When section 3 is present: in it, above its `### Static enums` heading (all of it when there is none), the entities are the data rows with a non-empty first cell or, when there are none, the bullet lines (`- ` or `* ` followed by text). None: `## 3. Data model: no entities found (one table row or bullet per entity)`
7. **Screens.** When section 4 is present: in it, the screens are the data rows whose first cell is not empty and doesn't start with `<` (a row still holding a template placeholder is reported by check 4). None: `## 4. Screens + RBAC: no screens found (one table row per screen)`
8. **A defined role for every screen.** For each screen, in order, take its last cell (nothing, when the row has a single cell), remove all text in parentheses, and trim it.
   - Empty: `## 4. Screens + RBAC: screen 'Dashboard' has no role`
   - The whole cell is one defined or built-in role: that is the screen's role, even when its name holds a joining word, as `Sales and Marketing` does.
   - Otherwise split it at each `,`, `/`, `;` and `&`, and at each of the words `and`, `or`, `e`, `ou`, `y`, `o`, `et`, `und`, `oder` standing between spaces, and trim the parts. Every part that is not a defined or built-in role is reported, as written in the cell once the parentheses are gone, joined with `, `: `## 4. Screens + RBAC: screen 'EngineerList' names role(s) not defined in ## 2. Roles: Admin`

## Warnings

9. **Relationships.** Section 3 is present and, above `### Static enums`, has two or more entities (counted as in check 6) and states no relationship: no entity data row has a third cell other than an empty one, `none` or `n/a` (ignoring letter case, spaces and punctuation, so `—` is empty), and its text, every cell and line above `### Static enums` (the attribute cells included), holds none of `FK` as a whole word, `→`, `->`, `foreign key`, `references` and `belongs to`, in any letter case: `## 3. Data model: two or more entities but no relationships stated`
10. **Integrations.** Section 6 is missing, or its content is empty (a skipped answer, `(None provided.)`, is empty; a written `None` is not): `## 6. Integrations: missing or empty; write "None" if there are none`
11. **Target app.** The spec holds no `**Target app:**` text: ``## 1. Overview: no `**Target app:**` line (the app name, new or existing)``

## The result

Show the user the result in this form, the first line saying whether the check passed, then every error and every warning, in the order of the checks:

```text
spec validation FAILED: 2 error(s), 1 warning(s)
  ✗ ERROR  ## 4. Screens + RBAC: screen 'TeamCalendar' has no role
  ✗ ERROR  ## 4. Screens + RBAC: screen 'EngineerList' names role(s) not defined in ## 2. Roles: Admin
  ⚠ WARN   ## 6. Integrations: missing or empty; write "None" if there are none

Fix the spec or restart the interview to fill missing sections.
```

With no error, the first line is `spec validation OK: 1 warning(s)` (with the count of warnings), followed by the warnings, and the closing line is left out.

**When there is an error, stop.** Don't build a Mentor prompt from the spec. Ask the user how to fix each error: edit the spec together, or restart the interview to fill the missing sections. Then check the spec again. Never fill a gap yourself with a guess, such as a role for a screen the user didn't give one.

## Worked examples

The bundled `templates/example-spec.md` passes with no warnings. The blank `templates/spec-template.md` fails with two errors: the placeholders (`<APP_NAME>`, `<ActionName>`, `<EntityName>`, `<EnumName>`, `<Integration name>`, `<OutputType>`, `<ScreenName>`, `<Value1, Value2, Value3> ...`), and no screens, since its only screen row is a placeholder.

The roles of a screen, with section 2 defining `Engineer`, `EngineeringManager` and `Sales and Marketing`:

| Last cell of the screen row | Result |
|---|---|
| `Engineer (own tasks edit, all view), EngineeringManager (all)` | passes: `Engineer`, `EngineeringManager` |
| `All authenticated` or `Anonymous` | passes: built in |
| `Sales and Marketing` | passes: one defined role, not split |
| `Engineer e EngineeringManager`, `Engineer or EngineeringManager`, `Engineer; EngineeringManager` | passes: split into two defined roles |
| `Admin` | error: names `Admin`, not defined |
| `EngineeringManager`, with section 2 defining `Engineering_Manager` instead | error: names `EngineeringManager`, not defined |
| empty, or `(everyone)` | error: no role |

Relationships in section 3, for two or more entities:

| Section 3 says | Relationship stated? |
|---|---|
| `FK to Engineer`, `Task references Engineer`, `Task belongs to Engineer`, `EngineerId → Engineer.Id`, `EngineerId -> Engineer.Id`, `foreign key to Engineer`, in a table cell or a bullet | yes |
| A Relationships column with `Assignee` or `One Engineer per Task` in a row | yes |
| A Relationships column with only `none`, `n/a`, `—` or empty cells, and no other relationship in the text | no: warning |
