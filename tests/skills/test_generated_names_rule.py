"""The "name the platform generates" bullet under ## Names: identical in the five main skill docs, with its facts."""

import pathlib
import re

import pytest

ROOT = pathlib.Path(__file__).resolve().parents[2]
DOCS = ["SKILL.md", "claude/skills/outsystems/SKILL.md", "copilot/skill.md",
        "cursor/skills/outsystems/SKILL.md", "kiro/outsystems/skills/outsystems/SKILL.md"]


def bullet(doc):
    names = re.findall(r"(?ms)^## Names\n.*?(?=^## )", (ROOT / doc).read_text(encoding="utf-8"))
    assert len(names) == 1, f"{doc} carries ## Names {len(names)} times"
    found = re.findall(r"(?m)^- \*\*Don't give a server or service action a name the platform generates\.\*\* .*$", names[0])
    assert len(found) == 1, f"{doc} carries the bullet {len(found)} times"
    return found[0]


@pytest.mark.parametrize("doc", DOCS)
def test_the_bullet_is_identical_in_every_doc(doc):
    assert bullet(doc) == bullet(DOCS[0])


@pytest.mark.parametrize("fact", [
    "`Create<Entity>`", "`CreateOrUpdate<Entity>`", "`Update<Entity>`", "`Get<Entity>`",
    "`Get<Entity>ForUpdate`", "`Delete<Entity>`", "`DeleteAll<Entities>`", "`CreateOrUpdateSome<Entities>`",
    "`Check<Role>Role`", "`Grant<Role>Role`", "`Revoke<Role>Role`",
    "Case doesn't matter",
    "whichever is added second gets a number",
    "create entities and roles before actions",
    "check the names in the run's change events",
])
def test_the_bullet_keeps_its_facts(fact):
    assert fact in bullet(DOCS[0])
