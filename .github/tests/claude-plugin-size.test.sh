#!/usr/bin/env bash
# The Claude plugin folder, `claude/`, holds at most 500 KiB (512000 bytes)
# of text. The Claude plugin directory refuses a bigger plugin from an
# organization that is not Verified (its `LOCAL_CODE_FILE_TYPE` finding):
# every file counts toward the limit except the images it lets through,
# PNG, JPEG, GIF, WebP and ICO, and an SVG counts as text. The directory
# reads `claude/` on `main`, so the check runs on the files Git tracks
# there. The self-test section runs the same count on scratch folders. On
# a failure, the report names the five largest files.

set -uo pipefail
# A caller's environment must not point the git calls at another repository.
unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
export LC_ALL=C

command -v git >/dev/null || { echo "missing prerequisite: git" >&2; exit 1; }

LIMIT=512000
# No backslash in the pattern: it reaches awk through -v, which reads escape
# sequences, and gawk and mawk turn `\.` into a plain `.`.
IMAGES='[.](png|jpe?g|gif|webp|ico)$'

# "bytes<TAB>path" for each file other than an image, read NUL-separated
# from stdin as paths relative to the given folder.
sizes() { # dir
  local f
  while IFS= read -r -d '' f; do
    printf '%s\t%s\n' "$(wc -c <"$1/$f" | tr -d ' ')" "$f"
  done | awk -F'\t' -v images="$IMAGES" 'tolower($2) !~ images'
}

total() { awk -F'\t' '{ s += $1 } END { print s + 0 }'; }

# The report for one folder: "within <bytes>", or "<bytes> over" and the
# five largest files, or "no files" when the listing fails or is empty, so
# that a folder the check cannot read never passes.
report() { # dir, command that lists its files NUL-separated
  local list n
  if ! "$2" "$1" >/dev/null 2>&1 || [ -z "$("$2" "$1" 2>/dev/null | tr -d '\0')" ]; then
    echo "no files listed in $1"
    return
  fi
  list=$("$2" "$1" | sizes "$1")
  n=$(printf '%s\n' "$list" | sed '/^$/d' | total)
  if [ "$n" -le "$LIMIT" ]; then
    echo "within $n"
  else
    echo "$n over"
    printf '%s\n' "$list" | sort -t "$(printf '\t')" -k1,1nr | head -5
  fi
}

tracked() { git -C "$1" ls-files -z; }
every_file() {
  local f
  (cd "$1" && find . -type f -print0) | while IFS= read -r -d '' f; do printf '%s\0' "${f#./}"; done
}

section "claude/ at HEAD"
out=$(report "$REPO_ROOT/claude" tracked)
check_match "claude/ holds at most $LIMIT bytes of text other than images" "$out" '^within '
printf '# %s\n' "$out"

section "self-test"
SCRATCH="$WORK/plugin"
fill() { # path, bytes
  mkdir -p "$(dirname "$SCRATCH/$1")"
  head -c "$2" /dev/zero | tr '\0' a >"$SCRATCH/$1"
}
fresh() { rm -rf "$SCRATCH"; mkdir -p "$SCRATCH"; }

fresh
fill skills/a/SKILL.md "$LIMIT"
check "exactly $LIMIT bytes is within" "$(report "$SCRATCH" every_file)" "within $LIMIT"
fill skills/a/extra.md 1
out=$(report "$SCRATCH" every_file)
check_match "one byte more is over" "$out" "^$((LIMIT + 1)) over"
check_match "and names the largest file first" "$(sed -n 2p <<<"$out")" 'skills/a/SKILL\.md$'

fresh
fill skills/a/SKILL.md "$LIMIT"
fill icon.png 600000
fill skills/a/Photo.JPG 600000
fill skills/a/shot.webp 600000
check "PNG, JPEG and WebP images do not count" "$(report "$SCRATCH" every_file)" "within $LIMIT"
fill skills/a/diagram.svg 1
check_match "an SVG counts" "$(report "$SCRATCH" every_file)" '^[0-9]+ over'
fresh
fill skills/a/SKILL.md "$LIMIT"
fill skills/a/notes-png 1
check_match "a name that ends in png without a dot counts" "$(report "$SCRATCH" every_file)" '^[0-9]+ over'

fresh
check_match "an empty folder is not within" "$(report "$SCRATCH" every_file)" '^no files listed'
check_match "a missing folder is not within" "$(report "$WORK/missing" every_file)" '^no files listed'
check_match "a missing folder is not within, by Git" "$(report "$WORK/missing" tracked)" '^no files listed'
fill skills/a/SKILL.md 1
git -C "$SCRATCH" init -q
check_match "a folder with no tracked file is not within" "$(report "$SCRATCH" tracked)" '^no files listed'

finish
