#!/usr/bin/env python3
"""Every skill says when to use it and where to go instead, and every route resolves.

A harness loads only `name` + `description` for every skill on every turn, so the
description is the router. Two skills that both look like a match leave the agent
to guess, and the older or vaguer one sometimes wins. Three rules keep routing
explicit:

* Each description has a "Use ..." trigger and a "Not for:" clause.
* Each "-> target" in a "Not for:" clause names a skill in `skills/`, a command
  (`the /name command`) in `commands/`, or a role (`the name role ...`) in `agents/`.
* Each "Skill `name`" pointer in a skill's markdown names a skill that ships here.

The Skills table in the plugin's `README.md` lists every skill exactly once, so a reader
picks a skill without opening them all.

Exit 1 on any violation.
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3] / "legacy-modernization"

USE = re.compile(r"\bUse (?:when|whenever|for|before|it)\b")
ROUTE = re.compile(r"->\s*([^;.]+)")
POINTER = re.compile(r"Skill \*{0,2}`([a-z0-9][a-z0-9-]*)`")
TABLE_ROW = re.compile(r"^\|\s*`([a-z0-9][a-z0-9-]*)`\s*\|", re.MULTILINE)


def description(skill_md: str) -> str:
    """The frontmatter `description`, folded to one line (plain or `>-` block)."""

    parts = skill_md.split("---", 2)
    if len(parts) < 3:
        return ""  # no frontmatter: reported as a missing description, the scan goes on
    front = parts[1]
    match = re.search(r"^description:[ \t]*(?:>-?|\|-?)?[ \t]*\n?(.*?)(?=^\S[^\n]*:|\Z)", front, re.M | re.S)
    return " ".join(match.group(1).split()) if match else ""


def route_target(text: str, skills: set[str], commands: set[str], roles: set[str]) -> str | None:
    """The problem with one "-> ..." target, or None when every alternative in it resolves.

    "a (screens) or b (shared chrome)" names two destinations; each must resolve, so a
    misspelled second one cannot hide behind a valid first.
    """

    # A parenthetical describes a destination; it never names one, and its "and" is not a split.
    for alternative in re.split(r"\s+(?:or|and)\s+", re.sub(r"\([^)]*\)", "", text)):
        if not _resolves(alternative, skills, commands, roles):
            return f"'-> {alternative.strip()}' names no skill, /command or role"
    return None


def _resolves(text: str, skills: set[str], commands: set[str], roles: set[str]) -> bool:
    for name in re.findall(r"/?[a-z0-9][a-z0-9-]*[a-z0-9]", text):
        if name.startswith("/") and name[1:] in commands:
            return True
        if name in skills or (name in roles and "role" in text):
            return True
    return False


def dependency_skills(root: Path) -> set[str]:
    """Skills shipped by the plugins this one declares in `dependencies`.

    The marketplace installs those alongside it, so a route or a "Skill `name`"
    pointer may name one of their skills. Each dependency is found through the
    marketplace's `source` for it, so a dependency renamed or dropped there fails here.
    """
    manifest = json.loads((root / ".claude-plugin" / "plugin.json").read_text(encoding="utf-8"))
    market = json.loads((root.parent / ".claude-plugin" / "marketplace.json").read_text(encoding="utf-8"))
    sources = {p["name"]: p["source"] for p in market["plugins"]}
    names: set[str] = set()
    for dep in manifest.get("dependencies", []):
        names |= {p.parent.name for p in (root.parent / sources[dep]).glob("skills/*/SKILL.md")}
    return names


def check(root: Path) -> list[str]:
    skill_dirs = sorted(p.parent for p in (root / "skills").glob("*/SKILL.md"))
    skills = {d.name for d in skill_dirs}
    reachable = skills | dependency_skills(root)
    commands = {p.stem for p in (root / "commands").glob("*.md")}
    roles = {p.stem for p in (root / "agents").glob("*.md")}
    problems: list[str] = []
    for d in skill_dirs:
        text = description((d / "SKILL.md").read_text(encoding="utf-8"))
        if not USE.search(text):
            problems.append(f"{d.name}: description has no 'Use when/for ...' trigger")
        if "Not for:" not in text:
            problems.append(f"{d.name}: description has no 'Not for:' clause")
        else:
            for target in ROUTE.findall(text.split("Not for:", 1)[1]):
                issue = route_target(target, reachable, commands, roles)
                if issue:
                    problems.append(f"{d.name}: {issue}")
        for md in sorted(d.rglob("*.md")):
            for name in POINTER.findall(md.read_text(encoding="utf-8")):
                if name not in reachable:
                    problems.append(f"{md.relative_to(root)}: Skill `{name}` ships neither here nor in a declared dependency")
    readme = root / "README.md"
    listed = TABLE_ROW.findall(readme.read_text(encoding="utf-8")) if readme.exists() else []
    for name in sorted(skills):
        if listed.count(name) != 1:
            problems.append(f"README.md: Skills table lists `{name}` {listed.count(name)} times, want 1")
    for name in sorted(set(listed) - skills):
        problems.append(f"README.md: Skills table lists `{name}`, which is not a skill")
    return problems


def main() -> int:
    problems = check(ROOT)
    for problem in problems:
        print(f"FAIL {problem}")
    if not problems:
        print("OK skill routing")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
