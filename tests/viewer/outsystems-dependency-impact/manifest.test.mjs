// manifest.json (the file the skill writes for the viewer) and the path
// helpers the page uses to find the files it names.
import test from 'node:test';
import assert from 'node:assert/strict';
import { B, V, fx, fxText, file, coreRecord, LIB_CORE, OS_UI } from './support.mjs';

const manifest = (extra = {}) => JSON.stringify({
  schema: 1, skill: 'outsystems-dependency-impact', tenantId: 'tenant-under-test',
  impactDir: 'impact', tenantAssets: ['tenant-assets.json'], envList: 'env-list.json', ...extra,
});

const refused = (fragment) => (err) => {
  assert.ok(err instanceof B.BuildError, `${err.name}: ${err.message}`);
  assert.ok(err.message.includes(fragment), err.message);
  return true;
};

test('a schema 1 manifest reads into the build roles', () => {
  const m = B.readManifest(manifest({ targets: './targets.json', impactDir: './impact/' }));
  assert.deepEqual(m, {
    schema: 1, tenantId: 'tenant-under-test', impactDir: 'impact',
    tenantAssets: ['tenant-assets.json'], envList: 'env-list.json', targets: 'targets.json',
  });
  assert.deepEqual(B.manifestFiles(m), [
    { role: 'tenantAssets', path: 'tenant-assets.json' },
    { role: 'envList', path: 'env-list.json' },
    { role: 'targets', path: 'targets.json' },
  ]);
});

test('optional roles may be left out, and targets may be inline', () => {
  const m = B.readManifest(JSON.stringify({ schema: 1, impactDir: 'impact', tenantAssets: ['a.json'],
                                            targets: [LIB_CORE] }));
  assert.equal(m.tenantId, '');
  assert.equal(m.envList, null);
  assert.deepEqual(m.targets, [LIB_CORE]);
  assert.deepEqual(B.manifestFiles(m), [{ role: 'tenantAssets', path: 'a.json' }]);
});

test('an unknown schema is refused with what to do', () => {
  for (const [extra, said] of [[{ schema: 2 }, 'schema 2'], [{ schema: '1' }, 'schema "1"'],
                               [{ schema: undefined }, 'no schema number']]) {
    assert.throws(() => B.readManifest(manifest(extra)), (err) => {
      assert.ok(err instanceof B.BuildError);
      assert.ok(err.message.startsWith(`manifest.json has ${said}; this page reads schema 1 only`), err.message);
      assert.ok(err.message.includes('update the OutSystems plugin and run the skill again'), err.message);
      return true;
    });
  }
});

test("another skill's manifest is refused by name", () => {
  assert.throws(() => B.readManifest(manifest({ skill: 'outsystems-tenant-architecture' })),
    refused('written by the outsystems-tenant-architecture skill'));
});

test('a manifest without its required roles is refused', () => {
  assert.throws(() => B.readManifest('{"schema": 1'), refused('not valid JSON'));
  assert.throws(() => B.readManifest('[]'), refused('not a JSON object'));
  assert.throws(() => B.readManifest(JSON.stringify({ schema: 1, tenantAssets: ['a.json'] })),
    refused('impactDir is required'));
  for (const tenantAssets of [undefined, [], 'a.json']) {
    assert.throws(() => B.readManifest(JSON.stringify({ schema: 1, impactDir: 'impact', tenantAssets })),
      refused('tenantAssets must list at least one asset list file'));
  }
  assert.throws(() => B.readManifest(manifest({ tenantAssets: ['a.json', ' '] })),
    refused('each tenantAssets entry must be a file path'));
  assert.throws(() => B.readManifest(manifest({ envList: 3 })), refused('envList must be a file path'));
});

test('absolute paths are kept; relative ones are normalised', () => {
  const abs = ['/Users/someone/x.txt', '~/x.txt', 'C:\\Users\\someone\\x.txt', 'C:/x.txt', '\\\\server\\share\\x'];
  for (const p of abs) assert.ok(B.isAbsolute(p), p);
  for (const p of ['impact/x.json', './x.json', '../x.json', 'C-drive.json']) assert.ok(!B.isAbsolute(p), p);
  assert.equal(B.joinPath('', './impact//raw/../x.json'), 'impact/x.json');
  assert.equal(B.joinPath('impact', 'raw/x.json'), 'impact/raw/x.json');
  assert.equal(B.joinPath('', '../../other/T/a.json'), '../../other/T/a.json');
  assert.equal(B.joinPath('a', '../../b.json'), '../b.json');
  assert.equal(B.baseName('C:\\x\\y\\mcp-1.txt'), 'mcp-1.txt');
  const m = B.readManifest(manifest({ tenantAssets: ['/Users/someone/tool-results/mcp-app_list-1.txt'] }));
  assert.deepEqual(m.tenantAssets, ['/Users/someone/tool-results/mcp-app_list-1.txt']);
});

