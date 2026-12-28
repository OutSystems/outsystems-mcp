// The skill doc and the page in step: the manifest the doc tells the agent to
// write is one the page reads, the link is the page's, the messages the doc
// explains are the ones the page shows, and the buttons it names exist.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { B, REPO, viewerText } from './helpers.mjs';

const COPIES = ['claude/skills', 'cursor/skills', 'kiro/outsystems/skills']
  .map(dir => path.join(REPO, dir, 'outsystems-app-architecture'));
const doc = fs.readFileSync(path.join(COPIES[0], 'SKILL.md'), 'utf8');
const jsonBlocks = [...doc.matchAll(/```json\n([\s\S]*?)```/g)].map(m => m[1]);

test('every copy of the skill holds the doc and agents/openai.yaml only', () => {
  for (const dir of COPIES) {
    const files = fs.readdirSync(dir, { recursive: true }).filter(f => fs.statSync(path.join(dir, f)).isFile()).sort();
    assert.deepEqual(files, ['SKILL.md', path.join('agents', 'openai.yaml')], dir);
    assert.equal(fs.readFileSync(path.join(dir, 'SKILL.md'), 'utf8'), doc, dir);
  }
});

test('the doc runs no shell command and no script', () => {
  const [, front, body] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(doc);
  assert.doesNotMatch(body, /```(?:bash|sh|shell|console|powershell)\b/);
  assert.doesNotMatch(body, /build\.py|template\.html|python3?\b/i);
  assert.doesNotMatch(front, /^allowed-tools:/m);
  assert.match(front, /^compatibility: .*No shell and no Python\./m);
  assert.match(front, /^  version: "2\.0\.0"$/m);
});

test("the doc's viewer link is the page's", () => {
  const links = [...doc.matchAll(/https:\/\/outsystems\.github\.io\/[^\s)`"]*/g)].map(m => m[0]);
  assert.ok(links.length >= 2);
  for (const link of links) assert.equal(link, B.VIEWER_URL);
});

test('the manifest stub the doc writes first is refused as an unfinished run', () => {
  const stub = jsonBlocks.find(b => b.includes('"complete": false'));
  assert.deepEqual(JSON.parse(stub), { schema: 1, skill: 'outsystems-app-architecture', complete: false });
  assert.match(B.describeError((() => { try { B.parseManifest(stub); } catch (e) { return e; } })()).message, /did not finish/);
});

test("the doc's manifest example is one the page reads", () => {
  const example = jsonBlocks.find(b => b.includes('"complete": true'));
  const m = B.parseManifest(example);
  assert.equal(m.schema, B.MANIFEST_SCHEMA);
  assert.equal(m.skill, B.SKILL);
  assert.deepEqual(B.manifestFiles(m).map(f => f.key), ['app_info', 'screens', 'actions', 'entities', 'entities',
    'structures', 'roles', 'connections', 'refs', 'revisions', 'env_list', 'env_apps', 'env_apps']);
  // Every file it names by name is one the fetch table says to save.
  const table = doc.slice(doc.indexOf('| # | Tool |'), doc.indexOf('Why the two'));
  for (const f of B.manifestFiles(m)) {
    if (f.path.startsWith('<absolute') || f.path.endsWith('.2.json')) continue;
    assert.ok(table.includes(`\`${f.path.replace(/<ENV_KEY_[0-9]>/, '<ENV_KEY>')}\``) || f.path === 'env-list.json', f.path);
  }
  assert.ok(doc.includes('save the `env_list` response from Step 1 as `env-list.json`'));
});

test('the messages the doc explains are the ones the page shows', () => {
  const E = B;
  const shown = [
    new E.TruncatedSection('entities', 100, 130, 100, false),
    new E.BadPage('entities: p2.json repeats p1.json.'),
    new E.BadInput('x'),
    new E.ManifestError('x'),
    new E.MissingFile('roles', 'roles-raw.json'),
    new E.StaleBundle(2),
  ].map(err => B.describeError(err));
  for (const want of ['INCOMPLETE:', 'BAD PAGE', 'BAD INPUT', 'STALE']) {
    assert.ok(shown.some(d => d.message.startsWith(want)), want);
    assert.ok(doc.includes(want), want);
  }
  for (const title of ['This folder cannot be read', 'A file is missing']) {
    assert.ok(shown.some(d => d.title === title), title);
    assert.ok(doc.includes(`"${title}"`), title);
  }
  assert.match(shown[0].message, /offset: 100/);
  assert.ok(doc.includes('`INCOMPLETE: <section> page(s) hold N rows ... offset: M`'));
});

test('the buttons the doc names are on the page', () => {
  const page = viewerText('index.html') + viewerText('app.js');
  for (const label of ['Choose folder', 'Add files', 'Copy the message', 'Build notes', 'Save as HTML']) {
    assert.ok(doc.includes(label), `doc: ${label}`);
    assert.ok(page.includes(label), `page: ${label}`);
  }
});
