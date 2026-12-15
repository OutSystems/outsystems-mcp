// The schema-3 bundle: attributes and foreign keys, static-entity records,
// action signatures, screen inputs (and the absence of screen roles), AI
// model connections, the dependency-impact cache checks, deployments and
// revisions, Codex truncation rejection, and an end-to-end build of the
// sample fixtures. The former tests/skills/app-architecture/
// test_build_schema3.py, run against build.js; build.py's exit codes and
// stderr are build.js's errors (describeError) and its `log`.
//
// The fixtures are responses in the server's shapes for one example app,
// "IT Assets Portal" (names, keys, hostnames and emails are invented).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  B, APP, DEV, TEST, PROD, SRI, ref, missing, fixture, fixtureText, fixtureJson, viewerText,
  buildFixture, buildRows, entity, attr, thrown, reportParts,
} from './helpers.mjs';

const bundleOf = over => buildFixture(over).bundle;
/** The message the page shows for the error a call throws. */
const failure = fn => B.describeError(thrown(fn));
/** A JSON escape for `<` (backslash, u003c), built so no tool rewrites it. */
const LT = String.fromCharCode(92) + 'u003c';

const savedHtml = bundle => B.savedReportHtml(Object.assign({ bundle }, reportParts()));

// ---- attributes and foreign keys -------------------------------------------

test('foreign keys resolve owned to owned and owned to inherited on real data', () => {
  const b = bundleOf();
  const eq = entity(b, 'EquipmentRequest');
  assert.deepEqual(attr(eq, 'AssetId').fk, { n: 'Asset', in: 'owned', k: entity(b, 'Asset').k });
  assert.equal(attr(eq, 'RequestStatusId').fk.in, 'owned');                // owned static entity
  const emp = attr(eq, 'EmployeeId');
  assert.equal(emp.fk.in, 'inherited');
  assert.equal(emp.fk.from, 'PeopleOnboarding');
  assert.equal(emp.fk.k, entity(b, 'Employee').k);
  assert.equal(emp.req, true);
  const pk = attr(eq, 'Id');
  assert.ok(pk.pk);
  assert.equal(pk.t, 'Long Integer');
  assert.ok(!('fk' in pk));
  assert.deepEqual(attr(entity(b, 'AccessBadge'), 'Notes'), { n: 'Notes', t: 'Text', len: '2000' });
});

test('foreign keys to platform and unknown entities', () => {
  const { bundle: b } = buildRows({ entities: [
    { key: 'e1', name: 'Ticket', isReferenced: false, additionalData: { attributes: [
      { name: 'OwnerId', dataType: 'User Identifier' },
      { name: 'LegacyId', dataType: 'Legacy Thing Identifier' },
      { name: 'Title', dataType: 'Text' }] } },
    { key: 'u1', name: 'User', isReferenced: true, producerAssetName: '(System)', additionalData: {} },
  ] });
  const t = entity(b, 'Ticket');
  assert.deepEqual(attr(t, 'OwnerId').fk, { n: 'User', in: 'platform', k: 'u1', from: '(System)' });
  assert.deepEqual(attr(t, 'LegacyId').fk, { n: 'Legacy Thing', in: 'external' });
  assert.ok(!('fk' in attr(t, 'Title')));
  assert.equal(b.inheritedBuiltinCount, 1);           // the platform row is counted, not listed
});

test('an owned name wins over an inherited name', () => {
  const { bundle: b } = buildRows({ entities: [
    { key: 'own', name: 'Status', isReferenced: false, isStatic: true, additionalData: {} },
    { key: 'lib', name: 'Status', isReferenced: true, producerAssetName: 'Lib', isStatic: true, additionalData: {} },
    { key: 't', name: 'Task', isReferenced: false, additionalData: { attributes: [{ name: 'StatusId', dataType: 'Status Identifier' }] } },
  ] });
  assert.equal(attr(entity(b, 'Task'), 'StatusId').fk.k, 'own');
});

// ---- static-entity records ---------------------------------------------------

test('records parse the JSON string from real data', () => {
  const b = bundleOf();
  const st = entity(b, 'AssetStatus');
  assert.deepEqual(st.records, ['InStock', 'Assigned', 'Retired', 'InRepair']);
  assert.equal(st.recordCount, 4);
  assert.deepEqual(entity(b, 'EmployeeStatus').records, []);   // "[]" on an inherited static entity
});

test('malformed records are empty with a warning, and the list is capped', () => {
  let log = [];
  assert.deepEqual(B.parseRecords('[not json', 'Broken', log), [[], 0, null]);
  assert.ok(log.some(l => l.includes('Broken') && l.includes('warning')));
  log = [];
  assert.deepEqual(B.parseRecords('{"a": 1}', 'NotAList', log)[0], []);
  assert.ok(log.some(l => l.includes('NotAList')));
  const many = JSON.stringify(Array.from({ length: B.RECORDS_KEEP + 7 }, (_, i) => `R${i}`));
  const [recs, n] = B.parseRecords(many, 'Many', []);
  assert.equal(recs.length, B.RECORDS_KEEP);
  assert.equal(n, B.RECORDS_KEEP + 7);
  assert.deepEqual(B.parseRecords([{ Identifier: 'A' }, { Label: 'B' }, 3], 'Mixed', [])[0], ['A', 'B', '3']);
  assert.deepEqual(B.parseRecords(null, 'Absent', []), [[], 0, null]);
});

// ---- the server's truncation marker ({"_truncated": true, "_originalBytes": N}) ----

const MARKER = { _truncated: true, _originalBytes: 4711 };

