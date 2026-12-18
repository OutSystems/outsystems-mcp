"""The two Rules bullets that keep a start call from being repeated as a status check: identical in five docs.

On 15 December 2026 an agent called a deployment's start tool five times to
check progress, and four Production deployments ran.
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
BULLETS = {
    "Long-running tools return an id": [
        "Every start call can start a new operation, even with the same arguments",
        "never repeat it to check progress",
        "A start call that times out, or fails with `UpstreamError` or `InternalError`, may still have started: don't repeat it",
        "load the status tool in the same step as the start tool",
    ],
    "Wait on a long-running operation from a fresh context": ["never the start call"],
}


def rel(path: pathlib.Path) -> str:
    return str(path.relative_to(ROOT))


def bullet(path: pathlib.Path, title: str) -> str:
    found = re.findall(rf"^- \*\*{re.escape(title)}.*$", path.read_text(encoding="utf-8"), re.MULTILINE)
    assert len(found) == 1, f"{rel(path)}: expected one {title!r} bullet, found {len(found)}"
    return found[0]


@pytest.mark.parametrize("title", BULLETS)
def test_bullet_is_byte_identical_in_all_five_docs(title):
    # Arrange
    reference = bullet(DOCS[0], title)

    # Act
    differing = [rel(p) for p in DOCS[1:] if bullet(p, title) != reference]

    # Assert
    assert differing == [], f"the {title!r} bullet differs from {rel(DOCS[0])} in: " + ", ".join(differing)


@pytest.mark.parametrize("title", BULLETS)
def test_bullet_forbids_repeating_a_start_call(title):
    # Act
    missing = [phrase for phrase in BULLETS[title] if phrase not in bullet(DOCS[0], title)]

    # Assert
    assert missing == [], f"{rel(DOCS[0])}: the {title!r} bullet lost: {missing}"
