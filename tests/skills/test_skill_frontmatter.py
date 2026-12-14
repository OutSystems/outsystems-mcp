"""Every SKILL.md frontmatter stays within the limits claude.ai enforces.

claude.ai's "Upload plugin" refuses a whole plugin when one skill's frontmatter
breaks a limit. `LIMITS` and `NAME` hold those limits, and these checks hold
every SKILL.md under a folder a plugin installs from (`PLUGIN_FOLDERS`) to them,
on the value YAML parses to, counted in characters. `compatibility` is
optional; `name` and `description` are required. AGENTS.md, "SKILL.md
frontmatter, in every plugin folder", says which release this broke.
"""

import os
import pathlib
import re

import pytest
import yaml

ROOT = pathlib.Path(__file__).resolve().parents[2]
PLUGIN_FOLDERS = ["claude", "design-to-app", "cursor", "kiro", "legacy-modernization"]
# Top-level folders that hold no plugin, and so no SKILL.md a plugin installs.
NOT_PLUGIN_FOLDERS = {"tests", "viewer"}
SKILL_DOCS = sorted(p for folder in PLUGIN_FOLDERS for p in (ROOT / folder).rglob("SKILL.md"))
FRONTMATTER = re.compile(r"\A---\n(.*?)\n---\n", re.S)
NAME = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*")
LIMITS = {"name": 64, "description": 1024, "compatibility": 500}
REQUIRED = {"name", "description"}


def rel(path: pathlib.Path) -> str:
    return str(path.relative_to(ROOT))


def frontmatter(path: pathlib.Path):
    match = FRONTMATTER.match(path.read_text(encoding="utf-8"))
    assert match, f"{rel(path)} does not start with a YAML frontmatter block"
    try:
        return yaml.safe_load(match.group(1))
    except yaml.YAMLError as error:
        pytest.fail(f"{rel(path)}: the frontmatter is not valid YAML: {error}")


def violations(data) -> list[str]:
    """Every way one parsed frontmatter breaks claude.ai's limits, as messages."""
    if not isinstance(data, dict):
        return ["the frontmatter is not a mapping"]
    found = []
    for field in sorted(LIMITS):
        if field not in data:
            if field in REQUIRED:
                found.append(f"{field} is missing")
            continue
        value = data[field]
        if not isinstance(value, str):
            found.append(f"{field} is not a string")
        elif len(value) > LIMITS[field]:
            found.append(f"{field} is {len(value)} characters, the limit is {LIMITS[field]}")
    name = data.get("name")
    if isinstance(name, str) and not NAME.fullmatch(name):
        found.append(f"name {name!r} is not lowercase letters and digits in words joined by single hyphens")
    return found


def skill_docs_in_the_repository():
    # os.walk reports each file name as stored, so a lowercase skill.md (Copilot's
    # instructions file) is not taken for SKILL.md on a case-insensitive disk.
    for folder, subfolders, files in os.walk(ROOT):
        subfolders[:] = [name for name in subfolders if not name.startswith(".") and name != "node_modules"]
        if "SKILL.md" in files:
            yield pathlib.Path(folder) / "SKILL.md"


def test_limits_are_the_ones_claude_ai_enforces():
    # Assert
    assert LIMITS == {"name": 64, "description": 1024, "compatibility": 500}


@pytest.mark.parametrize("field, limit", [("name", 64), ("description", 1024), ("compatibility", 500)])
def test_a_value_at_its_limit_passes_and_one_character_more_fails(field, limit):
    # Arrange
    valid = {"name": "a", "description": "d"}
    at_limit = {**valid, field: "a" * limit}
    past_limit = {**valid, field: "a" * (limit + 1)}

    # Act
    at_limit_found = violations(at_limit)
    past_limit_found = violations(past_limit)

    # Assert
    assert at_limit_found == []
    assert past_limit_found == [f"{field} is {limit + 1} characters, the limit is {limit}"]


@pytest.mark.parametrize(
    "data, expected",
    [
        ({"name": "a", "description": "d"}, []),
        ({"name": "outsystems-tenant-architecture", "description": "d", "compatibility": "c"}, []),
        ({"description": "d"}, ["name is missing"]),
        ({"name": "a"}, ["description is missing"]),
        ({"name": "a", "description": ["d"]}, ["description is not a string"]),
        ({"name": "a", "description": "d", "compatibility": 5}, ["compatibility is not a string"]),
        ({"name": "Outsystems_Report", "description": "d"}, ["name 'Outsystems_Report' is not"]),
        ({"name": "report--diagrams", "description": "d"}, ["name 'report--diagrams' is not"]),
        ({"name": "-report", "description": "d"}, ["name '-report' is not"]),
        (["name: a"], ["the frontmatter is not a mapping"]),
        (None, ["the frontmatter is not a mapping"]),
    ],
)
def test_violations_names_each_broken_rule(data, expected):
    # Act
    found = violations(data)

    # Assert
    assert len(found) == len(expected), found
    assert all(message.startswith(start) for message, start in zip(found, expected)), found


@pytest.mark.parametrize("folder", PLUGIN_FOLDERS)
def test_every_plugin_folder_has_skill_docs(folder):
    # Assert
    assert any(p.is_relative_to(ROOT / folder) for p in SKILL_DOCS), f"no SKILL.md under {folder}/"


def test_every_skill_doc_is_in_a_listed_plugin_folder():
    # Arrange
    root_doc = ROOT / "SKILL.md"  # the fallback skill doc: no plugin installs it, and it has no frontmatter

    # Act
    unlisted = sorted(
        rel(p)
        for p in skill_docs_in_the_repository()
        if p != root_doc and p.relative_to(ROOT).parts[0] not in {*PLUGIN_FOLDERS, *NOT_PLUGIN_FOLDERS}
    )

    # Assert
    assert unlisted == [], (
        "a SKILL.md outside PLUGIN_FOLDERS escapes these checks: add its folder to PLUGIN_FOLDERS and to "
        ".github/workflows/skills-tests.yml's paths: " + ", ".join(unlisted)
    )


@pytest.mark.parametrize("path", SKILL_DOCS, ids=rel)
def test_frontmatter_is_within_claude_ai_limits(path):
    # Act
    found = violations(frontmatter(path))

    # Assert
    assert found == [], f"{rel(path)}: " + "; ".join(found)