test('truncated records are reported as truncated, not as none', () => {
  assert.deepEqual(B.parseRecords(MARKER, 'Country', []), [[], null, 4711]);
  const page = fixtureJson('entities.json');
  page.data.find(e => e.name === 'AssetStatus').additionalData.records = MARKER;
  const b = bundleOf({ entities: [ref('e.json', page)] });
  const item = b.enums.find(e => e.n === 'AssetStatus');
  assert.deepEqual(item.records, []);
  assert.equal(item.recordCount, null);
  assert.equal(item.recordsTruncatedBytes, 4711);
});

test('truncated descriptions do not fail the build and say so', () => {
  const ents = fixtureJson('entities.json');
  const owned = ents.data.find(e => !e.isReferenced && (e.additionalData.attributes || []).length);
  owned.additionalData.attributes[0].description = MARKER;
  const acts = fixtureJson('actions.json');
  const withParams = acts.data.find(a => (a.additionalData.parameters || []).length);
  withParams.additionalData.parameters[0].description = MARKER;
  const b = bundleOf({ entities: [ref('e.json', ents)], actions: [ref('a.json', acts)] });
  const ent = b.entities.concat(b.enums).find(e => e.k === owned.key);
  assert.ok(ent.attrs.some(a => (a.d || '').includes('truncated it (4711 bytes)')));
  const act = b.actions.find(a => a.k === withParams.key);
  assert.ok(act.in.concat(act.out).some(x => (x.d || '').includes('truncated it (4711 bytes)')));
});

// ---- deployments: asset types env_apps cannot list, null revisions, degraded inputs ----

const depsFor = (appType, envApps) =>
  B.buildDeployments(fixtureJson('env-list.json'), envApps, 'k-app', 5, '2026-09-29T00:00:00Z', appType);

test('workflows are unknown everywhere, never not deployed', () => {
  const all = Object.fromEntries(fixtureJson('env-list.json').results.map(e => [e.key, { results: [], total: 0 }]));
  const d = depsFor('Workflow', all);
  assert.deepEqual(new Set(d.envs.map(e => e.status)), new Set(['unknown']));
  assert.ok(d.envs.every(e => e.reason.includes('workflows')));
});

test('libraries are not applicable and carry no drift', () => {
  const d = depsFor('LowCodeLibrary', {});
  assert.deepEqual(new Set(d.envs.map(e => e.status)), new Set(['n/a']));
  assert.ok(!d.envs.some(e => 'behind' in e));
});

test('a null deployed revision is deployed at an unknown revision', () => {
  const first = fixtureJson('env-list.json').results[0].key;
  const d = depsFor('WebApplication', { [first]: { results: [{ applicationKey: 'k-app', revision: null,
    deploymentDateTime: '2026-09-01T00:00:00Z' }] } });
  const row = d.envs.find(e => e.k === first);
  assert.equal(row.status, 'deployed');
  assert.equal(row.rev, null);
  assert.ok(!('behind' in row));
});

test('missing or failed optional inputs degrade instead of failing', () => {
  const err = ref('err.json', { isError: true, content: [{ type: 'text', text: 'boom' }] });
  const envs = fixtureJson('env-list.json').results;
  const b = bundleOf({ refs: missing('missing-refs.json'), revisions: err, envList: fixture('env-list.json'),
    envApps: envs.map(e => [e.key, err]) });
  assert.equal(b.revisions, null);
  // every env_apps call failed: the section is still there, every environment unknown
  assert.ok(b.deployments);
  assert.deepEqual(new Set(b.deployments.envs.map(e => e.status)), new Set(['unknown']));
});

test('connection rows are named by their own key and name', () => {
  assert.deepEqual(B.connectionDeps([
    { key: 'c1', name: 'MyAzure', isReferenced: true, providerName: 'Azure OpenAI' },
    { key: 'k-app', name: 'TheAppItself', isReferenced: false }], 'k-app'),
  [{ k: 'c1', n: 'MyAzure', kind: 'Azure OpenAI', cat: 'AIModel', rev: '' }]);
});

// ---- action signatures, screens, structures ------------------------------------

test('action signatures split inputs and outputs', () => {
  const b = bundleOf();
  const login = b.actions.find(a => a.n === 'DoLogin');
  assert.deepEqual(login.in.map(p => p.n), ['Username', 'Password']);
  assert.ok(login.in.every(p => p.req));
  assert.deepEqual(login.out.map(p => [p.n, p.t]), [['Success', 'Boolean'], ['ErrorMessage', 'Text']]);
  const csv = b.actions.find(a => a.n === 'GetAssetsCSV');
  assert.deepEqual(csv.in, []);
  assert.equal(csv.out[0].t, 'Binary Data');
  const [ins, outs] = B.signature({ additionalData: { parameters: [
    { name: 'X', dataType: 'Integer', parameterType: 1 }, { name: 'Y', dataType: 'Text', parameterType: 0 }] } });
  assert.deepEqual(outs.map(p => p.n), ['X']);         // numeric code without the label
  assert.deepEqual(ins.map(p => p.n), ['Y']);
});

test('screen inputs and title', () => {
  const b = bundleOf();
  const reset = b.screens.find(s => s.n === 'RecoverPasswordReset');
  assert.deepEqual(reset.inputs, [{ n: 'VerificationCode', t: 'Text' }, { n: 'Email', t: 'Email', req: true }]);
  assert.equal(reset.title, 'Set a new password');      // expression junk stripped
  assert.ok(!('title' in b.screens.find(s => s.n === 'MaintenanceContracts')));   // null title
});

