// Ownership partitioning, action kinds and context_* paging: the former
// tests/skills/app-architecture/test_build_ownership.py, run against build.js.
//
// Rows mirror the server's context_* rows: on an app-scoped query EVERY row
// carries the visiting app's key in ownerAppKey and assetKey; isReferenced is
// the ownership signal and additionalData.actionTypeStr labels the action kind.
import test from 'node:test';
import assert from 'node:assert/strict';
import { B, ref, thrown } from './helpers.mjs';

const APP = 'a0000077-0000-0000-0000-000000000000';
const UI = 'a00000ba-0000-0000-0000-000000000000';

function row(name, { owned, isStatic = false, extra = null, producer = ['OutSystemsUI', UI] } = {}) {
  return {
    key: `k-${name}`, name, description: '', assetKey: APP,
    ownerAppKey: APP,            // always the visiting app, even when inherited
    isReferenced: !owned, isStatic, isPublic: false,
    producerAssetKey: owned ? APP : producer[1],
    producerAssetName: owned ? null : producer[0],
    additionalData: extra || {},
  };
}

const action = (name, code, label) => row(name, { owned: true, extra: { actionType: code, actionTypeStr: label } });

function bundle({ entities = [], actions = [], screens = [], structures = [], roles = [] }) {
  const one = rows => [ref('p.json', { data: rows })];
  return B.buildBundle({
    appInfo: ref('info.json', { assetKey: APP, name: 'App', revision: 3, assetType: 'WebApplication' }),
    screens: one(screens), actions: one(actions), entities: one(entities), structures: one(structures),
    roles: one(roles), refs: null,
  }).bundle;
}

const names = list => list.map(x => x.n);

test('inherited rows are not owned even though ownerAppKey matches', () => {
  const b = bundle({ entities: [row('AccessBadge', { owned: true }), row('Gradient', { owned: false, isStatic: true }),
    row('Employee', { owned: false, producer: ['EmployeeDir_DB', 'lib-emp'] })] });
  assert.deepEqual(names(b.entities), ['AccessBadge']);
  assert.deepEqual(b.enums, []);                                  // an inherited static enum is not the app's
  assert.deepEqual(names(b.inheritedEntities), ['Employee']);    // user library: listed with attribution
  assert.equal(b.inheritedEntities[0].fromModule, 'EmployeeDir_DB');
  assert.deepEqual(b.inheritedEnums, []);                         // OutSystemsUI enum: platform module, counted only
  assert.equal(b.inheritedCount, 2);
  assert.equal(b.inheritedBuiltinCount, 1);
});

test('an owned static entity is an enum', () => {
  const b = bundle({ entities: [row('AssetStatus', { owned: true, isStatic: true })] });
  assert.deepEqual(names(b.enums), ['AssetStatus']);
  assert.deepEqual(b.entities, []);
});

test('action kinds follow actionTypeStr', () => {
  const b = bundle({ actions: [action('ValidateSeedApiKey', 0, 'ServerAction'), action('DoLogin', 1, 'ClientAction'),
    action('Notify', 7, 'ServiceAction')] });                    // the label wins over any code
  const kinds = Object.fromEntries(b.actions.map(a => [a.n, a.kind]));
  assert.deepEqual(kinds, { ValidateSeedApiKey: 'action', DoLogin: 'client', Notify: 'service' });
  assert.ok(!Object.values(kinds).includes('function'));
});

test('an action kind falls back to the numeric code without a label', () => {
  const b = bundle({ actions: [row('Old', { owned: true, extra: { actionType: 1 } }),
    row('Unknown', { owned: true, extra: { actionType: 5 } })] });
  assert.deepEqual(Object.fromEntries(b.actions.map(a => [a.n, a.kind])), { Old: 'client', Unknown: 'action' });
});

test('a null isReferenced uses producerAssetKey before ownerAppKey', () => {
  const inherited = row('Status', { owned: false, isStatic: true, producer: ['EmployeeDir_DB', 'lib-emp'] });
  inherited.isReferenced = null;
  const owned = row('AccessBadge', { owned: true });
  owned.isReferenced = null;                                      // producer = the app
  const bare = { key: 'k3', name: 'Bare', ownerAppKey: APP, assetKey: APP, additionalData: {} };   // no producer, no flag
  const b = bundle({ entities: [inherited, owned, bare] });
  assert.deepEqual(names(b.entities), ['AccessBadge', 'Bare']);
  assert.deepEqual(names(b.inheritedEnums), ['Status']);
  assert.equal(b.inheritedEnums[0].fromModule, 'EmployeeDir_DB');
});

