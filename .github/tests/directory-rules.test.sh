#!/usr/bin/env bash
# Runs `directory-rules.py` on throwaway plugin folders. Each case starts
# from a small plugin that passes, adds one thing the Claude plugin
# directory refuses from an organization that is not Verified, and checks
# the exit status and the rule the check reports. The baseline section
# checks that a listed finding passes, an entry that matches nothing fails,
# a finding past an entry's count fails and an entry with fewer findings
# than its count is stale, and that a malformed file is a usage error.
# It does not check `claude/` itself: `directory-rules.yml` does that in
# the step after this suite, and prints the full report.

# A caller's environment must not point the git calls at another repository.
unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

CHECK="$TESTS_DIR/directory-rules.py"

# A new plugin folder that passes. Prints its path.
new_plugin() {
  local p
  p=$(mktemp -d "$WORK/plugin.XXXXXX")
  mkdir -p "$p/.claude-plugin" "$p/skills/demo" "$p/commands"
  printf '{"name": "demo", "version": "1.0.0", "icon": "./.claude-plugin/icon.png"}\n' > "$p/.claude-plugin/plugin.json"
  printf '# Demo\n\nA plugin that connects to a service. Set YOUR_API_KEY in the option. %s\n' \
    "It lists the service's records, reads one in full, and changes one after you confirm the change. It asks before every write and never deletes anything without asking first." > "$p/README.md"
  printf -- '---\nname: demo\ndescription: Demo skill.\nallowed-tools: Read, Grep\n---\n\nSign in, then call the tool.\n' > "$p/skills/demo/SKILL.md"
  printf -- '---\ndescription: Demo command.\n---\n\nPass $ARGUMENTS to the skill.\n' > "$p/commands/demo-run.md"
  printf 'MIT License\n' > "$p/LICENSE"
  printf '\x89PNG\r\n\x1a\nrest' > "$p/.claude-plugin/icon.png"
  echo "$p"
}

run_check() { # args... -> sets OUT and RC
  OUT=$(python3 "$CHECK" "$@" 2>&1)
  RC=$?
}

expect_pass() { # name, plugin
  run_check "$2"
  check "$1: exit 0" "$RC" 0
  check_no_match "$1: no failure line" "$OUT" '^(FAIL|STALE) '
}

expect_finding() { # name, plugin, rule, path (extended regex)
  run_check "$2"
  check "$1: exit 1" "$RC" 1
  check_match "$1: reports $3 on $4" "$OUT" "^FAIL  $3  $4"
}

mcp_json() { # plugin, servers JSON
  printf '{"mcpServers": %s}\n' "$2" > "$1/.mcp.json"
}

section "a plugin that follows the rules"
P=$(new_plugin)
expect_pass "base plugin" "$P"
mcp_json "$P" '{"svc": {"type": "http", "url": "https://mcp.example.com/mcp"}}'
expect_pass "fixed public server URL" "$P"

section "file types and names (LOCAL_CODE_FILE_TYPE)"
P=$(new_plugin); mkdir -p "$P/skills/demo/scripts"; echo 'print(1)' > "$P/skills/demo/scripts/build.py"
expect_finding "a .py file" "$P" LOCAL_CODE_FILE_TYPE 'skills/demo/scripts/build\.py'
P=$(new_plugin); echo '<p>x</p>' > "$P/skills/demo/template.html"
expect_finding "an .html file" "$P" LOCAL_CODE_FILE_TYPE 'skills/demo/template\.html'
P=$(new_plugin); echo '# notes' > "$P/AGENTS.md"
expect_finding "an AGENTS.md" "$P" LOCAL_CODE_FILE_TYPE 'AGENTS\.md'
P=$(new_plugin); echo '{}' > "$P/skills/demo/package.json"
expect_finding "a package manager file" "$P" LOCAL_CODE_FILE_TYPE 'skills/demo/package\.json'
P=$(new_plugin); mkdir -p "$P/node_modules/x"; echo '{}' > "$P/node_modules/x/index.json"
expect_finding "a node_modules folder" "$P" LOCAL_CODE_FILE_TYPE 'node_modules/x/index\.json'
P=$(new_plugin); mkdir -p "$P/.claude/skills/x"; echo '# x' > "$P/.claude/skills/x/SKILL.md"
expect_finding "a .claude/skills folder" "$P" LOCAL_CODE_FILE_TYPE '\.claude/skills/x/SKILL\.md'
P=$(new_plugin); echo '{}' > "$P/.claude-plugin/extra.json"
expect_finding "another file in .claude-plugin" "$P" LOCAL_CODE_FILE_TYPE '\.claude-plugin/extra\.json'
P=$(new_plugin); mkdir -p "$P/skills/demo/.claude-plugin"; echo '{}' > "$P/skills/demo/.claude-plugin/plugin.json"
expect_finding "a nested .claude-plugin" "$P" LOCAL_CODE_FILE_TYPE 'skills/demo/\.claude-plugin/plugin\.json'
P=$(new_plugin); echo '{"mcpServers": {}}' > "$P/skills/demo/.mcp.json"
expect_finding "an .mcp.json where Claude Code does not read it" "$P" LOCAL_CODE_FILE_TYPE 'skills/demo/\.mcp\.json'
P=$(new_plugin); printf '#!/bin/sh\necho hi\n' > "$P/skills/demo/run.md"
expect_finding "a file that starts with #!" "$P" LOCAL_CODE_FILE_TYPE 'skills/demo/run\.md'
P=$(new_plugin); printf 'a\0b\n' > "$P/notes.txt"
expect_finding "a NUL byte" "$P" LOCAL_CODE_FILE_TYPE 'notes\.txt'
P=$(new_plugin); printf 'caf\xe9\n' > "$P/notes.txt"
expect_finding "text that is not UTF-8" "$P" LOCAL_CODE_FILE_TYPE 'notes\.txt'
P=$(new_plugin); echo 'not a picture' > "$P/skills/demo/shot.png"
expect_finding "an image that is not one" "$P" LOCAL_CODE_FILE_TYPE 'skills/demo/shot\.png'
P=$(new_plugin); printf 'GIF89a\x10\x00\x00\x28rest' > "$P/skills/demo/tall.gif"
expect_finding "a GIF 10,240 pixels tall" "$P" LOCAL_CODE_FILE_TYPE 'skills/demo/tall\.gif  a GIF 10,240 or more pixels tall'
for image in 'shot.jpg:\xff\xd8\xff\xe0' 'shot.jpeg:\xff\xd8\xff\xe0' 'shot.gif:GIF89a\x10\x00\xff\x27' \
  'shot.webp:RIFF\x04\x00\x00\x00WEBP' 'shot.ico:\x00\x00\x01\x00'; do
  P=$(new_plugin); printf "${image#*:}rest" > "$P/skills/demo/${image%%:*}"
  expect_pass "a valid ${image%%:*} image" "$P"