test('screen roles never reach the bundle or the saved report', () => {
  // The payload's additionalData.roles comes from the model's screen.Roles list
  // without the access mode: a screen open to Everyone can list the app role.
  // Nothing may present it, so it is not in the bundle.
  const page = fixtureJson('screens.json');
  assert.ok(page.data.every(r => r.additionalData.roles.length));        // the payload carries them
  for (const r of page.data) r.additionalData.roles.push({ key: 'zz-role', name: 'ScreenOnlyRoleXyz', isReferenced: true });
  const b = bundleOf({ screens: [ref('screens.json', page)] });
  assert.ok(b.screens.every(s => !('roles' in s)));
  const html = savedHtml(b);
  for (const text of ['ScreenOnlyRoleXyz', 'zz-role', 'Screen → role', 'Roles recorded']) assert.ok(!html.includes(text), text);
  assert.ok(!('screenRoles' in B));
});

test('structure attributes are kept', () => {
  const rec = bundleOf().structures.find(s => s.n === 'StaticRecord');
  assert.deepEqual(rec.attrs, [{ n: 'Id', t: 'Integer' }, { n: 'Label', t: 'Text', len: '50' }]);
});

// ---- AI model connections and dedupe ------------------------------------------------

test('context connections become AIModel dependencies', () => {
  const b = bundleOf({ connections: [fixture('connections.json')], refs: fixture('refs.json') });
  assert.deepEqual(b.deps.filter(d => d.cat === 'AIModel').map(d => [d.n, d.kind]), [['AzureOpenAIDefault', 'Azure OpenAI']]);
  assert.deepEqual(b.deps.filter(d => d.cat === 'Library').map(d => d.n).sort(), ['PeopleOnboarding', 'vendor_contracts']);
  assert.equal(b.depsSource, 'app_refs');
});

test('connection and app_refs rows for the same asset dedupe to AIModel', () => {
  const conn = B.connectionDeps([
    { key: 'c1', name: 'GPT', producerAssetKey: 'c1', producerAssetName: 'GPT', isReferenced: true, assetKey: APP },
    { key: APP, name: 'Self', isReferenced: false, assetKey: APP }], APP);
  assert.deepEqual(conn.map(d => d.n), ['GPT']);       // the app itself is skipped
  const refs = B.refsDeps({ references: [
    { producerAssetKey: 'c1', producerAssetName: 'GPT', kinds: ['actions'] },
    { name: 'gpt', kind: 'eSpace' },                   // keyless, same name
    { producerAssetKey: 'l1', producerAssetName: 'Lib', kinds: ['entities'] }] });
  assert.deepEqual(B.mergeDeps(conn, refs).map(d => [d.n, d.cat]), [['GPT', 'AIModel'], ['Lib', 'Library']]);
});

// ---- dependency-impact refs cache ------------------------------------------------------
//
// build.py searched the dependency-impact cache folder for the app's refs
// file; the manifest now names that file itself ("refs_cache"), so only the
// checks on the file remain.

const HOUR = 3600 * 1000;
const cacheFile = (payload, mtime) => ref(`${APP}.json`, payload, mtime);

test('a failed-scan placeholder in the refs cache is a miss', () => {
  const now = Date.now();
  const [raw, reason] = B.refsCacheVerdict(cacheFile({ assetKey: APP, failed: true, reason: 'timeout' }, now), APP, null, now);
  assert.equal(raw, null);
  assert.ok(reason.includes('failed'));
});

test('a refs cache older than the revision is a miss, and a fresh one is a hit', () => {
  const now = Date.now();
  const good = { assetKey: APP, references: [{ producerAssetKey: 'l1', producerAssetName: 'Lib', kinds: ['entities'] }] };
  const p = cacheFile(good, now - HOUR);                               // written an hour ago
  const iso = ms => new Date(ms).toISOString().replace(/\.[0-9]{3}Z$/, '');
  const savedAfter = B.parseTs(`${iso(now - 60 * 1000)}.12345Z`);
  let [raw, reason] = B.refsCacheVerdict(p, APP, savedAfter, now);
  assert.equal(raw, null);
  assert.ok(reason.includes('revision'));
  const savedBefore = B.parseTs(`${iso(now - 2 * HOUR)}Z`);
  [raw, reason] = B.refsCacheVerdict(p, APP, savedBefore, now);
  assert.equal(reason, null);
  assert.deepEqual(raw, good);
  assert.ok(B.refsCacheVerdict(cacheFile(good, now - 25 * HOUR), APP, null, now)[1].includes('24h'));
  assert.ok(B.refsCacheVerdict(cacheFile(Object.assign({}, good, { assetKey: 'another-app' }), now), APP, null, now)[1]
    .includes('another app'));
});

test('the refs cache is used when app_refs failed, unless written before the revision', () => {
  // app_info.revisionDateTime is 2026-09-01T03:07:35Z.
  const failed = ref('refs-raw.json', { assetKey: APP, failed: true });
  const written = Date.UTC(2026, 8, 2);
  const cache = cacheFile({ assetKey: APP, references: [{ producerAssetKey: 'l1', producerAssetName: 'CachedLib', kinds: ['entities'] }] }, written);
  const b = B.buildBundle(Object.assign(baseInput(), { refs: failed, refsCache: cache }), { now: written + 60 * 1000 }).bundle;
  assert.deepEqual(b.deps.map(d => d.n), ['CachedLib']);
  assert.equal(b.depsSource, 'dependency-impact cache');
  const staleAt = Date.UTC(2026, 7, 1);
  const stale = cacheFile({ assetKey: APP, references: [{ producerAssetName: 'Old', kinds: ['entities'] }] }, staleAt);
  const out = B.buildBundle(Object.assign(baseInput(), { refsCache: stale }), { now: staleAt + 60 * 1000 });
  assert.deepEqual(out.bundle.deps, []);
  assert.equal(out.bundle.depsSource, null);
  assert.ok(out.log.some(l => l.includes('not used') && l.includes('revision')));
});

