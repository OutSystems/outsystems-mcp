"""Two Rules bullets that are identical in the five skill docs.

"Never pin the OAuth callback port": `REQUIRED` in, `FORBIDDEN` out.
"Never publish past errors": `PUBLISH_RULE`, word for word.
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
    "expect one extra sign-in after those steps",
]
# A local proxy, or an edit to the arguments of an entry that runs one. For
# claude/ this overlaps test_claude_server_setup.py's patterns on purpose:
# that test scans claude/ only, so this is the one check on the other four docs.
FORBIDDEN = re.compile(r"mcp-remote|\bnpx\b|\bproxy\b|\bargs\b|\barguments?\b|\bappend a\b", re.IGNORECASE)

PUBLISH_RULE = (
    "- **Never publish past errors.** When a publish or validation reports errors, fix them or report them; "
    "never suggest publishing anyway or any force option to get past them. "
    "A newer revision someone else published is not such an error: whether to publish over it is the user's choice, "
    "as described under Mentor session round-trip."
)


def rel(path: pathlib.Path) -> str:
    return str(path.relative_to(ROOT))


def bullet(path: pathlib.Path) -> str:
    found = BULLET.findall(path.read_text(encoding="utf-8"))
    assert len(found) == 1, f"{rel(path)}: expected one callback-port bullet, found {len(found)}"
    return found[0]


@pytest.mark.parametrize(
    "line",
    [
        "pass the port to mcp-remote",
        "start it with npx",
        "an entry that runs a local proxy",
        "edit the entry's args",
        "add a different free port as an extra argument",
        "append a *different* free port there",
    ],
)
def test_forbidden_catches_each_removed_wording(line):
    # Assert
    assert FORBIDDEN.search(line), line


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


@pytest.mark.parametrize("path", DOCS, ids=rel)
def test_publish_rule_is_in_the_rules_section_word_for_word(path):
    # Arrange
    text = path.read_text(encoding="utf-8")

    # Act
    rules = text.split("\n## Rules\n")[1].split("\n## ")[0].splitlines()

    # Assert
    assert rules.count(PUBLISH_RULE) == 1, f"{rel(path)}: the Rules section lost or reworded the publish-errors bullet"
