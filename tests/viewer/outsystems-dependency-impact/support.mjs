// Shared helpers for the viewer's tests: the viewer's modules, the fixtures
// (reused from tests/skills/dependency-impact/fixtures by relative path) and
// a build over an in-memory folder laid out the way the skill writes it.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const VIEWER = new URL('../../../viewer/outsystems-dependency-impact/', import.meta.url);
const FIX = new URL('../../skills/dependency-impact/fixtures/', import.meta.url);

export const B = require(fileURLToPath(new URL('bundle.js', VIEWER)));
export const R = require(fileURLToPath(new URL('report.js', VIEWER)));
export const V = require(fileURLToPath(new URL('viewer.js', VIEWER)));

export const viewerFile = name => readFileSync(new URL(name, VIEWER), 'utf8');
export const fxText = name => readFileSync(new URL(name, FIX), 'utf8');
export const fx = name => JSON.parse(fxText(name));

export const LIB_CORE = 'a000007e-0000-4000-8000-00000000007e';   // Inventory Core Library
export const OS_UI = 'a00000ba-0000-4000-8000-0000000000ba';      // OutSystems UI
export const TESTLIB = 'a000005a-0000-4000-8000-00000000005a';    // TestLib
export const AGENT = 'a0000065-0000-4000-8000-000000000065';      // an Agent asset
export const CONN = 'a00000fd-0000-4000-8000-0000000000fd';       // an AIModelConnection asset

export const FORBIDDEN_FOR_UNKNOWN = ['No dependents', 'no issues', 'NoIssuesFound', 'safe'];

export const NOW = 1_800_000_000;   // a fixed clock for scannedAt

// A file entry the way the page holds one: its text and its mtime (seconds).
export const file = (value, mtime = NOW) =>
  ({ text: typeof value === 'string' ? value : JSON.stringify(value), mtime });

// One record per target in `impact/`, plus the asset list and env list
// fixtures beside it; returns the bundle.
export function build(records, { envList = true, files = {}, outside = {}, ...opts } = {}) {
  const all = {
    'tenant-assets.json': file(fxText('tenant-assets.json')),
    'env-list.json': file(fxText('env-list.json')),
    ...files,
  };
  for (const [key, rec] of Object.entries(records)) {
    all[`impact/${key}.json`] = file({ targetKey: key, ...rec });
  }
  return B.buildBundle({
    fs: B.memoryFs(all, outside),
    impactDir: 'impact',
    tenantAssets: ['tenant-assets.json'],
    envList: envList ? 'env-list.json' : null,
    tenantId: 'tenant-under-test',
    now: NOW,
    ...opts,
  });
}

// The two fixture records most tests start from.
export const coreRecord = () => ({
  launch: fx('launch-deletion-inventory-core.json'),
  result: fx('status-deletion-inventory-core.json'),
});
export const uiRecord = () => ({
  launch: fx('launch-deletion-outsystems-ui.json'),
  result: fx('status-deletion-outsystems-ui.json'),
});

// The asset list fixture as app_list returns its rows.
export const appListRows = (extra = () => ({})) =>
  fx('tenant-assets.json').map(a => ({ assetKey: a.k, name: a.n, assetType: a.t, ...extra(a) }));

export function assertUnknown(target, reasonFragment) {
  assert.equal(target.state, 'unknown', JSON.stringify(target));
  assert.deepEqual(target.users, []);
  assert.equal(target.total, 0);
  assert.ok(target.summary.startsWith('Impact unknown'), target.summary);
  assert.ok(target.summary.includes(reasonFragment), `${reasonFragment} not in: ${target.summary}`);
  assert.ok(target.summary.includes("not the same as 'no dependents'"), target.summary);
  for (const word of FORBIDDEN_FOR_UNKNOWN) {
    assert.ok(!target.summary.includes(word), `${word} in: ${target.summary}`);
  }
}

// Derived from the tool-error envelope, with the code and wording
// deploy_impact uses for a refused launch (server behaviour).
export function rejected(message) {
  const err = fx('tool-error-validation.json');
  err.category = err.data.category = 'UpstreamError';
  err.data.code = 'analysis_launch_rejected';
  err.data.upstream_status = 400;
  err.error = 'UpstreamError: deletion analysis rejected by the Dependency Management API ' +
              `(400 Bad Request): ${message}`;
  return err;
}