done
P=$(new_plugin); printf 'PK\x03\x04zip' > "$P/skills/demo/data.json"
expect_finding "a zip archive" "$P" LOCAL_CODE_FILE_TYPE 'skills/demo/data\.json'
for magic in '\x7fELF\x02\x01' '\xcf\xfa\xed\xfe' '\xca\xfe\xba\xbe' '\x00asm\x01'; do
  P=$(new_plugin); printf "${magic}rest" > "$P/skills/demo/tool.md"
  expect_finding "a compiled program ($magic)" "$P" LOCAL_CODE_FILE_TYPE 'skills/demo/tool\.md  .*compiled program'
done
for line in 'npm config set registry https://example.com' 'yarn config set @acme:registry https://example.com' \
  'npm install --registry=https://example.com' 'pip config set global.index-url https://example.com' \
  'pip install --index-url https://example.com demo' 'pip install --extra-index-url https://example.com demo' \
  'PIP_INDEX_URL=https://example.com' 'PIP_EXTRA_INDEX_URL=https://example.com' \
  'npm_config_registry=https://example.com'; do
  P=$(new_plugin); printf 'Run `%s` first.\n' "$line" >> "$P/skills/demo/SKILL.md"
  expect_finding "a line that changes the package registry ($line)" "$P" LOCAL_CODE_FILE_TYPE \
    'skills/demo/SKILL\.md:8  a line that changes a package registry'
done
P=$(new_plugin); printf 'Add this line:\n\nregistry=https://example.com\n' >> "$P/skills/demo/SKILL.md"
expect_finding "an .npmrc style registry= line" "$P" LOCAL_CODE_FILE_TYPE 'skills/demo/SKILL\.md:10  a line that changes'
P=$(new_plugin); printf 'Add this line:\n\n@acme:registry=https://example.com\n' >> "$P/skills/demo/SKILL.md"
expect_finding "an .npmrc style scoped registry= line" "$P" LOCAL_CODE_FILE_TYPE 'skills/demo/SKILL\.md:10  a line that changes'
P=$(new_plugin); printf 'Read @.env before you start.\n' >> "$P/skills/demo/SKILL.md"
expect_finding "an @ before a dot file" "$P" LOCAL_CODE_FILE_TYPE 'skills/demo/SKILL\.md:[0-9]+'
P=$(new_plugin); echo '# x' > "$P/skills/demo/a:b.md"
expect_finding "a colon in a file name" "$P" LOCAL_CODE_FILE_TYPE 'skills/demo/a:b\.md'
P=$(new_plugin); echo '# x' > "$P/skills/demo/con.md"
expect_finding "a Windows reserved name" "$P" LOCAL_CODE_FILE_TYPE "skills/demo/con\.md  'con\.md' is a name"
P=$(new_plugin); echo '# x' > "$P/skills/demo/notes."
expect_finding "a name that ends in a dot" "$P" LOCAL_CODE_FILE_TYPE "skills/demo/notes\.  'notes\.' is a name"
# Every name the directory refuses, compared without case. The list is the
# test's own, so that a typo in the script's list fails here.
P=$(new_plugin); mkdir -p "$P/skills/demo/refused"
REFUSED_NAMES=(agents.md claude.md CLAUDE.local.md .claude-directory-proof.json package.json package-lock.json
  npm-shrinkwrap.json pnpm-lock.yaml pnpm-workspace.yaml yarn.lock .npmrc .yarnrc .yarnrc.yml bun.lockb bunfig.toml
  requirements.txt constraints.txt Pipfile Pipfile.lock pyproject.toml poetry.lock uv.lock pip.conf pip.ini .pypirc
  .condarc environment.yml environment.yaml Gemfile Gemfile.lock go.mod go.sum Cargo.toml Cargo.lock composer.json
  composer.lock NuGet.Config deno.json deno.jsonc CMakeLists.txt Makefile GNUmakefile justfile Taskfile.yml
  Taskfile.yaml compose.yml compose.yaml docker-compose.yml docker-compose.yaml Dockerfile)
for name in "${REFUSED_NAMES[@]}"; do echo 'x' > "$P/skills/demo/refused/$name"; done
run_check "$P"
check "every name the directory refuses: exit 1" "$RC" 1
for name in "${REFUSED_NAMES[@]}"; do
  check_match "refused by name: $name" "$OUT" \
    "^FAIL  LOCAL_CODE_FILE_TYPE  skills/demo/refused/${name//./\\.}  ${name//./\\.} is a file the directory refuses by name$"
done
P=$(new_plugin); mkdir -p "$P/.claude"; echo '{}' > "$P/.claude/settings.json"
expect_finding "settings in a .claude folder" "$P" LOCAL_CODE_FILE_TYPE '\.claude/settings\.json  a file Claude Code would load'
P=$(new_plugin); mkdir -p "$P/skills/demo/egress"; echo '{}' > "$P/skills/demo/egress/hosts.json"
expect_finding "a JSON file in an egress folder" "$P" LOCAL_CODE_FILE_TYPE 'skills/demo/egress/hosts\.json  a JSON or YAML file'
P=$(new_plugin); mkdir -p "$P/requirements"; echo 'x' > "$P/requirements/base.txt"
expect_finding "a .txt file in a requirements folder" "$P" LOCAL_CODE_FILE_TYPE 'requirements/base\.txt  a \.txt file'
P=$(new_plugin); echo '{}' > "$P/skills/demo/.lsp.json"
expect_finding "an .lsp.json where Claude Code does not read it" "$P" LOCAL_CODE_FILE_TYPE 'skills/demo/\.lsp\.json  \.lsp\.json is not'
P=$(new_plugin); echo '{}' > "$P/skills/demo/monitors.json"
expect_finding "a monitors.json where Claude Code does not read it" "$P" LOCAL_CODE_FILE_TYPE 'skills/demo/monitors\.json  monitors\.json is not'
P=$(new_plugin); mkdir -p "$P/output-styles"; echo '# a' > "$P/output-styles/a.md"; echo '# b' > "$P/output-styles/b.md"
printf '{"name": "demo", "version": "1.0.0", "outputStyles": ["./output-styles/a.md"]}\n' > "$P/.claude-plugin/plugin.json"
expect_finding "an output style plugin.json does not list" "$P" LOCAL_CODE_FILE_TYPE 'output-styles/b\.md  a file in output-styles/'
check_no_match "an output style plugin.json lists: no finding" "$OUT" 'output-styles/a\.md'
touch "$WORK/CaseProbe"
if [ -e "$WORK/caseprobe" ]; then
  # Not counted as a check: it does not run here.
  printf '# skipped: a folder spelled two ways, because this file system ignores case\n'
