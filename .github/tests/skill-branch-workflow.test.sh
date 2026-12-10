#!/usr/bin/env bash
# Contract of branching in the five lockstepped skill docs: the
# `## Branches` section (its capability-to-tool table and its rules), the
# "Work on a branch" workflow, and the branch clauses in Tools at a glance,
# Caveats, Rules, Answering and Mentor session round-trip. Pins the rules
# Studio enforces: web and mobile apps only, test in the sandbox before a
# merge, update from main first, a merge that lands on main and deploys
# nothing, each branch write confirmed, and no promotion of a branch.
#
# The table is the one place that names the branch tools, so a tool that
# is renamed or moves to another server is one edit, made identically in
# the five docs: each tool name appears once per doc, in its table row,
# and never in the bundled Beta skills, which point at the table.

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
  sandbox_publish publish_status sandbox_app mentor_update_branch_from_main
  branch_merge branch_discard publish_start env_app
)

CODES=(
  branch_name_taken branch_closed branch_behind_main branch_not_found
  branch_not_published asset_not_branchable feature_not_enabled
)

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

bullet() { # doc, bold lead -> the bullet that starts with it
  grep -F -- "- **$2**" "$REPO_ROOT/$1"
}

first_section_hash=""
first_workflow_hash=""
first_mentor_hash=""
first_caveats_hash=""
for doc in "${DOCS[@]}"; do
  section "$doc"
  body=$(section_body "$doc" '## Branches')
  table=$(printf '%s\n' "$body" | grep -E '^\| ')
  block=$(workflow_block "$doc")
  text=$(cat "$REPO_ROOT/$doc")

  check "has one ## Branches section" "$(grep -cx '## Branches' "$REPO_ROOT/$doc")" 1
  check "places ## Branches right after the Context Service section" \
    "$(heading_before "$doc" '## Branches')" '## Context Service visibility (`owned_only`)'
  check "places ## Workflows right after ## Branches" \
    "$(heading_before "$doc" '## Workflows')" '## Branches'

  for tool in "${TOOLS[@]}"; do
    check "names $tool once in the doc" "$(grep -oE "(^|[^a-z_])${tool}([^a-z_]|$)" <<<"$text" | wc -l | tr -d ' ')" 1
    check "names $tool in its table row" \
      "$(grep -cE "^\| [^|]+ \| \`${tool}\` \|$" <<<"$table")" 1
  done
  check_match "maps editing on a branch to the Mentor session tools" "$table" \
    '^\| Edit and publish on a branch \| the Mentor session tools, with the branch key in each asset reference \|$'
  check "keeps the table to its header, its rule and 14 rows" "$(wc -l <<<"$table" | tr -d ' ')" 16
  check_match "defers to tools/list over the table" "$body" \
    'when a tool here is missing from it, this server or tenant doesn.t offer that step'

  for code in "${CODES[@]}"; do
    check_match "handles $code" "$body" "\`$code\`"
  done
  check_match "never retries a branch error unchanged" "$body" "don't retry any unchanged"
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
  check_match "confirms each branch write in a turn of its own" "$body" \
    'Confirm each branch write in a turn of its own\*\*: creating, discarding, updating from main, merging into main, and the publish of main after a merge'

  check "numbers the workflow steps 1 to 8" \
    "$(printf '%s\n' "$block" | grep -oE '^[0-9]+\.' | tr -d '\n')" "1.2.3.4.5.6.7.8."
  check "keeps the workflow right after Edit an existing app and ship it" \
    "$(workflow_before "$doc")" '**Edit an existing app and ship it:**'
  check_no_match "names capabilities, not tools, in the workflow" "$block" \
    '`(branch|sandbox|publish|env|mentor)_[a-z_]+`'
  check_match "confirms a branch before creating it" "$block" \
    'To create one, restate its name and the main revision it starts from'
  check_match "keeps the name rule" "$block" \
    'letters, digits, `_` and `-`, at most 64, and can.t start with `hotfix-r`'
  check_match "edits with the branch key in each asset reference" "$block" \
    'Edit in a Mentor session with the branch key in each asset reference'
  check_match "tests in the sandbox on the revision just published" "$block" \
    'check it runs the revision just published'
  check_match "updates from main before a merge, then tests again" "$block" \
    'Behind main: update the branch from main, once the user confirms;.*then test it again'
  check_match "hands unresolved conflicts to ODC Studio" "$block" \
    "give the user the branch's ODC Studio link to resolve them there; open only that link"
  check_match "merges only in sync and published" "$block" '^6\. In sync and published: '
  check_match "caps the merge message like a publish note" "$block" 'at most 500 UTF-16 code units'
  check_match "says the merge deploys nothing" "$block" 'The merge lands on main and deploys nothing\.'
  check_match "publishes main to Development after the merge, confirmed" "$block" \
    '^7\. Publish main to Development, once the user confirms'
  check_match "discards only once confirmed" "$block" 'discard the branch, once the user confirms'
  check_match "points Edit an existing app and ship it at the branch workflow" "$text" \
    'To keep a change off main until it.s tested, use Work on a branch instead \(see Branches\)\.'

  check_match "lists Branches in Tools at a glance" "$(section_body "$doc" '## Tools at a glance')" \
    '^- \*\*Branches\*\* .+ See Branches\.$'
  check_match "says where a publish lands on main and on a branch" "$text" \
    "On main it lands in the tenant's Development environment; on a branch, on the branch and in its sandbox\."
  check_match "names the two branch publishes as the only publish-tool exceptions" "$text" \
    'The two exceptions are on branches: publishing a branch revision to its sandbox, and publishing main after a merge'
  caveats=$(bullet "$doc" "Promote, roll back, analyse and release main's revisions only.")
  caveats+=$'\n'$(bullet "$doc" 'An app'"'"'s runtime URL is the `url` of its app info.')
  check "has the two branch Caveats bullets" "$(grep -c . <<<"$caveats")" 2
  check "sits both branch Caveats bullets under ### Caveats" \
    "$(awk '$0 == "### Caveats" { on = 1; next } on && /^#/ { exit } on' "$REPO_ROOT/$doc" | grep -cF -f <(printf '%s\n' "$caveats"))" 2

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

  hash=$(printf '%s' "$body" | git hash-object --stdin)
  [ -n "$first_section_hash" ] || first_section_hash=$hash
  check "## Branches is byte-identical to ${DOCS[0]}" "$hash" "$first_section_hash"
  hash=$(printf '%s' "$block" | git hash-object --stdin)
  [ -n "$first_workflow_hash" ] || first_workflow_hash=$hash
  check "workflow is byte-identical to ${DOCS[0]}" "$hash" "$first_workflow_hash"
  hash=$(printf '%s' "$mentor" | git hash-object --stdin)
  [ -n "$first_mentor_hash" ] || first_mentor_hash=$hash
  check "Mentor branch bullet is byte-identical to ${DOCS[0]}" "$hash" "$first_mentor_hash"
  hash=$(printf '%s' "$caveats" | git hash-object --stdin)
  [ -n "$first_caveats_hash" ] || first_caveats_hash=$hash
  check "branch Caveats bullets are byte-identical to ${DOCS[0]}" "$hash" "$first_caveats_hash"
done

section "bundled Beta skills"
beta_dirs=(design-to-app/skills)
for dir in claude/skills cursor/skills kiro/outsystems/skills; do
  for skill in "$REPO_ROOT/$dir"/outsystems-*; do beta_dirs+=("${skill#"$REPO_ROOT/"}"); done
done
pattern=$(IFS='|'; printf '(^|[^a-z_])(%s)([^a-z_]|$)' "${TOOLS[*]}")
for dir in "${beta_dirs[@]}"; do
  check "$dir names no branch tool (they point at the main skill's table)" \
    "$(grep -rlE -- "$pattern" "$REPO_ROOT/$dir" | wc -l | tr -d ' ')" 0
done

finish
