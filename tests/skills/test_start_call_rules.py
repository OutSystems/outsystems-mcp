"""The text that keeps a start call from being repeated as a status check: identical in five docs."""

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
        "poll only the matching status surface, with the id it returned",
        "A start call that times out, or fails with `UpstreamError` or `InternalError`, may still have started: don't repeat it",
        "look for it with a read-only list or status call, or ask the user",
        'A deployment or rollback rejected with `data.code = "deployment_already_running"` started nothing',
        "if it is the one the user asked for, report its outcome",
        "make a deployment call once more after it ends; a rollback picks the build it puts back from what ran, "
        "so report what ran and roll back again only if the user asks",
        "Older servers send no such code, so the rule above holds for them",
        "Where your harness loads tools on demand, load the status tool in the same step as the start tool",
    ],
    "Wait on a long-running operation from a fresh context": ["by making that status call, never the start call"],
    "On a mentor timeout, retry the SAME app in the SAME session": [
        "if the call that started the turn timed out instead, the turn may still be running, so don't retry it",
    ],
}
REACTIVE_SCOPE = (
    "That retry is only for an `AuthError` rejection, which started nothing; "
    "a start call that timed out or failed with `UpstreamError` or `InternalError` may have started, "
    "so it is never retried, see Rules."
)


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


@pytest.mark.parametrize("path", DOCS, ids=rel)
@pytest.mark.parametrize("title", BULLETS)
def test_bullet_forbids_repeating_a_start_call(title, path):
    # Act
    missing = [phrase for phrase in BULLETS[title] if phrase not in bullet(path, title)]

    # Assert
    assert missing == [], f"{rel(path)}: the {title!r} bullet lost: {missing}"


@pytest.mark.parametrize("path", DOCS, ids=rel)
def test_reactive_retry_is_only_for_an_auth_error_rejection(path):
    # Act
    reactive = re.findall(r"^\*\*Reactive\.\*\*.*$", path.read_text(encoding="utf-8"), re.MULTILINE)

    # Assert
    assert len(reactive) == 1, f"{rel(path)}: expected one Reactive paragraph, found {len(reactive)}"
    assert REACTIVE_SCOPE in reactive[0], f"{rel(path)}: the Reactive retry is no longer limited to an AuthError rejection"
