---
name: outsystems-auth-and-deploy
description: '[Beta] For ODC apps built or edited with Mentor, the auth and deploy failures that pass every visible check and break anyway: a Login that rejects real tenant users (call (System) Login first, a custom user table second), a Logout that leaves the platform session alive, gating writes and role-gated actions server-side with Anonymous screens, role checks that fail at deploy (OS-DPL-50205 / OS-BLD-40409 with zero validation errors), an aggregate whose Max. Records = "0" fetches zero rows, an export that ignores the on-screen filters, and SSO broken by a separate IdP app. Use for real-user sign-in, "I cannot log out", gating actions by sign-in or role, a publish that fails at deploy, or an export that writes one row. Not for: starting a new app from a written spec -> outsystems-spec-driven-build; from a design -> outsystems-design-to-app; MCP sign-in, publishing, deploying or confirmations -> outsystems; screen features -> outsystems-ui-recipes; build sequencing -> outsystems-app-build.'
license: MIT
compatibility: Ships for Claude Code, Cursor and Kiro. Requires the `outsystems` MCP server connected and authenticated, with the session-based Mentor tools available, and builds on the main `outsystems` skill for session, polling, publish and confirmation rules. Mentor must be enabled on the tenant. A browser automation tool helps to verify sign-in, logout and downloads.
metadata:
  version: "1.0.0"
  author: outsystems-r-and-d
  maturity: beta
---

**Beta Feature.** This skill is a Beta Feature: a non-final OutSystems capability provided to collect customer feedback. It can change significantly, including through breaking changes, or be discontinued. The first time you use this skill in a conversation, tell the user it's a Beta Feature and share <https://www.outsystems.com/legal/beta-features-agreement>.

# OutSystems App Auth, Deploy Diagnostics & Runtime Truth

The playbook for the failures that **pass every validation you can see and then
break anyway**: a login that rejects real tenant users, a logout that leaves the
session alive, a publish that dies at *deploy* with zero validation errors upstream,
an export that writes exactly one row. Every item below is a mistake that cost a full
Mentor turn and publish.

The through-line: **Mentor's self-report is not evidence.** Get a runtime fact
(§5), read the real platform message (§3), or read the downloaded file (§8) before
you change a single node.

Everything here is about the app you are building: its own sign-in, logout, roles and
anonymous access. MCP sign-in, Mentor sessions, polling, publishing, deploying,
confirmations and feedback follow the main `outsystems` skill; nothing here overrides
it. Every publish below is a Mentor publish turn you confirm with the user first. All
changes are made by telling Mentor what to do in a prompt; the shapes below are what
to ask for, and what to quote back when Mentor gets them wrong.

## Core rules for every Mentor prompt

Put both lines in every prompt you send for this skill's work:

- **OutSystems UI first.** The Login screen, logout links and signed-in header use the
  template's own Login screen and the OutSystems UI user-info / avatar patterns; custom
  markup or CSS only where none fits, and then only to style an OutSystems UI element
  (widget detail: `outsystems-osui-idioms`).
- **Reuse before adding.** Change what exists (the template's Login screen and Logout
  action, existing roles, actions, client variables, the Theme) before creating
  anything; add only what the request needs. You, too, create no working files, notes
  or scratch copies unless the task needs them.

---

## 1. Real-user sign-in: call `(System) Login` first, custom table second

> **Scope.** Wiring sign-in is not the same as requiring it. Whether screens stay
> Anonymous or require a signed-in user is the user's or the spec's decision; don't
> switch screens off Anonymous just because sign-in now works. The template's own
> pre-gated screens (such as `UserProfile` / `ChangePassword`) are left as they ship.
> Keeping screens Anonymous never means leaving their write or role-gated actions
> open: those are gated on every build (§4a).

A custom Login screen that only matches a seeded or custom user table (a `SiteUser`
"demo users" table, say) **rejects real tenant users**. Real ODC users are
authenticated by the **platform identity provider**, exposed as the built-in
**`(System) Login`** client action, the same one the template's stock Login screen
calls. A custom-table lookup is a fallback, never the primary.

Ask Mentor to change the template's existing Login screen and its sign-in action
(not a new screen or block) so it does this, in order:

