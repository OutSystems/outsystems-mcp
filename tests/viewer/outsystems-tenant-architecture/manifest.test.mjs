// manifest.json (the folder describing itself) and how the page matches the
// files it lists with the files the user picked or dropped.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { B, run, fx, TENANT, PROD } from './helpers.mjs';

const base = extra => ({ schema: 1, skill: B.SKILL, tenant_id: TENANT, apps: ['apps-page-1.json'], ...extra });
const usage = m => {
  try { B.parseManifest(m); } catch (e) {
    assert.ok(e instanceof B.UsageError, `expected a usage error, got ${e}`);
    return B.formatError(e)[0];
  }
  assert.fail('the manifest was accepted');
};

test('a minimal manifest gives build.py\'s argument shape', () => {
  const args = B.parseManifest(base({ tenant_hostname: ' acme.outsystems.dev ', fetched_on: '2026-12-03', apps_total: 29 }));
  assert.deepEqual(args, {
    tenant_id: TENANT, tenant_hostname: 'acme.outsystems.dev', fetched_on: '2026-12-03', apps_total: 29,
    envs: 'envs-raw.json', apps: ['apps-page-1.json'],
    deployments: [], deployments_skipped: [], health: [], health_skipped: [],
    ai_agents: [], ai_connections: [], ai_skipped: null
  });
});

test('per-environment lists keep their order and lower-case the key', () => {
  const args = B.parseManifest(base({
    deployments: { [PROD.toUpperCase()]: ['b.json', 'a.json'] },
    deployments_skipped: { 'E1': 'env_apps failed: 503' }
  }));
  assert.deepEqual(args.deployments, [[PROD, 'b.json'], [PROD, 'a.json']]);
  assert.deepEqual(args.deployments_skipped, [['e1', 'env_apps failed: 503']]);
  assert.deepEqual(B.manifestFiles(args), ['envs-raw.json', 'apps-page-1.json', 'b.json', 'a.json']);
});

test('an unknown schema is refused with a clear message', () => {
  assert.match(usage(base({ schema: 2 })), /^USAGE: manifest\.json has schema 2, which is newer than this viewer \(schema 1\)\. Reload the viewer page/);
  assert.match(usage(base({ schema: 0 })), /has schema 0, which this viewer does not know \(it reads schema 1\)\. Ask your agent to rewrite manifest\.json/);
  assert.match(usage(base({ schema: '1' })), /has schema '1', which this viewer does not know/);
  const m = base(); delete m.schema;
  assert.match(usage(m), /has no schema, which this viewer does not know/);
});

test("another skill's manifest is refused", () => {
  assert.match(usage(base({ skill: 'outsystems-app-architecture' })), /written by 'outsystems-app-architecture', not outsystems-tenant-architecture/);
});

test('unknown keys are refused, keys starting with _ are notes', () => {
  assert.match(usage(base({ deployment: {} })), /unknown key 'deployment'/);
  assert.doesNotThrow(() => B.parseManifest(base({ _note: 'written by the agent' })));
});

test('malformed entries are usage errors', () => {
  assert.match(usage('[]'), /not a JSON object/);
  assert.match(usage(base({ apps: [] })), /needs apps/);
  assert.match(usage(base({ apps: 'apps-page-1.json' })), /apps must be a list/);
  assert.match(usage(base({ apps: ['a.json', ''] })), /apps must be a list/);
  assert.match(usage(base({ envs: '' })), /envs must name/);
  assert.match(usage(base({ tenant_hostname: 7 })), /tenant_hostname must be a string/);
  assert.match(usage(base({ health: { [PROD]: 'h.json' } })), /health takes/);
  assert.match(usage(base({ health_skipped: { [PROD]: '' } })), /health_skipped takes/);
  assert.match(usage(base({ ai_skipped: 3 })), /ai_skipped must be/);
  assert.match(usage(base({ ai_connections: ['c.json'] })), /needs both ai_agents and ai_connections/);
});

test('a manifest that lists a file the folder lacks names it', () => {
  const r = run({ health: { [PROD]: ['health-missing.json'] } });
  assert.equal(r.code, 1);
  assert.match(r.err, /^BUILD: health-missing\.json is listed in manifest\.json but was not provided/);
});

test('apps_total and fetched_on are optional', () => {
  const r = run({ apps_total: undefined, fetched_on: undefined }, { apps: [fx('apps-page.json')] });
  assert.equal(r.code, 0);
});

// ---------------------------------------------------------------------------
// Matching manifest entries with the picked files
// ---------------------------------------------------------------------------

const pool = paths => paths.map(path => ({ path }));

test('a relative entry must sit next to the manifest', () => {
  const p = pool(['acme/manifest.json', 'acme/apps-page-1.json', 'other/apps-page-1.json']);
  assert.equal(B.resolveFile('apps-page-1.json', 'acme', p).path, 'acme/apps-page-1.json');
  assert.equal(B.resolveFile('./apps-page-1.json', 'acme', p).path, 'acme/apps-page-1.json');
  assert.equal(B.resolveFile('missing.json', 'acme', p), null);
  assert.equal(B.resolveFile('apps-page-1.json', '', pool(['apps-page-1.json'])).path, 'apps-page-1.json');
});

test('an absolute entry (an auto-saved result) is matched by its file name', () => {
  const ref = '/Users/someone/.claude/projects/-work/1234/tool-results/toolu_01.txt';
  assert.equal(B.resolveFile(ref, 'acme', pool(['acme/manifest.json', 'toolu_01.txt'])).path, 'toolu_01.txt');
  assert.equal(B.resolveFile(ref, 'acme', pool(['acme/manifest.json'])), null);
  // Two candidates: the longer matching path tail wins.
  const two = pool(['a/tool-results/toolu_01.txt', 'b/other/toolu_01.txt']);
  assert.equal(B.resolveFile(ref, '', two).path, 'a/tool-results/toolu_01.txt');
});

test('absolute paths are recognised on every platform', () => {
  for (const p of ['/tmp/x.txt', 'C:\\Users\\x\\y.txt', 'c:/x.txt', '\\\\server\\share\\x.txt']) assert.ok(B.isAbsolutePath(p), p);
  for (const p of ['x.txt', './x.txt', 'sub/x.txt', 'C-x.txt']) assert.ok(!B.isAbsolutePath(p), p);
  assert.equal(B.normalizePath('a\\b/./c/../d.json'), 'a/b/d.json');
  const win = 'C:\\Users\\me\\.claude\\projects\\w\\s\\tool-results\\toolu_02.txt';
  assert.equal(B.resolveFile(win, '', pool(['toolu_02.txt'])).path, 'toolu_02.txt');
});

test('what a picked folder holds', () => {
  assert.deepEqual(B.classifyPaths(['w/outsystems-skills/outsystems-tenant-architecture/t1/manifest.json',
    'w/outsystems-skills/outsystems-tenant-architecture/t2/manifest.json']).paths.length, 2);
  assert.equal(B.classifyPaths([]).kind, 'none');
});

test('every failure is one line per problem, prefixed with its kind', () => {
  assert.deepEqual(B.formatError(new B.Incomplete(['a', 'b'])), ['INCOMPLETE: a', 'INCOMPLETE: b']);
  assert.deepEqual(B.formatError(new B.BadPage('x')), ['BAD PAGE: x']);
  assert.deepEqual(B.formatError(new TypeError('y')), ['BUILD: y']);
});