test('inherited static entities from user libraries are listed and platform ones counted', () => {
  const b = bundle({ entities: [row('Own', { owned: true }), row('Gradient', { owned: false, isStatic: true }),
    row('Month', { owned: false, isStatic: true, producer: ['OutSystemsUI', UI] }),
    row('EmployeeStatus', { owned: false, isStatic: true, producer: ['PeopleOnboarding', 'onb'] }),
    row('Person', { owned: false, producer: ['PeopleOnboarding', 'onb'] }),
    row('ProcessInstance', { owned: false, producer: ['(System)', 'sys'] })] });
  assert.deepEqual(names(b.inheritedEnums), ['EmployeeStatus']);
  assert.deepEqual(names(b.inheritedEntities), ['Person']);
  assert.equal(b.inheritedBuiltinCount, 3);                       // Gradient, Month (OutSystemsUI), ProcessInstance (System)
  assert.equal(b.inheritedCount, 5);                              // reconciles: 2 listed + 3 platform
});

const rows = (from, to) => Array.from({ length: to - from }, (_, i) => row(`E${from + i}`, { owned: true }));

test('context pages out of order merge, and page two alone is a missing page', () => {
  const p1 = ref('p1.json', { data: rows(0, 100), total: 130, truncated: true, next_offset: 100 });
  const p2 = ref('p2.json', { data: rows(100, 130), total: 130, truncated: false });
  assert.equal(B.loadSection([p2, p1], 'entities', []).data.length, 130);   // order does not matter when complete
  const exc = thrown(() => B.loadSection([p2], 'entities', []));
  assert.ok(exc instanceof B.TruncatedSection);
  assert.equal(exc.nextOffset, null);                             // a missing page: no offset to chase
  assert.equal(exc.received, 30);
  assert.equal(exc.total, 130);
});

function buildEntities(pages) {
  const empty = ref('e.json', { data: [], total: 0, truncated: false });
  return () => B.buildBundle({
    appInfo: ref('info.json', { assetKey: APP, name: 'App', revision: 3 }),
    screens: [empty], actions: [empty], structures: [empty], roles: [empty], entities: pages,
  });
}

test('a truncated context page asks for the next offset, and two pages merge', () => {
  const page1 = ref('ent1.json', { data: rows(0, 100), total: 130, truncated: true, next_offset: 100 });
  const page2 = ref('ent2.json', { data: rows(100, 130), total: 130, truncated: false });
  const exc = thrown(buildEntities([page1]));
  const d = B.describeError(exc);
  assert.equal(d.code, 'INCOMPLETE');
  assert.match(d.message, /entities/);
  assert.match(d.message, /offset: 100/);
  assert.equal(buildEntities([page1, page2])().bundle.entities.length, 130);
});

test('legacy rows without isReferenced fall back to ownerAppKey', () => {
  const b = bundle({ entities: [{ key: 'k1', name: 'Mine', ownerAppKey: APP, additionalData: {} },
    { key: 'k2', name: 'Theirs', ownerAppKey: 'other-app', additionalData: {} }] });
  assert.deepEqual(names(b.entities), ['Mine']);
  assert.deepEqual(names(b.inheritedEntities), ['Theirs']);
});

test('screens, structures and roles use the same rule', () => {
  const b = bundle({
    screens: [row('Login', { owned: true, extra: { uiFlowKey: 'f', uiFlowName: 'Common' } }),
      row('LibScreen', { owned: false, extra: { uiFlowKey: 'g', uiFlowName: 'Lib' } })],
    structures: [row('Own', { owned: true }), row('Inh', { owned: false })],
    roles: [row('Admin', { owned: true }), row('LibRole', { owned: false })],
  });
  assert.deepEqual(names(b.screens), ['Login']);
  assert.deepEqual(names(b.structures), ['Own']);
  assert.deepEqual(names(b.roles), ['Admin']);
});