1. **Guard**: empty password → show `Invalid credentials.` and stop.
2. **Call `(System) Login`** with the entered email/username + password.
   - **Success** (real ODC user; `GetUserId()` becomes non-null) → set the header
     identity variables (name from the entered login or a profile read, a sensible
     role string) and navigate to the landing screen.
     **Do not require an app role to sign in** unless the product truly needs one:
     gating login on a role locks out valid users who simply lack that grant.
   - **`InvalidCredentials`** → fall back to the custom table lookup so seeded
     accounts still work.
   - **Any other result** (`TooManyFailedLoginAttempts`, …) → show
     `Invalid credentials.` and stop.
3. Keep the whole path **non-throwing**.

**Verify by driving the app in a browser:** a seeded account lands on the app; bogus
credentials show the `Invalid credentials.` alert and stay on Login. The platform
round-trip is **async**: wait, then re-read the page, or you'll capture the
pre-alert DOM. You cannot test someone's real tenant account yourself: confirm the
mechanism is wired to `(System) Login`, say so plainly, and let the user confirm
their own account.

---

## 2. A client-only logout does NOT end a real ODC session

Logout wired purely client-side (clear client variables → navigate to Login) is a
trap. It looks correct for a user with no platform session and leaves a **real**
platform session **alive**: the user clicks "log out", lands on Login, and is still
authenticated; their name still shows and re-entering the app keeps them in. The
symptom users report is just *"I can't log out."*

Correct logout, non-throwing, covering both cases:

- If `GetUserId() <> NullTextIdentifier()` (a real session) → call the platform
  **`(System) Logout`** to invalidate it. Wrap it so it can **never** throw: an
  `AllExceptions` handler that still clears the variables and navigates to Login.
- **Always** clear the client identity variables (user id, name, role, photo,
  last URL) whichever branch ran.
- Navigate to Login.

If a guarded logout "threw a problem" before: the template's stock logout carries
external-IdP redirect logic. Guard the platform call on `GetUserId()` being
non-null and keep the `AllExceptions` safety path; a user with no session skips it
cleanly, and real sessions end without an unhandled error.

**Wire EVERY logout affordance to the same action** (fix the existing one; don't add a
second), e.g. the nav "Log out" link
*and* a sidebar user-card power icon. One of them being a dead client-side stub is
exactly how this bug survives a happy-path click-through.

---

## 3. `OS-DPL-50205` "Model features validation failed": read the REAL error

Publishing can fail repeatedly with `OS-DPL-50205 Model features validation failed`
**while Mentor reports zero validation errors**. Mentor's validation does not catch
it: it is a platform **deploy-time** check.

The path to the real message:

1. Read the publication's own logs (`publish_logs` with the publication key the
   publish run reported). If they name the feature, you're done.
2. If they don't: **`env_deploy_history`** for the Development environment → the
   most recent `FinishedWithError` entry for the app; take its key (and note its
   revision). The result can be large; extract the first few entries rather than
   reading it all.
3. **`deploy_messages`** on that key → the actual platform messages, e.g.
   > `OS-BLD-40409`: *"Model features validation failed: Using the feature
   > **ModelFeature_CheckRoleBuiltinFunction**, a feature that has been removed."*

That turns "the platform rejects my app" into a named, fixable feature. **Do this on
the FIRST deploy failure, not the third**: `OS-DPL-50205` is deterministic, so
publishing the same app again fails identically and costs a full publish each try.
Another known cause is a chained `GetUser(GetUserId()).User.Name` expression; see
`outsystems-app-build`.

**Not every deploy failure is deterministic.** `OS-DPL-BLD-40801` is a **build
timeout**: the platform ran out of time, not a model error. Check the outcome first
as the main skill says (the publication's status, and whether the live app is still
on its previous revision via `env_app`). If it did not land, one more publish of the
same session, confirmed with the user, is reasonable; a single retry has been seen to
succeed with no change. If it times out again, stop and report it as a platform
problem.

---

## 4. Role checks that deploy, and the ones that don't: sweep the WHOLE app

**What deploys.** Every role defined in the app auto-generates a pair of checks,
and both deploy clean (observed on a published app that uses both checks of a role
it defines):

- **server-side** `Check<Role>Role(UserId)` → Boolean, called as an action node
  (pass `GetUserId()`);
- **client-side** `Check<Role>Role()` → Boolean, usable in a `Visible` expression.

For a role `Approver` that is `CheckApproverRole(GetUserId())` in a server action and
`CheckApproverRole()` on a button's `Visible`. These are how §4a gates actions.

**What fails at deploy** (`OS-BLD-40409` … `ModelFeature_CheckRoleBuiltinFunction`,
after Mentor reported zero validation errors):

