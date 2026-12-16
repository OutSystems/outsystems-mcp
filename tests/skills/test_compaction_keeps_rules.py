"""The Claude skill's Rules sit inside the part of SKILL.md that Claude Code keeps after compaction.

After compaction, Claude Code attaches an invoked skill again as its first
20,000 characters (UTF-16 code units), its truncation notice included, and
drops the rest. In a session of 15 December 2026 that cut fell inside "Tools at
a glance", so no Rules were left, and the agent repeated a deployment's start
call as a status check. The text it keeps is the body without the frontmatter,
after a line that names the skill's folder; PREFIX allows for a long install
path. The last Rules bullet, about registering the server, may straddle the cut.
"""

import pathlib

ROOT = pathlib.Path(__file__).resolve().parents[2]
SKILL = ROOT / "claude" / "skills" / "outsystems" / "SKILL.md"
KEPT = 20_000
NOTICE = len("\n\n[... skill content truncated for compaction; use Read on the skill path if you need the full text]")
PREFIX = 250
LAST_BULLET = "- **Never pin the OAuth callback port.**"


def units(text: str) -> int:
    return len(text.encode("utf-16-le")) // 2


def test_rules_up_to_the_last_bullet_survive_compaction():
    # Arrange
    body = SKILL.read_text(encoding="utf-8").split("\n---\n", 1)[1]
    room = KEPT - NOTICE - PREFIX

    # Act
    rules = body.index("## Rules")
    last = body.index(LAST_BULLET)

    # Assert
    assert rules < last, "the callback-port bullet is no longer inside Rules"
    assert units(body[:last]) <= room, (
        f"the Rules before {LAST_BULLET!r} end at {units(body[:last])} characters, past the {room} that "
        "survive compaction: move text above Rules out of SKILL.md, as setup.md does for setup and sign-in"
    )
