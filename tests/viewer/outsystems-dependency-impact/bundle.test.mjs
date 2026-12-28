// bundle.js: deletion-impact records in, the report's data bundle out.
// Ported from tests/skills/dependency-impact/test_build_impact.py, which ran
// the skill's former build.py over the same fixtures.
//
// Fixtures (tests/skills/dependency-impact/fixtures/) follow the remote MCP
// server's response shapes; names, keys and hostnames are invented:
//   launch-deletion-*.json       deploy_impact {key, delete: true} responses
//   status-deletion-*.json       deploy_impact_status {analysis_id, kind}
//                                terminal responses (Inventory Core Library:
//                                1 dependent, WarningsFound; OutSystems UI:
//                                74 dependents, ErrorsFound)
//   launch-deletion-testlib.json a launch whose poll was never made correctly
//   tool-error-validation.json   that poll's error envelope
//   tenant-assets.json, env-list.json  tenant asset list / env_list
// The capped 200-of-N report, the Failed / Unknown / Finished-without-verdict
// results and the refused launch are derived next to the test that uses them.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  B, fx, fxText, file, build, coreRecord, uiRecord, appListRows, assertUnknown, rejected,
  LIB_CORE, OS_UI, TESTLIB, AGENT, CONN, FORBIDDEN_FOR_UNKNOWN, NOW,
} from './support.mjs';

const incomplete = (fragment) => (err) => {
  assert.ok(err instanceof B.IncompleteAssets, `${err.name}: ${err.message}`);
  assert.ok(err.message.includes(fragment), err.message);
  return true;
};

test('real deletion reports list the dependents', () => {
  const b = build({ [LIB_CORE]: coreRecord(), [OS_UI]: uiRecord() });
  const core = b.byTarget[LIB_CORE];
  assert.equal(core.state, 'known');
  assert.equal(core.n, 'Inventory Core Library');
  assert.equal(core.kind, 'LowCodeLibrary');
  assert.equal(core.total, 1);
  assert.equal(core.shown, 1);
  const user = core.users[0];
  assert.equal(user.n, 'Inventory Inspections');
  assert.equal(user.t, 'MobileApplication');
  assert.equal(user.sev, 'Warning');
  assert.equal(user.envs[0].en, 'acme-dev');   // env name resolved
  assert.equal(user.envs[0].r, 4);
  assert.equal(user.envs[0].c, 'LibraryDirect');

  const ui = b.byTarget[OS_UI];
  assert.equal(ui.state, 'known');
  assert.equal(ui.reportStatus, 'ErrorsFound');
  assert.equal(ui.total, 74);
  assert.equal(ui.shown, 74);
  assert.equal(ui.truncated, false);
  assert.equal(ui.summary, '74 dependents (ErrorsFound).');
  assert.equal(ui.users[0].sev, 'Error');   // worst severity across environments wins, errors first
  assert.ok(ui.users.some(u => u.n === 'Banking Sync Services'));
  assert.equal(b.stats.edgeCount, 75);
  assert.equal(b.stats.knownCount, 2);
  assert.equal(b.stats.unknownCount, 0);
  assert.equal(b.tenant.id, 'tenant-under-test');
});

test('without the env list, environments read as a key prefix', () => {
  const b = build({ [LIB_CORE]: coreRecord() }, { envList: false });
  const env = b.byTarget[LIB_CORE].users[0].envs[0];
  assert.equal(env.en, `${String(env.e).slice(0, 8)}…`);
});

test('a capped report says showing N of M', () => {
  // The server caps impactedAssets at 200 and reports the real total with
  // truncated: true. Built from the OutSystems UI fixture rows.
  const status = fx('status-deletion-outsystems-ui.json');
  const rows = status.report.impactedAssets;
  const capped = [];
  for (let i = 0; i < 200; i++) {
    const r = structuredClone(rows[i % rows.length]);
    r.assetKey = r.applicationKey = `${String(i).padStart(8, '0')}-0000-0000-0000-000000000000`;
    capped.push(r);
  }
  Object.assign(status.report, { impactedAssets: capped, displayed: 200, total: 312, truncated: true });
  const b = build({ [OS_UI]: { launch: fx('launch-deletion-outsystems-ui.json'), result: status } });
  const ui = b.byTarget[OS_UI];
  assert.equal(ui.total, 312);
  assert.equal(ui.shown, 200);
  assert.equal(ui.truncated, true);
  assert.ok(ui.summary.startsWith('Showing 200 of 312 dependents'), ui.summary);
  assert.equal(b.stats.edgeCount, 312);   // the real blast radius, not 200
});

