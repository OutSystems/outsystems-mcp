#!/usr/bin/env bash
# Builds the Claude plugin directory edition of `claude/` from a commit.
#
# The plugin declares its MCP server at `https://${user_config.tenant_hostname}/mcp`,
# and the Claude plugin directory refuses a server URL that holds a variable
# (its `LOCAL_CODE_NOT_READ` finding). The directory edition is the same
# folder without that server: the manifest loses its `mcpServers` key and
# the `tenant_hostname` option (and `userConfig` itself when no other option
# is left), and a `claude/.mcp.json`, when the commit has one, is dropped.
# The skill's Claude Code setup recipe registers the server with
# `claude mcp add` when no `outsystems@outsystems` plugin is installed, which
# is the case for an install from the directory.
#
# The directory also refuses, from an organization that is not Verified, a
# plugin whose files other than images hold more than 500 KiB of text (its
# `LOCAL_CODE_FILE_TYPE` finding; SVG counts as text). The edition leaves out
# the folders in LEFT_OUT to stay within that, and the script refuses to
# build an edition that still holds more. AGENTS.md "The Claude plugin
# directory edition" has the rest.
#
# Usage:
#   directory-edition.sh REV OUT_DIR
#       Writes the edition of `claude/` at REV to OUT_DIR/claude. OUT_DIR
#       may exist; OUT_DIR/claude must not.
#   directory-edition.sh --branch NAME REV
#       Commits the repository at REV, with `claude/` replaced by its
#       edition, to the local branch NAME, and prints the commit. The
#       commit's parents are NAME's previous tip, when NAME exists, and REV,
#       so the branch only moves forward and pushing it never needs force.
#       When that tip already holds the same tree, NAME stays where it is.
#       The commit is signed when `commit.gpgsign` is set. Neither the
#       working tree nor the index is touched, and NAME must not be checked
#       out in any worktree.
#
# Exits 0 on success, 1 when the edition's manifest still refers to a
# plugin option or the edition holds more than 500 KiB of text, and 2 on a
# usage error.

set -euo pipefail
export LC_ALL=C

MANIFEST=claude/.claude-plugin/plugin.json
MCP_FILE=claude/.mcp.json
FILTER='del(.mcpServers)
  | if .userConfig then .userConfig |= del(.tenant_hostname) else . end
  | if .userConfig == {} then del(.userConfig) else . end'
# Left out of the edition, to keep it within the text limit. The
# design-to-app Beta skill alone is about half of claude/'s text; it stays in
# the GitHub edition.
LEFT_OUT=(claude/skills/outsystems-design-to-app)
TEXT_LIMIT=512000 # 500 KiB
# Files the directory lets through as images, which do not count. No
# backslash: awk -v reads escape sequences, and gawk and mawk turn `\.`
# into a plain `.` with a warning on stderr.
IMAGE_RE='[.](png|jpe?g|gif|webp|ico|bmp|avif)$'

usage() {
  printf 'usage: %s REV OUT_DIR\n       %s --branch NAME REV\n' "$0" "$0" >&2
  exit 2
}
die() { printf '%s\n' "$1" >&2; exit "${2:-2}"; }

command -v jq >/dev/null || die "missing prerequisite: jq"
command -v git >/dev/null || die "missing prerequisite: git"

