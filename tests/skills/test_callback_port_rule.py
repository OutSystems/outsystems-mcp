"""The "Never pin the OAuth callback port" Rules bullet, in all five skill docs.

The bullet is under the lockstep rule (AGENTS.md, "Skill docs must stay in
lockstep across hosts"), so it stays byte-identical in the five docs. It tells
the agent to remove a pinned port only from an entry with a direct `url`, where
the host owns the callback listener, and, for any other entry, to leave the
entry alone and point the user at the README's Reset steps. It names no local
proxy and no edit to an entry's arguments: the Claude plugin directory refuses
plugin text that sets up or describes a server running on the user's machine
(AGENTS.md, "The Claude plugin folder").
"""

import pathlib
import re

import pytest

ROOT = pathlib.Path(__file__).resolve().parents[2]
DOCS = [
    ROOT / "claude" / "skills" / "outsystems" / "SKILL.md",
    ROOT / "kiro" / "outsystems" / "skills" / "outsystems" / "SKILL.md",
    ROOT / "copilot" / "skill.md",
    ROOT / "cursor" / "skills" / "outsystems" / "SKILL.md",
    ROOT / "SKILL.md",
]
BULLET = re.compile(r"^- \*\*Never pin the OAuth callback port\.\*\*.*$", re.MULTILINE)
REQUIRED = [
    "removing just that field from the `outsystems` entry",
    "as it does for an entry with a direct `url`",
    "For any other entry, removing that field changes nothing, so leave the entry alone",
    "https://github.com/OutSystems/outsystems-mcp#reset",
    "before the direct-`url` edit, restate it and wait for explicit confirmation",
    "never edit a project-scoped or checked-in config yourself",
    "Never delete a sign-in cache folder",
]
# A local proxy, or an edit to the arguments of an entry that runs one.
FORBIDDEN = re.compile(r"mcp-remote|\bnpx\b|\bproxy\b|\bargs\b|\bappend a\b", re.IGNORECASE)


def rel(path: pathlib.Path) -> str:
    return str(path.relative_to(ROOT))


def bullet(path: pathlib.Path) -> str:
    found = BULLET.findall(path.read_text(encoding="utf-8"))
    assert len(found) == 1, f"{rel(path)}: expected one callback-port bullet, found {len(found)}"
    return found[0]


def test_bullet_is_byte_identical_in_all_five_docs():
    # Arrange
    reference = bullet(DOCS[0])

    # Act
    differing = [rel(p) for p in DOCS[1:] if bullet(p) != reference]

    # Assert
    assert differing == [], f"the callback-port bullet differs from {rel(DOCS[0])} in: " + ", ".join(differing)


@pytest.mark.parametrize("path", DOCS, ids=rel)
def test_bullet_edits_only_an_entry_with_a_direct_url(path):
    # Arrange
    text = bullet(path)

    # Act
    missing = [phrase for phrase in REQUIRED if phrase not in text]
    forbidden = FORBIDDEN.findall(text)

    # Assert
    assert missing == [], f"{rel(path)}: the callback-port bullet lost: {missing}"
    assert forbidden == [], f"{rel(path)}: the callback-port bullet names a local proxy or its arguments: {forbidden}"
