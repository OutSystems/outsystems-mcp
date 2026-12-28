"""Every SKILL.md frontmatter stays within the Agent Skills limits.

claude.ai's "Upload plugin" refuses a whole plugin when one skill's frontmatter
breaks a limit: it refused 2.2.0 for a 561-character `compatibility`. `LIMITS`
and `NAME` hold the limits of the Agent Skills specification
(https://agentskills.io/specification), whose `name` and `description` limits
Anthropic's Agent Skills overview repeats. These checks hold every SKILL.md
under a folder a plugin installs from (`PLUGIN_FOLDERS`) to them, except in a
`node_modules` folder, which Git ignores, on the value YAML parses to, counted
in characters. `compatibility` is optional; `name` and
`description` are required; no value is empty or blank. The specification also
wants `name` to match the skill's folder, which is not checked. AGENTS.md,
"SKILL.md frontmatter, in every plugin folder", has the rest.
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
FRONTMATTER = re.compile(r"\A---\n(.*?)\n---\n", re.S)
NAME = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*")
LIMITS = {"name": 64, "description": 1024, "compatibility": 500}
REQUIRED = {"name", "description"}


def rel(path: pathlib.Path, root: pathlib.Path = ROOT) -> str:
    return path.relative_to(root).as_posix()


def frontmatter(path: pathlib.Path):
    match = FRONTMATTER.match(path.read_text(encoding="utf-8"))
    assert match, f"{rel(path)} does not start with a YAML frontmatter block"
    try:
        return yaml.safe_load(match.group(1))
    except yaml.YAMLError as error:
        pytest.fail(f"{rel(path)}: the frontmatter is not valid YAML: {error}")


def violations(data) -> list[str]:
    """Every way one parsed frontmatter breaks the Agent Skills limits, as messages."""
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
        elif not value.strip():
            found.append(f"{field} is empty")
        elif len(value) > LIMITS[field]:
            found.append(f"{field} is {len(value)} characters, the limit is {LIMITS[field]}")
    name = data.get("name")
    if isinstance(name, str) and name.strip() and not NAME.fullmatch(name):
        found.append(f"name {name!r} is not lowercase letters and digits in words joined by single hyphens")
    return found


def skill_docs_in_the_repository(root: pathlib.Path = ROOT):
    """Each SKILL.md under root, outside the top-level dot-folders and any node_modules folder.

    A dot-folder inside a plugin folder ships with the plugin, so only the top-level ones
    (.git, .github, ...) are skipped. Git ignores node_modules, so none ships at any depth.
    """
    # os.walk reports each file name as stored, so a lowercase skill.md (Copilot's
    # instructions file) is not taken for SKILL.md on a case-insensitive disk.
    for folder, subfolders, files in os.walk(root):
        top = pathlib.Path(folder) == root
        subfolders[:] = [name for name in subfolders if name != "node_modules" and not (top and name.startswith("."))]
        if "SKILL.md" in files:
            yield pathlib.Path(folder) / "SKILL.md"


SKILL_DOCS = sorted(p for p in skill_docs_in_the_repository() if p.relative_to(ROOT).parts[0] in PLUGIN_FOLDERS)


def unlisted_skill_docs(root: pathlib.Path = ROOT) -> list[str]:
    """Each SKILL.md under root that no check here reads: not the root fallback doc, nor one in NOT_PLUGIN_FOLDERS."""
    root_doc = root / "SKILL.md"  # the fallback skill doc: no plugin installs it, and it has no frontmatter
    return sorted(
        rel(p, root)
        for p in skill_docs_in_the_repository(root)
        if p != root_doc and p.relative_to(root).parts[0] not in {*PLUGIN_FOLDERS, *NOT_PLUGIN_FOLDERS}
    )


def bad_name(name: str) -> str:
    return f"name {name!r} is not lowercase letters and digits in words joined by single hyphens"


@pytest.mark.parametrize(
    "field, limit, char",
    [
        ("name", 64, "a"),
        ("description", 1024, "a"),
        ("compatibility", 500, "a"),
        ("description", 1024, "é"),  # characters, not bytes
        ("compatibility", 500, "é"),
    ],
)
def test_a_value_at_its_limit_passes_and_one_character_more_fails(field, limit, char):
    # Arrange
    valid = {"name": "a", "description": "d"}
    at_limit = {**valid, field: char * limit}
    past_limit = {**valid, field: char * (limit + 1)}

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
        ({"name": "", "description": "d"}, ["name is empty"]),
        ({"name": "a", "description": ""}, ["description is empty"]),
        ({"name": "a", "description": "d", "compatibility": ""}, ["compatibility is empty"]),
        ({"name": " ", "description": "d"}, ["name is empty"]),
        ({"name": "a", "description": " \n"}, ["description is empty"]),
        ({"name": "a", "description": ["d"]}, ["description is not a string"]),
        ({"name": "a", "description": "d", "compatibility": 5}, ["compatibility is not a string"]),
        ({"name": "Outsystems_Report", "description": "d"}, [bad_name("Outsystems_Report")]),
        ({"name": "report--diagrams", "description": "d"}, [bad_name("report--diagrams")]),
        ({"name": "-report", "description": "d"}, [bad_name("-report")]),
        (["name: a"], ["the frontmatter is not a mapping"]),
        (None, ["the frontmatter is not a mapping"]),
    ],
)
def test_violations_names_each_broken_rule(data, expected):
    # Act
    found = violations(data)

    # Assert
    assert found == expected


@pytest.mark.parametrize("folder", PLUGIN_FOLDERS)
def test_every_plugin_folder_has_skill_docs(folder):
    # Assert
    assert any(p.is_relative_to(ROOT / folder) for p in SKILL_DOCS), f"no SKILL.md under {folder}/"


def test_unlisted_skill_docs_reports_only_a_skill_doc_in_an_unlisted_folder(tmp_path):
    # Arrange
    for doc in [
        "SKILL.md",
        "claude/skills/a/SKILL.md",
        "newplugin/skills/x/SKILL.md",
        "newplugin/.draft/SKILL.md",
        "tests/skills/fixture/SKILL.md",
        "viewer/x/SKILL.md",
        ".hidden/skills/y/SKILL.md",
        "newplugin/node_modules/pkg/SKILL.md",
        "lowercase/skill.md",
    ]:
        (tmp_path / doc).parent.mkdir(parents=True, exist_ok=True)
        (tmp_path / doc).write_text("---\nname: a\n---\n", encoding="utf-8")

    # Act
    unlisted = unlisted_skill_docs(tmp_path)

    # Assert
    assert unlisted == ["newplugin/.draft/SKILL.md", "newplugin/skills/x/SKILL.md"]


def test_skill_docs_skip_only_top_level_dot_folders_and_node_modules(tmp_path):
    # Arrange
    for doc in [
        "claude/skills/a/SKILL.md",
        "claude/skills/.draft/SKILL.md",
        "cursor/skills/node_modules/p/SKILL.md",
        ".hidden/skills/y/SKILL.md",
        "node_modules/q/SKILL.md",
        "kiro/skills/b/skill.md",
    ]:
        (tmp_path / doc).parent.mkdir(parents=True, exist_ok=True)
        (tmp_path / doc).write_text("---\nname: a\n---\n", encoding="utf-8")

    # Act
    found = sorted(rel(p, tmp_path) for p in skill_docs_in_the_repository(tmp_path))

    # Assert
    assert found == ["claude/skills/.draft/SKILL.md", "claude/skills/a/SKILL.md"]


def test_every_skill_doc_is_in_a_listed_plugin_folder():
    # Act
    unlisted = unlisted_skill_docs()

    # Assert
    assert unlisted == [], (
        "a SKILL.md outside PLUGIN_FOLDERS escapes these checks: add its folder to PLUGIN_FOLDERS: " + ", ".join(unlisted)
    )


@pytest.mark.parametrize("path", SKILL_DOCS, ids=rel)
def test_frontmatter_is_within_the_agent_skills_limits(path):
    # Act
    found = violations(frontmatter(path))

    # Assert
    assert found == [], f"{rel(path)}: " + "; ".join(found)
