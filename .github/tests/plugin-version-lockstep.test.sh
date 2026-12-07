#!/usr/bin/env bash
# Every file that carries the plugin version agrees with
# `claude/.claude-plugin/plugin.json`: the five manifests (in the two
# marketplaces, the `outsystems` entry), the
# `X-OutSystems-Plugin-Version` header value in the five files that set it
# as a literal, and the `plugin_version` argument value that the Claude
# skill doc tells the agent to pass to `auth_status` once per session. The
# Claude plugin sets no header at all: the server entry its manifest
# declares holds no header key, because Claude Code keys the stored sign-in
# on the headers, and the directory accepts no header helper command from
# this organization; the argument carries the version from Claude Code
# instead. The manifest declares that server inline, and the plugin ships no
# `claude/.mcp.json`: the Claude desktop app's update to 1.13.0 left installs
# without that file. CONTRIBUTING.md "Versioning and Releases" lists those
# files, and the suite holds that list to the files it checks. The source
# value must be SemVer 2.0 and at most 64 bytes, because the MCP server
# applies the same rule to the header and to the argument it receives. A new
# manifest fails the suite, and so does a file other than those where the
# header name or the argument name, in any letter case and optionally
# quoted, is followed by `:` or `=`.
#
# The `legacy-modernization` plugin, the second entry in each marketplace,
# has a version of its own and sends no header. Its source is
# `legacy-modernization/.claude-plugin/plugin.json`; its Cursor manifest,
# its entry in each marketplace and the "Plugin version of this copy" line
# of the skill that checks for updates must agree with it.

set -uo pipefail
# A caller's environment must not point the git calls at another repository.
unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
export LC_ALL=C

command -v jq >/dev/null || { echo "missing prerequisite: jq" >&2; exit 1; }
command -v git >/dev/null || { echo "missing prerequisite: git" >&2; exit 1; }

# The semver.org regex in POSIX ERE: `\d` -> `[0-9]`, `(?:` -> `(`.
SEMVER='^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(-(0|[1-9][0-9]*|[0-9]*[a-zA-Z-][0-9a-zA-Z-]*)(\.(0|[1-9][0-9]*|[0-9]*[a-zA-Z-][0-9a-zA-Z-]*))*)?(\+[0-9a-zA-Z-]+(\.[0-9a-zA-Z-]+)*)?$'

SOURCE=claude/.claude-plugin/plugin.json
PLUGINS=(cursor/.cursor-plugin/plugin.json kiro/outsystems/plugin.json)
MARKETPLACES=(.claude-plugin/marketplace.json .cursor-plugin/marketplace.json)
HEADER_JSON=(cursor/mcp.json)
HEADER_MD=(
  cursor/skills/outsystems/SKILL.md
  kiro/outsystems/skills/outsystems/SKILL.md
  cursor/README.md
  README.md
)
# The skill doc that tells the agent to pass the version to `auth_status`.
ARG_MD=claude/skills/outsystems/SKILL.md
# The marketplace entries, in order, and the second plugin's files.
ENTRIES='["outsystems","legacy-modernization"]'
LM=legacy-modernization
LM_SOURCE=$LM/.claude-plugin/plugin.json
LM_PLUGINS=($LM/.cursor-plugin/plugin.json)
LM_STAMPS=($LM/skills/legacy-requirements-extraction/SKILL.md)
STAMP='Plugin version of this copy: '

# Built from parts so that this file never carries the shapes it looks for.
# `shape` is the JSON key with its opening value quote. `key` is the name in
# any letter case as a key in any syntax, with the value on the same line or
# the next. Prose that names the header matches neither.
name=X-OutSystems-Plugin-Version
shape="\"$name\":[[:space:]]*\""
key="[\"']?${name}[\"']?[[:space:]]*[:=]"
# The argument, as `<name>: "<value>"` in the skill doc, built the same way.
argname=plugin_version
argshape="${argname}:[[:space:]]*\""
argkey="[\"']?${argname}[\"']?[[:space:]]*[:=]"
# The argument as a key in any syntax, backticks included, for the skill
# doc only: a prose mention in another file, such as `plugin_version` in
# backticks before a colon, must not fail the completeness check.
argkey_md="[\"'\`]?${argname}[\"'\`]?[[:space:]]*[:=]"

# Runs a boolean jq filter, with `$s` bound to the JSON-encoded source value
# and `$h` to the header name. Every comparison with the source happens in
# jq, because `$(...)` strips trailing newlines and a shell comparison would
# accept a consumer value of "1.8.0\n".
jq_true() { # file or "-" for stdin, filter
  jq -e --argjson s "$srcjson" --arg h "$name" "$2" "$1" >/dev/null 2>&1 && echo yes
}