/** The six required inputs over the sample fixtures. */
function baseInput() {
  return { appInfo: fixture('app-info.json'), screens: [fixture('screens.json')], actions: [fixture('actions.json')],
    entities: [fixture('entities.json')], structures: [fixture('structures.json')], roles: [fixture('roles.json')] };
}

test("parseTs accepts the server's five-digit fraction", () => {
  const ts = B.parseTs('2026-08-14T02:50:26.41323Z');
  assert.notEqual(ts, null);
  assert.equal(ts % 1e6, 413230);                     // microseconds
  assert.equal(ts, Date.UTC(2026, 7, 14, 2, 50, 26) * 1000 + 413230);   // UTC
  assert.equal(B.parseTs('2026-08-14T03:50:26+01:00'), B.parseTs('2026-08-14T02:50:26Z'));
  assert.equal(B.parseTs('garbage'), null);
});

// ---- deployments and revisions ---------------------------------------------------------

const envApps = (rows, truncated = false, total = null) =>
  ({ results: rows, displayed: rows.length, total: total === null ? rows.length : total, truncated });

const ENVS = { results: [
  { key: 'd', name: 'dev', purpose: 'Development', order: 0 },
  { key: 'p', name: 'prod', purpose: 'Production', order: 1000 },
  { key: 't', name: 'test', purpose: 'NonProduction', order: 100 }] };

test('env_apps keeps only the exact app key', () => {
  const lookalike = { applicationKey: 'other', name: 'App Archive', revision: 99 };
  const dep = B.buildDeployments(ENVS, {
    d: envApps([lookalike, { applicationKey: APP, name: 'App', revision: 13, deploymentDateTime: '2026-09-01T03:07:37.008Z' }]),
    t: envApps([lookalike]),
    p: envApps([{ applicationKey: APP, name: 'App', revision: 9 }]),
  }, APP, 13, '2026-09-29T10:00:00Z');
  const by = Object.fromEntries(dep.envs.map(e => [e.n, e]));
  assert.deepEqual(dep.envs.map(e => e.n), ['dev', 'test', 'prod']);   // env_list order
  assert.equal(by.dev.status, 'deployed');
  assert.equal(by.dev.rev, 13);
  assert.equal(by.dev.behind, 0);
  assert.equal(by.test.status, 'not-deployed');                         // substring match only
  assert.equal(by.prod.rev, 9);
  assert.equal(by.prod.behind, 4);
  assert.equal(dep.fetchedAt, '2026-09-29T10:00:00Z');
  assert.equal(dep.latestRevision, 13);
});

test('deployments count only main\'s revisions as behind, not a branch\'s between them', () => {
  // Arrange - Development runs r12, a branch saved r13, main is at r14
  const deployed = { d: envApps([{ applicationKey: APP, name: 'App', revision: 12 }]) };
  const page = { results: [
    { revision: 14, isMain: true }, { revision: 13, isMain: false, branchRevision: 1 },
    { revision: 12, isMain: true }] };

  // Act
  const dep = B.buildDeployments(ENVS, deployed, APP, 14, 'now', undefined, page);

  // Assert
  assert.equal(dep.envs.find(e => e.n === 'dev').behind, 1);
});

test('deployments say behind with no number when the revisions page stops short of a branch', () => {
  // Arrange - the page shows only r14 and the branch's r13, not back to Development's r11
  const deployed = { d: envApps([{ applicationKey: APP, name: 'App', revision: 11 }]) };
  const page = { results: [{ revision: 14, isMain: true }, { revision: 13, isMain: false }], total: 4 };

  // Act
  const dep = B.buildDeployments(ENVS, deployed, APP, 14, 'now', undefined, page);

  // Assert
  assert.equal(dep.envs.find(e => e.n === 'dev').behind, true);
  assert.match(viewerText('view.js'), /e\.behind === true \? ' · behind'/);
});

test('deployments say behind with no number when an all-main page stops short of the deployed revision', () => {
  // Arrange - Production runs r30, the page holds main's r41-r50, and r31-r40 are off the page
  const deployed = { p: envApps([{ applicationKey: APP, name: 'App', revision: 30 }]) };
  const page = { results: Array.from({ length: 10 }, (_, i) => ({ revision: 50 - i, isMain: true })), total: 50 };

  // Act
  const dep = B.buildDeployments(ENVS, deployed, APP, 50, 'now', undefined, page);

  // Assert
  assert.equal(dep.envs.find(e => e.n === 'prod').behind, true);
});

test('deployments count exactly when the page starts one past the deployed revision', () => {
  // Arrange - Development runs r12; the page's oldest row is r13, a branch's
  const deployed = { d: envApps([{ applicationKey: APP, name: 'App', revision: 12 }]) };
  const page = { results: [{ revision: 15, isMain: true }, { revision: 14, isMain: true }, { revision: 13, isMain: false }] };

  // Act
  const dep = B.buildDeployments(ENVS, deployed, APP, 15, 'now', undefined, page);

  // Assert
  assert.equal(dep.envs.find(e => e.n === 'dev').behind, 2);
});

test('a deployment past main\'s latest is not behind', () => {
  // Arrange - Development runs r16, newer than main's r15
  const deployed = { d: envApps([{ applicationKey: APP, name: 'App', revision: 16 }]) };
  const page = { results: [{ revision: 16, isMain: false }, { revision: 15, isMain: true }] };

  // Act
  const dep = B.buildDeployments(ENVS, deployed, APP, 15, 'now', undefined, page);

  // Assert
  assert.equal(dep.envs.find(e => e.n === 'dev').behind, 0);
  assert.equal(B.buildDeployments(ENVS, deployed, APP, 15, 'now').envs.find(e => e.n === 'dev').behind, 0);
});

