#!/usr/bin/env bash
# Tests for directory-edition.sh, which builds the Claude plugin directory
# edition of `claude/`: the manifest without its MCP server and the
# `tenant_hostname` option, without the design-to-app skill, everything else
# byte for byte, and at most 500 KiB of text. Each case runs the script in a
# scratch repository; the last section runs it on this repository's own HEAD.

set -uo pipefail
# A caller's environment must not point the git calls at another repository.
unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
export LC_ALL=C

command -v jq >/dev/null || { echo "missing prerequisite: jq" >&2; exit 1; }
command -v git >/dev/null || { echo "missing prerequisite: git" >&2; exit 1; }

SCRIPT="$TESTS_DIR/directory-edition.sh"
REPO="$WORK/repo"

# The GitHub edition's manifest, with a second option that must survive.
manifest_with() { # extra userConfig entries as JSON object members
  cat <<EOF
{
  "name": "outsystems",
  "version": "1.0.0",
  "skills": "./skills/",
  "mcpServers": {
    "outsystems": {
      "type": "http",
      "url": "https://\${user_config.tenant_hostname}/mcp"
    }
  },
  "userConfig": {
    "tenant_hostname": {
      "type": "string",
      "title": "Tenant",
      "required": true
    }$1
  }
}
EOF
}

new_repo() { # extra userConfig members
  rm -rf "$REPO"
  mkdir -p "$REPO/claude/.claude-plugin" "$REPO/claude/skills/outsystems" "$REPO/other" \
    "$REPO/claude/skills/outsystems-design-to-app/references"
  git -C "$REPO" init -q -b main
  manifest_with "${1-}" >"$REPO/claude/.claude-plugin/plugin.json"
  printf '{ "mcpServers": {} }\n' >"$REPO/claude/.mcp.json"
  printf 'Register with `claude mcp add`.\n' >"$REPO/claude/skills/outsystems/SKILL.md"
  printf 'design\n' >"$REPO/claude/skills/outsystems-design-to-app/SKILL.md"
  printf 'reference\n' >"$REPO/claude/skills/outsystems-design-to-app/references/a.md"
  printf 'readme\n' >"$REPO/claude/README.md"
  printf 'not shipped\n' >"$REPO/other/file.txt"
  git -C "$REPO" add -A
  git -C "$REPO" commit -q -m initial
}

run() { # args...; sets $out, $status
  out=$(cd "$REPO" && bash "$SCRIPT" "$@" 2>&1)
  status=$?
}

section "folder: the manifest loses the server and the tenant option"
new_repo ',
    "region": { "type": "string", "title": "Region" }'
run HEAD "$WORK/ed1"
check "exit status" "$status" 0
check "prints nothing" "$out" ""
M="$WORK/ed1/claude/.claude-plugin/plugin.json"
check "no mcpServers key" "$(jq 'has("mcpServers")' "$M")" false
check "no tenant_hostname option" "$(jq '.userConfig | has("tenant_hostname")' "$M")" false
check "the other option stays" "$(jq -r '.userConfig.region.title' "$M")" Region
check "key order kept" "$(jq -r 'keys_unsorted | join(",")' "$M")" "name,version,skills,userConfig"
check "two-space indent" "$(sed -n 2p "$M")" '  "name": "outsystems",'
check "final newline" "$(tail -c1 "$M" | od -An -c | tr -d ' ')" '\n'
check_file_absent "claude/.mcp.json dropped" "$WORK/ed1/claude/.mcp.json"
check_file_absent "the design-to-app skill left out" "$WORK/ed1/claude/skills/outsystems-design-to-app"
check "the skill is byte for byte" "$(cmp -s "$REPO/claude/skills/outsystems/SKILL.md" "$WORK/ed1/claude/skills/outsystems/SKILL.md"; echo $?)" 0
check "the README is byte for byte" "$(cmp -s "$REPO/claude/README.md" "$WORK/ed1/claude/README.md"; echo $?)" 0
check_file_absent "only claude/ is written" "$WORK/ed1/other"
check "the source checkout is untouched" "$(git -C "$REPO" status --porcelain)" ""

section "folder: userConfig goes when tenant_hostname was its only option"
new_repo
run HEAD "$WORK/ed2"
check "exit status" "$status" 0
check "no userConfig key" "$(jq 'has("userConfig")' "$WORK/ed2/claude/.claude-plugin/plugin.json")" false