- **A per-role check naming a role that does not exist**, such as
  `Check<AppName>Role`: the **application** name, not a role. Validation can't catch
  it because the generated name is resolved later. Before asking for a check, confirm
  the role is defined in the app (`context_roles`) and spell it exactly in the prompt.
- **The generic `CheckRole(<role>, <user>)` built-in** (e.g. a helper action calling
  `CheckRole(Roles.Administrator, GetUserId())`): don't use it; use the per-role
  check above.

Bad checks hide in two places, and fixing only one is why this recurs: **helper
actions** a login change introduced, and **expression widgets** (e.g. a sidebar's
role display). Tell Mentor to sweep **the entire app, actions AND expressions**, and
replace each bad check with the per-role check of a role that exists. For a role
*display* (not a gate), a plain client-variable read is enough:

```
If(Client.CurrentUserRole <> "", Client.CurrentUserRole, "Administrator")
```

**Stop if a defined role's check fails deploy.** If `deploy_messages` reports
`ModelFeature_CheckRoleBuiltinFunction` (`OS-DPL-50205`) for a role the app **does**
define, spelled exactly, the evidence above no longer holds: stop, and name the exact
call (the action or expression and the role) to the user. Don't publish the same app
again, and don't mass-delete the role checks to get a publish through: that ships the
open writes §4a exists to close.

**A failed publish doesn't remove the bad check.** It stays in the session's copy of
the app, and can be in a revision a later session starts from, until you sweep it out
explicitly. Starting another session does not clean it.

> **Name the exact call that failed, not its family.** One failing call, such as
> `Check<AppName>Role`, doesn't mean every `Check<Role>Role()` is unavailable. Treat a
> wider platform limit as true only when the exact calls it covers have failed.

### 4a. Gate actions, not screens, on every build, from the first publish

Anonymous screens cover *viewing*. They never cover *changing data*: a signed-out
visitor must not be offered, or be able to run, an action that writes, and a visitor
without a role the spec names must not run that role's action. This is **not**
turning sign-in on: no screen gains a login wall, browsing still works signed out,
and the app's sign-in is what lets a user act.

**When it applies.** Whenever the app has sign-in, to every action a **caller can
trigger**: from a screen, or through an exposed API (a REST method or service action
another app calls).

**Exposed APIs authenticate their own callers.** A caller of an exposed API is often a
machine (an API key, a service-to-service call) with no ODC user, so `GetUserId()`
is empty and the sign-in check would refuse every legitimate call. An exposed REST
method or service action is gated by the API's own authentication (an API key, basic
auth or OAuth on the exposed REST API, or a role check when the caller is an ODC user),
not by `GetUserId()`; never leave an exposed write unauthenticated unless the spec
marks it public. When a screen and an API share a write, keep the `GetUserId()` check
in the screen's server action and have the API method authenticate, then call the
shared logic.

**Sign-in itself stays open.** The sign-in, registration and password-reset flows
are not gated: a signed-out visitor has to reach them. Writes unlock only for a
platform session: `(System) Login` (§1) or SSO, which works while every screen stays
Anonymous. A custom-table-only login leaves `GetUserId()` empty, so its users can't
write; tell the user which one the app has when you hand it back.

**Three exemptions, never inferred:**

1. **The user said the app has no sign-in.** There is no one to sign in, so its
   actions stay open.
2. **The spec marks an action public** (an anonymous intake or feedback form, say).
   That action stays open while every other write stays gated.
3. **The action runs with no user at all**: the on-publish bootstrap / seed (see
   `outsystems-app-build`), timers, scheduled or system-triggered actions.
   `GetUserId()` is always empty there, so a `NotSignedIn` raise would fail every
   run, and a When-Published timer whose action throws is retried (3 attempts), marked
   failed, and not re-run by later publishes even once the action is fixed.
   Don't gate these. Keep them off screens and APIs, and have them write through
   the entity actions (`Create<Entity>` / `CreateOrUpdate<Entity>`), never through
   the gated server action a screen calls.

A runtime **data-import screen** (see `outsystems-ui-recipes`) is not exemption 3,
even though it bulk-writes like a seed: a signed-in user triggers its upload from a
screen. The screen itself is gated (`AnonymousAccess = False` + the app role), and its
upload server action gets the same two checks as any other write.

**Name what you left open.** When you hand the app back, list each action left open
under exemption 1 or 2, and why, so an open write is a recorded decision rather than
a gap. System-run actions (exemption 3) need no entry: no caller can reach them.

