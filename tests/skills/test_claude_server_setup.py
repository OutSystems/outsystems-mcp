"""How the Claude plugin's text sets up the MCP server it does not declare.

AGENTS.md, "The Claude plugin folder", lists the rules these checks hold and
says which are a precaution.

Tools a skill names bare are not checked, and nothing checks that a listed
tool still exists on the server: keeping the list current is a manual step.
A text test also cannot rule out an address builder written next to the
recipe's rejection of a host name; it only pins the rejection itself.
"""

import json
import pathlib
import re

import pytest

ROOT = pathlib.Path(__file__).resolve().parents[2]
CLAUDE = ROOT / "claude"
SKILL = CLAUDE / "skills" / "outsystems" / "SKILL.md"
README = CLAUDE / "README.md"
MANIFEST = CLAUDE / ".claude-plugin" / "plugin.json"
TEXT = {".md", ".txt", ".json", ".yaml", ".yml"}
# Both patterns run on a whole file, so a phrase a line break splits still
# matches: words are joined by \s+. The YAML key branches are the exception:
# they stay on one line ([ \t], never \s), so a match starts on the key's own
# line. An anchor (\b, ^) stays only where it keeps another word out, and an
# allow row below fails without it.
# A local server recipe, or the command/args keys of a config entry that runs
# one: a double- or single-quoted key, a YAML line (a list item's included), or
# a key in a flow mapping.
LOCAL_SERVER_RECIPE = re.compile(
    r'\bnpx\b|mcp-remote|npm\s+install|"(?:command|args)"'
    r"|'(?:command|args)'[ \t]*:"
    r"|^[ \t]*(?:[-*][ \t]+)?(?:command|args)[ \t]*:"
    r"|\{[^}\n]*?\b(?:command|args)[ \t]*:",
    re.MULTILINE,
)
# A pointer to the README's Desktop recipe or Desktop's config file, or any
# form of the word proxy. The `allowed` group is a network proxy between the
# user and the tenant ("blocked by a proxy"): it is matched so that its proxy
# is not, and then skipped.
LOCAL_SERVER_POINTER = re.compile(
    r"(?P<allowed>blocked\s+by\s+a\s+proxy\b)"
    r"|install---claude-desktop|claude_desktop_config|EADDRINUSE|\bprox(?:y|ie)"
    r"|Desktop\s+(?:(?:install|setup)\s+)?(?:recipe|section)(?:\s+(?:of|in)\s+the)?\s+(?:repository\s+)?README"
    r"|README(?:'s|\u2019s)?\s+(?:Claude\s+)?Desktop"
    r"|README\s+section\s+(?:on|about|for)\s+(?:Claude\s+)?Desktop",
    re.IGNORECASE,
)
# A step that has someone start, run or launch an MCP server, which the
# directory reads as a server on the user's machine (Service Studio's, for one).
# "restart" is left out by the leading \b.
LOCAL_SERVER_STEP = re.compile(
    r"\b(?:start|run|launch|enable|turn\s+on)\s+(?:(?:the|an?|your|its)\s+)?(?:[\w-]+\s+){0,2}?MCP\s+server",
    re.IGNORECASE,
)
# The pages a listing link may open: the plugin's folder, or a Markdown file in
# it. The repository root's README holds other harnesses' recipes, the Claude
# Desktop one included.
PLUGIN_PAGE = re.compile(r"https://github\.com/OutSystems/outsystems-mcp/(?:tree/main/claude|blob/main/(claude/[^#?]+\.md))")
NAMED_TOOL = re.compile(r"mcp__(?:plugin_outsystems_)?outsystems__([a-z_]+)")
ADDRESS_SHAPE = "`^https://[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?/mcp$`"


def text_files(folder=CLAUDE):
    return sorted(p for p in folder.rglob("*") if p.is_file() and p.suffix.lower() in TEXT)


def matches(pattern, text):
    """Each match of the pattern in a whole text, as (line it starts on, matched text), allowed ones skipped."""
    return [
        (text.count("\n", 0, m.start()) + 1, m.group(0))
        for m in pattern.finditer(text)
        if not m.groupdict().get("allowed")
    ]


def wrapped(phrase):
    """The phrase once per space in it, with that space turned into a line break and an indent."""
    return [phrase[:i] + "\n  " + phrase[i + 1 :] for i, char in enumerate(phrase) if char == " "]


def matching_lines(pattern, folder=CLAUDE):
    """Each match in a text file under the folder, as path:line: 'match'."""
    files = text_files(folder)
    assert files, f"no text file found under {folder.name}/"
    return [
        f"{p.relative_to(folder.parent).as_posix()}:{n}: {found!r}"
        for p in files
        for n, found in matches(pattern, p.read_text(encoding="utf-8"))
    ]


