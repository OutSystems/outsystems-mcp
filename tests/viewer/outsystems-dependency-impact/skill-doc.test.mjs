// The skill doc and the viewer must agree: what the doc tells the agent to
// write is what the page reads. Also the doc rules the former build.py
// tests held (poll pacing, naming the targets before a map).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { B, fx, file, coreRecord, LIB_CORE, OS_UI } from './support.mjs';

const SKILL_DIR = fileURLToPath(new URL('../../../claude/skills/outsystems-dependency-impact/', import.meta.url));
const VIEWER_DIR = fileURLToPath(new URL('../../../viewer/outsystems-dependency-impact/', import.meta.url));
const skill = readFileSync(join(SKILL_DIR, 'SKILL.md'), 'utf8');
const frontmatter = skill.split('\n---\n')[0];
const VIEWER_URL = 'https://outsystems.github.io/outsystems-mcp/outsystems-dependency-impact/';

const walk = dir => readdirSync(dir).flatMap((n) => {
  const p = join(dir, n);
  return statSync(p).isDirectory() ? walk(p).map(x => `${n}/${x}`) : [n];
});

test('the skill ships no script and no page of its own', () => {
  assert.deepEqual(walk(SKILL_DIR).sort(), ['SKILL.md', 'agents/openai.yaml']);
});

