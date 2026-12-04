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
# is the case for an install from the directory. AGENTS.md "The Claude
# plugin directory edition" has the rest.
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
# plugin option, and 2 on a usage error.

set -euo pipefail
export LC_ALL=C

MANIFEST=claude/.claude-plugin/plugin.json
MCP_FILE=claude/.mcp.json
# The options the server URL reads are the ones dropped (passed as $refs); any
# other option stays, and a reference left elsewhere is refused below.
FILTER='del(.mcpServers)
  | if .userConfig then .userConfig |= with_entries(select(.key as $k | any($refs[]; . == $k) | not)) else . end
  | if .userConfig == {} then del(.userConfig) else . end'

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

# The option names the server's URL (or headers) read, whatever they are called.
refs=$(git cat-file blob "$rev:$MANIFEST" | jq -c '[.mcpServers // {} | .. | strings | scan("user_config[.]([A-Za-z0-9_]+)") | .[0]] | unique') || refs='[]'
# The edition's manifest, pretty-printed as the repository writes JSON: two
# spaces, key order kept, and a final newline (added by the printf below).
manifest=$(git cat-file blob "$rev:$MANIFEST" | jq --argjson refs "$refs" "$FILTER") || die "$MANIFEST at $rev_arg is not valid JSON"
if grep -q 'user_config' <<<"$manifest"; then
  die "$MANIFEST at $rev_arg still refers to a plugin option once the server is left out:
$(grep -n 'user_config' <<<"$manifest")" 1
fi
if [ "$(jq 'has("mcpServers")' <<<"$manifest")" = true ]; then
  die "$MANIFEST at $rev_arg still declares an MCP server once it is left out" 1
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
# Exit 1 means unset; any other failure is an invalid value, which must not
# silently produce an unsigned commit.
gpgsign_rc=0
gpgsign=$(git config --type=bool --get commit.gpgsign) || gpgsign_rc=$?
case "$gpgsign_rc" in
  0) [ "$gpgsign" = true ] && sign=(-S) ;;
  1) ;;
  *) die "commit.gpgsign is not a valid boolean in this repository's git config" 1 ;;
esac

short=$(git rev-parse --short "$rev")
commit=$(git commit-tree "${sign[@]+"${sign[@]}"}" "${parents[@]}" "$tree" <<EOF
Claude plugin directory edition of $short

Generated by .github/tests/directory-edition.sh from $rev:
the repository at that commit, with claude/ leaving out the MCP server
declaration and the tenant_hostname plugin option. Regenerate the branch
instead of editing it.
EOF
)
git update-ref -m "directory-edition: $short" "$ref" "$commit" "$prev"
printf '%s\n' "$commit"
