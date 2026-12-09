# Lockstep, versions and disclosures

`AGENTS.md` and `CONTRIBUTING.md` hold the rules; these are the places reviews found them broken.

## Patterns seen

- **A behavioural sentence in fewer than five skill docs.** Run the grep `AGENTS.md` gives on a distinctive phrase of
  each changed sentence, and compare the counts with the exceptions it allows.
- **A version equal to `main`'s.** Fetch `main` and run `.github/tests/plugin-version-bump.sh origin/main HEAD` at review
  time, not only when the branch was cut (#113).
- **A disclosure that names one harness.** A privacy note about what the plugin sends that named Claude Code while
  Claude Desktop sends it too (#108).
- **An accepted risk stated smaller than it is.** Removing a safeguard (a hook) described as costing "extra polling"
  when its worst case is broader; state the worst case precisely in the PR and in the docs that record it (#106).
- **Repeated sentences across `AGENTS.md`, `CONTRIBUTING.md` and the skill.** A new sentence restating a rule already
  held elsewhere drifts from it on the next edit; point to the one place instead (#108).