test('the bundle counts behind from the saved revisions page', () => {
  // Arrange - Development runs r12, a branch saved r13, main is at r14
  const info = Object.assign(fixtureJson('app-info.json'), { revision: 14, mainRevision: 14 });
  const page = { results: [{ revision: 14, isMain: true }, { revision: 13, isMain: false }, { revision: 12, isMain: true }], total: 3 };

  // Act
  const b = bundleOf({
    appInfo: ref('app-info.json', info),
    revisions: ref('revisions.json', page),
    envList: ref('env-list.json', { results: [{ key: 'd', name: 'dev', purpose: 'Development', order: 0 }] }),
    envApps: [['d', ref('env-apps-d.json', envApps([{ applicationKey: info.assetKey, name: 'App', revision: 12 }]))]],
  });

  // Assert
  assert.equal(b.deployments.envs[0].behind, 1);
});

test('deployments say behind with no number when the server could not mark the page', () => {
  // Arrange - Development runs r12, main is at r14, and the branch read failed: no row says whose it is
  const deployed = { d: envApps([{ applicationKey: APP, name: 'App', revision: 12 }]) };
  const page = { results: [15, 14, 13, 12].map(revision => ({ revision })), branchNote: 'Whether 4 of these revisions are main\'s could not be read' };

  // Act
  const dep = B.buildDeployments(ENVS, deployed, APP, 14, 'now', undefined, page);

  // Assert
  assert.equal(dep.envs.find(e => e.n === 'dev').behind, true);
});

test('deployments say behind with no number when the page is only partly marked', () => {
  // Arrange - r13 carries no isMain, so it may be a branch's
  const deployed = { d: envApps([{ applicationKey: APP, name: 'App', revision: 12 }]) };
  const page = { results: [{ revision: 14, isMain: true }, { revision: 13 }, { revision: 12, isMain: true }] };

  // Act
  const dep = B.buildDeployments(ENVS, deployed, APP, 14, 'now', undefined, page);

  // Assert
  assert.equal(dep.envs.find(e => e.n === 'dev').behind, true);
});

test('deployments subtract on a page from a server that marks no branches', () => {
  // Arrange - Developer Isolation off: no isMain and no branchNote, so every revision is main's
  const deployed = { d: envApps([{ applicationKey: APP, name: 'App', revision: 12 }]) };
  const page = { results: [14, 13, 12].map(revision => ({ revision })) };

  // Act
  const dep = B.buildDeployments(ENVS, deployed, APP, 14, 'now', undefined, page);

  // Assert
  assert.equal(dep.envs.find(e => e.n === 'dev').behind, 2);
});

test('deployments leave behind out when main\'s latest could not be read', () => {
  // Arrange - app_info has no mainRevision and says why; its revision r15 may be a branch's
  const info = Object.assign(fixtureJson('app-info.json'), { revision: 15, branchNote: 'Main\'s latest revision could not be read' });
  delete info.mainRevision;
  const base = {
    appInfo: ref('app-info.json', info),
    envList: ref('env-list.json', { results: [{ key: 'd', name: 'dev', purpose: 'Development', order: 0 }] }),
    envApps: [['d', ref('env-apps-d.json', envApps([{ applicationKey: info.assetKey, name: 'App', revision: 14 }]))]],
  };
  const marked = { results: [{ revision: 15, isMain: false }, { revision: 14, isMain: true }] };

  // Act
  const unknown = bundleOf(base).deployments.envs[0];
  const counted = bundleOf(Object.assign({ revisions: ref('revisions.json', marked) }, base)).deployments.envs[0];

  // Assert
  assert.ok(!('behind' in unknown), 'whether main moved past r14 is unknown');
  assert.equal(counted.behind, 0, 'a fully marked page still counts');
  assert.equal(B.mainRevisionState(info), 'unsure');
  assert.equal(B.mainRevisionState({ revision: 15 }), null);
  assert.equal(B.mainRevisionState({ revision: 15, mainRevision: 14, branchNote: 'x' }), 'main');
});

test('deployments say behind with no number when main\'s latest is known but the revisions page failed', () => {
  // Arrange - main is at r13 and Development runs r10; r11 and r12 may be a branch's, and app_revisions was saved as an error
  const info = Object.assign(fixtureJson('app-info.json'), { revision: 13, mainRevision: 13 });

  // Act
  const b = bundleOf({
    appInfo: ref('app-info.json', info),
    revisions: ref('revisions.json', { error: 'app_revisions failed' }),
    envList: ref('env-list.json', { results: [{ key: 'd', name: 'dev', purpose: 'Development', order: 0 }] }),
    envApps: [['d', ref('env-apps-d.json', envApps([{ applicationKey: info.assetKey, name: 'App', revision: 10 }]))]],
  });

  // Assert
  assert.equal(b.deployments.envs[0].behind, true);
});

test('the bundle subtracts when the server says nothing about branches', () => {
  // Arrange - app_info has neither mainRevision nor branchNote, and the page marks no row
  const info = Object.assign(fixtureJson('app-info.json'), { revision: 13 });
  delete info.mainRevision;
  delete info.branchNote;

  // Act
  const b = bundleOf({
    appInfo: ref('app-info.json', info),
    revisions: ref('revisions.json', { results: [13, 12, 11].map(revision => ({ revision })) }),
    envList: ref('env-list.json', { results: [{ key: 'd', name: 'dev', purpose: 'Development', order: 0 }] }),
    envApps: [['d', ref('env-apps-d.json', envApps([{ applicationKey: info.assetKey, name: 'App', revision: 10 }]))]],
  });

  // Assert
  assert.equal(b.deployments.envs[0].behind, 3);
});

