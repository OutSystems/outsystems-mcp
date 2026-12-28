// The app_refs dependency parser: the former
// tests/skills/app-architecture/test_build_deps.py, run against build.js.
//
// Payloads are app_refs answers in the server's shapes (schemaVersion 2,
// source context-service; schemaVersion 3, source stored-xre; names and keys
// invented) plus the legacy and oml-fallback shapes the parser stays
// tolerant of.
import test from 'node:test';
import assert from 'node:assert/strict';
import { B } from './helpers.mjs';

/** build.py's _build_deps: the parser over a saved file's text. */
const depsFor = payload => B.refsDeps(JSON.parse(JSON.stringify(payload)));

// app_refs response for an example app, WebPortal (a00000f5).
const LIVE_CONTEXT_SERVICE = {
  assetKey: 'a00000f5-0000-4000-8000-0000000000f5',
  schemaVersion: 2,
  source: 'context-service',
  references: [
    { kinds: ['entities'], producerAssetKey: 'a000004f-0000-4000-8000-00000000004f', producerAssetName: 'OutSystemsCharts' },
    { kinds: ['entities'], producerAssetKey: 'a0000061-0000-4000-8000-000000000061', producerAssetName: '(System)' },
    { kinds: ['entities'], producerAssetKey: 'a0000062-0000-4000-8000-000000000062', producerAssetName: 'OutSystemsSampleData' },
    { kinds: ['entities'], producerAssetKey: 'a000007c-0000-4000-8000-00000000007c', producerAssetName: 'UltimatePDF' },
    { kinds: ['entities'], producerAssetKey: 'a00000ba-0000-4000-8000-0000000000ba', producerAssetName: 'OutSystemsUI' },
    { kinds: ['entities'], producerAssetKey: 'a00000f7-0000-4000-8000-0000000000f7', producerAssetName: 'WebPortalTheme' },
    { kinds: ['entities'], producerAssetKey: 'a0000125-0000-4000-8000-000000000125', producerAssetName: 'OutSystemsDataGrid' },
  ],
};

test('the context-service shape yields the non-builtin dependencies', () => {
  // The producerAssetName / producerAssetKey / kinds shape must not be dropped.
  const deps = depsFor(LIVE_CONTEXT_SERVICE);
  assert.deepEqual(deps.map(d => d.n).sort(), ['OutSystemsDataGrid', 'UltimatePDF', 'WebPortalTheme']);
  const byName = Object.fromEntries(deps.map(d => [d.n, d]));
  const pdf = byName.UltimatePDF;
  assert.equal(pdf.k, 'a000007c-0000-4000-8000-00000000007c');
  assert.equal(pdf.kind, 'entities');                 // kinds[] mapped to a scalar
  assert.equal(pdf.cat, 'Library');                   // an entity import is a library
  assert.ok(!('(System)' in byName) && !('OutSystemsUI' in byName));   // built-ins filtered out
});

test('the legacy shape still parses and categorizes AI models', () => {
  const deps = depsFor({
    assetKey: 'legacy',
    references: [
      { moduleKey: 'mk-ai', name: 'MyGPT', kind: 'AIModelConnection', revision: 4 },
      { moduleKey: 'mk-lib', name: 'SomeLib', kind: 'eSpace', revision: 2 },
      { moduleKey: 'mk-sys', name: '(System)', kind: 'eSpace', revision: 1 },
    ],
  });
  const byName = Object.fromEntries(deps.map(d => [d.n, d]));
  assert.deepEqual(Object.keys(byName).sort(), ['MyGPT', 'SomeLib']);
  assert.equal(byName.MyGPT.cat, 'AIModel');
  assert.equal(byName.MyGPT.kind, 'AIModelConnection');
  assert.equal(byName.MyGPT.rev, '4');
  assert.equal(byName.MyGPT.k, 'mk-ai');
  assert.equal(byName.SomeLib.cat, 'Library');
});

test('the oml-fallback importedKind shape', () => {
  const deps = depsFor({ assetKey: 'oml', schemaVersion: 2, source: 'oml-fallback',
    references: [{ producerAssetKey: 'pk1', producerAssetName: 'SomeLib', importedKind: 'eSpace' }] });
  assert.deepEqual(deps, [{ k: 'pk1', n: 'SomeLib', kind: 'eSpace', cat: 'Library', rev: '' }]);
});

test('the stored-xre importedKind shape', () => {
  // schemaVersion 3 / stored-xre uses producerAsset* + importedKind, reports
  // indexedKinds as [], and names its revision when it is older than the newest.
  const payload = { schemaVersion: 3, source: 'stored-xre', assetKey: 'stored', degraded: false,
    references: [{ producerAssetKey: 'pk1', producerAssetName: 'SomeLib', importedKind: 'Extension' }],
    indexedKinds: [], fallbackReason: 'not_indexed', revision: 7, latestRevision: 8 };
  const deps = depsFor(payload);
  assert.deepEqual(deps, [{ k: 'pk1', n: 'SomeLib', kind: 'Extension', cat: 'Library', rev: '' }]);
  assert.deepEqual(B.refsCoverage(payload), { source: 'stored-xre', indexedKinds: [], coverage: null });
  assert.ok(!('origin' in deps[0]));
});