test('the doc names no shell command, script or Python', () => {
  assert.ok(!/```(bash|sh|shell|zsh|console|powershell)\b/.test(skill), 'a shell code block');
  // The only Python the doc names is the one it says it does not need.
  const text = skill.replace('no shell or Python', '').replace('No shell and no Python', '');
  for (const word of ['build.py', 'python', 'template.html', 'scripts/', '--cache-dir', '--wait', '--copy',
                      '--peek', '--pending', '--select-targets', '--clear', '--cache-age', '<skill-folder>']) {
    assert.ok(!text.toLowerCase().includes(word.toLowerCase()), word);
  }
  assert.ok(!/^allowed-tools:/m.test(frontmatter));
});

test('nothing in the skill folder trips the plugin directory rules', () => {
  for (const name of walk(SKILL_DIR)) {
    const text = readFileSync(join(SKILL_DIR, name), 'utf8');
    assert.ok(!/~\//.test(text), `${name}: a home-folder path`);
    assert.ok(!/\$\{[A-Za-z_]|%[A-Za-z_]+%|\$[A-Z_]{2,}/.test(text), `${name}: an environment variable`);
    for (const sentence of text.split(/(?<=[.!?])\s+|\n\n/)) {
      if (/https?:\/\//.test(sentence)) {
        assert.ok(!/\b(token|secret|credential|bearer)s?\b/i.test(sentence), `${name}: ${sentence}`);
      }
    }
  }
});

test('the frontmatter keeps the Beta marking and says what the skill needs', () => {
  assert.match(frontmatter, /^description: "\[Beta\] /m);
  assert.match(frontmatter, /^ {2}maturity: beta$/m);
  const compat = frontmatter.match(/^compatibility: (.*)$/m)[1];
  assert.ok(compat.includes('no shell or Python'), compat);
  assert.ok(compat.includes("Claude Desktop's Chat tab"), compat);
  assert.ok(compat.length <= 500, compat.length);
  assert.ok(skill.includes('**Beta Feature.**'));
});

test('the doc sends the user to the published viewer and the folder it reads', () => {
  assert.ok(skill.includes(VIEWER_URL));
  assert.ok(existsSync(join(VIEWER_DIR, 'index.html')));
  assert.ok(skill.includes('`outsystems-skills/outsystems-dependency-impact/<TENANT_ID>/`'));
  assert.ok(readFileSync(join(VIEWER_DIR, 'index.html'), 'utf8')
    .includes('outsystems-skills/outsystems-dependency-impact/&lt;tenant id&gt;'));
});

test("the doc's manifest is one the viewer reads", () => {
  const block = skill.match(/\*\*`manifest\.json`\*\*[\s\S]*?```json\n([\s\S]*?)```/)[1];
  const text = block.replace('<TENANT_ID>', 'tenant-under-test').replace('<TODAY>', '2026-12-03');
  const raw = JSON.parse(text);
  assert.equal(raw.schema, B.MANIFEST_SCHEMA);
  assert.equal(raw.skill, B.SKILL_NAME);
  const m = B.readManifest(text);
  assert.deepEqual(B.manifestFiles(m), [
    { role: 'tenantAssets', path: 'targets.json' },
    { role: 'envList', path: 'env-list.json' },
    { role: 'targets', path: 'targets.json' },
  ]);

  // A folder written the way the doc says: targets.json rows from app_list
  // rows, records with savedOn and outcome, one result saved by the harness.
  const row = a => ({ k: a.k, n: a.n, t: a.t, r: a.r });
  const assets = Object.fromEntries(fx('tenant-assets.json').map(a => [a.k, a]));
  const savedPath = '/Users/someone/.claude/projects/p/s/tool-results/mcp-outsystems-deploy_impact_status-2.txt';
  const fs = B.memoryFs({
    'manifest.json': file(text),
    'env-list.json': file(fx('env-list.json')),
    'targets.json': file([row(assets[LIB_CORE]), row(assets[OS_UI])]),
    [`impact/${LIB_CORE}.json`]: file({ targetKey: LIB_CORE, savedOn: '2026-12-03', outcome: 'known',
                                         ...coreRecord() }),
    [`impact/${OS_UI}.json`]: file({ targetKey: OS_UI, savedOn: '2026-12-03', outcome: 'known',
                                      launch: fx('launch-deletion-outsystems-ui.json'), resultFile: savedPath }),
    'impact/a0000999-0000-4000-8000-000000000999.json': file({ targetKey: 'other', savedOn: '2026-12-01' }),
  }, { 'mcp-outsystems-deploy_impact_status-2.txt': file(fx('status-deletion-outsystems-ui.json')) });
  assert.deepEqual(B.recordResultFiles(fs, m.impactDir).map(f => f.path), [savedPath]);
  const b = B.buildBundle({ fs, impactDir: m.impactDir, tenantAssets: m.tenantAssets, envList: m.envList,
                            tenantId: m.tenantId, targets: m.targets });
  assert.deepEqual(Object.keys(b.byTarget).sort(), [LIB_CORE, OS_UI].sort());   // scoped by targets.json
  assert.equal(b.byTarget[LIB_CORE].n, 'Inventory Core Library');
  assert.equal(b.byTarget[LIB_CORE].kind, 'LowCodeLibrary');
  assert.equal(b.byTarget[LIB_CORE].currentRev, assets[LIB_CORE].r);
  assert.equal(b.byTarget[LIB_CORE].users[0].envs[0].en, 'acme-dev');
  assert.equal(b.byTarget[OS_UI].total, 74);
  assert.equal(b.tenant.id, 'tenant-under-test');
});

test('the targets row shape is the one the doc gives', () => {
  assert.ok(skill.includes('`{"k": "<assetKey>", "n": "<name>", "t": "<assetType>", "r": <revision>}`'));
  for (const field of ['"savedOn":', '"outcome":', '"resultFile": "<absolute path the harness printed>"']) {
    assert.ok(skill.includes(field), field);
  }
});

test('the producer types are the ones build.py selected', () => {
  const types = {
    libraries: ['LowCodeLibrary', 'MobileLibrary', 'ExtensionLibrary', 'WidgetLibrary', 'ExternalLibrary'],
    agents: ['Agent'],
    connections: ['AIModelConnection', 'AINativeConnection', 'ExternalConnection', 'MCPConnection',
                  'SearchServiceConnection', 'A2AConnection'],
  };
  const section = skill.match(/### Step 4 — Targets file\n([\s\S]*?)\n### /)[1];
  for (const [group, list] of Object.entries(types)) {
    const line = section.match(new RegExp(`- ${group}: ([\\s\\S]*?)(?=\\n- |\\n\\n)`))[1];
    assert.deepEqual([...line.matchAll(/`(\w+)`/g)].map(m => m[1]), list, group);
  }
});

test('the tenant-architecture reuse reads only fields that skill writes', () => {
  const step = skill.match(/\*\*Preferred: reuse the `outsystems-tenant-architecture` pages\*\*([\s\S]*?)\*\*Otherwise/)[1];
  for (const field of ['`schema`', '`skill`', '`tenant_id`', '`fetched_on`', '`apps_total`', '`apps`']) {
    assert.ok(step.includes(field), field);
  }
  assert.ok(step.includes('Never write into that\nfolder') || step.includes('Never write into that folder'));
});

test('poll pacing follows each harness', () => {
  assert.ok(skill.includes('"Pacing polls"'));
  assert.match(skill, /in the\s+foreground where it has none \(Kiro\)/);
  assert.ok(!skill.includes('never a bare foreground `sleep`'));
});

test("branch D's confirmation names the targets", () => {
  assert.ok(skill.includes('Name the\ntargets in the same message'));
  assert.ok(!skill.includes('list them if the user\nwants'));
});

test('the resume searches list file names and never read the records', () => {
  const step = skill.match(/### Step 2 — Resume \(Branch D only\)\n([\s\S]*?)\n### /)[1];
  assert.ok(step.includes('`"savedOn":\\s*"TODAY"`'), step);
  assert.ok(step.includes('`"outcome":\\s*"(known|refused)"`'), step);
  assert.ok(step.includes("don't read the records"), step);
  // The search patterns find what a record carries, however it is spaced.
  const record = (savedOn, outcome) => JSON.stringify({ targetKey: LIB_CORE, savedOn, outcome }, null, 1);
  assert.match(record('2026-12-03', 'known'), /"savedOn":\s*"2026-12-03"/);
  assert.match(JSON.stringify({ savedOn: '2026-12-03' }), /"savedOn":\s*"2026-12-03"/);
  assert.match(record('2026-12-03', 'refused'), /"outcome":\s*"(known|refused)"/);
  assert.doesNotMatch(record('2026-12-03', 'unknown'), /"outcome":\s*"(known|refused)"/);
});
