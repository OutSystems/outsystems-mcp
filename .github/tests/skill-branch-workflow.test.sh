#!/usr/bin/env bash
# Contract of branching in the five lockstepped skill docs: the
# `## Branches` section (its capability-to-tool table and its rules), the
# "Work on a branch" workflow, and the branch clauses in Tools at a glance,
# Caveats, Rules, Answering and Mentor session round-trip. Pins the rules
# Studio enforces: web and mobile apps only, test in the sandbox before a
# merge, update from main first, a merge of the tested revision that lands
# on main and deploys nothing, each branch write confirmed, and no
# promotion of a branch. Every line from Tools at a glance to Feedback that
# mentions a branch is byte-identical across the five docs.
#
# The table is the one place that names its tools, so a tool that is
# renamed or moves to another server is one edit, made identically in the
# five docs: each tool name appears once per doc, in its table row, and
# never in the bundled Beta skills, which point at the main skill's
# Branches section instead; each Beta copy, and each legacy-modernization
# playbook, carries those pointers. The table also maps two shared tools,
# publish_status and env_app, which other sections may name.

. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

DOCS=(
  SKILL.md
  claude/skills/outsystems/SKILL.md
  copilot/skill.md
  kiro/outsystems/skills/outsystems/SKILL.md
  cursor/skills/outsystems/SKILL.md
)

TOOLS=(
  branch_list branch_info branch_revisions branch_status branch_create
  sandbox_publish sandbox_app
  branch_merge branch_discard publish_revision
)

HOTFIX_STEP='9. A branch whose label isn'"'"'t `DevIsolation` is a hotfix branch, ODC Studio'"'"'s Hotfix Mode'"'"'s (it names its own `hotfix-r` and a number): Mentor refuses it, it has no sandbox, and it is never updated from main, so steps 2 to 5 don'"'"'t apply to it. List it, read it, or discard it once the user confirms. Merge it only while it'"'"'s in sync with main: restate the merge as in step 6, naming the branch'"'"'s latest revision, read from the branch, and pass that revision; on `branch_changed`, read the latest again and confirm it with the user. When it'"'"'s behind main, or the merge answers `branch_is_hotfix`, nothing was merged: the user merges it back from the ODC Portal'"'"'s Merge. Its revisions ship as main'"'"'s do, deployed from ODC Studio'"'"'s Hotfix Mode.'

name_regex() { # tool names -> an ERE that finds them, host-prefixed forms included
  local IFS='|'
  printf '(^|[^a-z0-9_]|__)(%s)([^a-z0-9_]|$)' "$*"
}

section_body() { # doc, heading line -> the lines under it, up to the next ## heading
  awk -v h="$2" '$0 == h { on = 1; next } on && /^## / { exit } on' "$REPO_ROOT/$1"
}

heading_before() { # doc, heading line -> the ## heading right above it
  awk -v h="$2" '$0 == h { print last; exit } /^## / { last = $0 }' "$REPO_ROOT/$1"
}

workflow_block() { # doc -> the workflow, heading through the first blank line
  sed -n '/^\*\*Work on a branch:\*\*$/,/^$/p' "$REPO_ROOT/$1"
}

workflow_before() { # doc -> the workflow heading right above "Work on a branch"
  awk '/^\*\*Work on a branch:\*\*$/ { print last; exit }
       /^\*\*[^*]+:\*\*$/ { last = $0 }' "$REPO_ROOT/$1"
}

branch_lines() { # doc -> every line from Tools at a glance to Feedback that mentions a branch
  awk '/^## Tools at a glance$/ { on = 1 } /^## Feedback$/ { on = 0 } on' "$REPO_ROOT/$1" | grep -i branch
}

sub_bullets() { # body, bold lead -> the lines of the bullet that starts with it
  awk -v l="- **$2" 'index($0, l) == 1 { on = 1; next } on && /^- / { exit } on' <<<"$1"
}

bullet() { # doc, bold lead -> the bullet that starts with it
  grep -F -- "- **$2**" "$REPO_ROOT/$1"
}

code_line() { # body, code -> the error-list line that explains the code
  grep -E -- "^  - (\`[a-z_]+\`: [^\`]*[.] )?\`$2\`" <<<"$1" | head -n 1
}

