// env-row field names and app_list pagination (ported from build.py's
// test_build_pages.py). The envelopes mirror the server's `env_list` and
// `app_list` (portfolios/v2 environments with `builtinDomain`; app_list
// capped at 500 rows per page with total/displayed/truncated/next_offset).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { B, run, page, TENANT } from './helpers.mjs';

const ENVS_V2 = {
  results: [
    {
      builtinDomain: 'acme-dev.example.app', defaultDomain: 'acme-dev.example.app',
      hosting: 'oscloud', key: 'e1', name: 'acme-dev', order: 0,
      portfolioKey: 'p1', purpose: 'Development', region: 'us-east-1', status: 'Ready'
    },
    {
      builtinDomain: 'acme.example.app', defaultDomain: 'acme.example.app',
      hosting: 'oscloud', key: 'e3', name: 'acme', order: 1000,
      portfolioKey: 'p1', purpose: 'Production', region: 'us-east-1', status: 'Ready'
    }
  ]
};
const ENVS_LEGACY = {
  results: [{ key: 'e1', name: 'acme-dev', purpose: 'Development', hostname: 'acme-dev.example.app', region: 'us-east-1' }]
};

const asset = i => ({
  assetKey: `k${String(i).padStart(4, '0')}`, name: `Asset ${i}`, assetType: 'WebApplication',
  revision: (i % 7) + 1, revisionDateTime: '2026-09-01T00:00:00Z', isExternal: false
});
const range = (a, b) => Array.from({ length: b - a }, (_, i) => a + i);
function appPage(rows, total, offset) {
  const truncated = offset + rows.length < total;
  return {
    results: rows, total, displayed: rows.length, truncated,
    next_offset: truncated ? offset + rows.length : null,
    pagination_hint: `Showing ${rows.length} of ${total}.`
  };
}
// No tenant_hostname here: the realm comes from the environments, as with build.py's bare run.
const go = (envs, pages) => run({ tenant_hostname: null }, { envs, apps: pages.map(p => page(p)) });

test('env rows use builtinDomain', () => {
  const r = go(ENVS_V2, [appPage(range(0, 3).map(asset), 3, 0)]);
  assert.equal(r.code, 0);
  assert.deepEqual(r.bundle.envs.map(e => e.host), ['acme-dev.example.app', 'acme.example.app']);
  const t = r.bundle.tenant;
  assert.ok(t.realm === 'acme' && t.region === 'us-east-1' && t.hosting === 'oscloud');
});

test('legacy hostname rows still work', () => {
  const r = go(ENVS_LEGACY, [appPage([asset(0)], 1, 0)]);
  assert.equal(r.code, 0);
  assert.equal(r.bundle.envs[0].host, 'acme-dev.example.app');
});

test('a truncated single page is refused and nothing is built', () => {
  // 515 assets, one page of 500: the shape of a tenant over the cap.
  const r = go(ENVS_V2, [appPage(range(0, 500).map(asset), 515, 0)]);
  assert.equal(r.code, 3);
  assert.equal(r.bundle, undefined);
  assert.match(r.err, /INCOMPLETE: app_list returned 500 of 515 assets/);
  assert.match(r.err, /limit: 500, offset: 500/);
});

test('two pages merge and the total is the server total', () => {
  const p1 = appPage(range(0, 500).map(asset), 515, 0);
  const p2 = appPage(range(500, 515).map(asset), 515, 500);
  const r = go(ENVS_V2, [p1, p2]);
  assert.equal(r.code, 0);
  assert.equal(r.bundle.assets.length, 515);
  assert.ok(r.meta.total === 515 && r.meta.count === 515);  // what the limit:1 probe reports
});

test('overlapping pages are deduplicated', () => {
  const p1 = appPage(range(0, 10).map(asset), 12, 0);
  p1.truncated = true; p1.next_offset = 10;
  const p2 = appPage(range(8, 12).map(asset), 12, 8);  // overlaps 8, 9
  const r = go(ENVS_V2, [p1, p2]);
  assert.equal(r.code, 0);
  assert.equal(r.bundle.assets.length, 12);
});

test('an envelope without total falls back to the row count', () => {
  const r = go(ENVS_V2, [{ results: range(0, 4).map(asset) }]);
  assert.equal(r.code, 0);
  assert.equal(r.meta.total, 4);
});

test('only the second page is refused even though it is not truncated', () => {
  // The agent forgot page 1: 15 rows, truncated false, total 515.
  const p2 = appPage(range(500, 515).map(asset), 515, 500);
  assert.equal(p2.truncated, false);
  assert.equal(go(ENVS_V2, [p2]).code, 3);
});

test('pages out of order still build when every asset is present', () => {
  const p1 = appPage(range(0, 500).map(asset), 515, 0);
  const p2 = appPage(range(500, 515).map(asset), 515, 500);
  const r = go(ENVS_V2, [p2, p1]);
  assert.equal(r.code, 0);
  assert.equal(r.meta.count, 515);
});

test('a repeated page is a bad page', () => {
  const p1 = page(appPage(range(0, 500).map(asset), 515, 0), 'apps-page-1.json');
  const r = run({ tenant_hostname: null }, { envs: ENVS_V2, apps: [p1, p1] });
  assert.equal(r.code, 1);
  assert.match(r.err, /^BAD PAGE: /);
});

test('a clamped page saved without its envelope is a bad page', () => {
  assert.equal(go(ENVS_V2, [{ results: range(0, 500).map(asset) }]).code, 1);
});

test('a missing tenant_id is a usage error', () => {
  const r = run({ tenant_id: undefined });
  assert.equal(r.code, 2);
  assert.match(r.err, /needs tenant_id/);
});

test('a page file given as the tenant_id is a usage error', () => {
  const r = run({ tenant_id: 'apps-page-1.json' });
  assert.equal(r.code, 2);
  assert.match(r.err, /must be the tenant id, not a page file/);
});

test('the tenant id is the one the manifest names', () => {
  assert.equal(go(ENVS_V2, [appPage([asset(0)], 1, 0)]).bundle.tenant.id, TENANT);
});

test('the apps_total the probe saw is compared with the pages', () => {
  const pages = [appPage(range(0, 3).map(asset), 3, 0)];
  const same = run({ tenant_hostname: null, apps_total: 3 }, { envs: ENVS_V2, apps: pages.map(p => page(p)) });
  assert.deepEqual(same.warnings, []);
  const moved = run({ tenant_hostname: null, apps_total: 4 }, { envs: ENVS_V2, apps: pages.map(p => page(p)) });
  assert.equal(moved.code, 0);
  assert.match(moved.err, /apps_total\), but the app_list pages report 3/);
});

test('a page that is missing from the folder is named', () => {
  const r = run({}, { apps: ['apps-page-1.json'] });
  assert.equal(r.code, 1);
  assert.match(r.err, /apps-page-1\.json is listed in manifest\.json but was not provided/);
  assert.ok(B.formatError(r.error)[0].startsWith('BUILD: '));
});