test('a repeated context page is a bad page, not an incomplete section', () => {
  const page1 = ref('ent1.json', { data: rows(0, 100), total: 130, truncated: true, next_offset: 100 });
  const d = B.describeError(thrown(buildEntities([page1, page1])));
  assert.equal(d.code, 'BAD PAGE');
  assert.match(d.message, /^BAD PAGE: .*repeats/);
});

test('a saved bundle written by an older build is refused as stale', () => {
  const old = {
    app: { key: APP, name: 'App', type: 'WebApplication', revision: 3, description: '', date: '' },
    uiFlows: [], screens: [], actions: [{ k: 'a', n: 'DoLogin', kind: 'function', desc: '', pub: false }],
    entities: [{ k: 'g', n: 'Gradient', desc: '' }], inheritedEntities: [], enums: [], structures: [],
    roles: [], deps: [], inheritedCount: 0,                       // pre-1.5 shape: no inheritedBuiltinCount
  };
  const exc = thrown(() => B.readSavedBundle(JSON.stringify(old)));
  assert.ok(exc instanceof B.StaleBundle);
  assert.equal(exc.schema, 1);
  assert.match(B.describeError(exc).message, /^STALE/);
});

test('a fresh build writes the schema marker', () => {
  const b = bundle({});
  assert.ok('inheritedBuiltinCount' in b);
  assert.equal(B.BUNDLE_SCHEMA, 3);
  assert.equal(b.schema, 3);
});

/**
 * A context_* page as the server emits it. owned_only: false pages carry a
 * floor total and pagination {limit, offset, nextPageOffset}; owned-only
 * pages carry pagination.total. While more pages exist the floor total is
 * offset + rows + 1; on the last page without a real total it is the page's
 * own row count.
 */
function ctxPage(data, offset, nextOffset, { floorTotal = true, pagTotal = null } = {}) {
  const pagination = { limit: 100, offset, nextPageOffset: nextOffset };
  if (pagTotal !== null) pagination.total = pagTotal;
  const total = !floorTotal ? pagTotal : nextOffset !== null ? offset + data.length + 1 : data.length;
  return ref('page.json', { data, displayed: data.length, total, truncated: nextOffset !== null,
    next_offset: nextOffset, pagination });
}

test('the second page alone is missing even though the floor total matches its rows', () => {
  const p2 = ctxPage(rows(50, 73), 50, null);
  assert.equal(JSON.parse(p2.text).total, 73 - 50);               // the floor total equals the page's own rows
  const exc = thrown(() => B.loadSection([p2], 'entities', []));
  assert.ok(exc instanceof B.TruncatedSection);
  assert.equal(exc.nextOffset, null);
  assert.equal(exc.received, 23);
  assert.equal(exc.totalIsFloor, true);
});

test('pages in any order build when contiguous from zero', () => {
  const p1 = ctxPage(rows(0, 50), 0, 50);
  const p2 = ctxPage(rows(50, 73), 50, null);
  assert.equal(B.loadSection([p2, p1], 'entities', []).data.length, 73);
});

test('a chain with a gap is missing, and a truncated last page asks for the next offset', () => {
  const p1 = ctxPage(rows(0, 50), 0, 50);
  const p3 = ctxPage(rows(100, 120), 100, null);
  assert.equal(thrown(() => B.loadSection([p1, p3], 'entities', [])).nextOffset, null);   // gap between 50 and 100
  const exc = thrown(() => B.loadSection([p1], 'entities', []));
  assert.equal(exc.nextOffset, 50);                                // fetch the next page
  assert.equal(exc.totalIsFloor, true);
});

test('the chain tolerates an unfaithful offset echo on later pages', () => {
  // Only offset 0 is known to be echoed in pagination.offset; if page 2 echoes
  // 0 too, the pages are taken in the order listed and linked through next_offset.
  const p1 = ctxPage(rows(0, 50), 0, 50);
  const p2 = ctxPage(rows(50, 73), 0, null);
  assert.equal(B.loadSection([p1, p2], 'entities', []).data.length, 73);
  assert.equal(thrown(() => B.loadSection([p1], 'entities', [])).nextOffset, 50);
});

test('an owned-only page with a real pagination total is not a floor', () => {
  const p = ctxPage(Array.from({ length: 11 }, (_, i) => row(`S${i}`, { owned: true })), 0, null,
    { floorTotal: false, pagTotal: 11 });
  assert.equal(B.loadSection([p], 'screens', []).data.length, 11);
});
