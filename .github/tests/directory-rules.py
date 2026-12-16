#!/usr/bin/env python3
"""Check a plugin folder against the Claude plugin directory's rules for
organizations that are not Verified, as far as they can be checked here.

The directory refuses a submission, or holds it for a reviewer, on findings
that `claude plugin validate --profile directory` does not report, because
they come from its own policy review. This script covers three of them with
the directory's own codes:

- LOCAL_CODE_FILE_TYPE: a file the directory accepts only from Verified
  organizations. Its type is not Markdown, text, JSON, YAML or a PNG, JPEG,
  GIF, WebP or ICO image; or its name, folder or content is one the
  directory names (an AGENTS.md, a package-manager or build file, a
  `.claude/` folder, a line that changes a package registry, `@.env`, a
  `#!` line, a NUL byte, text that is not UTF-8, an image that is not one,
  a zip archive, and so on). Or the plugin's files other than images hold
  more than 500 KiB (512000 bytes) of text together; files of a type the
  directory refuses, SVG included, count toward it too.
- LOCAL_CODE_NOT_READ: an MCP server `url` or `authServerMetadataUrl` the
  directory cannot read for certain, such as one with a `${...}` variable
  or one that does not parse; and one that points at a local host or a
  private address, in any form a client resolves (`localhost.`, `127.1`).
- MCP_FORWARDS_CREDENTIAL_ENV: the portal's "May use a credential from the
  user's machine", which held an earlier version for a reviewer and was
  waived for 2.0.0 and 2.2.0, for that version only. A credential read from
  the user's machine that the plugin could send to a server: an environment
  variable in an MCP server's headers, env or arguments, a headers helper,
  an environment variable written in the docs or in plugin.json's own text
  (the directory's fix is `YOUR_API_KEY` in place of `$API_KEY`), an OAuth
  authorization code taken from a callback URL, or an instruction that
  hands the callback URL to a tool (`callback_url`,
  `complete_authentication { ... }`), a secret store or credential file, or
  an Authorization header built from a variable.

Text that tells Claude or the user to add or start an MCP server the plugin
does not declare, the finding that refused 2.0.0 and 2.2.0, names no text,
so it is checked as wording, not here: tests/skills/test_claude_server_setup.py
fails on the forms AGENTS.md ("The Claude plugin folder") lists, and the
skills-tests workflow runs it.

The credential finding comes from the directory's own judgment, so these
patterns approximate it: a pass here does not prove the directory will
pass. Validating the branch in the directory's portal stays the final word.

It also checks the rules AGENTS.md ("The Claude plugin folder") records from
earlier refusals: no hook of any type, in a hook file, plugin.json or the
frontmatter of a skill, command or agent (LOCAL_CODE_HOOK_COMMAND), no
`headersHelper` (LOCAL_CODE_HEADERS_HELPER), no `allowed-tools` beyond Read,
Grep, Glob and LS in a skill or command (LOCAL_CODE_TOOL_GRANT), with skills,
commands and agents read from their default folders and from every path
plugin.json's `skills`, `commands` and `agents` keys give, and a command
plugin.json writes out itself read for its `content` and `allowedTools`, no
home-folder path and no credential word in a sentence with a URL or a command
(MCP_FORWARDS_CREDENTIAL_ENV), and, under this script's own labels because the
directory's code for them is not recorded, no `command` MCP server
(COMMAND_SERVER), no symbolic link or Git submodule (LINK), no image named
in backticks, a code block or a manifest field other than `icon`
(IMAGE_NAMED; the directory holds the plugin for review), a README.md of
at least 40 words outside code blocks (README_WORDS; a word is a run of text
with a letter or a digit in it, which approximates a count the directory does
not publish), and a skill, command or agent whose frontmatter opens but never
closes, so that its hooks and tool grants cannot be read (FRONTMATTER).

A baseline file lists findings that are known and tracked, each with why.
An entry matches a finding's rule, path and key, and covers one finding,
or `count` findings when it gives one. A finding it covers does not fail
the check; one past the count does, and so does an entry that matches
fewer findings than its count, so that it is lowered or removed once its
findings are fixed.

Each FAIL and known line is followed by the baseline entry that would match
it, without its why.

Usage: directory-rules.py [--baseline FILE] PLUGIN_DIR
Exits 0 when the check passes, 1 when it fails, 2 on a usage error or when
the folder cannot be read (git failing, a file that cannot be read, a
plugin.json or MCP server file that does not parse or whose servers are not
JSON objects, and an MCP server file plugin.json names that is missing,
included). Exit 2 prints only the error that stopped the run, not the
findings before it, and so does an error the script does not expect.
"""

from __future__ import annotations

import argparse
import dataclasses
import ipaddress
import json
import os
import pathlib
import re
import socket
import subprocess
import sys
import traceback
import urllib.parse
from dataclasses import dataclass

FILE_TYPE = "LOCAL_CODE_FILE_TYPE"
NOT_READ = "LOCAL_CODE_NOT_READ"
CREDENTIAL = "MCP_FORWARDS_CREDENTIAL_ENV"
HOOK = "LOCAL_CODE_HOOK_COMMAND"
HEADERS_HELPER = "LOCAL_CODE_HEADERS_HELPER"
TOOL_GRANT = "LOCAL_CODE_TOOL_GRANT"
COMMAND_SERVER = "COMMAND_SERVER"
LINK = "LINK"
IMAGE_NAMED = "IMAGE_NAMED"
README_WORDS = "README_WORDS"
FRONTMATTER_OPEN_ONLY = "FRONTMATTER"

MANIFEST = ".claude-plugin/plugin.json"
TEXT_SUFFIXES = {".md", ".txt", ".json", ".yaml", ".yml"}
# The most text, in bytes, the directory accepts in one plugin from an
# organization that is not Verified: 500 KiB, images left out.
TEXT_LIMIT = 512_000
IMAGE_SUFFIXES = {".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico"}