# The same, with `$l` bound to the JSON-encoded version of the
# legacy-modernization plugin.
lm_true() { # file, filter
  jq -e --argjson l "$lmjson" "$2" "$1" >/dev/null 2>&1 && echo yes
}

# The raw JSON string literals of the values a Markdown file sets for the
# header, or for the argument with its shape, one per line. Neither name
# holds a `:`, so the first colon is always the key's.
md_literals() { # file, shape (the header's by default)
  grep -oE "${2:-$shape}[^\"]*\"" "$1" | sed -E 's/^[^:]*:[[:space:]]*//'
}

# The server entry that holds each header the Markdown file sets, one per
# line: the last `"<key>": {` other than `headers`, or `mcpServers.<key>`,
# before the header.
md_servers() { # file
  awk -v key="\"$name\":" '
    { text = text $0 "\n" }
    END {
      rest = text
      while ((i = index(rest, key)) > 0) {
        before = substr(rest, 1, i - 1)
        while (match(before, /"[^"]+":[[:space:]]*[{]|mcpServers[.][A-Za-z0-9_-]+/)) {
          tok = substr(before, RSTART, RLENGTH)
          before = substr(before, RSTART + RLENGTH)
          if (tok ~ /^mcpServers/) {
            server = substr(tok, 12)
          } else {
            sub(/^"/, "", tok); sub(/".*/, "", tok)
            if (tok != "headers") server = tok
          }
        }
        print server
        rest = substr(rest, i + length(key))
      }
    }' "$1"
}

# The `## ` section that holds each argument the Markdown file sets, one
# per line.
arg_sections() { # file
  awk -v shape="$argshape" '
    { sub(/\r$/, "") }
    /^## / { section = substr($0, 4) }
    { n = gsub(shape, "&"); for (i = 0; i < n; i++) print section }' "$1"
}

# The files among the NUL-separated paths on stdin, relative to the dir,
# that set the header, or the argument, in any syntax.
key_files() { # dir, key regex
  local f
  while IFS= read -r -d '' f; do
    f=${f#./}
    [ -f "$1/$f" ] && grep -qiE -- "$2" "$1/$f" && echo "$f"
  done | sort
}

EVERY_KEY="every header key in any letter case, anywhere in the file"
COMPLETE="the header appears only in the listed files"
COMPLETE_ARG="the argument appears only in the listed file"
NO_LITERAL="$SOURCE: no header key in any letter case"
INLINE="$SOURCE: declares the outsystems server inline"
NO_MCP_FILE="claude/.mcp.json does not exist"
MANIFESTS="the manifests are exactly the listed seven"
LISTED="CONTRIBUTING.md lists exactly the files that carry the version"
ARG_COUNT="$ARG_MD: argument count"
ARG_SECTION="$ARG_MD: every argument sits in the Authenticating section"
ARG_VALUE="$ARG_MD: argument value 1"
ARG_KEYS="$ARG_MD: argument key count, in any syntax"

# The paths at the start of the list items in "Versioning and Releases".
contributing_list() { # file
  awk '/^## / { f = ($0 == "## Versioning and Releases") } f && /^- `[^`]+`/' "$1" |
    sed -E 's/^- `([^`]+)`.*/\1/' | sort
}

md_expected_hits() { # file
  case "$1" in
    README.md) echo 2 ;;
    *) echo 1 ;;
  esac
}