test('a harness-cut response is partial, not complete', () => {
  // A harness that cuts large MCP results: the skill keeps status/total from
  // the visible tail and flags the record. Rows kept: 3 of 74.
  const status = fx('status-deletion-outsystems-ui.json');
  status.report.impactedAssets = status.report.impactedAssets.slice(0, 3);
  const b = build({ [OS_UI]: { launch: fx('launch-deletion-outsystems-ui.json'), result: status,
                               harnessTruncated: true } });
  const ui = b.byTarget[OS_UI];
  assert.equal(ui.state, 'known');
  assert.equal(ui.truncated, true);
  assert.ok(ui.summary.startsWith('Showing 3 of 74 dependents'), ui.summary);
  assert.ok(ui.summary.includes('harness cut the response'), ui.summary);
});

test('finished without a verdict is impact unknown', () => {
  // Finished but impactKnown false: the server withholds the report when
  // the verdict is unrecognised or self-contradictory.
  const status = fx('status-deletion-inventory-core.json');
  status.impactKnown = false;
  delete status.report;
  const b = build({ [LIB_CORE]: { launch: fx('launch-deletion-inventory-core.json'), result: status } });
  assertUnknown(b.byTarget[LIB_CORE], 'finished without a verdict');
  assert.equal(b.stats.unknownCount, 1);
  assert.equal(b.stats.edgeCount, 0);
});

test('impactKnown false with a stray report is still unknown', () => {
  // Never trust a report the server did not vouch for.
  const status = fx('status-deletion-inventory-core.json');
  status.impactKnown = false;
  const b = build({ [LIB_CORE]: { launch: fx('launch-deletion-inventory-core.json'), result: status } });
  assertUnknown(b.byTarget[LIB_CORE], 'finished without a verdict');
});

test('a failed analysis is impact unknown with its reason', () => {
  const status = { analysisKey: fx('launch-deletion-inventory-core.json').analysisKey,
                   assetKey: LIB_CORE, impactKnown: false, processStatus: 'Failed',
                   error: { message: 'Dependency graph unavailable' }, type: 'Deletion' };
  const b = build({ [LIB_CORE]: { launch: fx('launch-deletion-inventory-core.json'), result: status } });
  assertUnknown(b.byTarget[LIB_CORE], 'failed (Dependency graph unavailable)');
});

test('an Unknown process status is impact unknown', () => {
  const status = { analysisKey: fx('launch-deletion-inventory-core.json').analysisKey,
                   impactKnown: false, processStatus: 'Unknown', type: 'Deletion' };
  const b = build({ [LIB_CORE]: { launch: fx('launch-deletion-inventory-core.json'), result: status,
                                  gaveUp: 'unknown-status' } });
  assertUnknown(b.byTarget[LIB_CORE], 'processStatus: Unknown');
});

test('an analysis still in progress is impact unknown', () => {
  const status = { analysisKey: fx('launch-deletion-inventory-core.json').analysisKey,
                   impactKnown: false, processStatus: 'InProgress', type: 'Deletion' };
  const b = build({ [LIB_CORE]: { launch: fx('launch-deletion-inventory-core.json'), result: status,
                                  gaveUp: 'still-in-progress' } });
  assertUnknown(b.byTarget[LIB_CORE], 'still in progress');
});

test('launched but never polled is impact unknown', () => {
  // The TestLib analysis was launched, but the poll used the wrong
  // parameter name and errored, so no result exists.
  const b = build({ [TESTLIB]: { launch: fx('launch-deletion-testlib.json') } });
  assertUnknown(b.byTarget[TESTLIB], 'never polled');
});

test('an errored poll saved as the result is impact unknown', () => {
  const b = build({ [TESTLIB]: { launch: fx('launch-deletion-testlib.json'),
                                 result: fx('tool-error-validation.json') } });
  assertUnknown(b.byTarget[TESTLIB], 'Impact unknown');
});

