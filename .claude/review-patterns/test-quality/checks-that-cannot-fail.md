# Checks that cannot fail, and checks that pass what they should fail

Most of this repository's tests are pins on text (`.github/tests/skill-*.test.sh`, `spec_*.test.sh` and the lockstep
suites), tests of a script or a workflow step (the other `.test.sh` files) and the checkers the plugins ship. CI runs
only part of them (`CONTRIBUTING.md`, Testing), so run `.github/tests/run.sh` and the shipped script under review
against crafted inputs, and name the edit a new check would miss.

## Patterns seen

- **A pass reported for a failure.** Playwright reports a `test.fail()` test whose body fails as expected, and the
  pack's matrix mapped it to Pass, so a broken screen counted as passing; reproduced with a real Playwright run (#109).
- **Coverage from text that is not a test.** Requirement tags matched on the raw file, so a tag in a comment or a
  commented-out test counted as coverage (#109).
- **One bad row hides the rest.** A row whose id does not parse ends the run with one FAIL line, so every other
  mismatch in the report goes unreported (#115).
- **Shapes the check never sees.** A header-only table, a table with its columns in another order, an argument in a
  second literal shape: each could regress with no test failing (#108, #115).
- **A pin whose self-test never mutates the field.** A lockstep test that cannot fail on the drift it exists for (#108).
- **A green PR on a stale base.** The version bump check passed on the branch and collided with `main` at merge,
  because it ran before `main` moved and nothing re-runs it (#113).