section "folder: a manifest with neither key passes through"
new_repo
jq 'del(.mcpServers, .userConfig)' "$REPO/claude/.claude-plugin/plugin.json" >"$WORK/m.json"
cp "$WORK/m.json" "$REPO/claude/.claude-plugin/plugin.json"
git -C "$REPO" rm -q claude/.mcp.json
git -C "$REPO" commit -q -am "no server"
run HEAD "$WORK/ed3"
check "exit status" "$status" 0
check "manifest unchanged" "$(cmp -s "$WORK/m.json" "$WORK/ed3/claude/.claude-plugin/plugin.json"; echo $?)" 0

section "folder: a failed extraction leaves no partial folder"
new_repo
# A tar that extracts everything, then fails, as on a full disk.
mkdir -p "$WORK/failing-tar"
cat >"$WORK/failing-tar/tar" <<EOF
#!/usr/bin/env bash
"$(command -v tar)" "\$@"
exit 1
EOF
chmod +x "$WORK/failing-tar/tar"
run_failing_tar() { # args...; sets $out, $status
  out=$(cd "$REPO" && PATH="$WORK/failing-tar:$PATH" bash "$SCRIPT" "$@" 2>&1)
  status=$?
}
run_failing_tar HEAD "$WORK/ed10"
check "exit status is not 0" "$([ "$status" -ne 0 ] && echo failed)" failed
check_file_absent "no OUT_DIR left when the run made it" "$WORK/ed10"
run HEAD "$WORK/ed10"
check "a retry succeeds" "$status" 0
check_file_exists "and writes the manifest" "$WORK/ed10/claude/.claude-plugin/plugin.json"
mkdir -p "$WORK/ed11"
printf 'keep\n' >"$WORK/ed11/keep.txt"
run_failing_tar HEAD "$WORK/ed11"
check "exit status is not 0 in an existing OUT_DIR" "$([ "$status" -ne 0 ] && echo failed)" failed
check_file_absent "no partial OUT_DIR/claude" "$WORK/ed11/claude"
check_file_exists "an existing OUT_DIR keeps its files" "$WORK/ed11/keep.txt"

section "folder: reads the commit, not the working tree"
new_repo
printf 'uncommitted\n' >"$REPO/claude/README.md"
run HEAD "$WORK/ed4"
check "the committed README" "$(cat "$WORK/ed4/claude/README.md")" readme

section "a remaining plugin option reference fails"
new_repo
jq '.lspServers = { "x": { "command": "${user_config.region}" } }' "$REPO/claude/.claude-plugin/plugin.json" >"$WORK/m.json"
cp "$WORK/m.json" "$REPO/claude/.claude-plugin/plugin.json"
git -C "$REPO" commit -q -am "another reference"
run HEAD "$WORK/ed5"
check "exit status" "$status" 1
check_match "names the reference" "$out" 'user_config\.region'
check_file_absent "writes nothing" "$WORK/ed5"

section "the edition holds at most 500 KiB of text"
# Bytes the edition of new_repo's commit holds before a filler file: the
# README, the skill and the edition's manifest.
base_bytes() {
  run HEAD "$WORK/size-probe"
  find "$WORK/size-probe/claude" -type f -exec cat {} + | wc -c | tr -d ' '
  rm -rf "$WORK/size-probe"
}
filler() { # path, bytes
  mkdir -p "$(dirname "$REPO/$1")"
  head -c "$2" /dev/zero | tr '\0' a >"$REPO/$1"
}
new_repo
base=$(base_bytes)
filler claude/skills/outsystems/big.md $((512000 - base))
git -C "$REPO" add -A
git -C "$REPO" commit -q -m "exactly the limit"
run HEAD "$WORK/size1"
check "exactly 512000 bytes passes" "$status" 0
check "and holds 512000 bytes" "$(find "$WORK/size1/claude" -type f -exec cat {} + | wc -c | tr -d ' ')" 512000
printf 'b' >>"$REPO/claude/skills/outsystems/big.md"
git -C "$REPO" commit -q -am "one byte over"
run HEAD "$WORK/size2"
check "one byte over fails" "$status" 1
check_match "gives the total" "$out" 'holds 512001 bytes of text'
check_match "names the largest file" "$out" 'claude/skills/outsystems/big\.md'
check_file_absent "writes nothing" "$WORK/size2"
run --branch size-edition HEAD
check "the branch build fails too" "$status" 1
check "and creates no branch" "$(git -C "$REPO" rev-parse --verify --quiet refs/heads/size-edition)" ""