test('a refused launch says analysis is not available for the type', () => {
  const b = build({
    [AGENT]: { launch: rejected('OS-DEP-40000 asset type not supported') },
    [CONN]: { skipped: 'type-unsupported', probeError: rejected('OS-DEP-40000 asset type not supported') },
  });
  const agent = b.byTarget[AGENT];
  assert.equal(agent.state, 'refused');
  assert.equal(agent.kind, 'Agent');
  assert.ok(agent.summary.startsWith('Deletion analysis not available for this asset (Agent)'), agent.summary);
  assert.ok(agent.summary.includes('analysis_launch_rejected'));
  assert.ok(agent.summary.includes("Dependents unknown, not 'no dependents'"));
  const conn = b.byTarget[CONN];
  assert.equal(conn.state, 'refused');
  assert.equal(conn.kind, 'AIModelConnection');
  assert.ok(conn.summary.includes('not available for this asset type (AIModelConnection)'), conn.summary);
  for (const t of [agent, conn]) {
    assert.deepEqual(t.users, []);
    for (const word of FORBIDDEN_FOR_UNKNOWN) assert.ok(!t.summary.includes(word), t.summary);
  }
  assert.equal(b.stats.refusedCount, 2);
  assert.equal(b.stats.unknownCount, 2);
});

test('an unavailable launch is unknown and worth retrying', () => {
  const err = rejected('');
  err.data.code = 'analysis_launch_unavailable';
  err.error = 'UpstreamError: deletion analysis could not reach the Dependency Management API ' +
              '(503 Service Unavailable)';
  const b = build({ [LIB_CORE]: { launch: err } });
  const t = b.byTarget[LIB_CORE];
  assertUnknown(t, 'could not be started (analysis_launch_unavailable');
  assert.ok(t.summary.includes('Worth retrying later'));
});

test('zero dependents only from a real verdict', () => {
  const status = fx('status-deletion-inventory-core.json');
  Object.assign(status.report, { impactedAssets: [], displayed: 0, total: 0, status: 'NoIssuesFound' });
  const b = build({ [LIB_CORE]: { launch: fx('launch-deletion-inventory-core.json'), result: status } });
  const t = b.byTarget[LIB_CORE];
  assert.equal(t.state, 'known');
  assert.equal(t.total, 0);
  assert.ok(t.summary.startsWith("No dependents: the platform's deletion analysis found none"), t.summary);
});

test("the tenant-architecture bundle is accepted as the asset list", () => {
  // Branch D may reuse outsystems-tenant-architecture's tenant-data.json.
  const bundle = { schema: 1, tenant: {}, envs: [], assets: fx('tenant-assets.json'),
                   deployments: null, health: null, ai: null };
  const b = build({ [LIB_CORE]: coreRecord() }, {
    files: { 'tenant-data.json': file(bundle) }, tenantAssets: ['tenant-data.json'] });
  const core = b.byTarget[LIB_CORE];
  assert.equal(core.n, 'Inventory Core Library');
  assert.equal(core.kind, 'LowCodeLibrary');
});

test('a resultFile and paged tenant assets', () => {
  // A record may point at the harness's saved output instead of inlining
  // it, and the asset list may arrive as several raw app_list pages.
  const compact = Object.fromEntries(fx('tenant-assets.json').map(a => [a.k, a]));
  const page1 = { results: [{ assetKey: OS_UI, name: compact[OS_UI].n, assetType: 'LowCodeLibrary', revision: 30 }],
                  truncated: true, next_offset: 1, total: 2, displayed: 1 };
  const page2 = { results: [{ assetKey: LIB_CORE, name: 'Inventory Core Library', assetType: 'LowCodeLibrary',
                              revision: 3 }],
                  truncated: false, total: 2, displayed: 1 };
  const b = build({
    [OS_UI]: { launch: fx('launch-deletion-outsystems-ui.json'), resultFile: 'raw/ui.status.json' },
    [LIB_CORE]: { launch: fx('launch-deletion-inventory-core.json'), resultFile: 'raw/missing.json' },
  }, {
    files: { 'impact/raw/ui.status.json': file(fxText('status-deletion-outsystems-ui.json')),
             'p1.json': file(page1), 'p2.json': file(page2) },
    tenantAssets: ['p1.json', 'p2.json'],
  });
  assert.equal(b.byTarget[OS_UI].state, 'known');
  assert.equal(b.byTarget[OS_UI].total, 74);
  assert.equal(b.byTarget[OS_UI].currentRev, 30);
  const core = b.byTarget[LIB_CORE];
  assert.equal(core.n, 'Inventory Core Library');   // name from page 2
  // An unread result file is unknown. build.py said "never polled"; the page
  // names the file, since the usual cause is a file the user did not add.
  assertUnknown(core, 'its saved report (missing.json) was not read');
});

