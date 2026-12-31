"""The Claude skill's Rules sit inside the part of SKILL.md that Claude Code keeps after compaction.

After compaction, Claude Code attaches an invoked skill again as its first
20,000 characters (UTF-16 code units) and drops the rest. Those 20,000 hold a
line naming the skill's folder (PREFIX allows for a long install path), the
body without the frontmatter, and the truncation notice Claude Code appends
(NOTICE).
"""

import pathlib

ROOT = pathlib.Path(__file__).resolve().parents[2]
SKILL = ROOT / "claude" / "skills" / "outsystems" / "SKILL.md"
KEPT = 20_000
NOTICE = len("\n\n[... skill content truncated for compaction; use Read on the skill path if you need the full text]")
PREFIX = 250


def units(text: str) -> int:
    return len(text.encode("utf-16-le")) // 2


def test_the_whole_rules_section_survives_compaction():
    # Arrange
    body = SKILL.read_text(encoding="utf-8").split("\n---\n", 1)[1]
    room = KEPT - NOTICE - PREFIX

    # Act
    rules = body.index("\n## Rules\n")
    end = body.index("\n## ", rules + 1)

    # Assert
    assert units(body[:end]) <= room, (
        f"the Rules end at {units(body[:end])} characters, past the {room} that survive compaction: move "
        "Claude-specific setup or sign-in text above Rules to setup.md, or shorten the addition; the "
        "lockstepped sections stay (AGENTS.md, \"Exception: setup / installation flows\")"
    )
