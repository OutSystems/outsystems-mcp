#!/usr/bin/env python3
"""Every file a skill names must travel with that skill.

`agentskills validate` checks a skill's shape. It does NOT check that the files
a skill tells the agent to open actually ship, and the failure is invisible to
the author: in a host repo that vendors this plugin, a pointer at a shared tree
resolves against the HOST checkout, so it looks fine here and is broken
everywhere else.

What the spec says, and why it decides the layout: reference files by "relative
paths from the skill root", with resources bundled under the skill directory.
That directory is also the unit hosts install — the Codex, Kiro and hand-wired
Cursor recipes copy or symlink `skills/*` alone — so a resource outside it never
arrives. That is why the reference material a skill reads lives in its own
`references/`, not in a shared tree.

Two tiers, because two different things wear the same shape:

* A **resource** (reference material the skill reads to do its job) must resolve
  from the file that names it, or from the skill root. Anything else FAILS.
* A **cross-surface pointer** at a sibling plugin surface — a role playbook in
  `app/prompts/`, the workflow registry in `app/lib/` — is allowed to resolve
  from the plugin root. Those surfaces are whole-repo-only by design (a
  skills-only install has no roles to point at), so the gate reports them rather
  than failing them.

Pointers are backticked paths and local Markdown link destinations
(`[playbook](./Playbook.md)`); a link resolves from the file that carries it.

Exit 1 if any pointer resolves nowhere, or if a resource resolves only outside
its own skill.
"""

from __future__ import annotations

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3] / "legacy-modernization"

# A path-shaped token in backticks: has a slash and a file extension.
PATH = re.compile(r"`([A-Za-z0-9_.<>/-]+(?:/[A-Za-z0-9_.<>-]+)+\.[a-z]{2,4})`")
# A Markdown link or image destination: `[text](dest)` or `[text](dest "title")`.
LINK = re.compile(r"\]\(\s*<?([^)\s>]+)>?(?:\s+\"[^\"]*\")?\s*\)")
# Fenced code blocks: their text is code, not links.
FENCE = re.compile(r"^(```|~~~).*?^\1", re.M | re.S)
# Link schemes that never name a plugin file.
EXTERNAL = re.compile(r"^(?:[a-z][a-z0-9+.-]*:|//|#)", re.I)
# Placeholders the author cannot resolve for us.
PLACEHOLDER = re.compile(r"[<>*]|\.\.\.")
# The plugin's own README, which skills link to for setup steps. Like the sibling
# surfaces below it ships with a whole-repo install only.
PLUGIN_README = "README.md"
# Sibling plugin surfaces a skill may point at. Whole-repo installs only, and
# narrow on purpose: this is not a general escape hatch for skill resources.
SIBLING_SURFACES = (
    "app/prompts/", "app/lib/",
    # The plugin's own manifests, which a skill reads only for its version check.
    ".claude-plugin/plugin.json", ".cursor-plugin/plugin.json",
)
# Paths that are deliberately NOT plugin files. Narrow and commented on purpose:
# an open-ended ignore list would defeat the gate.
NOT_PLUGIN_FILES = {
    # Internals of an .xlsx the agent BUILDS at runtime with zipfile + XML.
    "xl/worksheets/sheet1.xml",
    # A file inside Figma's html-to-design tool, not ours.
    "html-to-design/capture.js",
    # Written by the agent into its own workspace during a run.
    "notes/modernized-spec.md",
}


def link_targets(text: str) -> list[str]:
    """Local file destinations of the Markdown links in ``text``, anchors dropped."""
    found = []
    for dest in LINK.findall(FENCE.sub("", text)):
        if EXTERNAL.match(dest):
            continue
        path = dest.split("#", 1)[0].split("?", 1)[0]
        if path:
            found.append(path)
    return found


def check_links(skill: Path, md: Path, root: Path, siblings: set[str]) -> tuple[int, list[str]]:
    """Every local Markdown link resolves from the file that carries it, inside the skill."""
    checked, missing = 0, []
    inside = skill.resolve()
    for dest in link_targets(md.read_text(encoding="utf-8")):
        checked += 1
        target = (md.parent / dest).resolve()
        if target.exists() and inside in target.parents:
            continue
        rel = target.relative_to(root.resolve()).as_posix() if root.resolve() in target.parents else None
        if target.exists() and rel and (rel == PLUGIN_README or rel.startswith(SIBLING_SURFACES)):
            siblings.add(rel)
            continue
        where = " (resolves outside the skill)" if target.exists() else ""
        missing.append(f"{md.relative_to(root)}: link `{dest}`{where}")
    return checked, missing


def main(root: Path = ROOT) -> int:
    missing: list[str] = []
    siblings: set[str] = set()
    checked = 0
    skills = root / "skills"

    for skill in sorted(d for d in skills.iterdir() if (d / "SKILL.md").is_file()):
        for md in sorted(skill.rglob("*.md")):
            n, bad = check_links(skill, md, root, siblings)
            checked += n
            missing += bad
            for match in PATH.finditer(md.read_text(encoding="utf-8")):
                token = match.group(1)
                if PLACEHOLDER.search(token) or token.startswith(("http", "//")):
                    continue
                if token in NOT_PLUGIN_FILES:
                    continue
                checked += 1
                # Markdown semantics: a relative link resolves against the file
                # that carries it. Then the skill root, per the spec's rule.
                # Either way it has to land INSIDE the skill: a `../` pointer
                # that escapes resolves here and nowhere a skill installs alone.
                inside = skill.resolve()
                if any(
                    (base / token).exists()
                    and inside in (base / token).resolve().parents
                    for base in (md.parent, skill)
                ):
                    continue
                if token.startswith(SIBLING_SURFACES) and (root / token).exists():
                    siblings.add(token)
                    continue
                where = (
                    " (resolves from the plugin root, not from the skill — bundle it "
                    "under the skill's references/)"
                    if (root / token).exists()
                    else ""
                )
                missing.append(f"{md.relative_to(root)}: `{token}`{where}")

    if missing:
        print(f"{len(missing)} pointer(s) a skill cannot open on its own:\n")
        for row in missing:
            print(f"  {row}")
        print(
            "\nBundle the file inside the skill that names it, or stop naming it. A "
            "resource that only resolves outside the skill directory is missing on "
            "every host that installs `skills/*` alone."
        )
        return 1

    print(f"OK — {checked} pointers checked, every resource resolves inside its skill.")
    if siblings:
        print(
            f"   {len(siblings)} cross-surface pointer(s) at whole-repo-only siblings "
            f"({', '.join(sorted(siblings))}) — resolvable from the plugin root."
        )
    return 0


if __name__ == "__main__":
    sys.exit(main())