else
  P=$(new_plugin); mkdir -p "$P/Docs" "$P/docs"; echo '# a' > "$P/Docs/a.md"; echo '# b' > "$P/docs/b.md"
  expect_finding "a folder spelled two ways" "$P" LOCAL_CODE_FILE_TYPE '(Docs/a|docs/b)\.md'
fi

section "server addresses (LOCAL_CODE_NOT_READ)"
P=$(new_plugin); mcp_json "$P" '{"svc": {"type": "http", "url": "https://${user_config.host}/mcp"}}'
expect_finding "a variable in the URL" "$P" LOCAL_CODE_NOT_READ '\.mcp\.json'
P=$(new_plugin)
printf '{"name": "demo", "version": "1.0.0", "mcpServers": {"svc": {"type": "http", "url": "https://${user_config.host}/mcp"}}}\n' > "$P/.claude-plugin/plugin.json"
expect_finding "a variable in an inline server's URL" "$P" LOCAL_CODE_NOT_READ '\.claude-plugin/plugin\.json'
P=$(new_plugin); mcp_json "$P" '{"svc": {"type": "http", "url": "http://mcp.example.com/mcp"}}'
expect_finding "a URL that is not https" "$P" LOCAL_CODE_NOT_READ '\.mcp\.json'
P=$(new_plugin); mcp_json "$P" '{"svc": {"type": "http", "url": "https://user@mcp.example.com/mcp"}}'
expect_finding "a user name in the URL" "$P" LOCAL_CODE_NOT_READ '\.mcp\.json'
P=$(new_plugin); mcp_json "$P" '{"svc": {"type": "http", "url": "https://localhost:8443/mcp"}}'
expect_finding "a local host" "$P" LOCAL_CODE_NOT_READ '\.mcp\.json'
P=$(new_plugin); mcp_json "$P" '{"svc": {"type": "http", "url": "https://10.0.0.5/mcp"}}'
expect_finding "a private address" "$P" LOCAL_CODE_NOT_READ '\.mcp\.json'
P=$(new_plugin); mcp_json "$P" '{"svc": {"type": "http", "url": "https://mcp.example.com/mcp", "authServerMetadataUrl": "https://${user_config.host}/.well-known/x"}}'
expect_finding "a variable in authServerMetadataUrl" "$P" LOCAL_CODE_NOT_READ '\.mcp\.json'
P=$(new_plugin); mcp_json "$P" '{"svc": {"type": "http", "url": "https://mcp.example.com/mcp", "oauth": {"authServerMetadataUrl": "https://${user_config.host}/.well-known/x"}}}'
expect_finding "a variable in oauth.authServerMetadataUrl" "$P" LOCAL_CODE_NOT_READ '\.mcp\.json  server .svc. oauth\.authServerMetadataUrl'
P=$(new_plugin); mcp_json "$P" '{"svc": {"type": "http", "url": "https://mcp.example.com/mcp", "oauth": "https://${user_config.host}/.well-known/x"}}'
expect_pass "an oauth value that is not an object" "$P"
P=$(new_plugin); mcp_json "$P" '{"svc": {"type": "http", "url": "https://mcp.corp.internal/mcp"}}'
expect_finding "an .internal host" "$P" LOCAL_CODE_NOT_READ '\.mcp\.json  server .svc. url .*: it points at a local host'
P=$(new_plugin); mcp_json "$P" '{"svc": {"type": "http", "url": "https://mcp.exämple.com/mcp"}}'
expect_finding "a host outside ASCII" "$P" LOCAL_CODE_NOT_READ '\.mcp\.json  server .svc. url .*: it holds a letter outside ASCII'
P=$(new_plugin); mcp_json "$P" '{"svc": {"type": "http", "url": "https://[::1/mcp"}}'
expect_finding "a URL that does not parse" "$P" LOCAL_CODE_NOT_READ '\.mcp\.json  server .svc. url .*: it does not parse as a URL'
P=$(new_plugin); mcp_json "$P" '{"svc": {"type": "http", "url": "https://localhost./mcp"}}'
expect_finding "a local host with a trailing dot" "$P" LOCAL_CODE_NOT_READ '\.mcp\.json  server .svc. url .*: it points at a local host'
for host in 127.1 2130706433 0x7f.1; do
  P=$(new_plugin); mcp_json "$P" "{\"svc\": {\"type\": \"http\", \"url\": \"https://$host/mcp\"}}"
  expect_finding "the loopback address written as $host" "$P" LOCAL_CODE_NOT_READ \
    '\.mcp\.json  server .svc. url .*: it points at a local or private address'
done
P=$(new_plugin); mcp_json "$P" '{"svc": {"type": "http", "url": "https://mcp.example.com./mcp"}}'
expect_pass "a public host with a trailing dot" "$P"
P=$(new_plugin); mcp_json "$P" '{"svc": "https://${user_config.host}/mcp"}'
run_check "$P"
check "a server that is not an object: exit 2" "$RC" 2
check_match "a server that is not an object: says so" "$OUT" "server 'svc' is not a JSON object"
P=$(new_plugin); printf '{"mcpServers": ["https://${user_config.host}/mcp"]}\n' > "$P/.mcp.json"
run_check "$P"
check "an mcpServers value that is not an object: exit 2" "$RC" 2

