"""Every SKILL.md frontmatter stays within the limits claude.ai enforces.

claude.ai's "Upload plugin" refuses a whole plugin when one skill's frontmatter
breaks a limit: it refused the `outsystems` plugin 2.2.0 because
`outsystems-tenant-architecture`'s `compatibility` was 561 characters long.
The Agent Skills limits are a `name` of at most 64 characters, made of
lowercase letters and digits in words joined by single hyphens, a
`description` of at most 1024 characters and a `compatibility` of at most 500.
These checks hold every SKILL.md under a folder a plugin installs from
(`claude/`, `design-to-app/`, `cursor/`, `kiro/` and `legacy-modernization/`)
to them, on the value YAML parses to, counted in characters.
`compatibility` is optional; `name` and `description` are required.
"""

import pathlib
import re

import pytest
import yaml

ROOT = pathlib.Path(__file__).resolve().parents[2]
PLUGIN_FOLDERS = ["claude", "design-to-app", "cursor", "kiro", "legacy-modernization"]
SKILL_DOCS = sorted(p for folder in PLUGIN_FOLDERS for p in (ROOT / folder).rglob("SKILL.md"))
FRONTMATTER = re.compile(r"\A---\r?\n(.*?)\r?\n---\r?\n", re.S)
NAME = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*")
LIMITS = {"name": 64, "description": 1024, "compatibility": 500}
REQUIRED = {"name", "description"}


def rel(path: pathlib.Path) -> str:
    return str(path.relative_to(ROOT))


def frontmatter(path: pathlib.Path) -> dict:
    match = FRONTMATTER.match(path.read_text(encoding="utf-8"))
    assert match, f"{rel(path)} does not start with a YAML frontmatter block"
    data = yaml.safe_load(match.group(1))
    assert isinstance(data, dict), f"{rel(path)}: the frontmatter is not a mapping"
    return data


@pytest.mark.parametrize("folder", PLUGIN_FOLDERS)
def test_every_plugin_folder_has_skill_docs(folder):
    assert any(p.is_relative_to(ROOT / folder) for p in SKILL_DOCS), f"no SKILL.md under {folder}/"


@pytest.mark.parametrize("path", SKILL_DOCS, ids=rel)
def test_name_is_lowercase_words_joined_by_hyphens(path):
    name = frontmatter(path).get("name")
    assert isinstance(name, str) and NAME.fullmatch(name), \
        f"{rel(path)}: name {name!r} is not lowercase letters and digits in words joined by single hyphens"


@pytest.mark.parametrize("path", SKILL_DOCS, ids=rel)
@pytest.mark.parametrize("field", sorted(LIMITS))
def test_field_is_within_its_limit(field, path):
    data = frontmatter(path)
    if field not in data:
        assert field not in REQUIRED, f"{rel(path)}: {field} is missing"
        return
    value = data[field]
    assert isinstance(value, str), f"{rel(path)}: {field} is not a string"
    assert len(value) <= LIMITS[field], \
        f"{rel(path)}: {field} is {len(value)} characters, the limit is {LIMITS[field]}"