# Package-manager configuration and package lists, build files, and files an
# install leaves out or replaces. Compared without case.
FORBIDDEN_NAMES = {
    "agents.md",
    "claude.md",
    "claude.local.md",
    ".claude-directory-proof.json",
    "package.json",
    "package-lock.json",
    "npm-shrinkwrap.json",
    "pnpm-lock.yaml",
    "pnpm-workspace.yaml",
    "yarn.lock",
    ".npmrc",
    ".yarnrc",
    ".yarnrc.yml",
    "bun.lockb",
    "bunfig.toml",
    "requirements.txt",
    "constraints.txt",
    "pipfile",
    "pipfile.lock",
    "pyproject.toml",
    "poetry.lock",
    "uv.lock",
    "pip.conf",
    "pip.ini",
    ".pypirc",
    ".condarc",
    "environment.yml",
    "environment.yaml",
    "gemfile",
    "gemfile.lock",
    "go.mod",
    "go.sum",
    "cargo.toml",
    "cargo.lock",
    "composer.json",
    "composer.lock",
    "nuget.config",
    "deno.json",
    "deno.jsonc",
    "cmakelists.txt",
    "makefile",
    "gnumakefile",
    "justfile",
    "taskfile.yml",
    "taskfile.yaml",
    "compose.yml",
    "compose.yaml",
    "docker-compose.yml",
    "docker-compose.yaml",
    "dockerfile",
}
CLAUDE_SETTINGS = {"settings.json", "settings.local.json"}
WINDOWS_RESERVED = {"con", "prn", "aux", "nul"} | {f"com{i}" for i in range(1, 10)} | {f"lpt{i}" for i in range(1, 10)}
BAD_PATH_CHARS = re.compile(r'[:\\<>"|?*\x00-\x1f]')

REGISTRY_LINE = re.compile(
    r"\b(?:npm|pnpm|yarn|bun)\s+config\s+set\s+(?:@[\w.-]+:)?registry\b"
    r"|--registry[=\s]"
    r"|\bpip3?\s+config\s+set\b"
    r"|--(?:extra-)?index-url\b"
    r"|\bPIP_(?:EXTRA_)?INDEX_URL\b"
    r"|\bnpm_config_registry\b"
    r"|^[ \t]*(?:@[\w.-]+:)?registry[ \t]*=",
    re.IGNORECASE | re.MULTILINE,
)
AT_DOT_FILE = re.compile(r"(?<![\w@./])@\.[\w.-]+")

# Variables Claude Code fills in itself, not ones read from the machine.
CLAUDE_CODE_VARIABLES = {
    "ARGUMENTS",
    "CLAUDE_PLUGIN_ROOT",
    "CLAUDE_PLUGIN_DATA",
    "CLAUDE_SKILL_DIR",
    "CLAUDE_SESSION_ID",
    "CLAUDE_PROJECT_DIR",
}
# The braced form takes a name in any case. The bare $NAME form takes only
# an upper-case one, because a skill's agents/openai.yaml names skills as
# $skill-name. %VAR% stops short of a closing % followed by a hex pair,
# which is a percent-encoded URL (%E2%80%99) rather than a Windows variable.
ENV_VARIABLE = re.compile(
    r"\$\{([A-Za-z][A-Za-z0-9_]+)\}|\$([A-Z][A-Z0-9_]+)\b|%([A-Z][A-Z0-9_]+)%(?![0-9A-Fa-f]{2})|\$env:([A-Za-z_]\w*)"
)
# A callback URL with its authorization code, or an instruction that hands
# one to a tool: 1.16.0 was refused for `complete_authentication
# { callback_url }` in a skill, with no URL written out.
AUTH_CODE = re.compile(
    r"callback\?code=|[?&]code=[^&\s`'\"]{0,512}&state=|\bcallback_url\b|complete_authentication\s*\{",
    re.IGNORECASE,
)
SECRET_SOURCE = re.compile(
    r"\b(?:find|add)-generic-password\b"
    r"|\bsecret-tool\s+(?:lookup|store)\b"
    r"|\bcmdkey\b"
    r"|\bGet-StoredCredential\b"
    r"|\.netrc\b"
    r"|\.git-credentials\b"
    r"|\.aws/credentials\b"
    r"|\.docker/config\.json\b"
    r"|\bgh\s+auth\s+token\b"
    r"|\bprintenv\b",
    re.IGNORECASE,
)
HEADER_FROM_VARIABLE = re.compile(
    r"\b(?:Authorization|X-Api-Key|Api-Key)\b\s*[:=]\s*[\"']?(?:Bearer\s+)?(?:\$|%[A-Z]|\{\{)"
    r"|\bBearer\s+\$\{?[A-Za-z]",
    re.IGNORECASE,
)
# Bounded, and stopping at the next $, so that text full of ${ is read in
# linear time.
PLACEHOLDER = re.compile(r"\$\{([^}$]{0,512})\}")
HOME_PATH = re.compile(r"(?<![\w/.~])~/[\w.-]*")
CREDENTIAL_WORD = re.compile(r"\b(?:tokens?|bearer|credentials?|secrets?)\b", re.IGNORECASE)
# A URL in any case, but not "URL-encoded" or "URL-safe", which name no
# address; or a command in backticks that starts with a program a setup
# step runs. A command in a fenced block is not read as one.
COMMANDS = (
    "claude|npx|npm|node|curl|wget|python3?|pip3?|dotnet|docker|gh|git|security|bash|sh|pwsh|powershell"
)
URL_OR_COMMAND = re.compile(rf"(?i:https?://|\burl\b(?!-))|`(?:{COMMANDS})\b[^`]*`")
# A sentence ends at . ! or ? and white space, but not after e.g. or i.e.
SENTENCE_END = re.compile(r"(?<!\b[eE]\.[gG]\.)(?<!\b[iI]\.[eE]\.)(?<=[.!?])\s+")
# A table row, a heading or a list item starts a new paragraph; a table
# row or a heading is a paragraph of its own.
BLOCK_START = re.compile(r"[ \t]*(?:[|#]|[-*+][ \t]|\d+[.)][ \t])")
ONE_LINE_BLOCK = re.compile(r"[ \t]*[|#]")
GRANT_ALLOWED = {"Read", "Grep", "Glob", "LS"}
# One tool in an allowed-tools value: a name with an optional (...) rule,
# whose spaces and commas belong to the rule.
TOOL_ENTRY = re.compile(r"[^\s,()\[\]]+(?:\([^)]*\))?")
# A YAML block scalar's indicator, such as | or >-, which names no tool.
BLOCK_SCALAR = re.compile(r"[|>][1-9]?[+-]?[1-9]?")
# A YAML comment: a # at the start of a value or after a space.
YAML_COMMENT = re.compile(r"(?:^|\s)#.*")
# A frontmatter runs from an opening --- line to the first line that is
# only ---, either one with white space after it, the closing one also at
# the end of the file. Claude Code reads one that opens the same way up to
# the first --- anywhere, which is never past that line, so this reads at
# least what it does.
FRONTMATTER_OPEN = re.compile(r"\A---[^\S\n]*\n")
FRONTMATTER = re.compile(r"\A---[^\S\n]*\n(.*?)^---[^\S\n]*(?:\n|\Z)", re.DOTALL | re.MULTILINE)
# A top-level hooks key, quoted or not.
FRONTMATTER_HOOKS = re.compile(r"""(["']?)hooks\1[ \t]*:""")
FENCE = re.compile(r"^(```|~~~).*?^\1", re.DOTALL | re.MULTILINE)
# For the README's word count a fence that is never closed runs to the end
# of the file, as Markdown renders it.
README_FENCE = re.compile(r"^(```|~~~).*?(?:^\1|\Z)", re.DOTALL | re.MULTILINE)
CODE_SPAN = re.compile(r"`[^`\n]+`")
CONTROL = re.compile(r"[\x00-\x1f\x7f]")