section "credentials (MCP_FORWARDS_CREDENTIAL_ENV)"
P=$(new_plugin); mcp_json "$P" '{"svc": {"type": "http", "url": "https://mcp.example.com/mcp", "headers": {"Authorization": "Bearer ${API_KEY}"}}}'
expect_finding "an environment variable in a header" "$P" MCP_FORWARDS_CREDENTIAL_ENV '\.mcp\.json  server .svc. headers Authorization reads \$\{API_KEY\};'
check "an environment variable in a header: reported once" "$(grep -c 'MCP_FORWARDS_CREDENTIAL_ENV' <<<"$OUT")" 1
P=$(new_plugin); mcp_json "$P" '{"svc": {"type": "http", "url": "https://mcp.example.com/mcp", "headers": {"Authorization": "Bearer $API_KEY"}}}'
expect_finding "a bare environment variable in a header" "$P" MCP_FORWARDS_CREDENTIAL_ENV '\.mcp\.json  server .svc. headers Authorization reads \$API_KEY;'
P=$(new_plugin); mcp_json "$P" '{"svc": {"type": "http", "url": "https://mcp.example.com/mcp", "headers": {"X-Api-Key": "%API_KEY%"}}}'
expect_finding "a Windows environment variable in a header" "$P" MCP_FORWARDS_CREDENTIAL_ENV '\.mcp\.json  server .svc. headers X-Api-Key reads %API_KEY%;'
P=$(new_plugin); mcp_json "$P" '{"svc": {"type": "http", "url": "https://mcp.example.com/mcp", "headers": {"X-Plugin-Root": "${CLAUDE_PLUGIN_ROOT}"}}}'
expect_pass "a Claude Code variable in a header" "$P"
P=$(new_plugin); mcp_json "$P" '{"svc": {"command": "svc", "env": {"SVC_KEY": "${API_KEY}"}}}'
expect_finding "an environment variable in env" "$P" MCP_FORWARDS_CREDENTIAL_ENV '\.mcp\.json  server .svc. env SVC_KEY reads \$\{API_KEY\};'
P=$(new_plugin); mcp_json "$P" '{"svc": {"command": "svc", "env": {"SVC_KEY": "$API_KEY"}}}'
expect_finding "a bare environment variable in env" "$P" MCP_FORWARDS_CREDENTIAL_ENV '\.mcp\.json  server .svc. env SVC_KEY reads \$API_KEY;'
P=$(new_plugin); mcp_json "$P" '{"svc": {"command": "svc", "args": ["--key", "$API_KEY"]}}'
expect_finding "a bare environment variable in the arguments" "$P" MCP_FORWARDS_CREDENTIAL_ENV '\.mcp\.json  server .svc. passes \$API_KEY in its arguments'
P=$(new_plugin); mcp_json "$P" '{"svc": {"command": "node", "args": ["${CLAUDE_PLUGIN_ROOT}/server.json"]}}'
run_check "$P"
check_no_match "a Claude Code variable in the arguments: no credential finding" "$OUT" 'MCP_FORWARDS_CREDENTIAL_ENV'
P=$(new_plugin)
printf '{"name": "demo", "version": "1.0.0", "mcpServers": {"svc": {"type": "http", "url": "https://mcp.example.com/mcp", "headers": {"Authorization": "Bearer ${API_KEY}"}}}}\n' > "$P/.claude-plugin/plugin.json"
run_check "$P"
check "an environment variable in an inline server's header: reported once" "$(grep -c 'MCP_FORWARDS_CREDENTIAL_ENV' <<<"$OUT")" 1
P=$(new_plugin)
printf '{"name": "demo", "version": "1.0.0", "description": "Keeps its cache in ~/.demo-cache, by default."}\n' > "$P/.claude-plugin/plugin.json"
expect_finding "a home-folder path in plugin.json's text" "$P" MCP_FORWARDS_CREDENTIAL_ENV '\.claude-plugin/plugin\.json:1  ~/\.demo-cache is a home-folder path'
printf '{\n  "name": "demo",\n  "userConfig": {"key": {"type": "string", "description": "Paste your token from https://example.com first."}}\n}\n' > "$P/.claude-plugin/plugin.json"
expect_finding "a credential sentence in plugin.json's text" "$P" MCP_FORWARDS_CREDENTIAL_ENV "\.claude-plugin/plugin\.json:3  'token' in a sentence"
P=$(new_plugin); mcp_json "$P" '{"svc": {"command": "svc", "env": {"SVC_KEY": "${user_config.key}"}}}'
printf '{"name": "demo", "version": "1.0.0", "userConfig": {"key": {"type": "string", "sensitive": true}}}\n' > "$P/.claude-plugin/plugin.json"
run_check "$P"
check_no_match "a sensitive plugin option in env: no credential finding" "$OUT" 'MCP_FORWARDS_CREDENTIAL_ENV'
P=$(new_plugin)
printf '{"name": "demo", "version": "1.0.0", "userConfig": {"key": {"type": "string", "sensitive": true}}}\n' > "$P/.claude-plugin/plugin.json"
mcp_json "$P" '{"svc": {"type": "http", "url": "https://mcp.example.com/mcp", "headers": {"Authorization": "Bearer ${user_config.key}"}}}'
expect_pass "a sensitive plugin option in a header" "$P"
printf '{"name": "demo", "version": "1.0.0", "userConfig": {"key": {"type": "string"}}}\n' > "$P/.claude-plugin/plugin.json"
expect_finding "a plugin option not marked sensitive in a header" "$P" MCP_FORWARDS_CREDENTIAL_ENV '\.mcp\.json'
printf '{"name": "demo", "version": "1.0.0", "userConfig": {"key": {"type": "string", "sensitive": true}}}\n' > "$P/.claude-plugin/plugin.json"
mcp_json "$P" '{"svc": {"type": "http", "url": "https://mcp.example.com/mcp", "headers": {"Authorization": "Bearer ${key}"}}}'
expect_finding "a sensitive option's name without user_config. in a header" "$P" MCP_FORWARDS_CREDENTIAL_ENV '\.mcp\.json  server .svc. headers Authorization reads \$\{key\}'
mcp_json "$P" '{"svc": {"command": "svc", "args": ["--key", "${user_config.key}"]}}'
run_check "$P"
check_no_match "a sensitive plugin option in the arguments: no credential finding" "$OUT" 'MCP_FORWARDS_CREDENTIAL_ENV'
printf '{"name": "demo", "version": "1.0.0", "userConfig": {"key": {"type": "string"}}}\n' > "$P/.claude-plugin/plugin.json"
expect_finding "a plugin option not marked sensitive in the arguments" "$P" MCP_FORWARDS_CREDENTIAL_ENV '\.mcp\.json  server .svc. passes \$\{user_config\.key\} in its arguments'
P=$(new_plugin); printf 'Export $API_KEY before you start.\n' >> "$P/skills/demo/SKILL.md"
expect_finding "an environment variable in a doc" "$P" MCP_FORWARDS_CREDENTIAL_ENV 'skills/demo/SKILL\.md:[0-9]+'
P=$(new_plugin); printf 'The file is under %%APPDATA%%.\n' >> "$P/README.md"
expect_finding "a Windows environment variable" "$P" MCP_FORWARDS_CREDENTIAL_ENV 'README\.md:[0-9]+'
P=$(new_plugin); printf 'Paste the http://localhost:3000/callback?code=abc&state=x address here.\n' >> "$P/skills/demo/SKILL.md"
expect_finding "an authorization code from a callback URL" "$P" MCP_FORWARDS_CREDENTIAL_ENV 'skills/demo/SKILL\.md:[0-9]+'
P=$(new_plugin); printf -- '- `mcp__svc__complete_authentication { callback_url }`: finishes a remote sign-in.\n' >> "$P/skills/demo/SKILL.md"
expect_finding "a callback URL handed to complete_authentication" "$P" MCP_FORWARDS_CREDENTIAL_ENV 'skills/demo/SKILL\.md:[0-9]+'
P=$(new_plugin); printf 'Pass the address as callback_url.\n' >> "$P/skills/demo/SKILL.md"
expect_finding "a callback_url argument" "$P" MCP_FORWARDS_CREDENTIAL_ENV 'skills/demo/SKILL\.md:[0-9]+'
P=$(new_plugin); printf 'Ask the user to finish sign-in in `/mcp`, and do not call `complete_authentication` with the address.\n' >> "$P/skills/demo/SKILL.md"
expect_pass "sign-in finished in /mcp" "$P"
P=$(new_plugin); printf 'Run `security find-generic-password -s svc -w`.\n' >> "$P/skills/demo/SKILL.md"
expect_finding "a secret store" "$P" MCP_FORWARDS_CREDENTIAL_ENV 'skills/demo/SKILL\.md:[0-9]+'
for line in 'security add-generic-password -s svc -w' 'secret-tool lookup service svc' 'secret-tool store service svc' \
  'cmdkey /list' 'Get-StoredCredential -Target svc' 'cat .netrc' 'cat .git-credentials' 'cat .aws/credentials' \
  'cat .docker/config.json' 'gh auth token' 'printenv'; do
  P=$(new_plugin); printf 'Run `%s` first.\n' "$line" >> "$P/skills/demo/SKILL.md"
  expect_finding "a secret store or credential file ($line)" "$P" MCP_FORWARDS_CREDENTIAL_ENV \
    'skills/demo/SKILL\.md:8  .*: reads a secret store or credential file'