test('a resultFile saved outside the folder is read by its file name', () => {
  const outsidePath = '/Users/someone/.claude/projects/p/tool-results/mcp-outsystems-deploy_impact_status-1.txt';
  const records = { [OS_UI]: { launch: fx('launch-deletion-outsystems-ui.json'), resultFile: outsidePath } };

  // Listed for the page to ask for, before any build.
  const fs0 = B.memoryFs({ [`impact/${OS_UI}.json`]: file({ targetKey: OS_UI, ...records[OS_UI] }) });
  assert.deepEqual(B.recordResultFiles(fs0, 'impact'),
    [{ role: 'resultFile', path: outsidePath, record: `impact/${OS_UI}.json` }]);

  const without = build(records);
  assertUnknown(without.byTarget[OS_UI], 'mcp-outsystems-deploy_impact_status-1.txt');

  // Claude Code saves a large result as the content-block list.
  const saved = JSON.stringify([{ type: 'text', text: fxText('status-deletion-outsystems-ui.json') }]);
  const withIt = build(records, { outside: { 'mcp-outsystems-deploy_impact_status-1.txt': file(saved) } });
  assert.equal(withIt.byTarget[OS_UI].state, 'known');
  assert.equal(withIt.byTarget[OS_UI].total, 74);
});

test('a target without a record is unknown, not dropped', () => {
  const missingKey = 'a0000999-0000-4000-8000-000000000999';
  const b = build({ [LIB_CORE]: coreRecord() }, {
    files: { 'targets.json': file([LIB_CORE, missingKey]) }, targets: 'targets.json' });
  const missing = b.byTarget[missingKey];
  assert.equal(missing.state, 'unknown');
  assert.ok(missing.summary.includes('no analysis record'), missing.summary);
  assert.equal(b.stats.targetCount, 2);
  assert.equal(b.stats.unknownCount, 1);
  assert.equal(b.stats.missingCount, 1);
  assert.ok(B.summaryLines(b)[0].includes('1 with no saved record'), B.summaryLines(b)[0]);
});

test('the report is dated by its oldest record, not the build', () => {
  const old = NOW - 20 * 3600;   // reused from an earlier run the same day
  const fs = B.memoryFs({
    'tenant-assets.json': file(fxText('tenant-assets.json')),
    [`impact/${LIB_CORE}.json`]: file({ targetKey: LIB_CORE, ...coreRecord() }, old),
    [`impact/${OS_UI}.json`]: file({ targetKey: OS_UI, ...uiRecord() }, NOW - 60),
  });
  const b = B.buildBundle({ fs, impactDir: 'impact', tenantAssets: ['tenant-assets.json'], now: NOW });
  assert.equal(b.tenant.scannedAt, old);
  const empty = B.buildBundle({ fs, impactDir: 'nothing-here', tenantAssets: ['tenant-assets.json'], now: NOW });
  assert.equal(empty.tenant.scannedAt, NOW);
  assert.equal(empty.stats.targetCount, 0);
});

test('a truncated asset page without its next page is incomplete', () => {
  const rows = appListRows(a => ({ revision: a.r }));
  const first = { results: rows.slice(0, 2), total: rows.length, displayed: 2, truncated: true, next_offset: 2 };
  const rest = { results: rows.slice(2), total: rows.length, displayed: rows.length - 2, truncated: false };
  const rec = { [LIB_CORE]: coreRecord() };
  const files = { 'p1.json': file(first), 'p2.json': file(rest) };
  assert.throws(() => build(rec, { files, tenantAssets: ['p1.json'] }), incomplete('offset: 2'));
  assert.equal(build(rec, { files, tenantAssets: ['p1.json', 'p2.json'] }).stats.knownCount, 1);

  // A truncated search plus a DIFFERENT complete search that happens to
  // report the same total is still incomplete.
  const [a, b, c] = rows;
  const cutSearch = { results: [a], total: 2, displayed: 1, truncated: true, next_offset: 1 };
  const other = { results: [b, c], total: 2, displayed: 2, truncated: false };
  const s = { 's1.json': file(cutSearch), 's2.json': file(other),
              's3.json': file({ ...other, results: [a], total: 1, displayed: 1 }) };
  assert.throws(() => build(rec, { files: s, tenantAssets: ['s1.json', 's2.json'] }),
    incomplete('starting at s1.json'));
  // Two complete searches, any totals, pass.
  assert.equal(build(rec, { files: s, tenantAssets: ['s3.json', 's2.json'] }).stats.knownCount, 1);
});

