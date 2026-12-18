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
# Text that reads the server as OutSystems' own rather than the user's tenant's.
# The directory lets a plugin add a server it does not declare only when the
# users host it; a server the vendor hosts at a fixed https address has to be
# declared instead, and this plugin cannot declare one, since every tenant has
# its own address.
VENDOR_HOSTED = re.compile(
    r"\bserver\b[^.]{0,200}?\bOutSystems\s+hosts\b"
    r"|\bOutSystems\s+hosts\s+(?:(?:that|the|this|its|your)\s+)?(?:MCP\s+)?server\b"
    r"|\b(?:server|MCP)\b[^.]{0,200}?\bhosted\s+(?:by|at)\s+OutSystems\b"
    r"|\bOutSystems(?:'s?|\u2019s?)\s+(?:own\s+)?(?:MCP\s+)?server\b",
    re.IGNORECASE,
)
# A whole server address written out, which reads as one fixed address the
# plugin adds. A placeholder such as https://<my-tenant>/mcp is not one.
CONCRETE_ADDRESS = re.compile(r"https?://(?!<)[A-Za-z0-9.-]+(?::\d+)?/mcp\b")
# A link to the repository README, whose Troubleshooting and Reset sections
# also cover the Claude Desktop setup outside the plugin.
REPOSITORY_README_LINK = re.compile(r"https://github\.com/OutSystems/outsystems-mcp(?:#[a-z0-9-]+)?(?![/\w-])")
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
    changes_nothing = "don't change any configuration yourself" in desktop
    gives_no_steps = "Don't give them steps to connect a server on this host" in desktop
    links = re.findall(r"https://github\.com/OutSystems/outsystems-mcp(#[a-z0-9-]+)?", desktop)
    writes_config = re.search(r"mcpServers[.\s]outsystems`?\s+entry", desktop)

    # Assert
    assert says_claude_code_only, "the Desktop section no longer says the plugin connects the server only in Claude Code"
    assert sends_to_claude_code, "the Desktop section no longer sends the user to Claude Code for the tools"
    assert changes_nothing, "the Desktop section no longer tells the agent to change nothing itself"
    assert gives_no_steps, "the Desktop section no longer forbids giving steps to connect a server there"
    assert links == [], f"the Desktop section links the repository README again: {links}"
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
    assert {"app_list", "mentor_prompt", "deploy_start", "extlib_upload", "env_list", "health", "code_quality_analysis_submit"} <= listed
    assert len(listed) >= 75, f"claude/README.md lists only {len(listed)} tools"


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


def test_no_file_says_outsystems_hosts_the_server():
    # Act
    hits = matching_lines(VENDOR_HOSTED)

    # Assert
    assert hits == [], "claude/ reads the server as OutSystems' own again: " + ", ".join(hits)


def test_no_file_writes_out_a_server_address():
    # Act
    hits = matching_lines(CONCRETE_ADDRESS)

    # Assert
    assert hits == [], "claude/ writes out a whole server address again: " + ", ".join(hits)


@pytest.mark.parametrize(
    "line",
    [
        "the MCP server, which OutSystems hosts at `https://<my-tenant>/mcp`",
        "OutSystems hosts that server.",
        *wrapped("OutSystems hosts that server"),
        "a server hosted by OutSystems",
        "the MCP endpoint, hosted at OutSystems",
        "OutSystems' own server",
        "OutSystems\u2019s MCP server",
    ],
)
def test_vendor_check_catches_each_form(line):
    # Act
    found = matches(VENDOR_HOSTED, line)

    # Assert
    assert found, line


@pytest.mark.parametrize(
    "line",
    [
        "The OutSystems MCP server runs on your own OutSystems tenant",
        "the MCP server on your own OutSystems tenant",
        "Connects to your own OutSystems tenant's MCP server over OAuth.",
        "OutSystems hostsfile",
        "The viewer is a static page that OutSystems hosts: it reads the folder in your browser.",
    ],
)
def test_vendor_check_allows_the_users_own_tenant(line):
    # Act
    found = matches(VENDOR_HOSTED, line)

    # Assert
    assert found == [], line


@pytest.mark.parametrize(
    "line",
    [
        "for example `https://mycompany.outsystems.dev/mcp`",
        "https://acme.outsystems.app/mcp/",
        "http://localhost:8080/mcp",
        "https://10.0.0.1/mcp",
    ],
)
def test_address_check_catches_a_written_out_address(line):
    # Act
    found = matches(CONCRETE_ADDRESS, line)

    # Assert
    assert found, line


@pytest.mark.parametrize(
    "line",
    [
        "the whole address of the MCP server on your tenant, `https://<my-tenant>/mcp`",
        "`^https://[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?/mcp$`",
        "http://localhost:<port>/callback",
        "https://outsystems.github.io/outsystems-mcp/",
        "https://example.com/mcpserver",
    ],
)
def test_address_check_allows_placeholders_and_other_pages(line):
    # Act
    found = matches(CONCRETE_ADDRESS, line)

    # Assert
    assert found == [], line


def test_readme_and_skill_say_the_server_runs_on_the_users_own_tenant():
    # Arrange
    readme = README.read_text(encoding="utf-8")
    skill = SKILL.read_text(encoding="utf-8")

    # Act
    readme_says_it = "The OutSystems MCP server runs on your own OutSystems tenant, so its address is different for every user and the plugin cannot declare it." in readme
    skill_says_it = "The server runs on the user's own OutSystems tenant, so its address is different for every user and the plugin declares no server" in skill
    skill_points_at_the_list = "The plugin's README lists the server's tools." in skill

    # Assert
    assert readme_says_it, "claude/README.md no longer says the server runs on the user's own tenant"
    assert skill_says_it, "the skill's First use / setup no longer says the server runs on the user's own tenant"
    assert skill_points_at_the_list, "the skill's First use / setup no longer points at the README's tool list"


def test_no_desktop_text_links_the_repository_readme():
    # Arrange
    lines = SKILL.read_text(encoding="utf-8").splitlines()

    # Act
    hits = [f"line {n}" for n, line in enumerate(lines, 1) if "Desktop" in line and REPOSITORY_README_LINK.search(line)]

    # Assert
    assert hits == [], "the skill sends a Claude Desktop user to the repository README again: " + ", ".join(hits)


@pytest.mark.parametrize(
    "line",
    [
        "https://github.com/OutSystems/outsystems-mcp#reset",
        "https://github.com/OutSystems/outsystems-mcp#troubleshooting.",
        "see https://github.com/OutSystems/outsystems-mcp, then",
    ],
)
def test_readme_link_check_catches_the_repository_readme(line):
    # Act
    found = REPOSITORY_README_LINK.search(line)

    # Assert
    assert found, line


@pytest.mark.parametrize(
    "line",
    [
        "https://github.com/OutSystems/outsystems-mcp/issues",
        "https://github.com/OutSystems/outsystems-mcp/blob/main/claude/README.md",
        "https://github.com/OutSystems/outsystems-mcp-other",
    ],
)
def test_readme_link_check_allows_other_pages(line):
    # Act
    found = REPOSITORY_README_LINK.search(line)

    # Assert
    assert found is None, line