test('stored-xre rows keep their declared origin', () => {
  // A server that marks every row origin: declared; a row with no kind carries origin alone.
  const payload = { schemaVersion: 3, source: 'stored-xre', assetKey: 'stored', degraded: false,
    references: [
      { producerAssetKey: 'pk1', producerAssetName: 'SomeLib', importedKind: 'Extension', origin: 'declared' },
      { producerAssetKey: 'pk2', producerAssetName: 'OtherLib', origin: 'declared' },
    ],
    indexedKinds: [], fallbackReason: 'not_indexed' };
  assert.deepEqual(depsFor(payload).map(d => [d.n, d.kind, d.origin]),
    [['SomeLib', 'Extension', 'declared'], ['OtherLib', '', 'declared']]);
  assert.deepEqual(B.refsCoverage(payload), { source: 'stored-xre', indexedKinds: [], coverage: null });
});

// A context-service answer where the server added the stored graph's declared
// modules because indexedKinds lacks actions, blocks and structures.
const MERGED = {
  assetKey: 'a00000f5-0000-4000-8000-0000000000f5',
  schemaVersion: 2,
  source: 'context-service',
  degraded: false,
  indexedKinds: ['entities'],
  references: [
    { kinds: ['entities'], producerAssetKey: 'a0000101-0000-4000-8000-000000000101', producerAssetName: 'SharedData', origin: 'indexed' },
    { importedKind: 'Extension', producerAssetKey: 'a0000102-0000-4000-8000-000000000102', producerAssetName: 'FileTools', origin: 'declared' },
    { producerAssetKey: 'a0000103-0000-4000-8000-000000000103', producerAssetName: 'HttpHelpers', origin: 'declared' },
  ],
  coverage: { declared: 'merged', revision: 5, latestRevision: 6,
    revisionNote: { text: 'Read from revision 5; the latest is 6.' },
    note: 'The stored app graph adds the modules the app declares.' },
};

test('a merged context-service answer keeps origin and coverage', () => {
  const deps = depsFor(MERGED);
  assert.deepEqual(deps.map(d => [d.n, d.kind, d.origin]),
    [['SharedData', 'entities', 'indexed'], ['FileTools', 'Extension', 'declared'], ['HttpHelpers', '', 'declared']]);
  assert.ok(deps.every(d => d.cat === 'Library'));
  assert.deepEqual(B.refsCoverage(MERGED), { source: 'context-service', indexedKinds: ['entities'],
    coverage: { declared: 'merged', revision: 5, latestRevision: 6 } });
});

test('unavailable coverage keeps its reason', () => {
  const payload = Object.assign({}, MERGED, { references: MERGED.references.slice(0, 1),
    coverage: { declared: 'unavailable', reason: 'supplement_late_start', note: '...' } });
  assert.deepEqual(B.refsCoverage(payload).coverage, { declared: 'unavailable', reason: 'supplement_late_start' });
});

test('a context-service answer without origin or coverage is read as before', () => {
  const payload = { schemaVersion: 2, source: 'context-service', indexedKinds: ['entities'],
    references: [{ kinds: ['entities'], producerAssetKey: 'k1', producerAssetName: 'SharedData' }] };
  assert.deepEqual(depsFor(payload), [{ k: 'k1', n: 'SharedData', kind: 'entities', cat: 'Library', rev: '' }]);
  assert.deepEqual(B.refsCoverage(payload), { source: 'context-service', indexedKinds: ['entities'], coverage: null });
});

test('an unknown origin and malformed coverage fields are dropped', () => {
  const payload = Object.assign({}, MERGED, { references: [Object.assign({}, MERGED.references[0], { origin: 'guessed' })],
    coverage: { declared: 'merged', revision: true, latestRevision: '6', reason: 3 } });
  assert.ok(!('origin' in depsFor(payload)[0]));
  assert.deepEqual(B.refsCoverage(payload).coverage, { declared: 'merged' });
  assert.equal(B.refsCoverage(Object.assign({}, MERGED, { coverage: 'merged' })).coverage, null);
  assert.equal(B.refsCoverage(Object.assign({}, MERGED, { coverage: { declared: null } })).coverage, null);
});

test('built-ins only yields no dependency', () => {
  assert.deepEqual(depsFor({ assetKey: 'b', references: [
    { kinds: ['entities'], producerAssetKey: 'k1', producerAssetName: '(System)' },
    { kinds: ['entities'], producerAssetKey: 'k2', producerAssetName: 'OutSystemsUI' },
  ] }), []);
});

test('a failed scan yields no dependency', () => {
  assert.deepEqual(depsFor({ assetKey: 'f', failed: true }), []);
});