def section(text, heading):
    assert heading in text, f"heading not found: {heading!r}"
    start = text.index(heading)
    rest = text[start + len(heading):]
    end = re.search(r"^#{1,3} ", rest, re.MULTILINE)
    return rest[: end.start()] if end else rest


def test_no_file_carries_a_local_server_recipe():
    # Act
    hits = matching_lines(LOCAL_SERVER_RECIPE)

    # Assert
    assert hits == [], "a local server recipe is back in claude/: " + ", ".join(hits)


def test_no_file_points_at_a_local_server_or_describes_one():
    # Act
    hits = matching_lines(LOCAL_SERVER_POINTER)

    # Assert
    assert hits == [], "claude/ points at or describes a local server again: " + ", ".join(hits)


def test_no_file_tells_anyone_to_start_an_mcp_server():
    # Act
    hits = matching_lines(LOCAL_SERVER_STEP)

    # Assert
    assert hits == [], "claude/ tells someone to start an MCP server again: " + ", ".join(hits)


@pytest.mark.parametrize(
    "line",
    [
        "tell the user to start the MCP server in Service Studio and stop",
        *wrapped("start the MCP server in Service Studio"),
        "run the Service Studio MCP server",
        "Launch an MCP server on your machine",
        "start your local stdio MCP server",
        "enable its MCP server",
        "turn on the MCP server",
    ],
)
def test_start_step_check_catches_each_form(line):
    # Act
    found = matches(LOCAL_SERVER_STEP, line)

    # Assert
    assert found, line


@pytest.mark.parametrize(
    "line",
    [
        "tell the user that this server works only on ODC and stop",
        "use the Service Studio MCP server (named `servicestudio` in the O11 setup)",
        "restart the MCP server",
        "Restart Claude Code, then start a new conversation",
        "when the MCP server starts",
        "run the platform check at the top of this skill",
    ],
)
def test_start_step_check_allows_restart_and_mentions_of_a_server(line):
    # Act
    found = matches(LOCAL_SERVER_STEP, line)

    # Assert
    assert found == [], line


POINTER_PHRASES = [
    "the Claude Desktop section of the README",
    "the Desktop section in the repository README",
    "the Claude Desktop install section in the README",
    "the README's Claude Desktop section",
    "the README section on Claude Desktop",
]


@pytest.mark.parametrize(
    "line",
    [
        "see the saved-proxy-registration clear under the Reset steps",
        "the local-proxy entry",
        "a proxy entry",
        "the stdio proxy",
        "Desktop's proxy runs the sign-in",
        "the README's Desktop recipe adds a Proxy",
        "both proxies",
        "proxying the sign-in",
        "a proxied connection",
        "blocked by a proxying entry",
        "blocked by a proxy, then started a proxy",
        *POINTER_PHRASES,
        "the Desktop section of the README",
        "the Desktop recipe in the README",
        "the Claude Desktop setup section of the README",
        "the README\u2019s Claude Desktop section",
        "the README's Desktop recipe",
        "the README section about Desktop",
        *[line for phrase in POINTER_PHRASES for line in wrapped(phrase)],
        "edit claude_desktop_config.json",
        "https://github.com/OutSystems/outsystems-mcp#install---claude-desktop",
        "listen EADDRINUSE",
        "error:EADDRINUSE:",
    ],
)
def test_pointer_check_catches_proxy_and_desktop_recipe_wording(line):
    # Act
    found = matches(LOCAL_SERVER_POINTER, line)

    # Assert
    assert found, line


@pytest.mark.parametrize(
    "line",
    [
        "unreachable (offline, or blocked by a proxy) it says so",
        *wrapped("blocked by a proxy"),
        "reproxy",
        "Follow the Claude Desktop section of First use / setup above",
        "the README. Desktop users",
    ],
)
def test_pointer_check_allows_a_network_proxy_and_the_skills_own_desktop_section(line):
    # Act
    found = matches(LOCAL_SERVER_POINTER, line)

    # Assert
    assert found == [], line


@pytest.mark.parametrize(
    "line",
    [
        "start it with npx",
        "run mcp-remote from a terminal",
        "npm install -g some-proxy",
        "pnpm install mcp-remote-fork",
        "npm installs it",
        *wrapped("npm install -g some-proxy"),
        '{"command": "node"}',
        '{"args": ["/c", "start"]}',
        "'command': node",
        "'args' : [x]",
        "  command: node",
        "args: [-y, some-package]",
        "- command: uvx",
        "* command: uvx",
        "servers:\n  - args: [x]",
        "outsystems: {command: uvx, args: [x]}",
        "servers: {name: a, args: [x]}",
    ],
)
def test_recipe_check_catches_each_recipe_form(line):
    # Act
    found = matches(LOCAL_SERVER_RECIPE, line)

    # Assert
    assert found, line


