# Assembling the spec from the interview

Mode B of Step 1. The questions are in `templates/interview-questions.json`, in the order to ask them. Ask each question's `prompt` (with its `options`, for a choice question), wait for the answer, and skip one the user already answered, such as new or existing. Keep the answers in `answers.json` in the working folder, as one JSON object with one key per question `id`. Then write `spec.md` from them, as below: the result follows the layout of `templates/spec-template.md` and is what the spec check reads.

## The answers

- Use each answer as the user gave it, with blank lines and spaces removed from its start and end. Don't reword, merge or complete an answer: the spec carries the user's own requirements.
- An answer given as a list is one item per line. An empty answer counts as no answer.
- A question without an answer gets a marker instead, written exactly as here: `(NOT PROVIDED — required)` for a question with `"required": true` (the spec check fails on it), and `(None provided.)` for an optional one (the check reads it as empty).

## Layout

Write exactly this, replacing each `{{...}}` slot as the list after it says. Keep the blank lines and the `---` rules. There is no section 7, and no line after the last `---`.

```markdown
# App Spec: {{app name}}

## 1. Overview

**Purpose:** {{purpose}}

**Target app:** {{app name}} ({{app_shell}})

**Style direction:** {{style_direction}}

---

## 2. Roles

{{roles, as bullets}}

---

## 3. Data model

### Entities

{{entities, as bullets}}

### Static enums

{{enums, as bullets}}

---

## 4. Screens + RBAC

{{screens_and_rbac, as the screen table}}

---

## 5. Server actions

{{actions}}

---

## 6. Integrations

{{integrations}}

---

## 8. Out of scope

{{out_of_scope}}

---

## 9. Acceptance criteria

{{acceptance}}

---

## 10. Notes for Mentor

{{mentor_notes}}

---
```

- `{{app name}}`: the app name the user gave in Step 1.
- `{{app_shell}}`: that answer, `new` or `existing`. Without an answer, the whole line is `**Target app:** (NOT PROVIDED — required)`.
- `{{purpose}}`, `{{style_direction}}`, `{{actions}}`, `{{integrations}}`, `{{out_of_scope}}`, `{{acceptance}}`, `{{mentor_notes}}`: the answer as given, or its marker.
- `{{roles, as bullets}}`, `{{entities, as bullets}}`, `{{enums, as bullets}}`: the answer formatted as bullets (below), or its marker alone.
- `{{screens_and_rbac, as the screen table}}`: the answer formatted as the screen table (below), or its marker alone.

## As bullets

Take the answer line by line, each line trimmed, and skip blank lines:

- A line that starts with `|` is a table row: keep it exactly as written, so an answer given as a Markdown table stays a table, its header and separator rows included.
- Otherwise drop a leading `- ` or `* `, then:
  - `Name: text` becomes `- **Name**: text`, when Name is one word: it starts with a letter in any script (`Técnico`, `ÉquipeLead`) and has only letters, digits and underscores, at most 41 characters. Spaces around the colon are dropped.
  - `Name (text)`, the whole line, optionally ending in `.`, with Name one word as above, becomes `- **Name**: text`.
  - Any other line becomes `- line`. So a sentence such as `No anonymous access anywhere: every screen requires login.` stays a plain bullet: its words before the colon are not one name, so it is not a role.

## As the screen table

Start with these two lines:

```markdown
| Screen | Purpose | Accessible by (roles) |
|---|---|---|
```

Then, for each line of the answer: trim it and drop any `-`, `*` and spaces at its start, and skip it if it is blank. Split it into cells at each `|`, ignoring a `|` at its start or end, and trim each cell. Skip a header row the user typed (first cell `Screen`, in any letter case) and a separator row (cells made only of three or more `-`, with an optional `:` at either end). Keep the first three cells, adding empty ones when there are fewer, and write the row as `| Screen | purpose | roles |`. A line without roles keeps an empty last cell, `| TeamCalendar | who is off |  |`: don't fill in a role; the spec check reports it, and you ask the user.

## Worked example

With the app name `LeaveDesk` from Step 1, these answers (`enums`, `integrations` and `mentor_notes` skipped):

```json
{
  "purpose": "LeaveDesk. Employees request time off and managers approve it.",
  "app_shell": "new",
  "style_direction": "Apply OutSystems UI defaults (recommended for v1)",
  "roles": "Employee: requests leave, sees own requests\nManager (approves team requests)\nNo anonymous access anywhere: every screen requires login.",
  "entities": "Employee: Name (Text 100), ManagerId (FK Employee)\nLeaveRequest: EmployeeId (FK Employee), StartDate (Date), Status (LeaveStatus)",
  "screens_and_rbac": "MyRequests | list own requests | Employee\n- Approvals | pending requests | Manager\nTeamCalendar | who is off",
  "out_of_scope": "No email notifications, no calendar sync, no public endpoints.",
  "actions": "ApproveRequest(RequestId): Manager only; sets Status to Approved.",
  "acceptance": "A Manager can approve a pending request; an Employee cannot."
}
```

give this spec:

```markdown
# App Spec: LeaveDesk

## 1. Overview

**Purpose:** LeaveDesk. Employees request time off and managers approve it.

**Target app:** LeaveDesk (new)

**Style direction:** Apply OutSystems UI defaults (recommended for v1)

---

## 2. Roles

- **Employee**: requests leave, sees own requests
- **Manager**: approves team requests
- No anonymous access anywhere: every screen requires login.

---

## 3. Data model

### Entities

- **Employee**: Name (Text 100), ManagerId (FK Employee)
- **LeaveRequest**: EmployeeId (FK Employee), StartDate (Date), Status (LeaveStatus)

### Static enums

(None provided.)

---

## 4. Screens + RBAC

| Screen | Purpose | Accessible by (roles) |
|---|---|---|
| MyRequests | list own requests | Employee |
| Approvals | pending requests | Manager |
| TeamCalendar | who is off |  |

---

## 5. Server actions

ApproveRequest(RequestId): Manager only; sets Status to Approved.

---

## 6. Integrations

(None provided.)

---

## 8. Out of scope

No email notifications, no calendar sync, no public endpoints.

---

## 9. Acceptance criteria

A Manager can approve a pending request; an Employee cannot.

---

## 10. Notes for Mentor

(None provided.)

---
```

The spec check then fails it with one error, `## 4. Screens + RBAC: screen 'TeamCalendar' has no role`, and one warning, for the skipped integrations answer. Ask the user which roles can open TeamCalendar, and whether the app has integrations.