Gate every such action in **two places**. A guard proven only by a hidden button is
half a guard: anyone can call the server action directly.

1. **The server action refuses** (the real guard). First nodes of every action that
   creates, updates, deletes or changes a record's state:
   - `If GetUserId() = NullTextIdentifier()` → `Raise Exception` (a `NotSignedIn` user
     exception; message "Sign in to do this.").
   - For an action the spec gates by role, next: `If not CheckApproverRole(GetUserId())`
     → `Raise Exception` (`NotAuthorized`; "You don't have permission to do this.").
   - Put the check in the server action the screen calls, not only in the screen's
     client action that calls it. When an exposed API shares the write, that server
     action holds the check and calls the shared logic; the shared logic itself
     stays unchecked so the API method (gated by its own authentication, above) can
     call it too.
2. **The screen hides the control** (the courtesy):
   - write actions (Edit, Save, Delete, Cancel, Submit, Approve, Return, …):
     `Visible = GetUserId() <> NullTextIdentifier()`;
   - role-gated actions: `Visible = CheckApproverRole()`, combined with the existing
     state condition, e.g. `CheckApproverRole() and Status = "In Review"`.
   - Leave read-only controls (open, view, print, export of what's on screen) visible.

Show the refusal as a feedback message in the client action's exception handler,
never a raw error page. Prove it before sign-off: signed out, the controls are gone
**and** a direct call to the server action is refused; signed in without the role,
the role-gated control is gone and the call is refused.

---

## 5. Get a RUNTIME fact before you fix anything

Mentor's reading of the model repeatedly claimed *"MaxRecords = 0, the loop appends
correctly, the output uses the accumulator"* while the running app kept producing
one row. The self-reports were confidently wrong. Stop trusting them and make the
app tell you.

**Embed the count in the artefact.** Ask Mentor to temporarily prepend a diagnostic
line to the exported text:

```
CsvText = "DIAG_ROWCOUNT=" + IntegerToText(GetRequests.List.Length) + NewLine()
          + <header> + NewLine()
```

Publish, trigger the export, read the downloaded file (§8):

| What you read | What it localises |
|---|---|
| `DIAG_ROWCOUNT=1` + 1 data row | the **aggregate** fetched 1 → the `Max. Records = "0"` bug (§6) |
| `DIAG_ROWCOUNT=219` + 1 data row | the **loop / output** is dropping rows |

One probe localises the bug in a single round-trip instead of guessing across many.
Remove the DIAG line in a one-line Mentor turn once fixed, and re-verify the header
is clean.

Generalise the shape: when a self-report and the runtime disagree, **make the
runtime emit the number** (into the file, onto the screen, into `app_logs`) and
believe that.

---

## 6. Server-action aggregate `Max. Records = "0"` fetches ZERO rows

The subtlest gotcha here, and the most expensive to find. In a **server-action**
aggregate (not a screen aggregate), `Max. Records` set to the literal `"0"` is
evaluated as integer 0 = **"fetch 0 rows"**; the platform then returns a single
default/near-empty row. It does **NOT** mean unlimited. "No limit" is expressed by
leaving `Max. Records` **BLANK**.

**Symptom:** a CSV/Excel export (or any loop over the aggregate) that always writes
exactly **one** row. The surviving row *changes with the filters*, proving the query
filters correctly, but the count never exceeds 1. Every Mentor self-report will
confidently say "MaxRecords = 0", which sounds right and is exactly the bug.

**Fix:** ask Mentor to clear `Max. Records` to blank.

**Don't chase the wrong layer.** The loop's Assign-node evaluation order, the output
`FileContent` variable, a LEFT JOIN in the aggregate, and the `TextToBinaryData`
`Encoding` are all plausible-but-wrong suspects that each cost a full Mentor turn and
publish. **Localise first (§5), then fix.**

---

## 7. Export must honour the on-screen filters

A recurring ask: *"Export should yield the data present; if filters are applied it
should reflect that."* If the export action hardcodes its filter inputs (product `""`,
status all), the CSV ignores the screen.

- Pass the screen's **live filter variables** into the export action.
- Make the export's internal aggregate use the **identical filter logic** as the
  on-screen list aggregate: status tab, product, account type, owner scope, search
  text. Same expressions, not a re-derivation.
- Keep `Max. Records` **blank** (§6) so it exports **every matching row across all
  pages**, not just the visible page.