branch=
if [ "${1-}" = --branch ]; then
  [ $# -eq 3 ] || usage
  branch=$2
  rev_arg=$3
  git check-ref-format --branch "$branch" >/dev/null 2>&1 || die "not a valid branch name: $branch"
else
  [ $# -eq 2 ] || usage
  rev_arg=$1
  out=$2
fi

rev=$(git rev-parse --verify --quiet "$rev_arg^{commit}") || die "not a commit: $rev_arg"
git cat-file -e "$rev:$MANIFEST" 2>/dev/null || die "no $MANIFEST at $rev_arg"

# The edition's manifest, pretty-printed as the repository writes JSON: two
# spaces, key order kept, and a final newline (added by the printf below).
manifest=$(git cat-file blob "$rev:$MANIFEST" | jq "$FILTER") || die "$MANIFEST at $rev_arg is not valid JSON"
if grep -q 'user_config' <<<"$manifest"; then
  die "$MANIFEST at $rev_arg still refers to a plugin option once the server is left out:
$(grep -n 'user_config' <<<"$manifest")" 1
fi

# The edition's files other than images, as "bytes<TAB>path" lines: every
# file under claude/ at REV but the manifest, claude/.mcp.json and LEFT_OUT,
# plus the edition's own manifest.
edition_text() {
  git ls-tree -r -l "$rev" -- claude | awk -F'\t' -v manifest="$MANIFEST" -v mcp="$MCP_FILE" \
    -v left="${LEFT_OUT[*]}" -v images="$IMAGE_RE" '
    BEGIN { n = split(left, l, " ") }
    {
      path = $2
      if (path == manifest || path == mcp || tolower(path) ~ images) next
      for (i = 1; i <= n; i++) if (index(path, l[i] "/") == 1) next
      split($1, f, " ")
      print f[4] "\t" path
    }'
  printf '%s\t%s\n' "$(($(printf '%s\n' "$manifest" | wc -c)))" "$MANIFEST"
}
text=$(edition_text)
total=$(awk -F'\t' '{ s += $1 } END { print s + 0 }' <<<"$text")
if [ "$total" -gt "$TEXT_LIMIT" ]; then
  die "the edition of claude/ at $rev_arg holds $total bytes of text other than images, over the
directory's $TEXT_LIMIT-byte (500 KiB) limit for an organization that is not Verified. Its largest files:
$(sort -t"$(printf '\t')" -k1,1nr <<<"$text" | head -5)" 1
fi

if [ -z "$branch" ]; then
  [ -e "$out/claude" ] && die "already exists: $out/claude"
  # A failure below removes what this run created, so a retry can start
  # over: OUT_DIR/claude, which did not exist, and OUT_DIR itself when this
  # run made it.
  made_out=
  [ -d "$out" ] || made_out=1
  mkdir -p "$out"
  trap 'rm -rf "$out/claude"; if [ -n "$made_out" ]; then rmdir "$out" 2>/dev/null || true; fi' EXIT
  git archive "$rev" claude | tar -x -C "$out"
  printf '%s\n' "$manifest" >"$out/$MANIFEST"
  rm -f "$out/$MCP_FILE"
  for d in "${LEFT_OUT[@]}"; do rm -rf "${out:?}/$d"; done
  trap - EXIT
  exit 0
fi

ref=refs/heads/$branch
if git worktree list --porcelain | grep -qxF "branch $ref"; then
  die "$branch is checked out in a worktree; pick another branch name"
fi

index=$(mktemp "${TMPDIR:-/tmp}/directory-edition-index.XXXXXX")
trap 'rm -f "$index"' EXIT
mode=$(git ls-tree "$rev" -- "$MANIFEST" | cut -d' ' -f1)
blob=$(printf '%s\n' "$manifest" | git hash-object -w --stdin)
GIT_INDEX_FILE=$index git read-tree "$rev"
GIT_INDEX_FILE=$index git update-index --cacheinfo "$mode,$blob,$MANIFEST"
GIT_INDEX_FILE=$index git update-index --force-remove -- "$MCP_FILE"
GIT_INDEX_FILE=$index git ls-files -z -- "${LEFT_OUT[@]}" |
  GIT_INDEX_FILE=$index git update-index -z --force-remove --stdin
tree=$(GIT_INDEX_FILE=$index git write-tree)

parents=()
if prev=$(git rev-parse --verify --quiet "$ref^{commit}"); then
  if [ "$(git rev-parse "$prev^{tree}")" = "$tree" ]; then
    printf '%s\n' "$prev"
    exit 0
  fi
  parents+=(-p "$prev")
else
  prev=
fi
parents+=(-p "$rev")

# `git commit-tree` ignores `commit.gpgsign`, so ask for the signature here.
sign=()
if [ "$(git config --type=bool --get commit.gpgsign || true)" = true ]; then
  sign=(-S)
fi

short=$(git rev-parse --short "$rev")
commit=$(git commit-tree "${sign[@]+"${sign[@]}"}" "${parents[@]}" "$tree" <<EOF
Claude plugin directory edition of $short

Generated by .github/tests/directory-edition.sh from $rev:
the repository at that commit, with claude/ leaving out the MCP server
declaration, the tenant_hostname plugin option and ${LEFT_OUT[*]#claude/}.
Regenerate the branch instead of editing it.
EOF
)
git update-ref -m "directory-edition: $short" "$ref" "$commit" "$prev"
printf '%s\n' "$commit"
