"""No Beta skill runs a script of its own (RDEV-10833).

The Claude plugin directory accepts, from an organization that is not
Verified, no file other than text and images, no file that starts with
`#!`, and no `allowed-tools` beyond Read, Grep, Glob and LS. So the three
architecture skills write their results to a folder in the user's workspace
that a hosted page under `viewer/` renders, and spec-driven-build works from
templates. These checks keep every copy of every Beta skill that way, and
tie each architecture skill to its viewer page.
"""

import pathlib
import re

import pytest

ROOT = pathlib.Path(__file__).resolve().parents[2]
COPIES = {
    "claude": ROOT / "claude" / "skills",
    "cursor": ROOT / "cursor" / "skills",
    "kiro": ROOT / "kiro" / "outsystems" / "skills",
}
# design-to-app is the Claude plugin `outsystems-design-to-app`, outside claude/.
CLAUDE_ROOTS = [COPIES["claude"], ROOT / "design-to-app" / "skills"]
BETA = sorted(p.name for root in CLAUDE_ROOTS for p in root.glob("outsystems-*") if p.is_dir())
TEXT_AND_IMAGES = {".md", ".txt", ".json", ".yaml", ".yml", ".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico"}
VIEWER_SKILLS = ["outsystems-app-architecture", "outsystems-dependency-impact", "outsystems-tenant-architecture"]
VIEWER_BASE = "https://outsystems.github.io/outsystems-mcp/"


def folder(copy, name):
    if copy == "claude":
        return next(root / name for root in CLAUDE_ROOTS if (root / name).is_dir())
    return COPIES[copy] / name


def skill_doc(name):
    return (folder("claude", name) / "SKILL.md").read_text(encoding="utf-8")


def test_the_fourteen_beta_skills_are_found():
    assert len(BETA) == 14, BETA


@pytest.mark.parametrize("copy", sorted(COPIES))
@pytest.mark.parametrize("name", BETA)
def test_a_beta_skill_ships_only_text_and_images(copy, name):
    base = folder(copy, name)
    files = [p for p in base.rglob("*") if p.is_file()]
    assert files, f"{copy}/{name} is empty"
    other = [str(p.relative_to(base.parent)) for p in files if p.suffix.lower() not in TEXT_AND_IMAGES]
    assert not other, f"files the plugin directory refuses: {other}"
    shebang = [str(p.relative_to(base.parent)) for p in files if p.read_bytes()[:2] == b"#!"]
    assert not shebang, f"files that start with #!: {shebang}"


@pytest.mark.parametrize("name", BETA)
def test_no_beta_skill_declares_allowed_tools(name):
    assert re.search(r"^allowed-tools:", skill_doc(name), re.M) is None


@pytest.mark.parametrize("name", VIEWER_SKILLS)
def test_an_architecture_skill_runs_no_shell_command(name):
    text = skill_doc(name)
    assert re.search(r"^```(bash|sh|shell|console|powershell)\b", text, re.M) is None
    for command in ("python3 ", "build.py", "rm -rf", "mkdir -p", "date +%s", "${CLAUDE_PLUGIN_ROOT}"):
        assert command not in text, f"{name}: names {command!r}"


@pytest.mark.parametrize("name", VIEWER_SKILLS)
def test_an_architecture_skill_links_its_own_viewer_page(name):
    links = set(re.findall(re.escape(VIEWER_BASE) + r"[a-z-]+/", skill_doc(name)))
    assert f"{VIEWER_BASE}{name}/" in links
    assert (ROOT / "viewer" / name / "index.html").is_file()


def test_every_viewer_page_belongs_to_a_beta_skill_and_has_a_suite():
    pages = sorted(p.name for p in (ROOT / "viewer").iterdir() if p.is_dir())
    assert pages == VIEWER_SKILLS
    for name in pages:
        assert list((ROOT / "tests" / "viewer" / name).glob("*.test.mjs")), f"no tests for viewer/{name}"
