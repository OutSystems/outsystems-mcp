"""How the Claude plugin's text sets up the MCP server it does not declare.

The Claude plugin directory refuses, from an organization that is not
Verified, plugin text that tells Claude or the user to add an MCP server the
plugin does not declare, unless the user types the server's whole address and
the README lists the server's tools; a server that runs on the user's machine
it refuses outright. These checks keep `claude/` that way: no recipe for a
local proxy, a Claude Code recipe that has the user type the whole address,
and a tool list in `claude/README.md` that covers every tool the plugin names
with a server prefix (`mcp__outsystems__` or `mcp__plugin_outsystems_outsystems__`).
Tools a skill names bare are not checked, and nothing checks that a listed
tool still exists on the server: keeping the list current is a manual step.
A text test also cannot rule out an address builder written next to the
recipe's rejection of a host name; it only pins the rejection itself.
"""

import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parents[2]
CLAUDE = ROOT / "claude"
SKILL = CLAUDE / "skills" / "outsystems" / "SKILL.md"
README = CLAUDE / "README.md"
TEXT = {".md", ".txt", ".json", ".yaml", ".yml"}
LOCAL_SERVER_RECIPE = re.compile(r"\bnpx\b|\bmcp-remote\b|\bnpm install\b")
CONFIG_ENTRY = re.compile(r'"command"|"args"')
# The 5/5 lockstep Rules bullet names the proxy to say where a pinned port
# lives; it sets nothing up. Allowed by its exact opening, not its line number.
ALLOWED_LINES = ("- **Never pin the OAuth callback port.** When registering this server,",)
NAMED_TOOL = re.compile(r"mcp__(?:plugin_outsystems_)?outsystems__([a-z_]+)")
ADDRESS_SHAPE = "`^https://[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?/mcp$`"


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
        if (LOCAL_SERVER_RECIPE.search(line) or CONFIG_ENTRY.search(line))
        and not line.startswith(ALLOWED_LINES)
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
    builds_it = re.search(r"Construct the MCP URL|https://<[A-Za-z_-]+>/mcp", recipe)
    check = re.search(r"^2\. \*\*Check it\.\*\*.*$", recipe, re.MULTILINE)

    # Assert
    assert asks_whole_address, "the recipe no longer asks the user to type the whole address"
    assert never_builds_it, "the recipe no longer forbids building the address for the user"
    assert builds_it is None, f"the recipe builds the address itself: {builds_it.group(0)!r}"
    assert check, "the recipe no longer has its step 2 address check"
    assert ADDRESS_SHAPE in check.group(0), "step 2 no longer checks the address against its shape"
    assert "do not complete it yourself" in check.group(0), "step 2 no longer forbids completing the address"


def test_claude_desktop_section_points_at_the_readme_and_sets_nothing_up():
    # Arrange
    desktop = section(SKILL.read_text(encoding="utf-8"), "### For Claude Desktop Users")

    # Act
    points_at_readme = "https://github.com/OutSystems/outsystems-mcp#install---claude-desktop" in desktop
    writes_config = re.search(r'mcpServers[.\s]outsystems`?\s+entry', desktop)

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