publish_bullet='- **Publish** — compile edited OML into a new revision, by asking Mentor to publish inside a mentor turn. On main it lands in the tenant'"'"'s Development environment; on a branch, on the branch and in its sandbox. Edited OML has no separate publish tool; see Caveats.'
branches_bullet='- **Branches** — where the tenant has branching, change a web or mobile app apart from main: create a branch, publish it to its own sandbox and test it there, update it from main, merge it into main, or discard it. See Branches.'

first_section_hash=""
first_workflow_hash=""
first_lines_hash=""
for doc in "${DOCS[@]}"; do
  section "$doc"
  body=$(section_body "$doc" '## Branches')
  table=$(printf '%s\n' "$body" | grep -E '^\| ')
  block=$(workflow_block "$doc")
  text=$(cat "$REPO_ROOT/$doc")
  glance=$(section_body "$doc" '## Tools at a glance')
  caveats=$(awk '$0 == "### Caveats" { on = 1; next } on && /^#/ { exit } on' "$REPO_ROOT/$doc")

  check "has one ## Branches section" "$(grep -cx '## Branches' "$REPO_ROOT/$doc")" 1
  check "places ## Branches right after the Context Service section" \
    "$(heading_before "$doc" '## Branches')" '## Context Service visibility (`owned_only`)'
  check "places ## Workflows right after ## Branches" \
    "$(heading_before "$doc" '## Workflows')" '## Branches'

  for tool in "${TOOLS[@]}"; do
    check "names $tool once in the doc" "$(grep -oE "$(name_regex "$tool")" <<<"$text" | wc -l | tr -d ' ')" 1
    check "names $tool in its table row" \
      "$(grep -cE "^\| [^|]+ \| \`${tool}\` \|$" <<<"$table")" 1
  done
  check "never names publish_start, which the remote server withholds" \
    "$(grep -cE "$(name_regex publish_start)" <<<"$text")" 0
  check "never names mentor_update_branch_from_main, which the server no longer has" \
    "$(grep -cE "$(name_regex mentor_update_branch_from_main)" <<<"$text")" 0
  check_match "maps following a publication to publish_status" "$table" \
    '^\| Follow a publication \| `publish_status` \|$'
  check_match "publishes main's merged revision with publish_revision" "$table" \
    "^\| Publish main's revision a merge made to Development \| \`publish_revision\` \|$"
  check_match "maps editing on a branch to the Mentor session tools" "$table" \
    '^\| Edit and publish on a branch \| the Mentor session tools, with the branch key in each asset reference \|$'
  check "keeps the table to its header, its rule and 14 rows" "$(wc -l <<<"$table" | tr -d ' ')" 16
  check_match "defers to tools/list over the table" "$body" \
    'when a tool here is missing from it, this server or tenant doesn.t offer that step'
  check_match "works on main, if the user agrees, when no branch tool is listed" "$body" \
    'When the branch tools aren.t in `tools/list` at all, branches aren.t available to this user: tell them, and work on main if they agree\.$'

  check_match "retries only the two transient codes, with backoff" "$body" \
    '`branch_unavailable` and `sandbox_unavailable` are transient: retry later, with backoff, and after a write read the branch back first \(its sync state, or the branch list by name\), since the write may have applied\. An unclear merge or discard deletes the sandbox anyway: if the branch is still open, publish it to the sandbox again before testing \(Work on a branch, step 4\)\. Don.t retry any other unchanged:$'
  check_match "branch_name_taken: asks for another name" "$(code_line "$body" branch_name_taken)" \
    '`branch_name_taken`: ask for another name, unless an earlier create of yours had an unclear outcome: then look the name up in the branch list, since the branch may be yours\.'
  check_match "branch_name_invalid: asks for a name that follows the rule" "$(code_line "$body" branch_name_invalid)" \
    '`branch_name_invalid`: ask for a name that follows the rule in Work on a branch\.$'
  check_match "branch_base_invalid: starts from a revision of main" "$(code_line "$body" branch_base_invalid)" \
    '`branch_base_invalid`: start the branch from a revision of main\.$'
  check_match "branch_behind_main: updates from main first" "$(code_line "$body" branch_behind_main)" \
    '`branch_behind_main`: update the branch from main first \(Work on a branch, step 5\)\.$'
  check_match "branch_not_published: edits and publishes on the branch first" "$(code_line "$body" branch_not_published)" \
    '`branch_not_published`: the branch has no revision of its own yet; edit and publish on it first \(Work on a branch, steps 2 and 3\)\.$'
  check_match "branch_changed: tests the newer revision first" "$(code_line "$body" branch_changed)" \
    '`branch_changed`: the branch has a newer revision than the one you tested; test that one first \(Work on a branch, step 4\)\.$'
  check_match "branch_closed: nothing more changes on it" "$(code_line "$body" branch_closed)" \
    '`branch_closed`: the branch was merged or discarded, and nothing more can change on it\.$'
  check_match "branch_not_found: lists again, never guesses" "$(code_line "$body" branch_not_found)" \
    '`branch_not_found`: list the branches again; never guess a key\.$'
  check_match "branch_is_main: works on main" "$(code_line "$body" branch_is_main)" \
    '`branch_is_main`: the key is main.s, and these calls change only branches; work on main as usual\.$'
  check_match "branch_is_hotfix: points at the hotfix step" "$(code_line "$body" branch_is_hotfix)" \
    '`branch_is_hotfix`: the branch.s label isn.t `DevIsolation`, so it.s a hotfix branch, ODC Studio.s Hotfix Mode.s; see Work on a branch, step 9\.$'
  check_match "branch_revision_not_allowed: uses a revision of main" "$(code_line "$body" branch_revision_not_allowed)" \
    '`branch_revision_not_allowed`: a call that takes main.s revisions \(a deployment, rollback, impact analysis, release, publish to Development or model-graph read\) was given a branch revision or a sandbox build; use a revision of main, and see Never promote a branch\.$'
  check_match "asset_not_branchable: points at Web and mobile apps only" "$(code_line "$body" asset_not_branchable)" \
    '`asset_not_branchable`: see Web and mobile apps only\.$'
  check_match "branch_rejected and sandbox_rejected: passes the message on" "$(code_line "$body" branch_rejected)" \
    '`branch_rejected` or `sandbox_rejected`: the platform refused the call; tell the user what its message says\.$'
  check_match "feature_not_enabled: tells the user" "$(code_line "$body" feature_not_enabled)" \
    '`feature_not_enabled`: branching isn.t enabled on this tenant; tell the user, and offer to work on main instead\.$'
  check_match "app_not_deployed_in_sandbox: follows the publication, or publishes to the sandbox" "$(code_line "$body" app_not_deployed_in_sandbox)" \
    '`app_not_deployed_in_sandbox`: the sandbox runs no revision of the app yet; follow its publication to terminal first, or, when none was started, publish the branch.s latest revision to it \(Work on a branch, step 4\)\.$'
  check_match "development_environment_unresolved: says the portfolio has none" "$(code_line "$body" development_environment_unresolved)" \
    '`development_environment_unresolved`: the app.s portfolio has no Development environment; tell the user\.$'
  check_match "ambiguous_environment: names the candidates to the user" "$(code_line "$body" ambiguous_environment)" \
    '`ambiguous_environment`: the app.s portfolio has more than one Development environment, listed in `data.environments`\. These calls take no environment, so tell the user, naming each with its portfolio\.$'
  check_match "never restarts a publish that failed to start, and has no key to poll" "$body" \
    '^  - A publish to the sandbox or to Development that is refused at the start carries no code and no publication key, so there is no status to poll: never start it again blindly, since a second publish while the first builds can wedge the app\. Tell the user what its message says, and read the app in the sandbox or in Development before you offer to start it again\.$'
  check_match "publish_start_unconfirmed: waits for the build, never publishes again blindly" "$body" \
    '^  - `publish_start_unconfirmed`: a publish to the sandbox or to Development may have started, since its start timed out or its answer couldn.t be read\. Don.t publish again now: tell the user its build may be running, and when they ask you to check, read the app in the sandbox or in Development\. Offer to publish again only when it doesn.t run that revision\.$'
  check "lists 16 code lines under the errors bullet" \
    "$(sub_bullets "$body" 'Branch errors carry a `data.code`.' | grep -cE '^  - `')" 17
  mentor_codes=$(sub_bullets "$body" "Mentor's branch refusals carry an \`errorCode\` in the result's structured content")
  check "lists 7 Mentor codes under their bullet" "$(grep -cE '^  - `OS-IDE-' <<<"$mentor_codes")" 7
  check_match "OS-IDE-ALM-40917: acts as for the unusable-branch codes" "$mentor_codes" \
    '^  - `OS-IDE-ALM-40917`: the branch can.t be used; its message says why: not found, merged, cancelled, not a developer-isolation branch, or not made from main\. Act as for `branch_not_found`, `branch_closed` or `branch_is_hotfix`; a branch not made from main is for ODC Studio\.$'
  check_match "OS-IDE-CONVERSATIONAL-40309: tells the user, as for feature_not_enabled" "$mentor_codes" \
    '^  - `OS-IDE-CONVERSATIONAL-40309`: as for `feature_not_enabled`\.$'
  check_match "OS-IDE-CONVERSATIONAL-40056: as for asset_not_branchable" "$mentor_codes" \
    '^  - `OS-IDE-CONVERSATIONAL-40056`: as for `asset_not_branchable`\.$'
  check_match "OS-IDE-CONVERSATIONAL-40057: works on the branch's latest" "$mentor_codes" \
    '^  - `OS-IDE-CONVERSATIONAL-40057`: the revision asked for isn.t the branch.s latest; leave the revision out to work on the latest\.$'
  check_match "OS-IDE-CONVERSATIONAL-40058: names the revision's branch" "$mentor_codes" \
    '^  - `OS-IDE-CONVERSATIONAL-40058`: the revision asked for was saved on a branch; name its branch, or leave the revision out to work on main.s latest\.$'
  check_match "OS-IDE-CONVERSATIONAL-40920: opens a new session" "$mentor_codes" \
    '^  - `OS-IDE-CONVERSATIONAL-40920`: the session already holds the app on main or on another branch; open a new session for this branch\.$'
  check_match "OS-IDE-CONVERSATIONAL-40916: says nothing reached main" "$mentor_codes" \
    '^  - `OS-IDE-CONVERSATIONAL-40916`: a branch session can.t write to main; nothing reached main, and the changes stay on the branch until it is merged\.$'

  check_match "branches web and mobile apps only" "$body" \
    'Libraries and AI agent apps can.t be branched \(`asset_not_branchable`\)'
  check_match "says a library reaches consumers only through main" "$body" \
    'a library change reaches its consumers only through main'
  check_match "refuses data tools and the debugger on a branch" "$body" \
    'with no data tools and no debugger'
  check_match "says the sandbox shares Development's data" "$body" \
    "The sandbox shares the Development environment's data"
  check_match "never promotes a branch" "$body" \
    'A branch revision or a sandbox build is never deployed, rolled back, analysed for deployment impact or released'
  check_match "ships a hotfix branch's revisions only from ODC Studio's Hotfix Mode" "$body" \
    'A hotfix branch.s revisions are the exception: they ship as main.s do \(Work on a branch, step 9\)\.$'
  check_match "confirms each branch write in a turn of its own" "$body" \
    'Confirm each branch write in a turn of its own\*\*: creating, discarding, updating from main, merging into main, and the publish of main after a merge'

  check "numbers the workflow steps 1 to 9" \
    "$(printf '%s\n' "$block" | grep -oE '^[0-9]+\.' | tr -d '\n')" "1.2.3.4.5.6.7.8.9."
  check "keeps the workflow right after Edit an existing app and ship it" \
    "$(workflow_before "$doc")" '**Edit an existing app and ship it:**'
  check_no_match "names capabilities, not tools, in the workflow" "$block" \
    "$(name_regex "${TOOLS[@]}" publish_start mentor_update_branch_from_main)"
  check_match "confirms a branch before creating it" "$block" \
    'To create one, restate its name and the main revision it starts from'
  check_match "keeps the name rule" "$block" \
    'A name is 1 to 64 ASCII letters, digits, `_` and `-`, and can.t start with `hotfix-r` in any letter case\.'
  check_match "edits with the branch key in each asset reference" "$block" \
    'Edit in a Mentor session with the branch key in each asset reference'
  check_match "opens a new session rather than switching one to the branch" "$block" \
    'A session that already holds the app on main or on another branch can.t switch: open a new one\.'
  check_match "says a publish turn on a branch also publishes to the sandbox" "$block" \
    'a publish turn in that session saves a revision on the branch and publishes it to the branch.s sandbox\.'
  check_match "publishes a saved revision the sandbox isn't running to the sandbox" "$block" \
    'When the run saved a revision but reports that the sandbox isn.t running it \(a failure saying "The revision was saved on the branch, but the branch.s sandbox isn.t running it"\), or reports no sandbox publication at all, publish that saved revision to the sandbox: that isn.t a second publish of the turn\.'
  check_match "never publishes again on a timed-out or indeterminate publish" "$block" \
    'A publish that timed out, or failed with `indeterminate: true`, is not that case: never publish again on it'
  check_match "fixes a confirmed failure and publishes in a new turn" "$block" \
    'After a confirmed failure, fix what it names and publish in a new turn\.'
  check "points both existing-revision publishes at the failed-start line" \
    "$(grep -cF '(if it fails to start or may have started, see the last two lines of Branch errors)' <<<"$block")" 2
  check_match "publishes an existing newer revision, not a new publish turn" "$block" \
    'when it runs an older one, publish that existing revision to the sandbox rather than sending a new publish turn'
  check_match "names the revision the sandbox runs as the tested revision" "$block" \
    'check the revision it runs, and give the user its runtime URL to test there\. That revision is the tested revision\.'
  check_match "publishes the session's edits before a merge" "$block" \
    '^5\. Before a merge, go back to step 3 if the session has edits not yet published: a merge closes the branch'
  check_match "updates from main before a merge, through a Mentor turn" "$block" \
    'Behind main: update the branch from main, once the user confirms, with a turn in that Mentor session that asks Mentor to update the branch from main\. Poll the run to terminal and act on Mentor.s answer:$'
  check_match "tests what an update merged in the sandbox, without a second publish while it builds" "$block" \
    '^   - Updated: Mentor saved a revision on the branch and published it to the sandbox\. When Mentor says that publish is still running, don.t publish again; see step 4\. What the update merged is untested until then: test it as in step 4\.$'
  check_match "never starts a second sandbox publish while one builds" "$block" \
    'When a publication of that revision may still be building \(Mentor said its publish to the sandbox is still running, or someone else just published to the branch\), don.t start another: a second publish while the first builds can wedge the app\. Tell the user the revision is saved and its sandbox build is still running, and come back to this step when they ask, at least 5 minutes later\.'
  check_match "takes Mentor's answer as the sandbox check, and names where the keys come from" "$block" \
    'After a Mentor publish or update, Mentor.s answer is that check: its sandbox status, and its runtime URL when it gives one\. When it names a publication, follow it with the publication status; that status.s sandbox key, with the Development environment.s key from the environment list, is what reading the app in the sandbox takes\.'
  check_match "carries on when the branch is up to date" "$block" \
    '^   - Main had nothing new: nothing was saved; carry on\.$'
  check_match "reloads and asks again when the branch moved on" "$block" \
    '^   - The branch moved on since the session loaded it: reload the asset \(see Reload only on request\), then ask again\.$'
  check_match "hands a conflict to ODC Studio, opening only Mentor's openBranch link for this tenant" "$block" \
    "^   - A conflict, or Mentor has no way to update a branch: nothing was saved\\. Stop and hand the branch to the user in ODC Studio\\. Open the link Mentor gives only when it is a \`servicestudiox://openBranch/\` link that names this tenant's host, this app and this branch \\(where this host can't open a link, give it to the user\\); otherwise give them the arguments that open the branch, from its sync state\\. Never build either yourself\\. Once they updated it, go back to step 4\\.$"
  check_match "doesn't send a merge that couldn't be attempted to ODC Studio" "$block" \
    "^   - Mentor couldn't attempt the merge: nothing was saved, and it isn't a conflict\\. Tell the user and offer to try again later; don't send them to ODC Studio for it\\.$"
  check_match "tells the user when the update failed" "$block" \
    '^   - Any other failure: nothing was saved; tell the user what Mentor says\.$'
  check_match "an update of unknown outcome reads the branch's sync before asking again" "$block" \
    '^   - Mentor doesn.t know whether the update was saved: don.t ask it again yet\. Read the branch.s sync with main: when it.s no longer behind main, the update landed, so go back to step 4 to publish it to the sandbox; when it still is, nothing was saved, so ask again\.$'
  check_match "maps the update to a Mentor turn" "$table" \
    '^\| Update a branch from main \| a turn in that Mentor session that asks Mentor to update the branch from main \|$'
  check_match "reads the ODC Studio arguments from the sync state" "$table" \
    "^\\| Read a branch's sync with main, and the ODC Studio arguments that open it \\| \`branch_status\` \\|$"
  # The remote server's instructions verify a publication without a
  # sandboxKey with env_app in Development, and one with a sandboxKey with
  # sandbox_app, which also gives its runtime URL. The skill must say the
  # same, or it tells the agent something the server does not. Where the
  # tenant has no branches the server drops the sandbox sentence and the
  # branch tools; the skill then works on main (the tools/list check above),
  # so it never reaches its own sandbox text.
  check_match "verifies a sandbox publication on the sandbox's app, as the server instructions say" "$block" \
    '^4\. Make sure the sandbox runs the branch.s latest revision: .* Then read the app in the sandbox, check the revision it runs, and give the user its runtime URL'
  check_match "verifies main's publication on the app in Development, as the server instructions say" "$block" \
    'read the app in Development, check it runs that revision, and give its runtime URL'
  check_match "maps the sandbox's app read, runtime URL included, to sandbox_app" "$table" \
    '^\| Read the app in a branch.s sandbox, its runtime URL included \| `sandbox_app` \|$'
  check_match "maps the environment's app read, runtime URL included, to env_app" "$table" \
    '^\| Read the app in an environment, its runtime URL included \| `env_app` \|$'
  check_match "takes the runtime URL from the sandbox's app after a branch publish" \
    "$(bullet "$doc" 'An app'"'"'s runtime URL is the `url` of its app info.')" \
    'after a publish on a branch, read the app in the branch.s sandbox \(see Branches\)'
  check_match "tells main's revisions apart in answers" "$(section_body "$doc" '## Answering')" \
    "An app's latest revision can be a branch's: the app info's \`mainRevision\` and each revision row's \`isMain\` tell main's apart\\.$"
  check_match "tests a newer branch revision before a merge" "$block" \
    'The branch.s latest revision is newer than the tested one: go back to step 4\.'
  check_match "merges only in sync, with the tested revision the latest" "$block" \
    '^6\. In sync, with the tested revision the branch.s latest: restate the merge into main, naming the tested revision'
  check_match "passes the tested revision to the merge" "$block" 'Pass that revision to the merge\.'
  check_match "goes back to testing when the branch changed" "$block" \
    'If it answers `branch_changed`, someone published to the branch since the test: go back to step 4\.'
  check_match "caps the merge message like a publish note" "$block" 'at most 500 UTF-16 code units'
  check_match "tells the user a revision the merge didn't take isn't on main" "$block" \
    'When its result names a `newerRevision`, that revision was saved on the branch after the test and isn.t on main: tell the user, since its change has to be redone on a new branch\.$'
  check_match "reads alreadyCancelled on a discard" "$block" \
    '`alreadyCancelled` in the result means it was discarded before, and only its sandbox went now\.$'
  check_match "says the merge deploys nothing" "$block" 'The merge lands on main and deploys nothing\.'
  check "pins the hotfix step whole" "$(grep -cxF "$HOTFIX_STEP" <<<"$block")" 1
  check_match "publishes main's merged revision to Development, confirmed" "$block" \
    "^7\. Publish main's revision that the merge returned to Development, once the user confirms"
  check_match "never re-publishes main on an indeterminate failure" "$block" \
    'A `failed` carrying `indeterminate: true` is not a confirmed failure: never publish again on it'
  check_match "gives Development's URL only after it runs the merged revision" "$block" \
    'Once it succeeded, read the app in Development, check it runs that revision, and give its runtime URL\.'
  check_match "discards only once confirmed" "$block" 'discard the branch, once the user confirms'
  check_match "points Edit an existing app and ship it at the branch workflow" "$text" \
    'To keep a change off main until it.s tested, use Work on a branch instead \(see Branches\)\.'

  check "carries the Tools at a glance Publish bullet word for word" \
    "$(grep -F -- '- **Publish** — ' <<<"$glance")" "$publish_bullet"
  check "carries the Tools at a glance Branches bullet word for word" \
    "$(grep -F -- '- **Branches** — ' <<<"$glance")" "$branches_bullet"
  publish_caveat=$(bullet "$doc" 'Publish edited OML inside a mentor turn; there is no publish tool for it.')
  check "sits the publish Caveats bullet under ### Caveats" "$(grep -cF -- "$publish_caveat" <<<"$caveats")" 1
  check_match "says a publish in a branch session lands on the branch" "$publish_caveat" \
    'It lands in the development environment, or, in a session on a branch, on the branch \(see Branches\)\. It also reconciles'
  check_match "names the existing-revision publishes as branch-only" "$publish_caveat" \
    'Publishing a revision that already exists is a different call, used only on branches: a branch revision to its sandbox, or main.s revision a merge made to Development \(see Branches\)\.$'
  for lead in "Promote, roll back, analyse and release main's revisions only." \
              'An app'"'"'s runtime URL is the `url` of its app info.'; do
    check "sits the \"$lead\" bullet under ### Caveats" \
      "$(grep -cF -- "$(bullet "$doc" "$lead")" <<<"$caveats")" 1
  done

  check_match "counts branch writes as destructive" "$(bullet "$doc" 'Confirm before tenant-state mutations.')" \
    'Branch writes are destructive actions too: creating or discarding a branch, updating a branch from main, and merging a branch into main'
  check_match "never guesses a branch key" "$(bullet "$doc" 'Never guess opaque IDs.')" 'a branch key,'
  check_match "has no selected branch" "$(bullet "$doc" 'No selected environment.')" \
    'There is no selected branch either: pass the branch key on every call that works on a branch'
  check_match "gives the branch and both numberings in answers" "$(section_body "$doc" '## Answering')" \
    "For a branch, give its name and branch key, and say of each revision number whether it is main's or the branch's\."
  mentor=$(bullet "$doc" 'On a branch, the session works on the branch, never on main.')
  check "has the Mentor branch bullet once, under Mentor session round-trip" \
    "$(section_body "$doc" '## Mentor session round-trip' | grep -cF -- "$mentor")" 1
  check_match "tells falling behind main apart from a publish conflict" "$mentor" \
    'Falling behind main is not that conflict: update the branch from main'
  check_match "holds each app on main or on one branch per session" "$mentor" \
    'A session holds each app on main or on one branch for its whole life: to switch \(main to a branch, a branch to main after its merge, or one branch to another\), open a new session\.$'
  check_match "starts a session over to move an app between main and a branch" "$(bullet "$doc" 'Reuse one session for the whole task.')" \
    'or to move an app between main and a branch, or between branches, which a session can.t do\.$'
  check_match "reloads only on request, or when an update says the branch moved on" "$(bullet "$doc" 'Reload only on request.')" \
    'One exception: an update from main that didn.t start because the branch moved on since the session loaded it says to reload; with no unpublished edits in the session \(Work on a branch, step 5\), do so, then update again\.'

  hash=$(printf '%s' "$body" | git hash-object --stdin)
  [ -n "$first_section_hash" ] || first_section_hash=$hash
  check "## Branches is byte-identical to ${DOCS[0]}" "$hash" "$first_section_hash"
  hash=$(printf '%s' "$block" | git hash-object --stdin)
  [ -n "$first_workflow_hash" ] || first_workflow_hash=$hash
  check "workflow is byte-identical to ${DOCS[0]}" "$hash" "$first_workflow_hash"
  hash=$(branch_lines "$doc" | git hash-object --stdin)
  [ -n "$first_lines_hash" ] || first_lines_hash=$hash
  check "every branch line from Tools at a glance to Feedback is byte-identical to ${DOCS[0]}" \
    "$hash" "$first_lines_hash"