@pytest.mark.parametrize(
    "line",
    [
        "Before constructing the tool call, scan direct-mode args",
        "Run it with the command: claude mcp list",
        "The note says command: run it",
        "the step {after this one}, command: run it",
        "{subcommand: run}",
        "the id 3fnpx",
        "the id npxq9",
    ],
)
def test_recipe_check_allows_args_and_command_in_prose_and_npx_inside_a_word(line):
    # Act
    found = matches(LOCAL_SERVER_RECIPE, line)

    # Assert
    assert found == [], line


def test_scan_reads_whole_files_and_reports_the_line_a_match_starts_on(tmp_path):
    # Arrange
    folder = tmp_path / "claude"
    folder.mkdir()
    (folder / "a.md").write_text("first line\nsee the Claude Desktop section\nof the README\n", encoding="utf-8")
    (folder / "b.yaml").write_text("first line\n\n\n  command: node\n", encoding="utf-8")

    # Act
    pointers = matching_lines(LOCAL_SERVER_POINTER, folder)
    recipes = matching_lines(LOCAL_SERVER_RECIPE, folder)

    # Assert
    assert pointers == ["claude/a.md:2: 'Desktop section\\nof the README'"]
    assert recipes == ["claude/b.yaml:4: '  command:'"]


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


def test_claude_desktop_section_sets_nothing_up_and_points_at_no_setup():
    # Arrange
    desktop = section(SKILL.read_text(encoding="utf-8"), "### For Claude Desktop Users")

    # Act
    says_claude_code_only = "This plugin connects the server only in Claude Code." in desktop
    sends_to_claude_code = "they can use the OutSystems tools from Claude Code" in desktop
    changes_nothing = "rather than changing anything yourself" in desktop
    links = re.findall(r"https://github\.com/OutSystems/outsystems-mcp(#[a-z0-9-]+)?", desktop)
    writes_config = re.search(r"mcpServers[.\s]outsystems`?\s+entry", desktop)

    # Assert
    assert says_claude_code_only, "the Desktop section no longer says the plugin connects the server only in Claude Code"
    assert sends_to_claude_code, "the Desktop section no longer sends the user to Claude Code for the tools"
    assert changes_nothing, "the Desktop section no longer tells the agent to change nothing itself"
    assert set(links) == {"#troubleshooting"}, f"the Desktop section must link only to troubleshooting, it links: {links}"
    assert writes_config is None, f"the Desktop section writes a server entry again: {writes_config.group(0)!r}"


def paragraph(text, opening):
    """The one paragraph of the text that starts with the opening, up to the next blank line."""
    starts = [m.start() for m in re.finditer(r"^" + re.escape(opening), text, re.MULTILINE)]
    assert len(starts) == 1, f"expected one paragraph opening with {opening!r}, found {len(starts)}"
    end = text.find("\n\n", starts[0])
    return text[starts[0] : end if end != -1 else len(text)]


def bullet(text, opening):
    """The one top-level list item of the text that starts with the opening, up to the next item or blank line."""
    item = paragraph(text, opening)
    following = re.search(r"^- ", item[len(opening) :], re.MULTILINE)
    return item[: len(opening) + following.start()] if following else item


def test_setup_step_4_sends_the_code_tab_to_mcp_for_sign_in():
    # Arrange
    recipe = section(SKILL.read_text(encoding="utf-8"), "### For Claude Code Users (CLI)")

    # Act
    step = paragraph(recipe, "4. **Authenticate.**")

    # Assert
    assert "In a terminal or an IDE, the agent drives auth via tool calls" in step, (
        "step 4 no longer limits tool-driven sign-in to a terminal or an IDE"
    )
    assert "In Claude Desktop's Code tab" in step, "step 4 no longer names the Code tab"
    assert "the user signs in from `/mcp` there" in step, "step 4 no longer sends the Code tab user to /mcp"