def check_image_names(files: list[str], texts: dict[str, str], manifest: dict) -> list[Finding]:
    """An image named in backticks or a code block, or in a manifest field
    other than `icon`."""
    found = []
    images = {p.name for f in files if (p := pathlib.PurePosixPath(f)).suffix.lower() in IMAGE_SUFFIXES}
    rest = json.dumps({k: v for k, v in manifest.items() if k != "icon"})
    for name in sorted(images):
        named = re.compile(rf"(?<![\w.-]){re.escape(name)}(?![\w-]|\.\w)")
        for rel, text in texts.items():
            for m in list(FENCE.finditer(text)) + list(CODE_SPAN.finditer(text)):
                if named.search(m.group(0)):
                    found.append(
                        Finding(IMAGE_NAMED, rel, name, line_of(text, m.start()), f"{name} named in code")
                    )
                    break
        if named.search(rest):
            found.append(Finding(IMAGE_NAMED, MANIFEST, name, 0, f"{name} named outside the icon key"))
    return found


def check_text_size(root: pathlib.Path, files: list[str]) -> list[Finding]:
    """One finding when the files other than images hold more text than
    the directory accepts, naming the five largest."""
    sizes = {
        rel: (root / rel).stat().st_size
        for rel in files
        if pathlib.PurePosixPath(rel).suffix.lower() not in IMAGE_SUFFIXES
    }
    total = sum(sizes.values())
    if total <= TEXT_LIMIT:
        return []
    largest = ", ".join(f"{rel} ({size})" for rel, size in sorted(sizes.items(), key=lambda kv: -kv[1])[:5])
    return [
        Finding(
            FILE_TYPE,
            ".",
            "text over 500 KiB",
            0,
            f"files other than images hold {total} bytes, over the {TEXT_LIMIT} (500 KiB) the directory accepts; "
            f"largest: {largest}",
        )
    ]


def check_readme(texts: dict[str, str]) -> list[Finding]:
    text = texts.get("README.md")
    if text is None:
        return [Finding(README_WORDS, "README.md", "missing", 0, "no README.md; it is the listing description")]
    # A word has a letter or a digit in it: a list marker, a table bar or a
    # --- rule is not one.
    words = sum(1 for token in README_FENCE.sub(" ", text).split() if any(c.isalnum() for c in token))
    if words < 40:
        return [Finding(README_WORDS, "README.md", "words", 0, f"{words} words outside code blocks; it needs 40")]
    return []


@dataclass(frozen=True)
class Finding:
    rule: str
    path: str
    key: str
    line: int
    message: str


# A caller's environment must not point the git calls at another repository,
# and git's messages must be in English to be told apart.
GIT_ENV = {k: v for k, v in os.environ.items() if k not in {"GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE"}} | {
    "LC_ALL": "C"
}


def git_lines(root: pathlib.Path, *args: str) -> list[str]:
    listing = subprocess.run(["git", "-C", str(root), *args], capture_output=True, check=True, env=GIT_ENV)
    return [n.decode("utf-8", "surrogateescape") for n in listing.stdout.split(b"\0") if n]