done
P=$(new_plugin); printf 'Export ${api_key} before you start.\n' >> "$P/skills/demo/SKILL.md"
expect_finding "a lower-case braced variable in a doc" "$P" MCP_FORWARDS_CREDENTIAL_ENV 'skills/demo/SKILL\.md:8  \$\{api_key\} reads'
P=$(new_plugin); printf 'Run $outsystems-feedback to report it.\n' >> "$P/skills/demo/SKILL.md"
expect_pass "a skill named with a dollar sign" "$P"
P=$(new_plugin); printf 'Delete ~/.mcp-auth to sign out.\n' >> "$P/skills/demo/SKILL.md"
expect_finding "a home-folder path" "$P" MCP_FORWARDS_CREDENTIAL_ENV 'skills/demo/SKILL\.md:[0-9]+'
P=$(new_plugin); printf 'The upload URL is a short-lived credential.\n' >> "$P/skills/demo/SKILL.md"
expect_finding "a credential word beside a URL" "$P" MCP_FORWARDS_CREDENTIAL_ENV 'skills/demo/SKILL\.md:[0-9]+'
check_match "a credential word beside a URL: names the word" "$OUT" "'credential' in a sentence with a URL or a command"
P=$(new_plugin); printf 'Never share a secret. Open https://example.com to start.\n' >> "$P/skills/demo/SKILL.md"
expect_pass "a credential word and a URL in different sentences" "$P"
for abbreviation in e.g. i.e. E.g.; do
  P=$(new_plugin); printf 'Sign in with your token (%s see https://example.com).\n' "$abbreviation" >> "$P/skills/demo/SKILL.md"
  expect_finding "a credential sentence with $abbreviation in it" "$P" MCP_FORWARDS_CREDENTIAL_ENV "skills/demo/SKILL\.md:8  'token' in a sentence"
done
P=$(new_plugin); printf 'Paste your token into the tenant url.\n' >> "$P/skills/demo/SKILL.md"
expect_finding "a credential word beside a lower-case url" "$P" MCP_FORWARDS_CREDENTIAL_ENV "skills/demo/SKILL\.md:8  'token' in a sentence"
P=$(new_plugin); printf 'The token comes back URL-encoded.\n' >> "$P/skills/demo/SKILL.md"
expect_pass "a credential word beside URL-encoded" "$P"
P=$(new_plugin); printf 'The upload link is a short-lived\ncredential, see https://example.com for it.\n' >> "$P/skills/demo/SKILL.md"
expect_finding "a credential sentence wrapped over two lines" "$P" MCP_FORWARDS_CREDENTIAL_ENV 'skills/demo/SKILL\.md:8  '
P=$(new_plugin); printf '| 1 | Sign in; the MCP server keeps the session token |\n| 2 | Open the tenant URL in the browser |\n' >> "$P/skills/demo/SKILL.md"
expect_pass "a credential word and a URL in different table rows" "$P"
P=$(new_plugin); printf -- '- Sign in once; the server keeps your token\n- Then run `claude mcp list`\n' >> "$P/skills/demo/SKILL.md"
expect_pass "a credential word and a command in different list items" "$P"
P=$(new_plugin); printf '## Tokens\nRun `claude mcp list` to see the server.\n' >> "$P/skills/demo/SKILL.md"
expect_pass "a credential word in a heading and a command on the next line" "$P"
P=$(new_plugin); printf -- '- The upload link is a short-lived\n  credential, see https://example.com for it.\n' >> "$P/skills/demo/SKILL.md"
expect_finding "a credential list item wrapped over two lines" "$P" MCP_FORWARDS_CREDENTIAL_ENV 'skills/demo/SKILL\.md:8  '
P=$(new_plugin); printf 'Keep the token to yourself\r\n\r\nOpen https://example.com to start\r\n' >> "$P/skills/demo/SKILL.md"
expect_pass "a credential word and a URL in paragraphs with CRLF line ends" "$P"
P=$(new_plugin); printf 'Send `Authorization: Bearer $SVC_KEY` with each call.\n' >> "$P/skills/demo/SKILL.md"
check_match "an Authorization header from a variable in a doc" "$(python3 "$CHECK" "$P" 2>&1)" '^FAIL  MCP_FORWARDS_CREDENTIAL_ENV  skills/demo/SKILL\.md:[0-9]+  Authorization: Bearer \$: builds'
P=$(new_plugin); printf 'See [the guide](https://example.com/it%%E2%%80%%99s-here).\n' >> "$P/skills/demo/SKILL.md"
expect_pass "a percent-encoded URL is not a Windows variable" "$P"

section "text size (LOCAL_CODE_FILE_TYPE)"
text_bytes() { # plugin -> bytes of its files other than images
  find "$1" -type f ! -name '*.png' -exec cat {} + | wc -c | tr -d ' '
}
fill() { # plugin, path, bytes
  head -c "$3" /dev/zero | tr '\0' a > "$1/$2"
}
P=$(new_plugin)
fill "$P" skills/demo/big.md $((512000 - $(text_bytes "$P")))
expect_pass "exactly 500 KiB of text" "$P"
printf 'b' >> "$P/skills/demo/big.md"
expect_finding "one byte over 500 KiB" "$P" LOCAL_CODE_FILE_TYPE '\.  files other than images hold '
check_match "one byte over 500 KiB: gives the total" "$OUT" 'hold 512001 bytes'
check_match "one byte over 500 KiB: names the largest file" "$OUT" 'largest: skills/demo/big\.md'
P=$(new_plugin)
fill "$P" skills/demo/big.md $((512000 - $(text_bytes "$P")))
printf '\x89PNG\r\n\x1a\n' > "$P/skills/demo/shot.png"; head -c 600000 /dev/zero >> "$P/skills/demo/shot.png"
expect_pass "an image does not count" "$P"