test('a deployment at main\'s latest is not behind, whatever the page says', () => {
  // Arrange - Development runs main's r14, and the page couldn't be marked
  const deployed = { d: envApps([{ applicationKey: APP, name: 'App', revision: 14 }]) };
  const page = { results: [{ revision: 15 }, { revision: 14 }], branchNote: 'Whether 2 of these revisions are main\'s could not be read' };

  // Act
  const dep = B.buildDeployments(ENVS, deployed, APP, 14, 'now', undefined, page, 'main');

  // Assert
  assert.equal(dep.envs.find(e => e.n === 'dev').behind, 0);
});

test('deployments count behind from mainRevision, not a branch\'s latest revision', () => {
  const info = Object.assign(fixtureJson('app-info.json'), { revision: 15, mainRevision: 14 });
  const b = bundleOf({
    appInfo: ref('app-info.json', info),
    envList: ref('env-list.json', { results: [{ key: 'd', name: 'dev', purpose: 'Development', order: 0 }] }),
    envApps: [['d', ref('env-apps-d.json', envApps([{ applicationKey: info.assetKey, name: 'App', revision: 14 }]))]],
  });
  assert.equal(b.app.revision, 15);
  assert.equal(b.app.mainRevision, 14);
  assert.equal(b.deployments.latestRevision, 14);
  const dev = b.deployments.envs[0];
  assert.equal(dev.rev, 14);
  assert.ok(!dev.behind, 'Development runs main\'s latest: nothing behind');
  assert.equal(B.mainRevisionOf({ revision: 15 }), 15);
  assert.equal(B.mainRevisionOf({ revision: 15, mainRevision: 14 }), 14);
  assert.equal(bundleOf({ appInfo: ref('app-info.json', Object.assign(info, { mainRevision: null })) }).app.mainRevision, undefined);
  const view = viewerText('view.js');
  assert.match(view, /const mainRev = app\.mainRevision != null \? app\.mainRevision : app\.revision;/);
  assert.match(view, /'hdr-rev'\)\.textContent  = `r\$\{mainRev\}`/);
  assert.match(view, /'ctx-rev'\)\.textContent  = `r\$\{mainRev\}`/);
});

test('a truncated env_apps without a match is unknown, not undeployed', () => {
  let dep = B.buildDeployments(ENVS, {
    d: envApps(Array(3).fill({ applicationKey: 'x', name: 'App2' }), true),
    t: envApps([{ applicationKey: 'x', name: 'App2' }], false, 150),
    p: envApps([{ applicationKey: APP, name: 'App', revision: 2 }], true),
  }, APP, 13, 'now');
  const by = Object.fromEntries(dep.envs.map(e => [e.n, e]));
  assert.equal(by.dev.status, 'unknown');
  assert.ok(by.dev.reason.includes('truncated'));
  assert.equal(by.test.status, 'unknown');                              // displayed < total
  assert.equal(by.prod.status, 'deployed');                             // a match is a match, truncated or not
  dep = B.buildDeployments(ENVS, { d: envApps([]) }, APP, 13, 'now');
  assert.deepEqual(Object.fromEntries(dep.envs.map(e => [e.n, e.status])), { dev: 'not-deployed', test: 'unknown', prod: 'unknown' });
  assert.equal(B.buildDeployments(null, {}, APP, 13, 'now'), null);
});

test('revisions are compact, newest first', () => {
  let r = B.buildRevisions(fixtureJson('revisions.json'));
  assert.equal(r.total, 13);
  assert.deepEqual(r.rows.map(x => x.rev), [13, 12, 11, 10, 9]);
  assert.deepEqual(r.rows[0], { rev: 13, at: '2026-09-01T03:07:35.990488Z', digest: 'a0000070-0000-4000-8000-000000000070' });
  r = B.buildRevisions({ results: [{ revision: 1, tag: 'v1' }, { revision: 2 }], total: 2 });
  assert.deepEqual(r.rows, [{ rev: 2, at: '', digest: '' }, { rev: 1, at: '', digest: '', tag: 'v1' }]);
});

test('revisions label a branch\'s rows from isMain and keep main\'s as they were', () => {
  const r = B.buildRevisions({ results: [
    { revision: 15, isMain: false, branchKey: 'b-1', branchRevision: 2 },
    { revision: 14, isMain: true },
    { revision: 13, isMain: false, branchKey: 'b-1' },
    { revision: 12 },
  ], total: 15 });
  assert.equal(r.total, 15);
  assert.deepEqual(r.rows, [
    { rev: 15, at: '', digest: '', branch: { rev: 2 } },
    { rev: 14, at: '', digest: '' },
    { rev: 13, at: '', digest: '', branch: { rev: null } },
    { rev: 12, at: '', digest: '' },
  ]);
});

test('the recent-revisions table labels a branch\'s rows as not main', () => {
  // view.js runs inside the saved report with no access to build.js, so the
  // label is its own function: take its source from view.js and run it.
  const src = viewerText('view.js');
  const fn = src.match(/function branchLabel\(r\) \{[\s\S]*?\n    \}\n/);
  assert.ok(fn, 'view.js defines branchLabel');
  const branchLabel = new Function(`${fn[0]}; return branchLabel;`)();
  assert.equal(branchLabel({ rev: 15, branch: { rev: 2 } }), ' · branch revision 2, not main');
  assert.equal(branchLabel({ rev: 13, branch: { rev: null } }), ' · branch, not main');
  assert.equal(branchLabel({ rev: 14 }), '');
  assert.match(src, /r\.tag \? ' · ' \+ r\.tag : ''\}\$\{branchLabel\(r\)\}/, 'the revisions table appends the label');
});

// ---- harness truncation and bad input -----------------------------------------------