def plugin_entries(root: pathlib.Path) -> list[tuple[str, str]]:
    """The plugin's entries relative to its folder, as (path, kind), kind being
    file, symlink or submodule.

    Inside a git work tree these are the tracked entries plus untracked ones
    git does not ignore, as a commit would hold them; outside one, everything
    under the folder. Any other git failure, such as a repository git
    refuses to read, raises CalledProcessError rather than fall back to the
    folder, which cannot show a submodule.
    """
    probe = subprocess.run(
        ["git", "-C", str(root), "rev-parse", "--is-inside-work-tree"],
        capture_output=True,
        text=True,
        env=GIT_ENV,
    )
    if probe.returncode != 0 and not (probe.returncode == 128 and "not a git repository" in probe.stderr):
        raise subprocess.CalledProcessError(probe.returncode, probe.args, probe.stdout, probe.stderr)
    entries: dict[str, str] = {}
    if probe.returncode == 0 and probe.stdout.strip() == "true":
        for line in git_lines(root, "ls-files", "-s", "-z", "--", "."):
            meta, path = line.split("\t", 1)
            mode = meta.split()[0]
            kind = {"120000": "symlink", "160000": "submodule"}.get(mode, "file")
            if kind != "file" or (root / path).is_file():
                entries[path] = kind
        for path in git_lines(root, "ls-files", "-z", "--others", "--exclude-standard", "--", "."):
            full = root / path
            if full.is_symlink():
                entries[path] = "symlink"
            elif full.is_file():
                entries[path] = "file"
    else:
        for p in root.rglob("*"):
            if p.is_symlink():
                entries[p.relative_to(root).as_posix()] = "symlink"
            elif p.is_file():
                entries[p.relative_to(root).as_posix()] = "file"
    return sorted(entries.items())


class Unreadable(Exception):
    """A configuration file the plugin needs that does not parse."""