done

section "bundled Beta skills"
beta_dirs=(design-to-app/skills)
for dir in claude/skills cursor/skills kiro/outsystems/skills; do
  for skill in "$REPO_ROOT/$dir"/outsystems-*; do beta_dirs+=("${skill#"$REPO_ROOT/"}"); done
done
pattern=$(name_regex "${TOOLS[@]}" mentor_update_branch_from_main)
for dir in "${beta_dirs[@]}"; do
  check "$dir names no tool of the Branches table" \
    "$(grep -rlE -- "$pattern" "$REPO_ROOT/$dir" | wc -l | tr -d ' ')" 0
done

pointers() { # skill -> one line per file and phrase: "<file under the skill>	<phrase>"
  case "$1" in
    outsystems-design-to-app)
      printf '%s\t%s\n' \
        SKILL.md 'to build on a branch of it, follow the main `outsystems` skill'"'"'s Work on a branch' \
        SKILL.md '", or, on a branch, to the branch and its sandbox) and wait for explicit confirmation' \
        SKILL.md 'On a branch, the runtime logs read Development, not the sandbox, and the new entities have no screens until the screen batch: send it without this check, and check the seeding after the batch 2 publish instead, through the sandbox'"'"'s screens' \
        SKILL.md 'Tell the user the seed rows land in Development'"'"'s data, which the sandbox shares' \
        SKILL.md 'or, on a branch, the seeded rows on the sandbox'"'"'s screens, checked now)' \
        SKILL.md 'with the context lookups on main, and on a branch on the sandbox'"'"'s screens, since the context lookups describe main' \
        SKILL.md '(from the environment'"'"'s app info, or, on a branch, from the sandbox'"'"'s)' \
        references/gotchas/iterative-deployments.md '## Refine on a branch when others use the app' ;;
    outsystems-spec-driven-build)
      printf '%s\t%s\n' SKILL.md 'Fetch the runtime URL as the main `outsystems` skill describes (the environment'"'"'s app info)' ;;
    outsystems-app-architecture)
      printf '%s\t%s\n' \
        SKILL.md 'The folder describes main and the environments. A branch of the app and its sandbox are not part of it' \
        SKILL.md '`mainRevision` and each row'"'"'s `isMain` tell main'"'"'s apart.' ;;
    outsystems-tenant-architecture)
      printf '%s\t%s\n' \
        SKILL.md 'A development branch'"'"'s revisions and its sandbox are not deployments and never count here (a hotfix branch'"'"'s are, as main'"'"'s are; main `outsystems` skill, Branches), but the latest revision can be a branch'"'"'s, so on an app with branches drift can mean unmerged branch work' ;;
    outsystems-dependency-impact)
      printf '%s\t%s\n' SKILL.md '**Only main and the environments count.** The analysis reads what the environments run, never a branch or its sandbox' ;;
    outsystems-custom-code)
      printf '%s\t%s\n' SKILL.md 'External libraries can'"'"'t be branched (main skill, Branches)' ;;
  esac
}