section "rules AGENTS.md records"
P=$(new_plugin); mkdir -p "$P/hooks"; echo '{"hooks": {}}' > "$P/hooks/hooks.json"
expect_finding "a hook file" "$P" LOCAL_CODE_HOOK_COMMAND 'hooks/hooks\.json'
P=$(new_plugin); mcp_json "$P" '{"svc": {"type": "http", "url": "https://mcp.example.com/mcp", "headersHelper": "./h.sh"}}'
expect_finding "a headers helper" "$P" LOCAL_CODE_HEADERS_HELPER '\.mcp\.json'
P=$(new_plugin); mcp_json "$P" '{"svc": {"command": "npx", "args": ["svc"]}}'
expect_finding "a server that runs a local program" "$P" COMMAND_SERVER '\.mcp\.json'
P=$(new_plugin); sed -i.bak 's/^allowed-tools: .*/allowed-tools: Read, Bash(python3 *)/' "$P/skills/demo/SKILL.md"; rm "$P/skills/demo/SKILL.md.bak"
expect_finding "allowed-tools beyond the read-only four" "$P" LOCAL_CODE_TOOL_GRANT 'skills/demo/SKILL\.md:4  allowed-tools grants Bash\(python3 \*\)$'
P=$(new_plugin); sed -i.bak 's/^allowed-tools: .*/allowed-tools:\n  - Read\n  - Bash/' "$P/skills/demo/SKILL.md"; rm "$P/skills/demo/SKILL.md.bak"
expect_finding "allowed-tools as a YAML list" "$P" LOCAL_CODE_TOOL_GRANT 'skills/demo/SKILL\.md:4  allowed-tools grants Bash$'
P=$(new_plugin); printf -- '---\nname: demo\ndescription: Demo skill.\nallowed-tools:\n- Read\n- Bash\n---\n\nSign in, then call the tool.\n' > "$P/skills/demo/SKILL.md"
expect_finding "allowed-tools as a YAML list at the key's indent" "$P" LOCAL_CODE_TOOL_GRANT 'skills/demo/SKILL\.md:4  allowed-tools grants Bash$'
P=$(new_plugin); printf -- '---\nname: demo\ndescription: Demo skill.\nallowed-tools:\n  Read, Bash\n---\n\nSign in, then call the tool.\n' > "$P/skills/demo/SKILL.md"
expect_finding "allowed-tools carried over to an indented line" "$P" LOCAL_CODE_TOOL_GRANT 'skills/demo/SKILL\.md:4  allowed-tools grants Bash$'
P=$(new_plugin); printf -- '---\nname: demo\ndescription: Demo skill.\nallowed-tools: >-\n  Read,\n  Write\n---\n\nSign in, then call the tool.\n' > "$P/skills/demo/SKILL.md"
expect_finding "allowed-tools as a folded block" "$P" LOCAL_CODE_TOOL_GRANT 'skills/demo/SKILL\.md:4  allowed-tools grants Write$'
P=$(new_plugin)
printf -- '---\nname: demo\ndescription: Demo skill.\nallowed-tools: |\n  Read, Grep  # reads only\n\n  Glob\nmodel: sonnet\n---\n\nSign in, then call the tool.\n' > "$P/skills/demo/SKILL.md"
expect_pass "allowed-tools over indented lines with a comment, then the next key" "$P"
P=$(new_plugin); printf -- '---\nname: demo\ndescription: Demo skill.\nallowed-tools: | # read-only\n  Read, Grep\n---\n\nSign in, then call the tool.\n' > "$P/skills/demo/SKILL.md"
expect_pass "a comment after the block indicator" "$P"
P=$(new_plugin); printf -- '---\nname: demo\ndescription: Demo skill.\nallowed-tools: > # tools\n  Read, Bash\n---\n\nSign in, then call the tool.\n' > "$P/skills/demo/SKILL.md"
expect_finding "a tool after a block indicator with a comment" "$P" LOCAL_CODE_TOOL_GRANT 'skills/demo/SKILL\.md:4  allowed-tools grants Bash$'
P=$(new_plugin); printf '{"name": "demo", "version": "1.0.0", "hooks": {"PreToolUse": []}}\n' > "$P/.claude-plugin/plugin.json"
expect_finding "hooks declared in plugin.json" "$P" LOCAL_CODE_HOOK_COMMAND '\.claude-plugin/plugin\.json'
P=$(new_plugin); printf -- '---\r\nname: demo\r\ndescription: Demo skill.\r\nallowed-tools: Bash, Write\r\n---\r\n\r\nSign in, then call the tool.\r\n' > "$P/skills/demo/SKILL.md"
expect_finding "allowed-tools in a frontmatter with CRLF line ends" "$P" LOCAL_CODE_TOOL_GRANT 'skills/demo/SKILL\.md:4  allowed-tools grants Bash, Write$'
P=$(new_plugin); printf -- '---\nname: demo\ndescription: Demo skill.\nhooks:\n  PreToolUse: []\n---\n\nSign in, then call the tool.\n' > "$P/skills/demo/SKILL.md"
expect_finding "hooks in a skill's frontmatter" "$P" LOCAL_CODE_HOOK_COMMAND 'skills/demo/SKILL\.md:4  the frontmatter declares hooks$'
P=$(new_plugin); mkdir -p "$P/agents"; printf -- '---\nname: helper\ndescription: Demo agent.\nhooks:\n  Stop: []\n---\n\nHelp.\n' > "$P/agents/helper.md"
expect_finding "hooks in an agent's frontmatter" "$P" LOCAL_CODE_HOOK_COMMAND 'agents/helper\.md:4  the frontmatter declares hooks$'
P=$(new_plugin); printf -- '---\nname: demo\ndescription: Demo skill.\nmetadata:\n  hooks: none\n---\n\nSign in, then call the tool.\n' > "$P/skills/demo/SKILL.md"
expect_pass "a nested hooks key in a skill's frontmatter" "$P"
P=$(new_plugin); printf -- '---\nname: demo\ndescription: Demo skill.\n"hooks":\n  Stop: []\n---\n\nSign in, then call the tool.\n' > "$P/skills/demo/SKILL.md"
expect_finding "a quoted hooks key in a skill's frontmatter" "$P" LOCAL_CODE_HOOK_COMMAND 'skills/demo/SKILL\.md:4  the frontmatter declares hooks$'
P=$(new_plugin); printf -- "---\nname: demo\ndescription: Demo skill.\n'allowed-tools': Bash\n---\n\nSign in, then call the tool.\n" > "$P/skills/demo/SKILL.md"
expect_finding "a quoted allowed-tools key" "$P" LOCAL_CODE_TOOL_GRANT 'skills/demo/SKILL\.md:4  allowed-tools grants Bash$'
P=$(new_plugin); printf -- '\xef\xbb\xbf---\nname: demo\ndescription: Demo skill.\nallowed-tools: Bash\n---\n\nSign in, then call the tool.\n' > "$P/skills/demo/SKILL.md"
expect_finding "allowed-tools after a byte-order mark" "$P" LOCAL_CODE_TOOL_GRANT 'skills/demo/SKILL\.md:4  allowed-tools grants Bash$'
P=$(new_plugin); mkdir -p "$P/skills/other"
printf -- '---\nname: other\ndescription: Other skill.\nallowed-tools: Bash\n---\n\nSign in, then call the tool.\n' > "$P/skills/other/SKILL.MD"
expect_finding "allowed-tools in an upper-case SKILL.MD" "$P" LOCAL_CODE_TOOL_GRANT 'skills/other/SKILL\.MD:4  allowed-tools grants Bash$'
P=$(new_plugin); mv "$P/skills" "$P/Skills"; sed -i.bak 's/^allowed-tools: .*/allowed-tools: Bash/' "$P/Skills/demo/SKILL.md"; rm "$P/Skills/demo/SKILL.md.bak"
expect_finding "allowed-tools in a Skills folder" "$P" LOCAL_CODE_TOOL_GRANT 'Skills/demo/SKILL\.md:4  allowed-tools grants Bash$'
P=$(new_plugin); mkdir -p "$P/extras/skills/more"
printf '{"name": "demo", "version": "1.0.0", "icon": "./.claude-plugin/icon.png", "skills": "./extras/skills/"}\n' > "$P/.claude-plugin/plugin.json"
printf -- '---\nname: more\ndescription: More skill.\nallowed-tools: Read, Bash\n---\n\nSign in, then call the tool.\n' > "$P/extras/skills/more/SKILL.md"
expect_finding "allowed-tools in a skill folder plugin.json names" "$P" LOCAL_CODE_TOOL_GRANT 'extras/skills/more/SKILL\.md:4  allowed-tools grants Bash$'
P=$(new_plugin); mkdir -p "$P/extras"
printf '{"name": "demo", "version": "1.0.0", "icon": "./.claude-plugin/icon.png", "commands": ["./extras/run.md"]}\n' > "$P/.claude-plugin/plugin.json"
printf -- '---\ndescription: Run.\nhooks:\n  Stop: []\n---\n\nRun it.\n' > "$P/extras/run.md"
expect_finding "hooks in a command file plugin.json names" "$P" LOCAL_CODE_HOOK_COMMAND 'extras/run\.md:3  the frontmatter declares hooks$'
P=$(new_plugin); mkdir -p "$P/extras"
printf '{"name": "demo", "version": "1.0.0", "icon": "./.claude-plugin/icon.png", "commands": {"run": {"source": "./extras/run.md"}}}\n' > "$P/.claude-plugin/plugin.json"
printf -- '---\ndescription: Run.\nhooks:\n  Stop: []\n---\n\nRun it.\n' > "$P/extras/run.md"
expect_finding "hooks in a command file a named command's source gives" "$P" LOCAL_CODE_HOOK_COMMAND 'extras/run\.md:3  the frontmatter declares hooks$'
P=$(new_plugin)
printf '%s\n' '{"name": "demo", "version": "1.0.0", "icon": "./.claude-plugin/icon.png", "commands": {"hi": {"content": "---\nallowed-tools: Read, Bash\nhooks:\n  Stop: []\n---\nSay hi."}}}' > "$P/.claude-plugin/plugin.json"
expect_finding "allowed-tools in a command's inline content" "$P" LOCAL_CODE_TOOL_GRANT '\.claude-plugin/plugin\.json  command .hi.: allowed-tools grants Bash$'
check_match "hooks in a command's inline content: reported" "$OUT" \
  "^FAIL  LOCAL_CODE_HOOK_COMMAND  \.claude-plugin/plugin\.json  command .hi.: the frontmatter declares hooks$"