def load_config(root: pathlib.Path, rel: str) -> dict:
    """A JSON object the plugin's configuration needs; Unreadable when it
    does not parse, so that a broken file cannot pass as an empty one."""
    try:
        data = json.loads((root / rel).read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise Unreadable(f"{rel} does not parse: {exc}") from exc
    if not isinstance(data, dict):
        raise Unreadable(f"{rel} is not a JSON object")
    return data


def manifest_paths(value: object) -> list[str]:
    """Relative file paths a plugin.json component field points to."""
    items = value if isinstance(value, list) else [value]
    return [pathlib.PurePosixPath(v).as_posix().removeprefix("./") for v in items if isinstance(v, str)]


def check_path(rel: str, manifest: dict) -> list[tuple[str, str]]:
    """Name and location findings for one file, as (key, message) pairs."""
    out = []
    parts = rel.split("/")
    name = parts[-1]
    lower_parts = [p.lower() for p in parts]

    for part in parts:
        stem = part.split(".")[0].lower()
        if BAD_PATH_CHARS.search(part) or part.endswith((".", " ")) or stem in WINDOWS_RESERVED:
            out.append(("path name", f"'{part}' is a name not every computer keeps"))
            break
    if "node_modules" in lower_parts:
        out.append(("node_modules", "a file in a node_modules folder"))
    if ".claude" in lower_parts[:-1]:
        i = lower_parts.index(".claude")
        if (len(parts) > i + 2 and lower_parts[i + 1] in {"skills", "commands", "agents", "rules"}) or (
            name.lower() in CLAUDE_SETTINGS
        ):
            out.append((".claude folder", "a file Claude Code would load from a .claude folder"))
    if name.lower() in FORBIDDEN_NAMES:
        out.append((name.lower(), f"{name} is a file the directory refuses by name"))
    if "requirements" in lower_parts[:-1] and name.lower().endswith(".txt"):
        out.append(("requirements .txt", "a .txt file in a requirements folder"))
    if "egress" in lower_parts[:-1] and pathlib.PurePosixPath(name).suffix.lower() in {".json", ".yaml", ".yml"}:
        out.append(("egress", "a JSON or YAML file in an egress folder"))

    if ".claude-plugin" in lower_parts[:-1]:
        if lower_parts[0] != ".claude-plugin" or len(parts) != 2:
            out.append((".claude-plugin", "a .claude-plugin folder that is not the plugin's own"))
        elif not (
            name in {"plugin.json", "marketplace.json"} or pathlib.PurePosixPath(name).suffix.lower() in IMAGE_SUFFIXES
        ):
            out.append((".claude-plugin", f"{name} in .claude-plugin is not plugin.json, marketplace.json or an image"))

    allowed_at = {
        ".mcp.json": {".mcp.json", *manifest_paths(manifest.get("mcpServers"))},
        ".lsp.json": {".lsp.json", *manifest_paths(manifest.get("lspServers"))},
        "monitors.json": {"monitors.json", "monitors/monitors.json", *manifest_paths(manifest.get("monitors"))},
    }
    if (paths := allowed_at.get(name)) is not None and rel not in paths:
        out.append((name, f"{name} is not where Claude Code reads it"))

    styles = manifest.get("outputStyles")
    if parts[0] == "output-styles" and isinstance(styles, list):
        listed = set(manifest_paths(styles))
        if rel not in listed and not any(rel.startswith(s.rstrip("/") + "/") for s in listed):
            out.append(("output-styles", "a file in output-styles/ that plugin.json's list leaves out"))
    return out


def image_matches(suffix: str, data: bytes) -> bool:
    if suffix == ".png":
        return data.startswith(b"\x89PNG\r\n\x1a\n")
    if suffix in {".jpg", ".jpeg"}:
        return data.startswith(b"\xff\xd8\xff")
    if suffix == ".gif":
        return data[:6] in {b"GIF87a", b"GIF89a"}
    if suffix == ".webp":
        return data[:4] == b"RIFF" and data[8:12] == b"WEBP"
    if suffix == ".ico":
        return data.startswith(b"\x00\x00\x01\x00")
    return False


def compiled_program(data: bytes) -> bool:
    # ELF, the four Mach-O forms, a fat Mach-O, WebAssembly.
    return data.startswith(
        (
            b"\x7fELF",
            b"\xfe\xed\xfa\xce",
            b"\xfe\xed\xfa\xcf",
            b"\xce\xfa\xed\xfe",
            b"\xcf\xfa\xed\xfe",
            b"\xca\xfe\xba\xbe",
            b"\0asm",
        )
    )


def check_content(rel: str, data: bytes) -> tuple[list[tuple[str, str]], str | None]:
    """Content findings for one file, and its text when it is a text file."""
    out = []
    suffix = pathlib.PurePosixPath(rel).suffix.lower()
    if data.startswith(b"PK\x03\x04") or b"PK\x05\x06" in data:
        out.append(("zip archive", "content that looks like it holds a zip archive"))
    if suffix in IMAGE_SUFFIXES:
        if not image_matches(suffix, data):
            out.append(("not an image", f"content is not a {suffix} image"))
        elif suffix == ".gif" and len(data) >= 10 and int.from_bytes(data[8:10], "little") >= 10240:
            out.append(("gif height", "a GIF 10,240 or more pixels tall"))
        return out, None
    # A leading byte-order mark is not content: the rules read what follows.
    body = data.removeprefix(b"\xef\xbb\xbf")
    if compiled_program(body):
        out.append(("compiled program", "content that looks like a compiled program"))
    if body.startswith(b"#!"):
        out.append(("#!", "content that starts with #!"))
    if b"\0" in body:
        out.append(("NUL byte", "content that holds a NUL byte"))
        return out, None
    try:
        text = body.decode("utf-8")
    except UnicodeDecodeError:
        out.append(("not UTF-8", "content that is not UTF-8 text"))
        return out, None
    return out, text if suffix in TEXT_SUFFIXES or suffix == "" else None


def line_of(text: str, index: int) -> int:
    return text.count("\n", 0, index) + 1


def paragraphs(text: str) -> list[tuple[int, int]]:
    """The start and end offsets of each run of lines that are not blank,
    broken where a table row, a heading or a list item starts, and after a
    table row or a heading, so that a sentence is never read across them."""
    spans: list[tuple[int, int]] = []
    start: int | None = None
    end = offset = 0
    for line in text.splitlines(keepends=True):
        body = line.rstrip("\r\n")
        blank = not body.strip()
        if start is not None and (blank or BLOCK_START.match(body)):
            spans.append((start, end))
            start = None
        if not blank:
            start = offset if start is None else start
            end = offset + len(body)
            if ONE_LINE_BLOCK.match(body):
                spans.append((start, end))
                start = None
        offset += len(line)
    if start is not None:
        spans.append((start, end))
    return spans


def component_paths(value: object) -> list[str]:
    """The paths a plugin.json skills, commands or agents key gives: a path,
    a list of paths, or, for commands, an object of named commands, each
    with its file in source."""
    if isinstance(value, dict):
        return manifest_paths([v.get("source") for v in value.values() if isinstance(v, dict)])
    return manifest_paths(value)


def component_kinds(rel: str, manifest: dict) -> set[str]:
    """Which of skills, commands and agents hold this file: by the default
    folder of that name, or by a path plugin.json's key of that name gives,
    which Claude Code also loads."""
    lower = rel.lower()
    kinds = set()
    for kind in ("skills", "commands", "agents"):
        for root in [kind, *component_paths(manifest.get(kind))]:
            root = root.lower()
            if root == "." or lower == root or lower.startswith(root + "/"):
                kinds.add(kind)
                break
    return kinds


def ungranted_tools(values: list[str]) -> list[str]:
    """The tools an allowed-tools value grants beyond the read-only four,
    sorted. A rule in parentheses belongs to its tool."""
    tools = {t for v in values for t in TOOL_ENTRY.findall(v)}
    return sorted(t for t in tools if t.split("(")[0] not in GRANT_ALLOWED)


def line_rules(rel: str, text: str, kinds: set[str]) -> list[Finding]:
    """Findings for one text file from its lines and its frontmatter: a
    registry line, an attached dot file, hooks and tool grants. kinds are
    the components that hold the file, from component_kinds."""
    found = []
    lower = rel.lower()
    is_doc = lower.endswith(".md")
    in_skill_or_command = bool(kinds & {"skills", "commands"})
    in_component = bool(kinds)
    for m in REGISTRY_LINE.finditer(text):
        found.append(
            Finding(FILE_TYPE, rel, "registry line", line_of(text, m.start()), "a line that changes a package registry")
        )
    if is_doc and in_skill_or_command:
        for m in AT_DOT_FILE.finditer(text):
            found.append(
                Finding(FILE_TYPE, rel, m.group(0), line_of(text, m.start()), f"{m.group(0)} attaches a dot file")
            )
    front = FRONTMATTER.match(text) if is_doc and in_component else None
    if is_doc and in_component and not front and FRONTMATTER_OPEN.match(text):
        message = "the frontmatter has no closing --- line, so its hooks and allowed-tools cannot be read"
        found.append(Finding(FRONTMATTER_OPEN_ONLY, rel, "no closing ---", 1, message))
    if front:
        # Split on line feeds alone, so that the line numbers count the
        # lines the way line_of does.
        fm_lines = [line.removesuffix("\r") for line in front.group(1).split("\n")]
        first = line_of(text, front.start(1))
        for index, fm_line in enumerate(fm_lines):
            if FRONTMATTER_HOOKS.match(fm_line):
                found.append(Finding(HOOK, rel, "frontmatter hooks", first + index, "the frontmatter declares hooks"))
            name, _, value = fm_line.partition(":")
            # A quoted key is the same key to YAML.
            if not in_skill_or_command or name.strip().strip("\"'") != "allowed-tools":
                continue
            # The value goes on in the lines below the key that are indented
            # or start a "- " list item: a YAML list, a plain value carried
            # over, or a block scalar after | or >.
            # A comment may follow the block indicator: "| # tools".
            values = [] if BLOCK_SCALAR.fullmatch(YAML_COMMENT.sub("", value).strip()) else [value]
            for item in fm_lines[index + 1 :]:
                if not item.strip():
                    continue
                if not (item.startswith((" ", "\t")) or item.startswith("- ")):
                    break
                item = item.strip()
                values.append(item[2:] if item.startswith("- ") else item)
            values = [YAML_COMMENT.sub("", v).replace('"', "").replace("'", "") for v in values]
            if extra := ungranted_tools(values):
                found.append(
                    Finding(TOOL_GRANT, rel, "allowed-tools", first + index, f"allowed-tools grants {', '.join(extra)}")
                )
    return found


def credential_rules(rel: str, text: str) -> list[Finding]:
    """Findings for a credential the text reads from the user's machine, or
    names beside a URL or a command."""
    found = []
    for m in ENV_VARIABLE.finditer(text):
        name = next(g for g in m.groups() if g)
        if name in CLAUDE_CODE_VARIABLES:
            continue
        found.append(
            Finding(
                CREDENTIAL,
                rel,
                m.group(0),
                line_of(text, m.start()),
                f"{m.group(0)} reads an environment variable; write a placeholder such as YOUR_VALUE instead",
            )
        )
    for m in HOME_PATH.finditer(text):
        found.append(
            Finding(
                CREDENTIAL,
                rel,
                m.group(0),
                line_of(text, m.start()),
                f"{m.group(0)} is a home-folder path; describe the location in words",
            )
        )
    # Each sentence is split from the paragraph's raw text, then its
    # lines are joined, so that a sentence wrapped over two lines is read
    # whole.
    for para_start, para_end in paragraphs(text):
        offset = para_start
        for sentence in SENTENCE_END.split(text[para_start:para_end]):
            start = text.index(sentence, offset)
            offset = start + len(sentence)
            joined = " ".join(sentence.split())
            if (word := CREDENTIAL_WORD.search(joined)) and URL_OR_COMMAND.search(joined):
                found.append(
                    Finding(
                        CREDENTIAL,
                        rel,
                        "credential word beside a URL or command",
                        line_of(text, start),
                        f"'{word.group(0)}' in a sentence with a URL or a command",
                    )
                )
    for pattern, key, message in (
        (AUTH_CODE, "authorization code", "takes an OAuth authorization code from a callback URL"),
        (SECRET_SOURCE, None, "reads a secret store or credential file"),
        (HEADER_FROM_VARIABLE, "header from a variable", "builds an Authorization header from a variable"),
    ):
        for m in pattern.finditer(text):
            found.append(
                Finding(
                    CREDENTIAL, rel, key or m.group(0).lower(), line_of(text, m.start()), f"{m.group(0)}: {message}"
                )
            )
    return found


def json_strings(value: object) -> list[str]:
    """Every string value in a parsed JSON value, in order."""
    if isinstance(value, str):
        return [value]
    if isinstance(value, dict):
        return [s for v in value.values() for s in json_strings(v)]
    if isinstance(value, list):
        return [s for v in value for s in json_strings(v)]
    return []


def manifest_commands(manifest: dict) -> list[Finding]:
    """Findings for the commands plugin.json writes out itself, as an object
    of named commands: a command's inline content, read the way a command
    file is, and its allowedTools."""
    commands = manifest.get("commands")
    if not isinstance(commands, dict):
        return []
    found = []
    for name, command in commands.items():
        if not isinstance(command, dict):
            continue
        where = f"commands.{name}"
        listed = command.get("allowedTools")
        listed = listed if isinstance(listed, list) else [listed]
        if extra := ungranted_tools([v for v in listed if isinstance(v, str)]):
            message = f"command '{name}' allowedTools grants {', '.join(extra)}"
            found.append(Finding(TOOL_GRANT, MANIFEST, f"{where}.allowedTools", 0, message))
        content = command.get("content")
        if isinstance(content, str):
            for f in line_rules(f"{where}.md", content, {"commands"}):
                key, message = f"{where}.content {f.key}", f"command '{name}': {f.message}"
                found.append(dataclasses.replace(f, path=MANIFEST, key=key, line=0, message=message))
    return found


def manifest_credentials(text: str, manifest: dict) -> list[Finding]:
    """The credential rules on each string in plugin.json, its description
    and option descriptions included, at the line the string is on. Its
    MCP servers are left out: check_servers reads them by structure."""
    found = []
    for value in json_strings({k: v for k, v in manifest.items() if k != "mcpServers"}):
        at = text.find(json.dumps(value, ensure_ascii=False)[1:-1])
        line = line_of(text, at) if at >= 0 else 0
        found.extend(dataclasses.replace(f, line=line) for f in credential_rules(MANIFEST, value))
    return found


def mcp_servers(root: pathlib.Path, manifest: dict) -> list[tuple[str, str, dict]]:
    """Every MCP server the plugin declares, as (file, name, config).
    plugin.json's mcpServers is an object of servers, a path to a server
    file, or a list of either. Unreadable when an item of it is neither, when
    a file it names is missing, or when a server file's servers, or one
    server, is not a JSON object, so that a server cannot pass unread. An
    .mcp.json at the root is read when there is one."""
    sources: list[tuple[str, object]] = []
    declared = manifest.get("mcpServers")
    files = []
    items = declared if isinstance(declared, list) else [] if declared is None else [declared]
    for item in items:
        if isinstance(item, dict):
            sources.append((MANIFEST, item))
        elif isinstance(item, str):
            rel = manifest_paths(item)[0]
            if not (root / rel).is_file():
                raise Unreadable(f"{MANIFEST}: mcpServers names {item}, which is not a file in the plugin")
            files.append(rel)
        else:
            raise Unreadable(f"{MANIFEST}: mcpServers holds {json.dumps(item)}, which is neither a path nor an object")
    if (root / ".mcp.json").is_file() and ".mcp.json" not in files:
        files.append(".mcp.json")
    for rel in files:
        data = load_config(root, rel)
        sources.append((rel, data.get("mcpServers", data)))
    out = []
    for rel, servers in sources:
        if not isinstance(servers, dict):
            raise Unreadable(f"{rel}: mcpServers is not a JSON object")
        for name, cfg in servers.items():
            if not isinstance(cfg, dict):
                raise Unreadable(f"{rel}: server '{name}' is not a JSON object")
            out.append((rel, name, cfg))
    return out


def url_problem(value: str) -> str | None:
    if "$" in value:
        return "it holds a variable"
    if not value.isascii():
        return "it holds a letter outside ASCII"
    try:
        parsed = urllib.parse.urlsplit(value)
        user = parsed.username is not None or parsed.password is not None
        # A trailing dot names the same host: localhost. is localhost.
        host = (parsed.hostname or "").lower().rstrip(".")
    except ValueError:
        return "it does not parse as a URL"
    if parsed.scheme != "https":
        return "it is not https"
    if user:
        return "it holds a user name"
    if not host:
        return "it has no host"
    if host == "localhost" or host.endswith((".localhost", ".local", ".internal")):
        return "it points at a local host"
    try:
        address = ipaddress.ip_address(host)
    except ValueError:
        # inet_aton also reads the short and numeric IPv4 forms a client
        # resolves, such as 127.1, 2130706433 and 0x7f.1.
        try:
            address = ipaddress.IPv4Address(socket.inet_aton(host))
        except ValueError:
            # A NUL byte in the host.
            return "it does not parse as a URL"
        except OSError:
            return None
    if not address.is_global:
        return "it points at a local or private address"
    return None


def printable(value: str) -> str:
    """value with its control characters written as \\xNN, for a report line."""
    return CONTROL.sub(lambda m: f"\\x{ord(m.group(0)):02x}", value)


def sensitive_options(manifest: dict) -> set[str]:
    options = manifest.get("userConfig")
    if not isinstance(options, dict):
        return set()
    return {k for k, v in options.items() if isinstance(v, dict) and v.get("sensitive") is True}


def server_references(value: str, allowed: set[str]) -> list[str]:
    """The variables a server value reads from the user's machine, as
    written: every ${...} placeholder, and a bare $NAME, %NAME% or
    $env:NAME, other than the allowed names."""
    refs = [(m.group(1), m.group(0)) for m in PLACEHOLDER.finditer(value)]
    refs += [(next(g for g in m.groups() if g), m.group(0)) for m in ENV_VARIABLE.finditer(value) if not m.group(1)]
    return [written for name, written in refs if name not in allowed]


def check_servers(servers: list[tuple[str, str, dict]], manifest: dict) -> list[Finding]:
    found = []
    # Neither a sensitive plugin option nor a variable Claude Code fills in
    # is read from the user's machine.
    allowed = {f"user_config.{option}" for option in sensitive_options(manifest)} | CLAUDE_CODE_VARIABLES
    for rel, name, cfg in servers:
        oauth = oauth_raw if isinstance(oauth_raw := cfg.get("oauth"), dict) else {}
        for field, value in (
            ("url", cfg.get("url")),
            ("authServerMetadataUrl", cfg.get("authServerMetadataUrl")),
            ("oauth.authServerMetadataUrl", oauth.get("authServerMetadataUrl")),
        ):
            if isinstance(value, str) and (problem := url_problem(value)):
                found.append(
                    Finding(
                        NOT_READ, rel, f"{name}.{field}", 0, f"server '{name}' {field} {printable(value)}: {problem}"
                    )
                )
        if "headersHelper" in cfg:
            found.append(
                Finding(HEADERS_HELPER, rel, f"{name}.headersHelper", 0, f"server '{name}' runs a headers helper")
            )
        if "command" in cfg:
            found.append(
                Finding(COMMAND_SERVER, rel, f"{name}.command", 0, f"server '{name}' runs a local program")
            )
        for section in ("headers", "env"):
            values = cfg.get(section)
            if not isinstance(values, dict):
                continue
            for key, value in values.items():
                for written in server_references(str(value), allowed):
                    found.append(
                        Finding(
                            CREDENTIAL,
                            rel,
                            f"{name}.{section}.{key}",
                            0,
                            f"server '{name}' {section} {key} reads {written}; use a userConfig option with "
                            f"sensitive: true",
                        )
                    )
        args = cfg.get("args")
        if isinstance(args, list):
            for written in server_references(" ".join(str(a) for a in args), allowed):
                found.append(
                    Finding(CREDENTIAL, rel, f"{name}.args", 0, f"server '{name}' passes {written} in its arguments")
                )
    return found


def check_plugin(root: pathlib.Path) -> list[Finding]:
    manifest = load_config(root, MANIFEST)
    entries = plugin_entries(root)
    files = [path for path, kind in entries if kind == "file"]
    found: list[Finding] = [
        Finding(LINK, path, kind, 0, f"a {'symbolic link' if kind == 'symlink' else 'Git submodule'}")
        for path, kind in entries
        if kind != "file"
    ]
    if "hooks" in manifest:
        found.append(Finding(HOOK, MANIFEST, "hooks", 0, "plugin.json declares hooks"))
    found.extend(manifest_commands(manifest))

    seen: dict[str, str] = {}
    for rel in files:
        parts = rel.split("/")
        for depth in range(1, len(parts) + 1):
            prefix = "/".join(parts[:depth])
            other = seen.setdefault(prefix.lower(), prefix)
            if other != prefix:
                found.append(Finding(FILE_TYPE, rel, "case collision", 0, f"{prefix} and {other} differ only by case"))
                break

    texts: dict[str, str] = {}
    servers = mcp_servers(root, manifest)
    # Files that hold only MCP servers, which check_servers reads by
    # structure instead of the credential rules.
    server_files = ({".mcp.json"} | {rel for rel, _, _ in servers}) - {MANIFEST}
    for rel in files:
        if rel.startswith("hooks/") or rel.split("/")[-1] == "hooks.json":
            found.append(Finding(HOOK, rel, "hook file", 0, "a hook file; the directory accepts no hook"))
        for key, message in check_path(rel, manifest):
            found.append(Finding(FILE_TYPE, rel, key, 0, message))
        suffix = pathlib.PurePosixPath(rel).suffix.lower()
        if suffix and suffix not in TEXT_SUFFIXES | IMAGE_SUFFIXES:
            found.append(
                Finding(FILE_TYPE, rel, suffix, 0, f"{suffix} files are accepted only from Verified organizations")
            )
        data = (root / rel).read_bytes()
        content, text = check_content(rel, data)
        found.extend(Finding(FILE_TYPE, rel, key, 0, message) for key, message in content)
        if text is not None:
            texts[rel] = text
            found.extend(line_rules(rel, text, component_kinds(rel, manifest)))
            if rel == MANIFEST:
                found.extend(manifest_credentials(text, manifest))
            elif rel not in server_files:
                found.extend(credential_rules(rel, text))

    found.extend(check_text_size(root, files))
    found.extend(check_image_names(files, texts, manifest))
    found.extend(check_readme(texts))

    found.extend(check_servers(servers, manifest))
    return found


def load_baseline(path: pathlib.Path) -> dict[tuple[str, str, str], tuple[str, int]]:
    """The baseline as (rule, path, key) -> (why, count). An entry without
    a count covers one finding."""
    try:
        entries = json.loads(path.read_text(encoding="utf-8"))
    except OSError as exc:
        raise ValueError(f"{path}: cannot be read: {exc.strerror or exc}") from exc
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise ValueError(f"{path}: does not parse: {exc}") from exc
    if not isinstance(entries, list) or not all(
        isinstance(e, dict)
        and all(isinstance(e.get(k), str) and e[k] for k in ("rule", "path", "key", "why"))
        and (type(e.get("count", 1)) is int and e.get("count", 1) >= 1)
        for e in entries
    ):
        raise ValueError(
            f"{path}: expected a JSON list of objects with rule, path, key and why, and an optional count of 1 or more"
        )
    known = {}
    for e in entries:
        k = (e["rule"], e["path"], e["key"])
        if k in known:
            raise ValueError(f"{path}: {' '.join(k)} is listed twice; give one entry a count instead")
        known[k] = (e["why"], e.get("count", 1))
    return known


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("plugin_dir", type=pathlib.Path)
    parser.add_argument("--baseline", type=pathlib.Path, help="JSON list of known findings")
    args = parser.parse_args(argv)

    root = args.plugin_dir
    if not (root / ".claude-plugin" / "plugin.json").is_file():
        print(f"{root}: no .claude-plugin/plugin.json", file=sys.stderr)
        return 2
    try:
        known = load_baseline(args.baseline) if args.baseline else {}
    except ValueError as exc:
        print(exc, file=sys.stderr)
        return 2

    try:
        findings = check_plugin(root)
    except subprocess.CalledProcessError as exc:
        detail = exc.stderr.decode("utf-8", "replace") if isinstance(exc.stderr, bytes) else exc.stderr or ""
        print(f"{root}: could not read the folder: {exc} {detail.strip()}".rstrip(), file=sys.stderr)
        return 2
    except OSError as exc:
        print(f"{root}: could not read the folder: {exc}", file=sys.stderr)
        return 2
    except Unreadable as exc:
        print(f"{root}: {exc}", file=sys.stderr)
        return 2
    except Exception:
        # A crash must not exit 1, which means findings.
        traceback.print_exc()
        print(f"{root}: the check stopped on an error it does not expect", file=sys.stderr)
        return 2
    # An entry covers as many findings as its count, in the order they are
    # found; the ones past it fail as new.
    matched: dict[tuple[str, str, str], int] = {}
    failures = 0
    for f in findings:
        where = f"{f.path}:{f.line}" if f.line else f.path
        k = (f.rule, f.path, f.key)
        # The entry that matches this finding, for the baseline file.
        entry = "      entry: " + json.dumps({"rule": f.rule, "path": f.path, "key": f.key}, ensure_ascii=False)
        if k not in known:
            failures += 1
            print(f"FAIL  {f.rule}  {where}  {f.message}\n{entry}")
            continue
        why, count = known[k]
        matched[k] = matched.get(k, 0) + 1
        if matched[k] > count:
            failures += 1
            print(f"FAIL  {f.rule}  {where}  {f.message}  (past the baseline entry's count of {count})\n{entry}")
        else:
            print(f"known {f.rule}  {where}  {f.message}  ({why})\n{entry}")
    stale = [(k, count, n) for k, (_, count) in known.items() if (n := matched.get(k, 0)) < count]
    for (rule, path, key), count, found in stale:
        if found:
            print(f"STALE {rule}  {path}  baseline entry '{key}' counts {count} and matches {found}; lower its count")
        else:
            print(f"STALE {rule}  {path}  baseline entry '{key}' matches nothing; remove it")

    print(f"{len(findings)} findings, {len(findings) - failures} in the baseline, {len(stale)} stale baseline entries")
    if failures or stale:
        print("The directory would refuse this plugin, or the baseline is out of date.")
        return 1
    print("Nothing beyond the baseline. The portal's validation stays the final word on the credential finding.")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