test('a truncated asset page without a total is incomplete', () => {
  const rows = appListRows();
  const files = { 'p.json': file({ results: rows.slice(0, 2), truncated: true, next_offset: 2 }) };
  assert.throws(() => build({ [LIB_CORE]: coreRecord() }, { files, tenantAssets: ['p.json'] }),
    incomplete('no `total`'));
});

test('a later page alone is not taken for a whole listing', () => {
  const rows = appListRows();
  const files = { 'p2.json': file({ results: rows.slice(2), total: rows.length + 10,
                                    displayed: rows.length - 2, truncated: false }) };
  assert.throws(() => build({ [LIB_CORE]: coreRecord() }, { files, tenantAssets: ['p2.json'] }),
    incomplete('later page'));
});

test('a status saved for another analysis or asset is unknown', () => {
  const status = fx('status-deletion-inventory-core.json');
  const cases = [
    [{ ...status, analysisKey: 'a0000777-0000-4000-8000-000000000777' }, 'analysis a0000777'],
    [{ ...status, assetKey: OS_UI }, `asset ${OS_UI}`],
  ];
  for (const [result, word] of cases) {
    const t = build({ [LIB_CORE]: { launch: fx('launch-deletion-inventory-core.json'), result } }).byTarget[LIB_CORE];
    assert.equal(t.state, 'unknown');
    assert.ok(t.summary.includes(word), t.summary);
    assert.deepEqual(t.users, []);
  }
});

test('one unreadable record is an unknown target, not a failed build', () => {
  const b = build({ [LIB_CORE]: coreRecord() }, {
    files: {
      [`impact/${OS_UI}.json`]: file(`{"targetKey": "${OS_UI}", "launch"`),   // cut
      [`impact/${TESTLIB}.json`]: file('[]'),                                  // not an object
    },
  });
  assert.equal(b.byTarget[LIB_CORE].state, 'known');
  for (const k of [OS_UI, TESTLIB]) {
    assert.equal(b.byTarget[k].state, 'unknown');
    assert.ok(b.byTarget[k].summary.includes('not a JSON object'), b.byTarget[k].summary);
  }
});

test('a launch and result saved as whole MCP results are unwrapped', () => {
  const wrap = payload => ({ content: [{ type: 'text', text: JSON.stringify(payload) }] });
  const b = build({ [LIB_CORE]: { launch: wrap(fx('launch-deletion-inventory-core.json')),
                                  result: wrap(fx('status-deletion-inventory-core.json')) } });
  assert.equal(b.byTarget[LIB_CORE].state, 'known');
  const sc = build({ [LIB_CORE]: { launch: { structuredContent: fx('launch-deletion-inventory-core.json') },
                                   result: { structuredContent: fx('status-deletion-inventory-core.json') } } });
  assert.equal(sc.byTarget[LIB_CORE].state, 'known');
});

test('a status without its launch record is not trusted', () => {
  const t = build({ [LIB_CORE]: { result: fx('status-deletion-inventory-core.json') } }).byTarget[LIB_CORE];
  assert.equal(t.state, 'unknown');
  assert.ok(t.summary.includes('without the launch record'), t.summary);
  assert.deepEqual(t.users, []);
});

test('a cut report without a total is never "no dependents"', () => {
  let status = fx('status-deletion-inventory-core.json');
  delete status.report.total;
  status.report.impactedAssets = [];
  let t = build({ [LIB_CORE]: { launch: fx('launch-deletion-inventory-core.json'), result: status,
                                harnessTruncated: true } }).byTarget[LIB_CORE];
  assert.equal(t.state, 'unknown');
  assert.ok(!t.summary.includes('No dependents'), t.summary);

  status = fx('status-deletion-inventory-core.json');
  delete status.report.total;
  status.report.truncated = true;
  const b = build({ [LIB_CORE]: { launch: fx('launch-deletion-inventory-core.json'), result: status } });
  t = b.byTarget[LIB_CORE];
  assert.equal(t.state, 'known');
  assert.equal(t.truncated, true);
  assert.ok(t.summary.startsWith('At least 1 dependent'), t.summary);
  // Every counter carries the lower bound, not an exact count.
  assert.equal(t.totalKnown, false);
  assert.equal(b.stats.edgeCountIsLowerBound, true);
  assert.ok(B.summaryLines(b)[1].startsWith('dependents: at least 1 '), B.summaryLines(b)[1]);

  const exact = build({ [LIB_CORE]: coreRecord() });
  assert.equal(exact.byTarget[LIB_CORE].totalKnown, true);
  assert.equal(exact.stats.edgeCountIsLowerBound, false);
});