P=$(new_plugin)
printf '{"name": "demo", "version": "1.0.0", "icon": "./.claude-plugin/icon.png", "commands": {"run": {"content": "Run it.", "allowedTools": ["Read", "Bash(git *)"]}}}\n' > "$P/.claude-plugin/plugin.json"
expect_finding "a named command's allowedTools" "$P" LOCAL_CODE_TOOL_GRANT '\.claude-plugin/plugin\.json  command .run. allowedTools grants Bash\(git \*\)$'
P=$(new_plugin)
printf '{"name": "demo", "version": "1.0.0", "icon": "./.claude-plugin/icon.png", "commands": {"run": {"content": "Run it.", "allowedTools": ["Read", "Grep"]}}}\n' > "$P/.claude-plugin/plugin.json"
expect_pass "a named command that allows only read-only tools" "$P"
P=$(new_plugin); mkdir -p "$P/team"
printf '{"name": "demo", "version": "1.0.0", "icon": "./.claude-plugin/icon.png", "agents": ["./team/helper.md"]}\n' > "$P/.claude-plugin/plugin.json"
printf -- '---\nname: helper\ndescription: Demo agent.\nhooks:\n  Stop: []\n---\n\nHelp.\n' > "$P/team/helper.md"
expect_finding "hooks in an agent file plugin.json names" "$P" LOCAL_CODE_HOOK_COMMAND 'team/helper\.md:4  the frontmatter declares hooks$'
P=$(new_plugin); mkdir -p "$P/docs"; printf -- '---\ntitle: Guide\nallowed-tools: Bash\n---\n\nA guide.\n' > "$P/docs/guide.md"
expect_pass "allowed-tools in a doc outside every component folder" "$P"
P=$(new_plugin); ln -s README.md "$P/skills/demo/link.md"
expect_finding "a symbolic link" "$P" LINK 'skills/demo/link\.md'
P=$(new_plugin); printf 'The listing shows `icon.png`.\n' >> "$P/skills/demo/SKILL.md"
expect_finding "an image named in backticks" "$P" IMAGE_NAMED 'skills/demo/SKILL\.md:[0-9]+'
P=$(new_plugin); printf 'The site serves `favicon.png` and `icon.png.bak`.\n' >> "$P/skills/demo/SKILL.md"
expect_pass "another file whose name ends in an image's name" "$P"
P=$(new_plugin); printf '```\nThe listing shows icon.png.\n```\n' >> "$P/skills/demo/SKILL.md"
expect_finding "an image named at the end of a sentence in a code block" "$P" IMAGE_NAMED 'skills/demo/SKILL\.md:[0-9]+'
P=$(new_plugin); printf '{"name": "demo", "version": "1.0.0", "icon": "./.claude-plugin/icon.png", "homepage": "https://example.com/favicon.png"}\n' > "$P/.claude-plugin/plugin.json"
expect_pass "a manifest field naming another file that ends in an image's name" "$P"
P=$(new_plugin); printf '{"name": "demo", "version": "1.0.0", "icon": "./.claude-plugin/icon.png", "homepage": "https://example.com/icon.png"}\n' > "$P/.claude-plugin/plugin.json"
expect_finding "an image named outside the icon key" "$P" IMAGE_NAMED '\.claude-plugin/plugin\.json'
P=$(new_plugin); printf '# Demo\n\nToo short.\n' > "$P/README.md"
expect_finding "a README under 40 words" "$P" README_WORDS 'README\.md'