test('Codex truncation markers are refused as bad input', () => {
  const real = fixtureText('screens.json');
  const head = real.slice(0, 3000), tail = real.slice(-2000);
  for (const marker of ['Warning: truncated output (original token count: 21794)\nTotal output lines: 4\n\n',
    '…8805 tokens truncated…', '…12000 chars truncated…', '\n[... omitted 21 of 277 lines ...]\n']) {
    const cut = marker.startsWith('Warning') ? marker + head + tail : head + marker + tail;
    const { code, message } = failure(() => buildFixture({ screens: [ref('screens-raw.json', cut)] }));
    assert.equal(code, 'BAD INPUT', marker);
    assert.ok(message.startsWith('BAD INPUT') && message.includes('truncation'), message);
    assert.ok(message.includes('smaller `limit`'), message);
  }
  // The same words inside valid JSON (a tenant-chosen description) are data,
  // not a truncation: only the header at the start or an invalid body count.
  const page = JSON.parse(real);
  page.data[0].description = 'Warning: truncated output (original token count: 1), 12 tokens truncated';
  assert.ok(bundleOf({ screens: [ref('s.json', page)] }).screens.length);
});

test('an invalid JSON page is bad input', () => {
  const { message } = failure(() => buildFixture({ entities: [ref('entities-raw.json', '{"data": [ {"key": "a"')] }));
  assert.ok(message.startsWith('BAD INPUT') && message.includes('not valid JSON'), message);
});

test('env_apps must map ENV_KEY to a file path', () => {
  // build.py's --env-apps ENV_KEY=PATH is manifest.json's "env_apps": {ENV_KEY: path}.
  const manifest = env => JSON.stringify({ schema: 1, skill: B.SKILL, complete: true, app_info: 'a.json',
    screens: 's.json', actions: 'a.json', entities: 'e.json', structures: 'st.json', roles: 'r.json', env_apps: env });
  let { code, message } = failure(() => B.parseManifest(manifest('env-apps-dev.json')));
  assert.equal(code, 'MANIFEST');
  assert.ok(message.includes('"env_apps" must map each environment key to a file path'), message);
  ({ message } = failure(() => B.parseManifest(manifest({ [DEV]: '' }))));
  assert.ok(message.includes('ENV_KEY: file path'), message);
});

// ---- schema refusal and end to end -------------------------------------------------------

test('a saved schema-2 bundle is refused as stale', () => {
  const b2 = { app: { key: APP, name: 'App', type: 'WebApplication', revision: 3, description: '', date: '' },
    uiFlows: [], screens: [], actions: [], entities: [], inheritedEntities: [], enums: [],
    inheritedEnums: [], structures: [], roles: [], deps: [], inheritedCount: 0, inheritedBuiltinCount: 0 };
  const { code, message } = failure(() => B.readSavedBundle(JSON.stringify(b2)));
  assert.equal(code, 'STALE');
  assert.ok(message.includes('STALE') && message.includes('schema 2'), message);
});

/** Every input of the sample fixtures, the env_apps files keyed by environment. */
function fullInput() {
  return Object.assign(baseInput(), {
    connections: [fixture('connections.json')], refs: fixture('refs.json'), revisions: fixture('revisions.json'),
    envList: fixture('env-list.json'),
    envApps: [[DEV, fixture('env-apps-dev.json')], [TEST, fixture('env-apps-test.json')], [PROD, fixture('env-apps-prod.json')]],
  });
}

test('end-to-end build of the sample fixtures', () => {
  const input = fullInput();
  const { bundle: b } = B.buildBundle(input);
  const summary = B.summaryLines(b).join('\n');
  assert.ok(summary.includes('fkEdges:6') && summary.includes('aiModels:1') && summary.includes('r9'), summary);
  const html = savedHtml(b);
  assert.ok(html.includes(`integrity="${SRI}"`) && html.includes('crossorigin="anonymous"'));
  assert.ok(html.includes('"name":"IT Assets Portal"') && html.includes('"schema":3'));
  assert.ok(html.includes("typeof vis === 'undefined'") && html.includes('renderFallback'));
  assert.equal(b.schema, 3);
  assert.equal(b.app.revision, 13);
  assert.deepEqual(Object.fromEntries(b.deployments.envs.map(e => [e.purpose, e.status])),
    { Development: 'deployed', NonProduction: 'not-deployed', Production: 'deployed' });
  // The deployments are dated by the oldest env_apps file, not by the build
  // (build.py's meta.json "deployments_fetched_at").
  assert.equal(b.deployments.fetchedAt, B.isoUtc(Math.min(...input.envApps.map(([, r]) => r.mtime))));
  // A saved bundle opens again.
  assert.deepEqual(B.readSavedBundle(JSON.stringify(b)), b);
});

test('a script close tag in a description cannot break the saved report', () => {
  const b = bundleOf();
  b.app.description = 'evil </script><script>alert(1)</script> and <!--<script> too';
  const html = savedHtml(b);
  const line = html.split('\n').find(l => l.trimStart().startsWith('const APP_DATA'));
  assert.ok(!line.includes('<'));
  assert.ok(line.includes(`evil ${LT}/script>`) && line.includes(`${LT}!--${LT}script>`));
  assert.equal(html.split('</script>').length - 1, 2);   // the CDN tag and the report script only
});

test('a page without a data list is bad input', () => {
  const { message } = failure(() => buildFixture({ screens: [ref('screens-raw.json', '{"results": []}')] }));
  assert.ok(message.startsWith('BAD INPUT') && message.includes('no `data` list'), message);
});

test('failed context_connections degrade and are shown as not fetched', () => {
  let out = buildFixture({ connections: [missing('connections-raw.json')], refs: fixture('refs.json') });
  assert.ok(out.log.some(l => l.includes('AI model connections unavailable')));
  assert.deepEqual(out.bundle.depsUnavailable, ['AI model connections']);
  assert.ok(out.bundle.deps.every(d => d.cat !== 'AIModel'));
  out = buildFixture({ connections: [ref('connections-error.json', '{"error": "upstream timed out"}')], refs: fixture('refs.json') });
  assert.deepEqual(out.bundle.depsUnavailable, ['AI model connections']);
});