test('a report without a total or truncation hint is still a lower bound', () => {
  const status = fx('status-deletion-inventory-core.json');
  delete status.report.total;
  delete status.report.truncated;
  const b = build({ [LIB_CORE]: { launch: fx('launch-deletion-inventory-core.json'), result: status } });
  const t = b.byTarget[LIB_CORE];
  assert.equal(t.totalKnown, false);
  assert.ok(t.summary.startsWith('At least 1 dependent '), t.summary);
  assert.equal(b.stats.edgeCountIsLowerBound, true);
});

test('a saved content-block report and several searches', () => {
  const status = fx('status-deletion-inventory-core.json');
  const rows = appListRows(a => ({ revision: a.r, revisionDateTime: `${a.d}T00:00:00Z`, isExternal: a.x }));
  rows.sort((x, y) => (x.assetKey !== LIB_CORE) - (y.assetKey !== LIB_CORE));   // the target in the first search
  const files = {
    [`impact/raw/${LIB_CORE}.status.json`]: file([{ type: 'text', text: JSON.stringify(status) }]),
    // One file per search, and a hand-merged list of raw rows.
    'ta-1.json': file({ results: rows.slice(0, 1) }),
    'ta-2.json': file({ results: rows.slice(1) }),
    'merged.json': file(rows),
  };
  const rec = { [LIB_CORE]: { launch: fx('launch-deletion-inventory-core.json'),
                              resultFile: `raw/${LIB_CORE}.status.json` } };
  for (const tenantAssets of [['ta-1.json', 'ta-2.json'], ['merged.json']]) {
    const t = build(rec, { files, tenantAssets }).byTarget[LIB_CORE];
    assert.equal(t.state, 'known');
    assert.equal(t.n, 'Inventory Core Library');
  }
});

test("a targets list limits the page to this run's scope", () => {
  const records = { [LIB_CORE]: coreRecord(), [AGENT]: coreRecord() };
  const rows = [{ key: LIB_CORE, name: 'Inventory Core Library', type: 'LowCodeLibrary' }];
  // As a file the manifest names, in either shape the skill writes it ...
  for (const value of [rows, { targets: rows }]) {
    const b = build(records, { files: { 'targets.json': file(value) }, targets: 'targets.json' });
    assert.deepEqual(Object.keys(b.byTarget), [LIB_CORE]);
    assert.equal(b.stats.targetCount, 1);
  }
  // ... or inline in the manifest.
  assert.deepEqual(Object.keys(build(records, { targets: [LIB_CORE] }).byTarget), [LIB_CORE]);
  // Without one, every record in the folder shows.
  assert.equal(Object.keys(build(records).byTarget).length, 2);
  // A row without a key stops the build with its reason.
  assert.throws(() => build(records, { targets: [{ name: 'x' }] }),
    err => err instanceof B.BuildError && err.message.includes('a row has no key'));
});

test('an asset list in no known shape stops the build with its reason', () => {
  for (const [value, fragment] of [
    [{ results: 'x' }, '"results" is not a list'],
    [{ results: [{ name: 'no key' }] }, 'has no assetKey'],
    [{ foo: 1 }, 'must be a list'],
    [[{ n: 'no k' }], 'has no "k" key'],
  ]) {
    assert.throws(() => build({ [LIB_CORE]: coreRecord() }, { files: { 'bad.json': file(value) },
                                                             tenantAssets: ['bad.json'] }),
      err => err instanceof B.BuildError && err.message.includes(fragment), fragment);
  }
  assert.throws(() => build({}, { tenantAssets: ['absent.json'] }),
    err => err instanceof B.BuildError && err.message.includes('absent.json: the file is missing'));
});

test("the summary lines carry build.py's counts", () => {
  const b = build({
    [LIB_CORE]: coreRecord(), [OS_UI]: uiRecord(),
    [AGENT]: { launch: rejected('OS-DEP-40000 asset type not supported') },
    [TESTLIB]: { launch: fx('launch-deletion-testlib.json') },
  });
  assert.deepEqual(B.summaryLines(b), [
    '4 targets analysed · 2 impact known · 2 impact unknown (1 not available)',
    'dependents: 75 (sum of report totals) · 75 distinct consumer assets listed',
  ]);
});