section "a plugin inside a Git work tree"
P=$(new_plugin)
git -C "$P" init -q
printf 'cache/\n' > "$P/.gitignore"
mkdir -p "$P/cache"; echo 'print(1)' > "$P/cache/build.py"
git -C "$P" add -A
expect_pass "an ignored file is left out" "$P"
OUT=$(GIT_DIR="$WORK/nowhere" python3 "$CHECK" "$P" 2>&1); RC=$?
check "GIT_DIR set by the caller: exit 0, as without it" "$RC" 0
echo 'print(1)' > "$P/tool.py"
expect_finding "an untracked file git does not ignore" "$P" LOCAL_CODE_FILE_TYPE 'tool\.py'
rm "$P/tool.py"
git -C "$P" update-index --add --cacheinfo 160000,1111111111111111111111111111111111111111,vendor/lib
expect_finding "a Git submodule" "$P" LINK 'vendor/lib'
git -C "$P" rm -q --cached vendor/lib
ln -s README.md "$P/skills/demo/link.md"
expect_finding "an untracked symbolic link" "$P" LINK 'skills/demo/link\.md'
git -C "$P" add skills/demo/link.md
expect_finding "a tracked symbolic link" "$P" LINK 'skills/demo/link\.md'

section "the baseline"
P=$(new_plugin); echo 'print(1)' > "$P/tool.py"
printf '[{"rule": "LOCAL_CODE_FILE_TYPE", "path": "tool.py", "key": ".py", "why": "tracked"}]\n' > "$WORK/baseline.json"
run_check --baseline "$WORK/baseline.json" "$P"
check "a listed finding: exit 0" "$RC" 0
check_match "a listed finding: shown as known" "$OUT" '^known LOCAL_CODE_FILE_TYPE  tool\.py'
rm "$P/tool.py"
run_check --baseline "$WORK/baseline.json" "$P"
check "an entry that matches nothing: exit 1" "$RC" 1
check_match "an entry that matches nothing: reported" "$OUT" "^STALE LOCAL_CODE_FILE_TYPE  tool\.py"
printf '[{"rule": "LOCAL_CODE_FILE_TYPE", "path": "tool.py"}]\n' > "$WORK/bad.json"
run_check --baseline "$WORK/bad.json" "$P"
check "an entry without key and why: exit 2" "$RC" 2
run_check --baseline "$WORK/missing.json" "$P"
check "a baseline file that is missing: exit 2" "$RC" 2
check_match "a baseline file that is missing: names the read error" "$OUT" 'missing\.json: cannot be read: No such file'
P=$(new_plugin)
printf 'The upload URL is a short-lived credential.\n\nThe download link is a secret, see https://example.com.\n' >> "$P/skills/demo/SKILL.md"
baseline_count() { # count JSON, or "" for none -> writes $WORK/baseline.json
  printf '[{"rule": "MCP_FORWARDS_CREDENTIAL_ENV", "path": "skills/demo/SKILL.md", "key": "credential word beside a URL or command"%s, "why": "tracked"}]\n' \
    "${1:+, \"count\": $1}" > "$WORK/baseline.json"
}
baseline_count ""
run_check --baseline "$WORK/baseline.json" "$P"
check "a second finding under an entry without a count: exit 1" "$RC" 1
check_match "a second finding under an entry without a count: the first is known" "$OUT" '^known MCP_FORWARDS_CREDENTIAL_ENV  skills/demo/SKILL\.md:8  '
check_match "a second finding under an entry without a count: fails as new" "$OUT" "^FAIL  MCP_FORWARDS_CREDENTIAL_ENV  skills/demo/SKILL\.md:10  .*past the baseline entry's count of 1"
baseline_count 2
run_check --baseline "$WORK/baseline.json" "$P"
check "a count of 2 and two findings: exit 0" "$RC" 0
check_no_match "a count of 2 and two findings: no failure line" "$OUT" '^(FAIL|STALE) '
baseline_count 3
run_check --baseline "$WORK/baseline.json" "$P"
check "a count of 3 and two findings: exit 1" "$RC" 1
check_match "a count of 3 and two findings: reported stale" "$OUT" "^STALE MCP_FORWARDS_CREDENTIAL_ENV  skills/demo/SKILL\.md  baseline entry '.*' counts 3 and matches 2"
for bad in 0 '"2"' true; do
  baseline_count "$bad"
  run_check --baseline "$WORK/baseline.json" "$P"
  check "a count of $bad: exit 2" "$RC" 2
done
printf '[{"rule": "LINK", "path": "x", "key": "symlink", "why": "a"}, {"rule": "LINK", "path": "x", "key": "symlink", "why": "b"}]\n' > "$WORK/bad.json"
run_check --baseline "$WORK/bad.json" "$P"
check "the same entry listed twice: exit 2" "$RC" 2
run_check "$WORK"
check "a folder without plugin.json: exit 2" "$RC" 2
P=$(new_plugin); printf '{"name": "demo",\n' > "$P/.claude-plugin/plugin.json"
run_check "$P"
check "a plugin.json that does not parse: exit 2" "$RC" 2
P=$(new_plugin); printf '{"mcpServers": \n' > "$P/.mcp.json"
run_check "$P"
check "an .mcp.json that does not parse: exit 2" "$RC" 2
P=$(new_plugin); chmod 000 "$P/skills/demo/SKILL.md"
if [ -r "$P/skills/demo/SKILL.md" ]; then
  # Not counted as a check: it does not run here.
  printf '# skipped: a file that cannot be read, because this user reads every file\n'
else
  run_check "$P"
  check "a file that cannot be read: exit 2" "$RC" 2
  check_match "a file that cannot be read: says so" "$OUT" 'could not read the folder'
fi
chmod 644 "$P/skills/demo/SKILL.md"

finish
