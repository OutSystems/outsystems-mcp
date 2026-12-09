# Review patterns

Recurring findings from this repository's own pull request reviews, one folder per kind of review: `consistency`,
`docs`, and `test-quality` for the tests and the checks the plugins ship. A human reviewer can read them as a
checklist, and a review agent that takes review patterns reads each folder with its reviewer of that kind. The CI
critics in `.claude/agents/` do not read these folders: they have their own contracts, and none of them is a test
reviewer. `REVIEW.md` holds the rules and their severities; these files hold what to look for and where it was missed
before.

Add a pattern when a kind of finding recurs, or when one is a defect shape a reviewer can recognise in a new diff;
each bullet cites the pull request it came from, and marks one that is still open with `(open)`. Keep each file to what a reviewer needs
to find the problem in a new diff: the shape of the defect, how to check it, and the PRs where it was found. This
repository is public: name no customer, tenant, person or internal tool, and link nothing internal.