test('missing refs marks libraries as not fetched', () => {
  assert.deepEqual(bundleOf({ connections: [fixture('connections.json')] }).depsUnavailable, ['libraries']);
  assert.ok(viewerText('view.js').includes('deps-unavailable'));
});

const SERVER_ERROR = { error: 'UpstreamError: upstream timed out', data: { category: 'UpstreamError', code: 'upstream_error' } };

test('the server error shape with data metadata is an error, not data', () => {
  assert.ok(B.isErrorResult(SERVER_ERROR));
  assert.ok(!B.isErrorResult({ data: [], error: null }));
  const f = ref('err.json', SERVER_ERROR);
  // A failed env_apps call renders "unknown", never "not deployed".
  const raw = B.readOptional(f, 'env-apps d', []);
  const dep = B.buildDeployments(ENVS, { d: raw }, APP, 13, '2026-09-29T10:00:00Z');
  assert.equal(dep.envs.find(e => e.n === 'dev').status, 'unknown');
  // A failed context_connections call degrades instead of stopping the build.
  assert.deepEqual(bundleOf({ connections: [f], refs: fixture('refs.json') }).depsUnavailable, ['AI model connections']);
});

test('refs coverage is kept and shown', () => {
  const raw = fixtureJson('refs.json');
  assert.deepEqual(B.refsCoverage(raw), { source: 'context-service', indexedKinds: null, coverage: null });
  raw.indexedKinds = ['entities'];
  assert.deepEqual(B.refsCoverage(raw), { source: 'context-service', indexedKinds: ['entities'], coverage: null });
  assert.equal(B.refsCoverage({ source: 'oml-fallback', references: [] }).source, 'oml-fallback');
  assert.equal(bundleOf({ refs: fixture('refs.json'), connections: [fixture('connections.json')] }).refsCoverage.source,
    'context-service');
  const view = viewerText('view.js');
  assert.ok(view.includes('D.refsCoverage') && view.includes('can be missing'));
});

test('the refs-cache fallback keeps coverage, and the wording never claims completeness', () => {
  const raw = fixtureJson('refs.json');
  raw.indexedKinds = ['entities'];
  assert.deepEqual(B.refsCoverage(raw).indexedKinds, ['entities']);
  const view = viewerText('view.js');
  assert.ok(view.includes('even the indexed kinds are not proven complete'));
  // A bundle written before coverage was recorded is treated as unknown coverage.
  assert.ok(view.includes('cov === undefined && D.depsSource'));
  // A bundle built from a cached refs file carries its coverage too.
  const now = Date.UTC(2026, 8, 2);
  const b = B.buildBundle(Object.assign(baseInput(), { refsCache: ref('c.json', raw, now) }), { now }).bundle;
  assert.equal(b.depsSource, 'dependency-impact cache');
  assert.deepEqual(b.refsCoverage.indexedKinds, ['entities']);
});

test('merged declared modules are shown as declared, not as proof of use', () => {
  const raw = fixtureJson('refs.json');
  raw.indexedKinds = ['entities'];
  for (const r of raw.references) r.origin = 'indexed';
  raw.references.push({ producerAssetKey: 'a0000199-0000-4000-8000-000000000199', producerAssetName: 'FileTools',
    importedKind: 'Extension', origin: 'declared' });
  raw.coverage = { declared: 'merged', revision: 4, latestRevision: 4, note: '...' };
  let b = bundleOf({ refs: ref('refs-merged.json', raw), connections: [fixture('connections.json')] });
  assert.deepEqual(b.refsCoverage.coverage, { declared: 'merged', revision: 4, latestRevision: 4 });
  assert.equal(Object.fromEntries(b.deps.map(d => [d.n, d.origin])).FileTools, 'declared');
  const view = viewerText('view.js');
  assert.ok(view.includes("declared.declared === 'merged'") && view.includes('A declared module is not proof that the app uses it.'));
  assert.ok(B.summaryLines(bundleOf({ refs: ref('refs-merged.json', raw) })).join('\n')
    .includes('plus the modules the app declares (declared, not proof of use)'));
  raw.coverage = { declared: 'unavailable', reason: 'server_busy' };
  b = bundleOf({ refs: ref('refs-merged.json', raw) });
  assert.ok(B.summaryLines(b).join('\n').includes('the list may be incomplete, even for those kinds'));
});

test('a Claude Code content-block saved file is unwrapped', () => {
  // Claude Code saves a result without structuredContent as [{"type": "text", "text": ...}].
  const wrapped = ref('entities-saved.json', [{ type: 'text', text: fixtureText('entities.json') }]);
  const plain = bundleOf();
  const got = bundleOf({ entities: [wrapped] });
  assert.deepEqual(got.entities, plain.entities);
  assert.equal(got.inheritedCount, plain.inheritedCount);
  // A saved isError result stays an error.
  assert.ok(B.isErrorResult(B.unwrapToolResult({ isError: true, content: [{ type: 'text', text: 'boom' }] })));
});

for (const assetType of ['AIModelConnection', 'AINativeConnection', 'KnowledgeBase', 'MCPConnection', 'Workflow']) {
  test(`untracked type ${assetType} is never "not deployed"`, () => {
    const dep = B.buildDeployments(ENVS, { d: envApps([]), t: envApps([]), p: envApps([]) },
      APP, 3, '2026-09-29T10:00:00Z', assetType);
    assert.deepEqual(new Set(dep.envs.map(e => e.status)), new Set(['unknown']));
  });
}