new_repo
base=$(base_bytes)
filler claude/skills/outsystems/big.md $((512000 - base))
filler claude/.claude-plugin/icon.png 600000
filler claude/skills/outsystems/Photo.JPG 600000
filler claude/skills/outsystems-design-to-app/references/big.md 600000
printf '{}\n' >"$REPO/claude/.mcp.json"
git -C "$REPO" add -A
git -C "$REPO" commit -q -m "images and left-out files"
run HEAD "$WORK/size3"
check "images and the left-out skill do not count" "$status" 0

new_repo
base=$(base_bytes)
filler claude/skills/outsystems/big.md $((512000 - base))
filler claude/skills/outsystems/diagram.svg 1
git -C "$REPO" add -A
git -C "$REPO" commit -q -m "an svg"
run HEAD "$WORK/size4"
check "an SVG counts as text" "$status" 1

new_repo
base=$(base_bytes)
filler claude/skills/outsystems/big.md $((512000 - base))
filler claude/skills/outsystems/notes-png 1
git -C "$REPO" add -A
git -C "$REPO" commit -q -m "a name that only ends in png"
run HEAD "$WORK/size6"
check "a name that ends in png without a dot counts as text" "$status" 1

new_repo
base=$(base_bytes)
filler claude/skills/outsystems/big.md $((512000 - base - 1))
git -C "$REPO" add -A
git -C "$REPO" commit -q -m "room for one byte"
jq '.description = "x"' "$REPO/claude/.claude-plugin/plugin.json" >"$WORK/m.json"
cp "$WORK/m.json" "$REPO/claude/.claude-plugin/plugin.json"
git -C "$REPO" commit -q -am "a longer manifest"
run HEAD "$WORK/size5"
check "the edition's manifest counts" "$status" 1

section "usage errors"
new_repo
run
check "no arguments" "$status" 2
run HEAD
check "one argument" "$status" 2
run --branch dir-edition
check "--branch without a commit" "$status" 2
run no-such-rev "$WORK/ed6"
check "an unknown commit" "$status" 2
check_match "says so" "$out" 'not a commit: no-such-rev'
mkdir -p "$WORK/ed7/claude"
run HEAD "$WORK/ed7"
check "an existing OUT_DIR/claude" "$status" 2
run --branch 'bad..name' HEAD
check "an invalid branch name" "$status" 2
git -C "$REPO" rm -q -r claude
git -C "$REPO" commit -q -m "no plugin"
run HEAD "$WORK/ed8"
check "a commit without the manifest" "$status" 2
printf '{ not json\n' >"$WORK/bad.json"
mkdir -p "$REPO/claude/.claude-plugin"
cp "$WORK/bad.json" "$REPO/claude/.claude-plugin/plugin.json"
git -C "$REPO" add -A
git -C "$REPO" commit -q -m "broken manifest"
run HEAD "$WORK/ed9"
check "a manifest that is not JSON" "$status" 2

section "branch: first build"
new_repo
src1=$(git -C "$REPO" rev-parse HEAD)
index_before=$(git -C "$REPO" ls-files -s | git hash-object --stdin)
run --branch dir-edition HEAD
check "exit status" "$status" 0
b1=$(git -C "$REPO" rev-parse --verify --quiet refs/heads/dir-edition)
check "prints the branch tip" "$out" "$b1"
check "its only parent is the source" "$(git -C "$REPO" rev-list --parents -n1 "$b1" | cut -d' ' -f2-)" "$src1"
check "only the manifest, .mcp.json and the design-to-app skill differ" \
  "$(git -C "$REPO" diff --name-status "$src1" "$b1" | tr '\t' ' ')" \
  "M claude/.claude-plugin/plugin.json
D claude/.mcp.json
D claude/skills/outsystems-design-to-app/SKILL.md
D claude/skills/outsystems-design-to-app/references/a.md"
check "the committed manifest has no server" \
  "$(git -C "$REPO" show "$b1:claude/.claude-plugin/plugin.json" | jq 'has("mcpServers") or has("userConfig")')" false
