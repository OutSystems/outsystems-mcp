"""The legacy-modernization plugin text names only real tools, files and skills.

check_pointers: every file a skill tells the agent to open ships inside that skill.
check_skill_routing: each skill says when to use it and where to go instead, every
route resolves, and the README's Skills table lists each skill once.
(check_tool_names has its own tests in test_check_tool_names.py.)
"""

from pathlib import Path

import check_pointers
import check_skill_routing


def _write(root: Path, rel: str, text: str) -> None:
    path = root / rel
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")


def test_every_skill_pointer_resolves_inside_its_skill(capsys):
    assert check_pointers.main() == 0, capsys.readouterr().out


def test_a_missing_linked_playbook_fails(tmp_path, capsys):
    skill = "skills/docs/SKILL.md"
    text = (
        "Read **[the playbook](./Playbook.md)** and [the layouts](Layouts.md#grid) first.\n"
        "Setup is in [the README](../../README.md#setup); see [the site](https://example.com).\n"
        "```\n[not a link](./InCode.md)\n```\n"
    )
    _write(tmp_path, skill, text)
    _write(tmp_path, "skills/docs/Playbook.md", "x")
    _write(tmp_path, "skills/docs/Layouts.md", "x")
    _write(tmp_path, "README.md", "x")
    assert check_pointers.main(tmp_path) == 0, capsys.readouterr().out
    capsys.readouterr()

    (tmp_path / "skills/docs/Playbook.md").unlink()
    assert check_pointers.main(tmp_path) == 1
    assert "skills/docs/SKILL.md: link `./Playbook.md`" in capsys.readouterr().out


def test_a_link_that_escapes_its_skill_fails(tmp_path, capsys):
    _write(tmp_path, "skills/a/SKILL.md", "See [b's notes](../b/Notes.md).\n")
    _write(tmp_path, "skills/b/SKILL.md", "x")
    _write(tmp_path, "skills/b/Notes.md", "x")
    assert check_pointers.main(tmp_path) == 1
    assert "link `../b/Notes.md` (resolves outside the skill)" in capsys.readouterr().out


def test_skill_routing_resolves():
    assert check_skill_routing.check(check_skill_routing.ROOT) == []


def test_a_skill_without_frontmatter_is_reported_not_a_crash():
    assert check_skill_routing.description("# A skill with no frontmatter\n") == ""