- With no filters set, that naturally exports everything. A Reports-style screen
  with no equivalent filters just passes empty/All.

---

## 8. Verify a download by reading the file, never by inferring

Clicking Export and seeing no error proves nothing. Most browser automation tools
save a download to a folder they report (some as a headerless file named by a GUID).
Find the newest file there and read it: count the data rows, and tally a column's
values, for example:

```
grep -c '^"' <file>                                    # data-row count
awk -F'","' '{print $7}' <file> | sort | uniq -c       # per-column distribution
```

That turns *"the export looks right"* into *"the CSV has exactly 219 rows, status mix
Draft 13 / Sent 136 / … matching the on-screen tabs."* Confirm the header row too.

The downloaded file is the **ground truth for row counts**. An action invoked
without a user session (a test call, a timer) runs with no user, so session-scoped
aggregates (owner = current user, etc.) collapse; use such calls to check parameter
flow, never row counts. Count from the browser, signed in, or from the file.

---

## 9. A Mentor run that stalls: cancel it and shrink the turn

A run that shows no new events for a long time (well past ten minutes) is stalled,
not slow. Follow the main skill's polling rules: cancel it with
`mentor_cancel_prompt`, poll the cancel to terminal, and keep working in the same
session.

- **Turn size is the lever, not the session.** A big-scope turn (many artifacts,
  several concerns) is the one that stalls; cut the work into a smaller, narrower
  prompt (fewer artifacts, one concern). Two large turns that stalled for over ten
  minutes were landed by one leaner turn that completed in about four.
- Keep each turn **small and focused**; big turns are the ones that stall.

> A merely *slow* structural turn (8–12 min with silent stretches) is **not** a
> stall; see `outsystems-app-build` before cancelling anything.

---

## 10. `OS-APPS-40028` "invalid OML" at publish: a corrupt marker in a Mentor-written expression

**Symptom:** the publish fails with `OS-APPS-40028` / *"Input binary does not
contain a valid OML"* **after** the previous Mentor turn reported its change applied.
Mentor's summary may wave a validation error off as *"pre-existing"* (one "Invalid
Expression").

**Cause seen in the field:** Mentor wrote an expression with a **corrupt internal
marker** embedded in the expression text (here, the CSV `Number`-column expression
of an export action, when it was switched from one attribute to another). The app
serialises but the platform rejects it as not valid, and it is **deterministic**:
publishing the same app again fails identically.

**Fix:** don't accept the "pre-existing" framing and don't publish the same app again.
In the same session, ask Mentor to **rewrite the offending expression simply**:
reference the attribute directly and drop any complex nested `If(Index(...))` wrapping
it introduced. Publish again only once the run reports zero validation errors for the
app.

---

## 11. "I stopped being able to log in": the fault can be in a SEPARATE identity-provider app

When SSO sign-in fails, the broken piece may not be your app. The Login screen's
**"Continue with <IdP>"** button redirects to the tenant identity provider, which
can be its **own** deployed app (say, `ContosoOidcProvider`). In one case that
provider's `/rest/Oidc/authorize` returned a **500**, `OS-BERT-00000` *"The input
string '' was not in a correct format"*, from converting an empty parameter to a
number, so the user never reached authentication, and nothing in the consumer app's
own logs showed it.

**Diagnose across apps.** Reproduce the login in a browser and read the redirect
URL to identify the IdP app, then read its errors with `app_logs` **against that
app**, not just your own; `app_list` confirms it is a separate app (own revision and
date). Report the fault as the IdP's. If the consumer app's screens are Anonymous,
the user is not locked out of the app itself (direct navigation works), and
username/password via `(System) Login` (§1) still works for built-in accounts while
the external IdP is down.

## Cross-references

| Concern | Where |
|---|---|
| Starting a new app | `outsystems-spec-driven-build` (written spec), `outsystems-design-to-app` (design) |
| MCP sign-in, Mentor sessions, polling, publish, deploy, confirmations | `outsystems` (main skill) |
| A publish that fails **validation** with visible messages, build sequencing | `outsystems-app-build` |
| The other `OS-DPL-50205` cause (`GetUser(...).User.Name`), seed timers, runtime diagnostics (`app_logs` / `app_traces`) | `outsystems-app-build` |
| Filters & search on the list itself, the signed-in header, the data-import screen | `outsystems-ui-recipes` |
| The Login screen's look | `outsystems-css-theming` |