for dir in "${beta_dirs[@]}"; do
  for skill_dir in "$REPO_ROOT/$dir" "$REPO_ROOT/$dir"/outsystems-*; do
    [ -f "$skill_dir/SKILL.md" ] || continue
    skill=$(basename "$skill_dir")
    while IFS=$'\t' read -r file phrase; do
      [ -n "$file" ] || continue
      flat=$(tr '\n' ' ' <"$skill_dir/$file" | tr -s ' ')
      check "${skill_dir#"$REPO_ROOT/"}/$file points at the main skill's branches: $phrase" \
        "$(grep -cF -- "$phrase" <<<"$flat")" 1
    done < <(pointers "$skill")
  done
done

section "legacy-modernization playbooks"
legacy=(
  "legacy-modernization/app/prompts/developer.md	These flows work on main; to work on a branch of the app, follow the main \`outsystems\` skill's Work on a branch instead, whose Branches table names its tools."
  "legacy-modernization/app/prompts/tester.md	They read an environment, never a branch's sandbox: a build on a branch is tested, and its fixes confirmed, at the sandbox's URL only, not with them (main \`outsystems\` skill, Branches)."
)
for entry in "${legacy[@]}"; do
  file=${entry%%$'\t'*}
  phrase=${entry#*$'\t'}
  flat=$(tr '\n' ' ' <"$REPO_ROOT/$file" | tr -s ' ')
  check "$file points at the main skill's branches: $phrase" "$(grep -cF -- "$phrase" <<<"$flat")" 1
done

finish