def test_code_tab_signs_in_from_mcp_in_the_same_session():
    # Arrange
    auth = section(SKILL.read_text(encoding="utf-8"), "## Authenticating")

    # Act
    code_tab_bullet = bullet(auth, "- **Claude Desktop's Code tab**")
    code_tab = paragraph(auth, "**Claude Desktop's Code tab.**")

    # Assert
    assert "your own instructions say you run in the Claude Desktop app" in code_tab_bullet, (
        "the Code tab bullet no longer says how the agent knows it is in the Code tab"
    )
    assert "the user signs in from `/mcp` in the session" in code_tab_bullet, (
        "the Code tab bullet no longer names /mcp"
    )
    assert "ask the user to type `/mcp` in this session, select the OutSystems server" in code_tab, (
        "the Code tab paragraph no longer asks the user to sign in from /mcp"
    )
    assert "or the name it was registered under" in code_tab, (
        "the Code tab paragraph no longer covers a server registered under another name than `outsystems`"
    )
    assert "the server's tools connect in the same session, with no restart" in code_tab, (
        "the Code tab paragraph no longer says the tools connect without a restart"
    )
    assert "don't tell the user to restart because it is missing" in code_tab, (
        "the Code tab paragraph no longer rules out a restart for the missing authenticate tool"
    )
    assert NAMED_TOOL.search(code_tab) is None, "the Code tab paragraph calls a sign-in tool the tab does not have"
    assert re.search(
        r"\bcall(?:s|ing)?\s+(?:the\s+)?(?:`(?:mcp__(?:plugin_outsystems_)?outsystems__)?authenticate`|authenticate\b)",
        code_tab,
    ) is None, "the Code tab paragraph calls a sign-in tool the tab does not have"


@pytest.mark.parametrize(
    "opening, label",
    [
        ("- **Claude Code in a terminal or an IDE**", "exposes two deferred tools for sign-in"),
        ("- **Claude Desktop's Code tab**", "runs Claude Code inside the Claude Desktop app"),
        ("- **Claude Desktop's Chat tab**", "exposes no agent-callable auth tool"),
    ],
)
def test_each_host_bullet_keeps_its_label(opening, label):
    # Arrange
    auth = section(SKILL.read_text(encoding="utf-8"), "## Authenticating")

    # Act
    found = bullet(auth, opening)

    # Assert
    assert label in found, f"the {opening!r} bullet no longer says {label!r}"


@pytest.mark.parametrize(
    "opening, scoped",
    [
        ("**Lazy.**", "**Lazy.** **Claude Code in a terminal or an IDE:** Before the first OutSystems tool call"),
        ("**Reactive.**", "**Claude Code** in a terminal or an IDE calls `mcp__outsystems__authenticate` again"),
        ("**On Claude Code in a terminal or an IDE**", "the session predates that change"),
    ],
)
def test_authenticate_tool_and_restart_advice_hold_only_in_a_terminal_or_an_ide(opening, scoped):
    # Arrange
    auth = section(SKILL.read_text(encoding="utf-8"), "## Authenticating")

    # Act
    found = paragraph(auth, opening)

    # Assert
    assert scoped in found, f"{opening} no longer limits the authenticate tool to a terminal or an IDE"


def test_code_tab_is_kept_out_of_the_restart_advice_and_sent_to_mcp_on_an_expired_sign_in():
    # Arrange
    auth = section(SKILL.read_text(encoding="utf-8"), "## Authenticating")

    # Act
    restart = paragraph(auth, "**On Claude Code in a terminal or an IDE**")
    reactive = paragraph(auth, "**Reactive.**")

    # Assert
    assert "Neither applies in Claude Desktop's Code tab" in restart, (
        "the restart advice for a missing authenticate tool no longer excludes the Code tab"
    )
    assert "In the Code tab, ask the user to sign in again from `/mcp`" in reactive, (
        "Reactive no longer sends a Code tab user back to /mcp when the sign-in expires"
    )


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


@pytest.mark.parametrize("key", ["homepage", "documentationUrl"])
def test_listing_link_opens_the_plugins_own_folder(key):
    # Arrange
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))

    # Act
    link = PLUGIN_PAGE.fullmatch(manifest.get(key, ""))

    # Assert
    assert link, f"{key} must open claude/ or a Markdown file in it, not {manifest.get(key)!r}"
    if link.group(1):
        assert (ROOT / link.group(1)).is_file(), f"{key} opens {link.group(1)}, which is not in the repository"


@pytest.mark.parametrize(
    "url",
    [
        "https://github.com/OutSystems/outsystems-mcp",
        "https://github.com/OutSystems/outsystems-mcp#readme",
        "https://github.com/OutSystems/outsystems-mcp/blob/main/README.md",
        "https://github.com/OutSystems/outsystems-mcp/tree/main/claude-other",
        "https://github.com/OutSystems/outsystems-mcp/blob/main/claude/README.md#install",
        "https://github.com/OutSystems/outsystems-mcp/tree/main/cursor",
    ],
)
def test_listing_link_check_refuses_pages_outside_the_folder(url):
    # Act
    link = PLUGIN_PAGE.fullmatch(url)

    # Assert
    assert link is None, url
