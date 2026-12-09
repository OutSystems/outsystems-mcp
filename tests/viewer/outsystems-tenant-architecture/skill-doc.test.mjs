// The skill doc and the viewer stay in step: the doc tells the agent what
// to write and the user what to click, the viewer reads and shows it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { B, skillDoc, viewerText } from './helpers.mjs';

const VIEWER_URL = 'https://outsystems.github.io/outsystems-mcp/outsystems-tenant-architecture/';
const REPO = new URL('../../../', import.meta.url);
const COPIES = ['claude/skills', 'cursor/skills', 'kiro/outsystems/skills']
  .map(d => new URL(`${d}/outsystems-tenant-architecture/`, REPO));

function files(dirUrl) {
  const root = fileURLToPath(dirUrl);
  const out = [];
  const walk = (dir, rel) => {
    for (const name of readdirSync(dir)) {
      const full = `${dir}/${name}`;
      if (statSync(full).isDirectory()) walk(full, `${rel}${name}/`); else out.push(`${rel}${name}`);
    }
  };
  walk(root.replace(/\/$/, ''), '');
  return out.sort();
}

test('no copy of the skill ships a script or an HTML template', () => {
  for (const dir of COPIES) {
    assert.deepEqual(files(dir), ['SKILL.md', 'agents/openai.yaml'], fileURLToPath(dir));
  }
});

test('the doc runs no shell command and names no script', () => {
  const skill = skillDoc();
  for (const bad of ['build.py', 'python3', '```bash', '```sh', 'allowed-tools', '~/', '${', '--cache-dir', '--peek', '--cache-age']) {
    assert.ok(!skill.includes(bad), `SKILL.md still says ${bad}`);
  }
});

test('the doc keeps the collection rules the old tests guarded', () => {
  const skill = skillDoc();
  for (const phrase of [
    "If the tool's input schema lists a `limit` argument",
    "If the schema has no\n  `limit`, don't pass one",
    'Write every response of this run.',
    'never `touch` one',
    'Compact form of the AI governance pages.',
    'before any MCP call',
    "this skill's contract\n  overrides it"
  ]) assert.ok(skill.includes(phrase), `SKILL.md lost: ${JSON.stringify(phrase)}`);
});

test('the description stays within the 1024-character limit', () => {
  const d = skillDoc().match(/^description: "(.*)"$/m)[1];
  assert.ok(d.length <= 1024, `${d.length} characters`);
});

test('the doc links the viewer and names its controls as the page labels them', () => {
  const skill = skillDoc();
  assert.ok(skill.includes(VIEWER_URL));
  const page = viewerText('index.html') + viewerText('viewer.js') + viewerText('render.js');
  for (const label of ['Choose folder', 'Add files…', 'Copy for your agent', 'Save as HTML', 'Copy summary', 'Summary', 'still needed']) {
    assert.ok(skill.includes(label), `SKILL.md does not name "${label}"`);
    assert.ok(page.includes(label), `the viewer has no "${label}"`);
  }
  for (const kind of ['INCOMPLETE', 'BAD PAGE', 'USAGE', 'STALE']) assert.ok(skill.includes(`\`${kind}`), kind);
});

test("the doc's manifest example is one the viewer accepts", () => {
  const block = skillDoc().match(/```json\n([\s\S]*?)\n```/)[1];
  const m = JSON.parse(block);
  const args = B.parseManifest(m);
  assert.equal(args.tenant_id, '<TENANT_ID>');
  assert.equal(m.schema, B.MANIFEST_SCHEMA);
  assert.equal(m.skill, B.SKILL);
});

test('the doc names every manifest key the viewer reads', () => {
  const skill = skillDoc();
  for (const key of B.MANIFEST_KEYS) assert.ok(skill.includes(`\`${key}\``) || skill.includes(`"${key}"`), key);
});

test('the doc describes the folder in words, under the shared outsystems-skills root', () => {
  const skill = skillDoc();
  assert.ok(skill.includes('`outsystems-skills/outsystems-tenant-architecture/<TENANT_ID>/`'));
  for (const name of ['manifest.json', 'envs-raw.json', 'apps-page-<N>.json', 'env-apps-<ENV_KEY>-<N>.json',
    'health-<ENV_KEY>-<N>.json', 'ai-agents-<N>.json', 'ai-connections-<N>.json']) {
    assert.ok(skill.includes(name), name);
  }
});