check "the manifest keeps its file mode" "$(git -C "$REPO" ls-tree "$b1" -- claude/.claude-plugin/plugin.json | cut -d' ' -f1)" 100644
check_match "the message names the source" "$(git -C "$REPO" log -1 --format=%B "$b1")" "from $src1"
check "HEAD stays on main" "$(git -C "$REPO" symbolic-ref HEAD)" refs/heads/main
check "the index is untouched" "$(git -C "$REPO" ls-files -s | git hash-object --stdin)" "$index_before"
check "the working tree is untouched" "$(git -C "$REPO" status --porcelain)" ""
check "unsigned without commit.gpgsign" "$(git -C "$REPO" cat-file commit "$b1" | grep -c '^gpgsig')" 0

section "branch: a rebuild of the same commit leaves the branch alone"
run --branch dir-edition HEAD
check "exit status" "$status" 0
check "prints the same tip" "$out" "$b1"
check "branch unchanged" "$(git -C "$REPO" rev-parse refs/heads/dir-edition)" "$b1"

section "branch: a newer source moves the branch forward"
printf 'readme 2\n' >"$REPO/claude/README.md"
git -C "$REPO" commit -q -am "newer readme"
src2=$(git -C "$REPO" rev-parse HEAD)
run --branch dir-edition HEAD
check "exit status" "$status" 0
b2=$(git -C "$REPO" rev-parse refs/heads/dir-edition)
check "prints the new tip" "$out" "$b2"
check "parents are the old tip, then the source" "$(git -C "$REPO" rev-list --parents -n1 "$b2" | cut -d' ' -f2-)" "$b1 $src2"
check "a fast-forward from the old tip" "$(git -C "$REPO" merge-base --is-ancestor "$b1" "$b2"; echo $?)" 0
check "carries the new README" "$(git -C "$REPO" show "$b2:claude/README.md")" "readme 2"
check "still no server" "$(git -C "$REPO" show "$b2:claude/.claude-plugin/plugin.json" | jq 'has("mcpServers")')" false

section "branch: refuses a branch checked out in a worktree"
git -C "$REPO" worktree add -q "$WORK/wt" dir-edition
run --branch dir-edition HEAD
check "exit status" "$status" 2
check_match "says so" "$out" 'checked out'
git -C "$REPO" worktree remove --force "$WORK/wt"

section "branch: signs when commit.gpgsign is set"
# A stand-in for gpg that prints what Git expects from a signing run.
cat >"$WORK/fake-gpg" <<'EOF'
#!/usr/bin/env bash
cat >/dev/null
echo '[GNUPG:] SIG_CREATED D 1 8 00 0 0' >&2
printf -- '-----BEGIN PGP SIGNATURE-----\n\nfake\n-----END PGP SIGNATURE-----\n'
EOF
chmod +x "$WORK/fake-gpg"
git -C "$REPO" config commit.gpgsign true
git -C "$REPO" config gpg.program "$WORK/fake-gpg"
git -C "$REPO" config user.signingkey test
run --branch signed-edition HEAD
check "exit status" "$status" 0
check "the commit carries a signature" "$(git -C "$REPO" cat-file commit "$out" | grep -c '^gpgsig')" 1

section "this repository's claude/ at HEAD"
run_real() { out=$(cd "$REPO_ROOT" && bash "$SCRIPT" "$@" 2>&1); status=$?; }
run_real HEAD "$WORK/real"
check "exit status" "$status" 0
R="$WORK/real/claude/.claude-plugin/plugin.json"
check "no server, no plugin option" "$(jq 'has("mcpServers") or has("userConfig")' "$R")" false
check_file_absent "no claude/.mcp.json" "$WORK/real/claude/.mcp.json"
check_file_absent "no design-to-app skill" "$WORK/real/claude/skills/outsystems-design-to-app"
check "at most 500 KiB of text other than images" \
  "$(find "$WORK/real/claude" -type f | grep -viE '\.(png|jpe?g|gif|webp|ico|bmp|avif)$' |
     while read -r f; do cat "$f"; done | wc -c | awk '{ print ($1 <= 512000) ? "within" : $1 " bytes" }')" within
check_no_match "no variable left in the manifest" "$(cat "$R")" '\$\{'
check "every other file matches HEAD" \
  "$(cd "$REPO_ROOT" && git ls-tree -r --name-only HEAD -- claude | grep -vxF -e claude/.claude-plugin/plugin.json -e claude/.mcp.json |
     grep -v '^claude/skills/outsystems-design-to-app/' | while read -r f; do
       if ! git cat-file blob "HEAD:$f" >"$WORK/blob"; then echo "$f: git could not read it"
       elif ! cmp -s "$WORK/blob" "$WORK/real/$f"; then echo "$f: differs from HEAD"; fi
     done)" ""

finish
