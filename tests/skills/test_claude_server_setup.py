"""How the Claude plugin's text sets up the MCP server it does not declare.

The Claude plugin directory refuses, from an organization that is not
Verified, plugin text that tells Claude or the user to add an MCP server the
plugin does not declare, unless the user types the server's whole address and
the README lists the server's tools; a server that runs on the user's machine
it refuses outright. These checks keep `claude/` that way: no recipe for a
local proxy, a Claude Code recipe that has the user type the whole address,
and a tool list in `claude/README.md` that covers every tool the plugin names.
"""

import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parents[2]
CLAUDE = ROOT / "claude"
SKILL = CLAUDE / "skills" / "outsystems" / "SKILL.md"
README = CLAUDE / "README.md"
TEXT = {".md", ".txt", ".json", ".yaml", ".yml"}
LOCAL_SERVER_RECIPE = re.compile(r"mcp-remote@|\bnpx\s|\bnpm install\b")
NAMED_TOOL = re.compile(r"mcp__outsystems__([a-z_]+)")


def text_files():
    return sorted(p for p in CLAUDE.rglob("*") if p.is_file() and p.suffix.lower() in TEXT)


def section(text, heading):
    start = text.index(heading)
    rest = text[start + len(heading):]
    end = re.search(r"^#{1,3} ", rest, re.MULTILINE)
    return rest[: end.start()] if end else rest


def test_no_file_carries_a_local_server_recipe():
    # Arrange
    files = text_files()

    # Act
    hits = [
        f"{p.relative_to(ROOT)}:{n}"
        for p in files
        for n, line in enumerate(p.read_text(encoding="utf-8").splitlines(), 1)
        if LOCAL_SERVER_RECIPE.search(line)
    ]

    # Assert
    assert files, "no text file found under claude/"
    assert hits == [], "a local server recipe is back in claude/: " + ", ".join(hits)


def test_claude_code_recipe_has_the_user_type_the_whole_address():
    # Arrange
    recipe = section(SKILL.read_text(encoding="utf-8"), "### For Claude Code Users (CLI)")

    # Act
    asks_whole_address = "Please type the whole address." in recipe
    never_builds_it = "never build it for them" in recipe
    builds_it = re.search(r"Construct the MCP URL|https://<TENANT>/mcp", recipe)

    # Assert
    assert asks_whole_address, "the recipe no longer asks the user to type the whole address"
    assert never_builds_it, "the recipe no longer forbids building the address for the user"
    assert builds_it is None, f"the recipe builds the address itself: {builds_it.group(0)!r}"


def test_claude_desktop_section_points_at_the_readme_and_sets_nothing_up():
    # Arrange
    desktop = section(SKILL.read_text(encoding="utf-8"), "### For Claude Desktop Users")

    # Act
    points_at_readme = "https://github.com/OutSystems/outsystems-mcp#install---claude-desktop" in desktop
    writes_config = re.search(r'"command"|"args"|mcpServers[.\s]outsystems`?\s+entry', desktop)

    # Assert
    assert points_at_readme, "the Desktop section no longer points at the README's Claude Desktop section"
    assert writes_config is None, f"the Desktop section writes a server entry again: {writes_config.group(0)!r}"


def test_readme_lists_every_tool_the_plugin_names():
    # Arrange
    tools = section(README.read_text(encoding="utf-8"), "## The server's tools")
    named = {name for p in text_files() for name in NAMED_TOOL.findall(p.read_text(encoding="utf-8"))}

    # Act
    missing = sorted(name for name in named if f"`{name}`" not in tools)

    # Assert
    assert named, "no file under claude/ names an mcp__outsystems__ tool; the check would prove nothing"
    assert missing == [], "claude/README.md's tool list misses tools the plugin names: " + ", ".join(missing)


def test_readme_tool_list_covers_the_catalog():
    # Arrange
    tools = section(README.read_text(encoding="utf-8"), "## The server's tools")

    # Act
    listed = set(re.findall(r"`([a-z]+(?:_[a-z]+)+|health)`", tools))

    # Assert
    assert {"app_list", "mentor_prompt", "deploy_start", "extlib_upload", "env_list", "health"} <= listed
    assert len(listed) >= 60, f"claude/README.md lists only {len(listed)} tools"