check_root() { # dir, command that lists the files of the dir NUL-separated
  local dir=$1 list=$2 src srcjson f n v i

  section "source value"
  check "$SOURCE: version holds no newline" \
    "$(jq -e '.version | test("\n") | not' "$dir/$SOURCE" >/dev/null 2>&1 && echo yes)" yes
  src=$(jq -r .version "$dir/$SOURCE")
  srcjson=$(jq -c .version "$dir/$SOURCE")
  check "$SOURCE: version is not empty" "$([ -n "$src" ] && echo yes)" yes
  check "$SOURCE: version is at most 64 bytes" "$([ "${#src}" -le 64 ] && echo yes)" yes
  check_match "$SOURCE: version is SemVer 2.0" "$src" "$SEMVER"

  section "manifests"
  for f in "${PLUGINS[@]}"; do
    check "$f: version" "$(jq_true "$dir/$f" '.version == $s')" yes
  done
  for f in "${MARKETPLACES[@]}"; do
    check "$f: plugin entries" "$(jq -c '[.plugins[].name]' "$dir/$f" 2>/dev/null)" "$ENTRIES"
    check "$f: outsystems entry version" \
      "$(jq_true "$dir/$f" '[.plugins[] | select(.name == "outsystems") | .version == $s] == [true]')" yes
  done

  section "header in the plugin and template configs"
  for f in "${HEADER_JSON[@]}"; do
    check "$f: outsystems header value" \
      "$(jq_true "$dir/$f" '.mcpServers.outsystems.headers[$h] == $s')" yes
    check "$f: $EVERY_KEY" \
      "$(jq_true "$dir/$f" '[.. | objects | to_entries[] | select((.key | ascii_downcase) == ($h | ascii_downcase)) | .value == $s] | all')" yes
  done

  section "no header in the Claude plugin"
  check "$NO_LITERAL" \
    "$(jq -e --arg h "$name" '[.. | objects | keys[] | ascii_downcase] | index($h | ascii_downcase) | not' \
      "$dir/$SOURCE" >/dev/null 2>&1 && echo yes)" yes
  # shellcheck disable=SC2016 # the placeholder is literal JSON, not a shell variable
  check "$INLINE" \
    "$(jq -e '.mcpServers.outsystems | .type == "http" and .url == "https://${user_config.tenant_hostname}/mcp"' \
      "$dir/$SOURCE" >/dev/null 2>&1 && echo yes)" yes
  check "$NO_MCP_FILE" "$([ -e "$dir/claude/.mcp.json" ] || echo yes)" yes

  section "header in the setup recipes"
  for f in "${HEADER_MD[@]}"; do
    check "$f: header count" "$(md_literals "$dir/$f" | wc -l | tr -d ' ')" \
      "$(md_expected_hits "$f")"
    check "$f: every header sits in the outsystems entry" \
      "$(md_servers "$dir/$f" | grep -cvx outsystems)" 0
    n=0
    while IFS= read -r v; do
      n=$((n + 1))
      check "$f: header value $n" "$(jq_true - '. == $s' <<<"$v")" yes
    done < <(md_literals "$dir/$f")
  done

  section "version argument in the Claude skill doc"
  check "$ARG_COUNT" "$(md_literals "$dir/$ARG_MD" "$argshape" | wc -l | tr -d ' ')" 1
  check "$ARG_SECTION" "$(arg_sections "$dir/$ARG_MD" | grep -cvx Authenticating)" 0
  check "$ARG_KEYS" "$(grep -oiE -- "$argkey_md" "$dir/$ARG_MD" | wc -l | tr -d ' ')" 1
  n=0
  while IFS= read -r v; do
    n=$((n + 1))
    check "$ARG_MD: argument value $n" "$(jq_true - '. == $s' <<<"$v")" yes
  done < <(md_literals "$dir/$ARG_MD" "$argshape")

  section "the legacy-modernization plugin"
  lmjson=$(jq -c .version "$dir/$LM_SOURCE" 2>/dev/null)
  lm=$(jq -r .version "$dir/$LM_SOURCE" 2>/dev/null)
  check "$LM_SOURCE: version is SemVer 2.0" \
    "$(jq -e --arg re "$SEMVER" '.version | type == "string" and (contains("\n") | not) and test($re)' \
      "$dir/$LM_SOURCE" >/dev/null 2>&1 && echo yes)" yes
  for f in "${LM_PLUGINS[@]}"; do
    check "$f: version" "$(lm_true "$dir/$f" '.version == $l')" yes
  done
  for f in "${MARKETPLACES[@]}"; do
    check "$f: $LM entry version" \
      "$(lm_true "$dir/$f" '[.plugins[] | select(.name == "legacy-modernization") | .version == $l] == [true]')" yes
  done
  for f in "${LM_STAMPS[@]}"; do
    check "$f: plugin version stamp" \
      "$(grep -oE "${STAMP}\`[^\`]*\`" "$dir/$f" | sort -u)" "${STAMP}\`$lm\`"
  done

  section "completeness"
  check "$COMPLETE" "$("$list" "$dir" | key_files "$dir" "$key")" \
    "$expected_headers"
  check "$COMPLETE_ARG" "$("$list" "$dir" | key_files "$dir" "$argkey")" "$ARG_MD"
  check "$LISTED" "$(contributing_list "$dir/CONTRIBUTING.md")" "$expected_listed"
}

check_manifests() { # dir, a git work tree
  check "$MANIFESTS" \
    "$(git -C "$1" ls-files '*plugin.json' '*marketplace.json' | sort)" \
    "$(printf '%s\n' "$expected_manifests" "$LM_SOURCE" "${LM_PLUGINS[@]}" | sort)"
}

tracked_files() { git -C "$1" ls-files -z; }
all_files() { (cd "$1" && find . -type f -print0); }

expected_headers=$(printf '%s\n' "${HEADER_JSON[@]}" "${HEADER_MD[@]}" | sort)
expected_manifests=$(printf '%s\n' "$SOURCE" "${PLUGINS[@]}" "${MARKETPLACES[@]}" | sort)
lm_listed=$(printf '%s\n' "$LM_SOURCE" "${LM_PLUGINS[@]}" "${LM_STAMPS[@]}" | sort)
expected_listed=$(printf '%s\n' "$expected_headers" "$expected_manifests" "$ARG_MD" "$lm_listed" | sort)
before=$_checks
check_root "$REPO_ROOT" tracked_files
all_checks=$((_checks - before))
check_manifests "$REPO_ROOT"

section "self-test: each mutation fails exactly the checks it targets"
ALL=("$SOURCE" "${PLUGINS[@]}" "${MARKETPLACES[@]}" "${HEADER_JSON[@]}" "${HEADER_MD[@]}"
  "$ARG_MD" "$LM_SOURCE" "${LM_PLUGINS[@]}" "${LM_STAMPS[@]}")
MUT="$WORK/mut"
PRISTINE="$WORK/pristine"
for f in "${ALL[@]}" CONTRIBUTING.md; do
  mkdir -p "$PRISTINE/$(dirname "$f")"
  cp "$REPO_ROOT/$f" "$PRISTINE/$f"
done

restore() { rm -rf "$MUT"; cp -R "$PRISTINE" "$MUT"; }
TAB=$'\t'

src=$(jq -r .version "$PRISTINE/$SOURCE")
# The source value with its first character moved by one digit: valid
# SemVer of the same length, and never equal to the source value.
case "${src:0:1}" in
  [0-8]) drift="$((${src:0:1} + 1))${src:1}" ;;
  *) drift="8${src:1}" ;;
esac
lmsrc=$(jq -r .version "$PRISTINE/$LM_SOURCE")
case "${lmsrc:0:1}" in
  [0-8]) lmdrift="$((${lmsrc:0:1} + 1))${lmsrc:1}" ;;
  *) lmdrift="8${lmsrc:1}" ;;
esac

# The report of the command, run with fresh counters.
run_checks() { # command...
  ( _checks=0; _failures=0; "$@" 2>/dev/null )
}

# The names of the checks that failed in the report, sorted, one per line.
failed_checks() { # report
  printf '%s\n' "$1" | sed -n 's/^not ok [0-9]* - //p' | sort
}

check_count() { # report
  printf '%s\n' "$1" | grep -cE '^(not )?ok [0-9]+ - '
}

# Runs every check on the mutated copy, then restores it. The checks that
# fail must be exactly the named ones. With no names, every check passes,
# and as many checks run as on the repository.
expect_failure() { # mutation, check names...
  local want="" title="self-test: $1 passes" out
  if [ $# -gt 1 ]; then
    want=$(printf '%s\n' "${@:2}" | sort)
    title="self-test: $1 fails only the targeted checks"
  fi
  out=$(run_checks check_root "$MUT" all_files)
  check "$title" "$(failed_checks "$out")" "$want"
  if [ $# -eq 1 ]; then
    check "self-test: $1 runs every check" "$(check_count "$out")" "$all_checks"
  fi
  restore
}

jq_edit() { # file, jq args...
  local f=$MUT/$1; shift
  jq "$@" "$f" > "$f.tmp" && mv "$f.tmp" "$f"
}

sed_edit() { # file, sed script
  sed "$2" "$MUT/$1" > "$MUT/$1.tmp" && mv "$MUT/$1.tmp" "$MUT/$1"
}

sed_escape() { printf '%s' "$1" | sed 's/[\\&|]/\\&/g'; }

# The version of a marketplace's entry for each plugin, as a jq path.
OS_VERSION='(.plugins[] | select(.name == "outsystems") | .version)'
LM_VERSION='(.plugins[] | select(.name == "legacy-modernization") | .version)'

# Writes the value into all eleven files. Every equality check then
# passes, so only the source-value checks can fail.
set_everywhere() { # value
  local f quoted
  jq_edit "$SOURCE" --arg v "$1" '.version = $v'
  for f in "${PLUGINS[@]}"; do jq_edit "$f" --arg v "$1" '.version = $v'; done
  for f in "${MARKETPLACES[@]}"; do jq_edit "$f" --arg v "$1" "$OS_VERSION = \$v"; done
  for f in "${HEADER_JSON[@]}"; do
    jq_edit "$f" --arg h "$name" --arg v "$1" '.mcpServers.outsystems.headers[$h] = $v'
  done
  quoted=$(sed_escape "$(jq -n --arg v "$1" '$v')")
  for f in "${HEADER_MD[@]}"; do
    sed_edit "$f" "s|\"$name\":[[:space:]]*\"[^\"]*\"|\"$name\": $quoted|g"
  done
  sed_edit "$ARG_MD" "s|${argname}:[[:space:]]*\"[^\"]*\"|${argname}: $quoted|g"
}

NEWLINE="$SOURCE: version holds no newline"
NONEMPTY="$SOURCE: version is not empty"
LENGTH="$SOURCE: version is at most 64 bytes"
SEMVER_CHECK="$SOURCE: version is SemVer 2.0"

# The checks of the header values a Markdown file sets, one per line.
md_value_checks() { # file
  local n
  for ((n = 1; n <= $(md_expected_hits "$1"); n++)); do echo "$1: header value $n"; done
}

# Every check that compares a value with the source value.
VALUE_CHECKS=()
for f in "${PLUGINS[@]}"; do VALUE_CHECKS+=("$f: version"); done
for f in "${MARKETPLACES[@]}"; do VALUE_CHECKS+=("$f: outsystems entry version"); done

# Every check that compares a value with the legacy-modernization version.
LM_VALUE_CHECKS=()
for f in "${LM_PLUGINS[@]}"; do LM_VALUE_CHECKS+=("$f: version"); done
for f in "${MARKETPLACES[@]}"; do LM_VALUE_CHECKS+=("$f: $LM entry version"); done
for f in "${LM_STAMPS[@]}"; do LM_VALUE_CHECKS+=("$f: plugin version stamp"); done
LM_SEMVER="$LM_SOURCE: version is SemVer 2.0"
for f in "${HEADER_JSON[@]}"; do
  VALUE_CHECKS+=("$f: outsystems header value" "$f: $EVERY_KEY")
done
for f in "${HEADER_MD[@]}"; do VALUE_CHECKS+=("$(md_value_checks "$f")"); done
VALUE_CHECKS+=("$ARG_VALUE")

restore
expect_failure "the unmutated copy"

jq_edit "$SOURCE" --arg d "$drift" '.version = $d'
expect_failure "$SOURCE: changed version" "${VALUE_CHECKS[@]}"
sed_edit "$SOURCE" '$d'
expect_failure "$SOURCE: corrupt JSON" "$NEWLINE" "$NONEMPTY" "$SEMVER_CHECK" "${VALUE_CHECKS[@]}" \
  "$NO_LITERAL" "$INLINE"
for f in "${PLUGINS[@]}"; do
  jq_edit "$f" --arg d "$drift" '.version = $d'
  expect_failure "$f: changed version" "$f: version"
  sed_edit "$f" '$d'
  expect_failure "$f: corrupt JSON" "$f: version"
done
for f in "${MARKETPLACES[@]}"; do
  jq_edit "$f" --arg d "$drift" "$OS_VERSION = \$d"
  expect_failure "$f: changed version" "$f: outsystems entry version"
  jq_edit "$f" --arg d "$drift" '.plugins += [.plugins[0] + {version: $d}]'
  expect_failure "$f: second outsystems entry with another version" \
    "$f: plugin entries" "$f: outsystems entry version"
  jq_edit "$f" '.plugins += [{name: "other", version: "1.0.0", source: "./other"}]'
  expect_failure "$f: an entry for another plugin" "$f: plugin entries"
  jq_edit "$f" '.plugins |= reverse'
  expect_failure "$f: entries in another order" "$f: plugin entries"
  jq_edit "$f" --arg d "$lmdrift" "$LM_VERSION = \$d"
  expect_failure "$f: changed $LM version" "$f: $LM entry version"
  jq_edit "$f" 'del(.plugins[1])'
  expect_failure "$f: $LM entry removed" "$f: plugin entries" "$f: $LM entry version"
  sed_edit "$f" '$d'
  expect_failure "$f: corrupt JSON" \
    "$f: plugin entries" "$f: outsystems entry version" "$f: $LM entry version"
done
jq_edit "$LM_SOURCE" --arg d "$lmdrift" '.version = $d'
expect_failure "$LM_SOURCE: changed version" "${LM_VALUE_CHECKS[@]}"
sed_edit "$LM_SOURCE" '$d'
expect_failure "$LM_SOURCE: corrupt JSON" "$LM_SEMVER" "${LM_VALUE_CHECKS[@]}"
for f in "${LM_PLUGINS[@]}"; do
  jq_edit "$f" --arg d "$lmdrift" '.version = $d'
  expect_failure "$f: changed version" "$f: version"
  jq_edit "$f" --arg v "$lmsrc"$'\n' '.version = $v'
  expect_failure "$f: version with a trailing newline" "$f: version"
done
for f in "${LM_STAMPS[@]}"; do
  sed_edit "$f" "s|${STAMP}\`[^\`]*\`|${STAMP}\`$(sed_escape "$lmdrift")\`|"
  expect_failure "$f: changed stamp" "$f: plugin version stamp"
  sed_edit "$f" "s|${STAMP}\`[^\`]*\`||"
  expect_failure "$f: stamp removed" "$f: plugin version stamp"
done
# An invalid version, written in every file that carries it, fails only
# the SemVer check.
set_lm_json() { # value
  local f
  jq_edit "$LM_SOURCE" --arg v "$1" '.version = $v'
  for f in "${LM_PLUGINS[@]}"; do jq_edit "$f" --arg v "$1" '.version = $v'; done
  for f in "${MARKETPLACES[@]}"; do jq_edit "$f" --arg v "$1" "$LM_VERSION = \$v"; done
}
for v in "v3.0.0" "3.0" "03.0.0"; do
  set_lm_json "$v"
  for f in "${LM_STAMPS[@]}"; do
    sed_edit "$f" "s|${STAMP}\`[^\`]*\`|${STAMP}\`$(sed_escape "$v")\`|"
  done
  expect_failure "invalid $LM version \"$v\" in every file" "$LM_SEMVER"
done
# A trailing newline hides from a shell comparison, and a stamp line can't
# hold one, so only the JSON files carry it here.
set_lm_json "$lmsrc"$'\n'
expect_failure "$LM version with a trailing newline in every JSON file" "$LM_SEMVER"
for f in "${HEADER_JSON[@]}"; do
  jq_edit "$f" --arg h "$name" --arg d "$drift" '.mcpServers.outsystems.headers[$h] = $d'
  expect_failure "$f: changed header value" "$f: outsystems header value" "$f: $EVERY_KEY"
  jq_edit "$f" 'del(.mcpServers.outsystems.headers)'
  expect_failure "$f: header removed" "$f: outsystems header value" "$COMPLETE"
  jq_edit "$f" --arg h "$name" --arg d "$drift" \
    '.mcpServers.other = {url: "https://example.invalid/mcp", headers: {($h): $d}}'
  expect_failure "$f: second server entry with another header value" "$f: $EVERY_KEY"
  jq_edit "$f" --arg h "$name" --arg d "$drift" \
    '.mcpServers.outsystems.headers[$h | ascii_downcase] = $d'
  expect_failure "$f: lowercase duplicate with another header value" "$f: $EVERY_KEY"
  jq_edit "$f" --arg h "$name" --arg d "$drift" '.other = {headers: {($h): $d}}'
  expect_failure "$f: header with another value outside mcpServers" "$f: $EVERY_KEY"
  jq_edit "$f" '.mcpServers |= [.]'
  expect_failure "$f: mcpServers as an array" "$f: outsystems header value"
  sed_edit "$f" '$d'
  expect_failure "$f: corrupt JSON" "$f: outsystems header value" "$f: $EVERY_KEY"
done
jq_edit "$SOURCE" --arg h "$name" --arg v "$src" '.mcpServers.outsystems.headers = {($h): $v}'
expect_failure "$SOURCE: literal header" "$NO_LITERAL" "$COMPLETE"
jq_edit "$SOURCE" --arg h "$name" --arg v "$src" '.other = {headers: {($h | ascii_downcase): $v}}'
expect_failure "$SOURCE: lowercase literal header outside mcpServers" "$NO_LITERAL" "$COMPLETE"
# The corrupt-JSON case for this file is the source's, above: the manifest is
# also the version source.
jq_edit "$SOURCE" '.mcpServers.outsystems.url = "https://example.invalid/mcp"'
expect_failure "$SOURCE: server with a fixed URL" "$INLINE"
jq_edit "$SOURCE" '.mcpServers.outsystems.type = "sse"'
expect_failure "$SOURCE: server of another type" "$INLINE"
jq_edit "$SOURCE" 'del(.mcpServers)'
expect_failure "$SOURCE: no server in the manifest" "$INLINE"
mkdir -p "$MUT/claude" && printf '{}\n' > "$MUT/claude/.mcp.json"
expect_failure "claude/.mcp.json added back" "$NO_MCP_FILE"

for f in "${HEADER_MD[@]}"; do
  # Each edit changes the first header of every line, so it reaches every
  # header of the file.
  values=$(md_value_checks "$f")
  sed_edit "$f" "s|\\($shape\\)[^\"]*\"|\\1$(sed_escape "$drift")\"|"
  expect_failure "$f: changed header value" "$values"
  sed_edit "$f" "s|${shape}[^\"]*\"||"
  expect_failure "$f: header removed" "$f: header count" "$COMPLETE"
  sed_edit "$f" "s|\"$name\":[[:space:]]*\"[^\"]*\"|\"$name\":$TAB\"$(sed_escape "$drift")\"|"
  expect_failure "$f: tab before a changed header value" "$values"
  sed_edit "$f" 's/"outsystems":/"other":/g; s/mcpServers[.]outsystems/mcpServers.other/g'
  expect_failure "$f: header in another server entry" "$f: every header sits in the outsystems entry"
done

sed_edit "$ARG_MD" "s|\\($argshape\\)[^\"]*\"|\\1$(sed_escape "$drift")\"|"
expect_failure "$ARG_MD: changed argument value" "$ARG_VALUE"
sed_edit "$ARG_MD" "s|${argshape}[^\"]*\"||"
expect_failure "$ARG_MD: argument removed" "$ARG_COUNT" "$ARG_KEYS" "$COMPLETE_ARG"
sed_edit "$ARG_MD" "s|${argname}:[[:space:]]*\"[^\"]*\"|${argname}:$TAB\"$(sed_escape "$drift")\"|"
expect_failure "$ARG_MD: tab before a changed argument value" "$ARG_VALUE"
printf '%s: "%s"\n' "$argname" "$drift" >> "$MUT/$ARG_MD"
expect_failure "$ARG_MD: second argument with another value" \
  "$ARG_COUNT" "$ARG_KEYS" "$ARG_SECTION" "$ARG_MD: argument value 2"
printf 'Example: `%s`: `%s`\n' "$argname" "$drift" >> "$MUT/$ARG_MD"
expect_failure "$ARG_MD: second argument as a backtick key" "$ARG_KEYS"
printf '{"%s": "%s"}\n' "$argname" "$drift" >> "$MUT/$ARG_MD"
expect_failure "$ARG_MD: second argument as a JSON key" "$ARG_KEYS"
sed_edit "$ARG_MD" 's/^## Authenticating$/## Signing in/'
expect_failure "$ARG_MD: argument outside the Authenticating section" "$ARG_SECTION"

sed_edit CONTRIBUTING.md '/^- `cursor\/README.md`/d'
expect_failure "CONTRIBUTING.md: a listed file removed" "$LISTED"
sed_edit CONTRIBUTING.md '/^- `claude\/skills\/outsystems\/SKILL.md`/d'
expect_failure "CONTRIBUTING.md: the argument file removed from the list" "$LISTED"
awk '{ print } /^- `kiro\/outsystems\/plugin.json`/ { print "- `kiro/outsystems/extra.json` → `version`" }' \
  "$MUT/CONTRIBUTING.md" > "$MUT/CONTRIBUTING.md.tmp" && mv "$MUT/CONTRIBUTING.md.tmp" "$MUT/CONTRIBUTING.md"
expect_failure "CONTRIBUTING.md: an extra file listed" "$LISTED"

# A new file that sets the header with the current value.
lower=$(printf '%s' "$name" | tr '[:upper:]' '[:lower:]')
printf '{"%s": "%s"}\n' "$lower" "$src" > "$MUT/new.json"
expect_failure "new file with the header name in lowercase" "$COMPLETE"
printf '{"%s" : "%s"}\n' "$name" "$src" > "$MUT/new.json"
expect_failure "new file with a space before the colon" "$COMPLETE"
printf '{"%s":\n  "%s"}\n' "$name" "$src" > "$MUT/new.json"
expect_failure "new file with the value on the next line" "$COMPLETE"
printf '[headers]\n"%s" = "%s"\n' "$name" "$src" > "$MUT/new.toml"
expect_failure "new TOML file" "$COMPLETE"

# A new file that sets the argument with the current value.
printf 'call auth_status with %s: "%s"\n' "$argname" "$src" > "$MUT/new.md"
expect_failure "new file with the argument" "$COMPLETE_ARG"
printf '%s = "%s"\n' "$(printf '%s' "$argname" | tr '[:lower:]' '[:upper:]')" "$src" > "$MUT/new.toml"
expect_failure "new file with the argument name in uppercase before =" "$COMPLETE_ARG"

# A trailing newline in one consumer value.
for f in "${PLUGINS[@]}"; do
  jq_edit "$f" --arg v "$src"$'\n' '.version = $v'
  expect_failure "$f: version with a trailing newline" "$f: version"
done
for f in "${MARKETPLACES[@]}"; do
  jq_edit "$f" --arg v "$src"$'\n' "$OS_VERSION = \$v"
  expect_failure "$f: version with a trailing newline" "$f: outsystems entry version"
done
for f in "${HEADER_JSON[@]}"; do
  jq_edit "$f" --arg h "$name" --arg v "$src"$'\n' '.mcpServers.outsystems.headers[$h] = $v'
  expect_failure "$f: header value with a trailing newline" \
    "$f: outsystems header value" "$f: $EVERY_KEY"
done
for f in "${HEADER_MD[@]}"; do
  sed_edit "$f" "s|\\($shape\\)[^\"]*\"|\\1$(sed_escape "$src")\\\\n\"|"
  expect_failure "$f: header value with a trailing newline" "$(md_value_checks "$f")"
done
sed_edit "$ARG_MD" "s|\\($argshape\\)[^\"]*\"|\\1$(sed_escape "$src")\\\\n\"|"
expect_failure "$ARG_MD: argument value with a trailing newline" "$ARG_VALUE"

for f in "${HEADER_MD[@]}"; do
  sed_edit "$f" "s|\"$name\":[[:space:]]*\"|\"$name\":$TAB\"|"
  expect_failure "$f: tab before the header value"
  awk '{ printf "%s\r\n", $0 }' "$MUT/$f" > "$MUT/$f.tmp" && mv "$MUT/$f.tmp" "$MUT/$f"
  expect_failure "$f: CRLF line endings"
done
sed_edit "$ARG_MD" "s|${argname}:[[:space:]]*\"|${argname}:$TAB\"|"
expect_failure "$ARG_MD: tab before the argument value"
awk '{ printf "%s\r\n", $0 }' "$MUT/$ARG_MD" > "$MUT/$ARG_MD.tmp" && mv "$MUT/$ARG_MD.tmp" "$MUT/$ARG_MD"
expect_failure "$ARG_MD: CRLF line endings"

long="1.0.0-$(printf 'a%.0s' $(seq 58))"
for v in "$long" "1.0.0-rc.1+build.5" "1.0.0+20130313144700"; do
  set_everywhere "$v"
  expect_failure "valid source value $(jq -n --arg v "$v" '$v') in all eleven files"
done

set_everywhere ""
expect_failure 'empty source value "" in all eleven files' "$NONEMPTY" "$SEMVER_CHECK"
set_everywhere "${long}a"
expect_failure "source value of 65 bytes in all eleven files" "$LENGTH"
set_everywhere $'1.7.1\n'
expect_failure 'source value "1.7.1\n" in all eleven files' "$NEWLINE"
for v in "1.7" "1.0.0-01" "v1.0.0" "01.0.0" "1.0.0+" "1.0.0-a..b"; do
  set_everywhere "$v"
  expect_failure "invalid source value \"$v\" in all eleven files" "$SEMVER_CHECK"
done

section "self-test: the git listings"
GITREPO=$(mktemp -d "$WORK/git.XXXXXX")
cp -R "$PRISTINE/." "$GITREPO"
git -C "$GITREPO" init -q
git -C "$GITREPO" add -A
out=$(run_checks check_root "$GITREPO" tracked_files)
check "self-test: the unmutated git copy passes" \
  "$(failed_checks "$out"; failed_checks "$(run_checks check_manifests "$GITREPO")")" ""
check "self-test: the unmutated git copy runs every check" "$(check_count "$out")" "$all_checks"
printf '{"%s": "%s"}\n' "$name" "$src" > "$GITREPO/new.json"
git -C "$GITREPO" add new.json
check "self-test: a tracked new file with the header fails only the targeted checks" \
  "$(failed_checks "$(run_checks check_root "$GITREPO" tracked_files)")" "$COMPLETE"
git -C "$GITREPO" rm -qf new.json
printf '%s: "%s"\n' "$argname" "$src" > "$GITREPO/new.md"
git -C "$GITREPO" add new.md
check "self-test: a tracked new file with the argument fails only the targeted checks" \
  "$(failed_checks "$(run_checks check_root "$GITREPO" tracked_files)")" "$COMPLETE_ARG"
mkdir "$GITREPO/x"
cp "$PRISTINE/${PLUGINS[0]}" "$GITREPO/x/plugin.json"
git -C "$GITREPO" add x/plugin.json
check "self-test: an eighth tracked manifest fails only the targeted checks" \
  "$(failed_checks "$(run_checks check_manifests "$GITREPO")")" "$MANIFESTS"

section "self-test: prerequisites"
# PATH holds links to the tools the suite calls before its jq check, and
# no jq, so the suite must stop at that check.
NOJQ="$WORK/nojq"
mkdir "$NOJQ"
for tool in bash dirname mktemp mkdir rm; do
  ln -s "$(command -v "$tool")" "$NOJQ/$tool"
done
out=$(PATH="$NOJQ" "$NOJQ/bash" "$TESTS_DIR/plugin-version-lockstep.test.sh" 2>&1)
rc=$?
check "self-test: the suite exits 1 without jq" "$rc" 1
check_match "self-test: the suite names jq as missing" "$out" "missing prerequisite: jq"

finish