test('the page lists result files by the path each record names', () => {
  const fs = B.memoryFs({
    [`impact/${LIB_CORE}.json`]: file({ targetKey: LIB_CORE, launch: {}, resultFile: 'raw/core.json' }),
    [`impact/${OS_UI}.json`]: file({ targetKey: OS_UI, ...coreRecord(), resultFile: 'ignored.json' }),
    'impact/broken.json': file('{'),
    'impact/notes.txt': file('not a record'),
    'impact/raw/core.json': file('{}'),   // in a subfolder: not a record
  });
  assert.deepEqual(B.recordResultFiles(fs, 'impact'),
    [{ role: 'resultFile', path: 'impact/raw/core.json', record: `impact/${LIB_CORE}.json` }]);
});

test('memoryFs matches a file outside the folder by its name', () => {
  const fs = B.memoryFs({ 'a/b.json': file('1') }, { 'mcp-x.txt': file('2') });
  assert.equal(fs.read('a/b.json').text, '1');
  assert.equal(fs.read('/anywhere/else/mcp-x.txt').text, '2');
  assert.equal(fs.read('C:\\Users\\u\\mcp-x.txt').text, '2');
  assert.equal(fs.read('mcp-x.txt'), null);   // a relative path is never matched by name
  assert.deepEqual(fs.list('a'), ['a/b.json']);
  assert.deepEqual(fs.list('a/'), ['a/b.json']);
  assert.deepEqual(fs.list('missing'), []);
});

test('the viewer strips the picked folder name and finds the shallowest manifest', () => {
  assert.equal(V.topFolder(['T/manifest.json', 'T/impact/a.json']), 'T');
  assert.equal(V.topFolder(['manifest.json', 'impact/a.json']), '');
  assert.equal(V.topFolder(['A/x.json', 'B/y.json']), '');
  assert.equal(V.topFolder([]), '');
  assert.deepEqual(V.findManifests(['b/c/manifest.json', 'x.json', 'manifest.json', 'a/manifest.json']),
    ['manifest.json', 'a/manifest.json', 'b/c/manifest.json']);
  assert.equal(V.relativeKey('', 'impact/a.json'), 'impact/a.json');
  assert.equal(V.relativeKey('outsystems-dependency-impact/T', 'outsystems-dependency-impact/T/impact/a.json'),
    'impact/a.json');
  assert.equal(V.relativeKey('outsystems-dependency-impact/T', 'outsystems-tenant-architecture/T/tenant-data.json'),
    '../../outsystems-tenant-architecture/T/tenant-data.json');
});

test('a manifest that reuses the tenant-architecture asset list builds from the outsystems-skills folder', () => {
  // The user picks outsystems-skills, which holds both skills' folders. The
  // page reads paths relative to the manifest's folder, the way load() does.
  const T = 'tenant-under-test';
  const tenantData = { schema: 1, tenant: {}, envs: [], assets: fx('tenant-assets.json') };
  const picked = {
    [`outsystems-skills/outsystems-dependency-impact/${T}/manifest.json`]:
      manifest({ tenantAssets: [`../../outsystems-tenant-architecture/${T}/tenant-data.json`], envList: undefined }),
    [`outsystems-skills/outsystems-dependency-impact/${T}/impact/${LIB_CORE}.json`]:
      JSON.stringify({ targetKey: LIB_CORE, ...coreRecord() }),
    [`outsystems-skills/outsystems-tenant-architecture/${T}/tenant-data.json`]: JSON.stringify(tenantData),
    [`outsystems-skills/outsystems-tenant-architecture/${T}/manifest.json`]:
      JSON.stringify({ schema: 1, skill: 'outsystems-tenant-architecture' }),
  };
  const paths = Object.keys(picked);
  const top = V.topFolder(paths);
  const inFolder = Object.fromEntries(paths.map(p => [p.slice(top.length + 1), picked[p]]));
  const found = V.findManifests(Object.keys(inFolder)).flatMap((p) => {
    try { return [{ path: p, manifest: B.readManifest(inFolder[p]) }]; } catch (exc) { return []; }
  });
  assert.equal(found.length, 1);
  const base = found[0].path.replace(/\/manifest\.json$/, '');
  const m = found[0].manifest;
  const files = {};
  for (const [p, text] of Object.entries(inFolder)) files[V.relativeKey(base, p)] = file(text);
  for (const f of B.manifestFiles(m)) assert.ok(files[f.path], f.path);
  const b = B.buildBundle({ fs: B.memoryFs(files), impactDir: m.impactDir, tenantAssets: m.tenantAssets,
                            envList: m.envList, tenantId: m.tenantId, targets: m.targets });
  assert.equal(b.byTarget[LIB_CORE].state, 'known');
  assert.equal(b.byTarget[LIB_CORE].n, 'Inventory Core Library');
  assert.equal(b.tenant.id, T);
});

test('the env list is optional even when named', () => {
  const fs = B.memoryFs({
    'tenant-assets.json': file(fxText('tenant-assets.json')),
    [`impact/${LIB_CORE}.json`]: file({ targetKey: LIB_CORE, ...coreRecord() }),
  });
  const b = B.buildBundle({ fs, impactDir: 'impact', tenantAssets: ['tenant-assets.json'], envList: 'env-list.json' });
  assert.equal(b.byTarget[LIB_CORE].state, 'known');
});
