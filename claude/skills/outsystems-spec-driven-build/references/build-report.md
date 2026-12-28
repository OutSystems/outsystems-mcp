# Build report

`build-report.md` in the working folder records every build and fix turn of Steps 5 and 6, not the publish turns, in the order they ran, and whether each one **landed**. Write it from `assets/report-template.md` after each such turn, rewriting the whole file so it holds every turn so far. It reads the same completion signals the main `outsystems` skill describes; this file says how to put them in the report.

## Filling the template

- `{{app_key}}`: the app's key, or `-` when you have none.
- `{{generated}}`: the time you write the report, in UTC, as `YYYY-MM-DDTHH:MM:SSZ` (the date alone when you don't know the time).
- `{{spec_file}}`: the path of the spec the turns were built from, `spec.md` in the working folder.
- The `## Mentor turn:` block, from its heading to the summary and the blank line after it: one copy per turn, in the order the turns ran.
  - `{{label}}`: `data`, `data fix`, `seed fix`, `screens` or `screens fix`.
  - `{{run_id}}`: the run's id (`runId`), or `-`.
  - `{{status}}`: the run's status, or `unknown` when the response has none.
  - `{{landed}}` and `{{reason}}`: `yes` or `no`, and the reason, word for word from the rules below.
  - `{{result_file}}`: the path of the saved terminal result.
  - `{{summary}}`: Mentor's summary, trimmed, or `_(no summary returned — inspect the raw result)_` when there is none.
- `{{spec_text}}`: the whole spec, as in the file.

## Reading a run's result

Read the terminal response of the run, read from the start of the run (cursor 0), which the saved result holds:

- A harness may save it wrapped: as a list of content blocks whose `text` is the response JSON, or as an object with a `structuredContent` copy. Read the response inside, the `structuredContent` copy first.
- When it is a list of pages (a list of content blocks that each hold a response is one too), the run id, status, result, error and `summary` come from the last page that has a status; the streamed answer comes from the events of all pages, in order.
- **Summary:** the response's `summary`, else the result's `summary`, else the result's `message`, else Mentor's streamed answer: the text of the text events, joined in order with nothing between them, then trimmed. An event may be a JSON string (skip one that isn't valid JSON). A text event has a `msgType` (or `MsgType`, `kind` or `type`) of `text`, `message`, `response` or `assistant_message`; its text is in `text`, else in `content` (a string, or a list of parts that each have a `text`).
- **Turn error:** the response's `error`, else the result's `error`, else the result's `turn_error`; a string as it is, and for an object, its `message`.

## Did the turn land?

`succeeded` only means the turn ended. Go through these rules in order; the first one that applies gives the Landed line:

1. The status is not `succeeded`: **no** (`status is failed`, or `status is unknown` when there is no status).
2. There is a turn error: **no** (`turn error: the error's text`).
3. The result has per-app facts, `assetFacts` (or `asset_facts`, read only when `assetFacts` is absent, so an empty `assetFacts` wins):
   - With an app key, keep only the entries whose `assetKey` (or `asset_key`) is the app key, ignoring letter case; another app's entry doesn't decide. When none is left: **no** (`no completion signals for a0000001`, naming the app key). Without an app key, keep every entry; when there is none: **no** (`no completion signals for any app`).
   - For each kept entry, in order, its `validation` has errors: **no** (`2 validation error(s)`); its change was not applied: **no** (`the change was not applied`). Without an app key, these two reasons end with ` on asset ` and the entry's `assetKey`, as in `the change was not applied on asset b0000002`.
4. A result without per-app facts (from an older server) carries one set of signals: the result's `validation` (or, without one, the response's) has errors: **no** (`2 validation error(s)`); the result's change was not applied: **no** (`the change was not applied`).
5. Otherwise: **yes** (`succeeded, no validation errors`).

- **Validation errors:** the `errorCount` (or `error_count`) of the `validation` object, as a number, a numeric string, or a list (its length). A value that is none of these counts as no errors. Only when neither key is there, the length of an `errors` list. No count at all is no errors.
- **Change not applied:** `changeApplied` (or `change_applied`, or `applied`) is false, or the text `false`, `0` or `no` in any letter case. Any other value, or none, doesn't stop the turn.

**The last turn decides the part.** A fix turn that landed clears an earlier failure; a fix turn that didn't land blocks the part even after a build turn that landed. Don't publish a part whose last turn's Landed line is no.

## Examples

With the app key `a0000001`:

| The terminal response | Landed |
|---|---|
| status `succeeded`, result `assetFacts` with `{"assetKey": "A0000001", "changeApplied": true, "validation": {"errorCount": 0}}` | yes (succeeded, no validation errors) |
| the same, plus another app's entry with `"changeApplied": false` | yes (succeeded, no validation errors) |
| status `succeeded`, `assetFacts` with only another app's entries, or `[]` | no (no completion signals for a0000001) |
| status `succeeded`, own entry with `"validation": {"errorCount": "2"}` | no (2 validation error(s)) |
| status `succeeded`, own entry with `"changeApplied": false` | no (the change was not applied) |
| status `failed` | no (status is failed) |
| no status, `"error": {"message": "turn timed out"}` | no (status is unknown) |
| status `succeeded`, `"error": {"message": "the turn ran out of time"}` | no (turn error: the turn ran out of time) |
| status `succeeded`, result `{"changeApplied": "false", "validation": {"errorCount": 0}}` (no per-app facts) | no (the change was not applied) |
| status `succeeded`, result `{"changeApplied": true, "validation": {"errors": ["a", "b", "c"]}}` | no (3 validation error(s)) |
| status `succeeded`, result `{"validation": {"errorCount": 0}}` | yes (succeeded, no validation errors) |
