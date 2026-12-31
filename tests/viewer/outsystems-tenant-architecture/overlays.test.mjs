// Asset types, the deployments (env_apps), health (app_health) and AI
// governance overlays, harness-truncation rejection, auth fields, the bundle
// contract and the saved HTML (ported from build.py's test_build_overlays.py).
//
// Fixtures: envs-raw.json, apps-page.json (one row per asset type of a
// 515-asset tenant, plus every key the other fixtures reference),
// env-apps-dev-old-server.json (the older server's envelope),
// env-apps-test-p1/p2.json (the newer server's, offset paging),
// env-apps-prod.json (drift), health-prod*.json (app_health: five rows, one
// with no `requests` reading; an empty whole-stage response; a
// `noData: undetermined` response), ai-agents.json, ai-connections.json and
// auth-status.json.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  B, run, runAi, fx, page, load, fixtureText, allDeployments, aiPages, appsWithAi, codexTruncated,
  savedHtml, viewTypes, viewerText, skillDoc,
  TENANT, HOSTNAME, DEV, TEST, PROD, KEY, UNLISTED, REAL_TYPES, SRI
} from './helpers.mjs';

const withHealth = (name = 'health-prod.json') => ({ ...allDeployments(), health: { [PROD]: [fx(name)] } });
const opsAdvisor = dep => Object.entries(dep.assets).find(([k]) => k.startsWith(KEY['Ops Advisor']))[1];

// ---------------------------------------------------------------------------
// Asset types
// ---------------------------------------------------------------------------

test('every real asset type has an explicit entry in the view', () => {
  const types = viewTypes();
  const fixtureTypes = new Set(load('apps-page.json').results.map(r => r.assetType));
  assert.deepEqual(fixtureTypes, REAL_TYPES);  // the fixture really covers every real type
  const missing = [...REAL_TYPES].filter(t => !(t in types));
  assert.deepEqual(missing, [], `no TYPES entry for ${missing}`);
  assert.ok([...REAL_TYPES].every(t => types[t] !== 'Other'));
});

test("build.js's type hubs mirror the view", () => {
  assert.deepEqual(B.ASSET_TYPE_HUBS, viewTypes());
});

test('AI and integration types land in sensible hubs', () => {
  const types = viewTypes();
  const hub = h => new Set(Object.entries(types).filter(([, x]) => x === h).map(([t]) => t));
  assert.deepEqual(hub('AI'), new Set(['Agent', 'AgentDefinition', 'AIModelConnection', 'KnowledgeBase', 'AINativeConnection', 'AgentSkill']));
  assert.deepEqual(hub('Integrations'), new Set(['ExternalConnection', 'MCPConnection', 'SearchServiceConnection', 'A2AConnection']));
});

test('an unknown type falls back to Other, not Integrations', () => {
  const src = viewerText('render.js');
  const fallback = src.slice(src.indexOf('function typeMeta(t)')).slice(0, 300);
  assert.ok(fallback.includes('hub: "Other"') && !fallback.includes('Integrations'));
  const p = load('apps-page.json');
  p.results.push({
    assetKey: 'ffffffff-0000-4000-8000-000000000001', assetType: 'FutureThing', isExternal: false,
    name: 'Future', revision: 1, revisionDateTime: '2026-09-01T00:00:00Z'
  });
  p.total += 1;
  const r = run({}, { apps: [page(p)] });
  assert.equal(r.code, 0);
  assert.ok(r.out.includes('Other 1') && r.out.includes('FutureThing 1'));
});

test('AgentSkill counts as an AI resource, not as an unknown type', () => {
  const r = run();
  assert.equal(r.code, 0);
  const ai = r.bundle.assets.filter(a => B.ASSET_TYPE_HUBS[a.t] === 'AI');
  assert.ok(ai.some(a => a.t === 'AgentSkill'));
  assert.ok(r.out.includes(`AI ${ai.length} `));
  assert.ok(!r.out.includes('unknown types') && !r.out.includes('Other'));
  const src = viewerText('render.js');
  assert.match(src, /AgentSkill:.*tile: "ai"/);
  assert.match(src, /AI_UNCOVERED_TYPES = new Set\(\[.*'AgentSkill'/);
});

test('AINativeConnection is in both type tables', () => {
  assert.equal(viewTypes().AINativeConnection, 'AI');
  assert.equal(B.ASSET_TYPE_HUBS.AINativeConnection, 'AI');
});

// ---------------------------------------------------------------------------
// env_apps paging, both server generations
// ---------------------------------------------------------------------------

test("the newer server's next_offset requires the next page", () => {
  const r = run({ deployments: { [TEST]: [fx('env-apps-test-p1.json')] } });
  assert.equal(r.code, 3);
  assert.ok(r.err.includes('INCOMPLETE: env_apps for environment acme-test'));
  assert.ok(r.err.includes(`env_key: ${TEST}, offset: 4`));
  assert.equal(r.bundle, undefined);
});

test("both of the newer server's pages make the environment complete", () => {
  const r = run({ deployments: { [TEST]: [fx('env-apps-test-p1.json'), fx('env-apps-test-p2.json')] } });
  assert.equal(r.code, 0);
  const st = r.bundle.deployments.envs[TEST];
  assert.ok(st.status === 'complete' && st.shown === 6 && st.total === 6);
  assert.equal(st.unmatched, 1);  // ProductionMonitoringAgent is not in the app_list fixture
});

test("the older server's truncated page without next_offset is partial and builds", () => {
  // The older server's envelope: 100 of 165, no `next_offset` key at all.
  assert.ok(!('next_offset' in load('env-apps-dev-old-server.json')));
  const r = run({ deployments: { [DEV]: [fx('env-apps-dev-old-server.json')] } });
  assert.equal(r.code, 0);
  const st = r.bundle.deployments.envs[DEV];
  assert.ok(st.status === 'partial' && st.total === 165 && st.shown === 8);
  assert.ok(st.reason.includes('could not be fetched'));
  assert.ok(r.out.includes('acme-dev PARTIAL (8 of 165'));
});

test('an explicit null next_offset is the same partial', () => {
  const p = load('env-apps-dev-old-server.json'); p.next_offset = null;
  const r = run({ deployments: { [DEV]: [page(p)] } });
  assert.equal(r.code, 0);
  assert.equal(r.bundle.deployments.envs[DEV].status, 'partial');
});

test('the second page alone is incomplete', () => {
  const r = run({ deployments: { [TEST]: [fx('env-apps-test-p2.json')] } });
  assert.equal(r.code, 3);
  assert.ok(r.err.includes('cover 2 of 6 deployments but the last page is not truncated'));
});

test('a repeated env_apps page is a bad page', () => {
  const r = run({ deployments: { [TEST]: [fx('env-apps-test-p1.json'), fx('env-apps-test-p1.json')] } });
  assert.equal(r.code, 1);
});

test('incomplete lines are reported together', () => {
  // app_list truncated AND an env_apps next page: one run names both.
  const p = load('apps-page.json'); Object.assign(p, { truncated: true, next_offset: 30, total: 40 });
  const r = run({ deployments: { [TEST]: [fx('env-apps-test-p1.json')] } }, { apps: [page(p)] });
  assert.equal(r.code, 3);
  assert.ok(r.err.includes('app_list returned 30 of 40') && r.err.includes('offset: 30'));
  assert.ok(r.err.includes('env_apps for environment acme-test'));
  assert.equal(r.err.split('\n').length, 2);
});

test('unfetched and skipped environments are labelled', () => {
  const r = run({
    deployments: { [TEST]: [fx('env-apps-test-p1.json'), fx('env-apps-test-p2.json')] },
    deployments_skipped: { [PROD]: 'env_apps failed: 403' }
  });
  assert.equal(r.code, 0);
  const envs = r.bundle.deployments.envs;
  assert.deepEqual(envs[PROD], { status: 'skipped', reason: 'env_apps failed: 403' });
  assert.deepEqual(envs[DEV], { status: 'skipped', reason: 'not fetched' });
});

test('an unknown env key is a usage error', () => {
  const r = run({ deployments: { 'not-an-env': [fx('env-apps-prod.json')] } });
  assert.equal(r.code, 2);
  assert.match(r.err, /not-an-env/);
});

test('a malformed deployments entry is a usage error', () => {
  assert.equal(run({ deployments: [fx('env-apps-prod.json')] }).code, 2);
  assert.equal(run({ deployments: { [PROD]: fx('env-apps-prod.json') } }).code, 2);
  assert.equal(run({ deployments: { [PROD]: [] } }).code, 2);
});

test('env keys are matched case-insensitively', () => {
  const r = run({ deployments: { [PROD.toUpperCase()]: [fx('env-apps-prod.json')] } });
  assert.equal(r.code, 0);
  assert.equal(r.bundle.deployments.envs[PROD].status, 'complete');
});

// ---------------------------------------------------------------------------
// The deployments shape and drift
// ---------------------------------------------------------------------------

test('the deployments shape', () => {
  const r = run(allDeployments());
  assert.equal(r.code, 0);
  const dep = r.bundle.deployments;
  assert.deepEqual(new Set(Object.keys(dep)), new Set(['fetched_at', 'envs', 'listedTypes', 'assets', 'drift', 'unlisted']));
  assert.ok(Number.isInteger(dep.fetched_at));
  for (const t of ['WebApplication', 'MobileApplication', 'Agent', 'AgentDefinition']) assert.ok(dep.listedTypes.includes(t));
  const assetKeys = new Set(load('apps-page.json').results.map(r => r.assetKey));
  for (const [k, entries] of Object.entries(dep.assets)) {
    assert.ok(assetKeys.has(k));
    for (const e of entries) {
      assert.deepEqual(new Set(Object.keys(e)), new Set(['env', 'rev', 'date', 'url']));
      assert.match(e.date, /^\d{4}-\d{2}-\d{2}$/);
    }
  }
  // Ordered lowest → highest purpose: dev, test, prod.
  assert.deepEqual(dep.assets[KEY['Lending Policy Agent']].map(e => e.env), [DEV, TEST]);
  // A deployed AgentDefinition with no URL keeps an empty url, not a missing key.
  assert.equal(opsAdvisor(dep)[0].url, '');
});

test('drift is measured against the highest deployed environment', () => {
  const drift = run(allDeployments()).bundle.deployments.drift;
  // latest r13, Production runs r12 (dev/test not listed for it)
  assert.deepEqual(drift[KEY['IT Assets Portal']], { env: PROD, deployed: 12, latest: 13 });
  // latest r11, highest env it is deployed in is test at r8
  assert.deepEqual(drift[KEY.TestApp], { env: TEST, deployed: 8, latest: 11 });
  // up to date in its highest environment → no drift
  assert.ok(!(KEY.RequestFlowTestApp in drift));
  assert.ok(!(KEY['Lending Policy Agent'] in drift));
});

// ---------------------------------------------------------------------------
// Health overlay
// ---------------------------------------------------------------------------

test('health rows are classified and a missing metric is unavailable', () => {
  const r = run(withHealth());
  assert.equal(r.code, 0);
  const h = r.bundle.health;
  assert.ok(h.hours === 168 && h.envs[PROD].status === 'complete');
  assert.ok(h.envs[PROD].metrics.includes('uniqueUsers'));                 // requested...
  const ita = h.assets[KEY['IT Assets Portal']].by_env[PROD];
  assert.ok(ita.cls === 'errors' && ita.errors === 123);
  assert.ok(!('uniqueUsers' in ita));                                       // ...absent: unavailable, not 0
  const zoo = h.assets[KEY.ZooApp].by_env[PROD];
  assert.ok(zoo.cls === 'traffic' && zoo.errors === 0);
  // The row with no `requests` reading is "no reading", never zero traffic.
  assert.deepEqual(h.assets[KEY['People Onboarding']].by_env[PROD], { cls: 'noReading' });
  // The row whose key is not in app_list is counted, not dropped silently.
  assert.equal(h.envs[PROD].unmatched, 1);
});

test('appScore never reaches the bundle', () => {
  // The "Batch Scheduler" row: appScore 100 with 82% errors.
  const row = load('health-prod.json').results.find(x => x.applicationName === 'Batch Scheduler');
  assert.ok(row.appScore === 100 && row.errorPercent > 80);
  const r = run(withHealth());
  assert.equal(r.code, 0);
  assert.ok(!JSON.stringify(r.bundle).includes('appScore'));
});

test('a deployed app without a row is no traffic only when the response is complete', () => {
  let r = run(withHealth());
  assert.deepEqual(r.bundle.health.assets[KEY['Banking Account Services']].by_env[PROD], { cls: 'noTraffic', absent: true });
  r = run(withHealth('health-prod-undetermined.json'));
  assert.equal(r.code, 0);
  const h = r.bundle.health;
  assert.equal(h.envs[PROD].status, 'partial');
  assert.ok(h.envs[PROD].reason.includes('not established to be the whole result set'));
  assert.deepEqual(h.assets[KEY['Banking Account Services']].by_env[PROD], { cls: 'noReading', absent: true });
});

test('a real empty Production response means no traffic for deployed apps', () => {
  const r = run(withHealth('health-prod-empty.json'));
  assert.equal(r.code, 0);
  const prodDeployed = new Set(load('env-apps-prod.json').results.map(x => x.applicationKey));
  const noTraffic = new Set(Object.entries(r.bundle.health.assets).filter(([, v]) => v.cls === 'noTraffic').map(([k]) => k));
  assert.deepEqual(noTraffic, prodDeployed);
});

test('an app_health failure skips the overlay and still builds', () => {
  const r = run({ ...allDeployments(), health_skipped: { [PROD]: 'OS-MONS-40300: analytics are not enabled for this tenant' } });
  assert.equal(r.code, 0);
  assert.deepEqual(r.bundle.health.envs[PROD], { status: 'skipped', reason: 'OS-MONS-40300: analytics are not enabled for this tenant' });
  assert.ok(r.out.includes('health: skipped (') && r.out.includes('OS-MONS-40300'));
  assert.ok(!r.out.split('health:')[1].includes('None'));  // no "Noneh, None -> None"
});

test('no Production environment records why health is absent', () => {
  const envs = load('envs-raw.json');
  envs.results = envs.results.filter(e => e.purpose !== 'Production');
  const r = run({}, { envs });
  assert.equal(r.code, 0);
  assert.equal(r.bundle.health.skipped, 'no Production-purpose environment in this tenant');
  assert.ok(r.out.includes('health: skipped (no Production-purpose environment'));
});

test("health's nextPageOffset requires the next page", () => {
  const p = load('health-prod.json'); p.nextPageOffset = 5;
  const r = run({ health: { [PROD]: [page(p)] } });
  assert.equal(r.code, 3);
  assert.ok(r.err.includes('plus offset: 5'));
});

test('health pages that add up are complete', () => {
  const p = load('health-prod.json');
  const p1 = { ...p, results: p.results.slice(0, 3), nextPageOffset: 3, noData: { status: 'undetermined', reason: 'truncated' } };
  const p2 = { ...p, results: p.results.slice(3), nextPageOffset: 0, noData: { status: 'undetermined', reason: 'offset' } };
  const r = run({ ...allDeployments(), health: { [PROD]: [page(p1), page(p2)] } });
  assert.equal(r.code, 0);
  assert.equal(r.bundle.health.envs[PROD].status, 'complete');
});

test('a health page for another environment is a bad page', () => {
  assert.equal(run({ health: { [DEV]: [fx('health-prod.json')] } }).code, 1);
});

// ---------------------------------------------------------------------------
// Harness truncation and unreadable pages
// ---------------------------------------------------------------------------

test('a Codex-truncated app_list page is rejected', () => {
  const r = run({}, { apps: [page(codexTruncated(fixtureText('apps-page.json')), 'apps-page-1.json')] });
  assert.equal(r.code, 1);
  assert.ok(r.err.includes('BAD PAGE') && r.err.includes('truncation header') && r.err.includes('limit'));
});

test('an asset name with the truncation words is not rejected', () => {
  // The check reads the start of the page (Codex's header) and, for a page
  // that is not valid JSON, the mid-marker. A tenant-chosen name carrying
  // the same words in valid JSON must build.
  const p = load('apps-page.json');
  p.results[0].name = 'Notes: 12 tokens truncated';
  const r = run({}, { apps: [page(p)] });
  assert.equal(r.code, 0);
  assert.ok(r.bundle.assets.some(a => a.n === 'Notes: 12 tokens truncated'));
});

test('the mid-marker alone is enough to reject an env_apps page', () => {
  const text = fixtureText('env-apps-prod.json');
  const bad = text.slice(0, 600) + '\n…9000 tokens truncated…\n' + text.slice(-300);
  assert.equal(run({ deployments: { [PROD]: [page(bad)] } }).code, 1);
});

test('a page that is not JSON is rejected', () => {
  const r = run({}, { apps: [page('{"results": [{"assetKey": "x"')] });
  assert.equal(r.code, 1);
  assert.ok(r.err.includes('is not valid JSON'));
});

test('a saved MCP result envelope is unwrapped', () => {
  const wrapped = { content: [{ type: 'text', text: fixtureText('apps-page.json') }] };
  const r = run({}, { apps: [page(wrapped)] });
  assert.equal(r.code, 0);
  assert.equal(r.meta.count, load('apps-page.json').results.length);
});

test('an auto-saved result (a .txt file) reads like a .json page', () => {
  const r = run({}, { apps: [page(fixtureText('apps-page.json'), 'toolu_01abc.txt')] });
  assert.equal(r.code, 0);
  assert.equal(r.manifest.apps[0], 'toolu_01abc.txt');
});

// ---------------------------------------------------------------------------
// auth_status
// ---------------------------------------------------------------------------

test("auth_status's top-level fields drive the tenant", () => {
  const auth = load('auth-status.json');
  assert.ok(auth.tenant_id === TENANT && auth.tenant_hostname === HOSTNAME);
  const r = run();
  assert.equal(r.code, 0);
  assert.equal(r.bundle.tenant.id, auth.tenant_id);
  assert.equal(r.bundle.tenant.hostname, auth.tenant_hostname);
  assert.equal(r.bundle.tenant.realm, 'acme');  // first label of tenant_hostname
});

test('the skill reads tenant_id, not claims, and has no logged-out branch', () => {
  const skill = skillDoc();
  assert.ok(!skill.includes('claims.aid'));
  assert.ok(!skill.includes('logged_in: false'));
  assert.ok(skill.includes('tenant_id') && skill.includes('tenant_hostname'));
});

// ---------------------------------------------------------------------------
// Fetch times
// ---------------------------------------------------------------------------

test('the overlays carry their own fetch time, never older than the assets', () => {
  const r = run(withHealth());
  assert.equal(r.code, 0);
  assert.ok(Number.isInteger(r.meta.overlays_fetched_at) && r.meta.fetched_at <= r.meta.overlays_fetched_at);
});

// ---------------------------------------------------------------------------
// The bundle: a tenant-data.json the former build.py wrote, opened directly
// ---------------------------------------------------------------------------

const bundleOf = (extra = {}) => JSON.parse(JSON.stringify(run(extra).bundle));
const loadBundle = b => {
  try { return { code: 0, bundle: B.loadBundleText(JSON.stringify(b), 'tenant-data.json') }; } catch (e) {
    return { code: e instanceof B.StaleBundle ? 3 : 1, err: B.formatError(e).join('\n') };
  }
};

test('a bundle opened alone saves the same page as the fresh build', () => {
  const r = run({ ...withHealth(), ...aiPages() }, { apps: [page(appsWithAi())] });
  assert.equal(r.code, 0);
  const again = loadBundle(JSON.parse(JSON.stringify(r.bundle)));
  assert.equal(again.code, 0);
  assert.equal(savedHtml({ bundle: again.bundle, warnings: r.warnings }), savedHtml(r));
});

test('a malformed bundle names the field', () => {
  const b = bundleOf();
  b.assets[2].k = 42;
  let res = loadBundle(b);
  assert.equal(res.code, 1);
  assert.ok(res.err.includes('BAD BUNDLE') && res.err.includes('assets[2].k: expected a string, got int'));
  delete b.envs;
  res = loadBundle(b);
  assert.ok(res.err.includes('envs: expected a list, got missing'));
});

test('an older bundle schema is stale', () => {
  const b = bundleOf(); b.schema = 0;
  const res = loadBundle(b);
  assert.equal(res.code, 3);
  assert.ok(res.err.includes('STALE'));
});

test('unknown extra fields still load', () => {
  const b = bundleOf(); b.futureField = { x: 1 }; b.assets[0].extra = true;
  assert.equal(loadBundle(b).code, 0);
});

test("a cache from before the bundle is recognised as the old layout", () => {
  assert.equal(B.classifyPaths(['x/assets.json', 'x/envs.json', 'x/tenant.json']).kind, 'legacy');
  assert.equal(B.classifyPaths(['x/tenant-data.json', 'x/meta.json']).kind, 'bundle');
  assert.equal(B.classifyPaths(['x/manifest.json', 'x/tenant-data.json']).kind, 'manifest');
  assert.equal(B.classifyPaths(['x/readme.txt']).kind, 'none');
});

// ---------------------------------------------------------------------------
// The saved HTML, as "Save as HTML" writes it
// ---------------------------------------------------------------------------

test('the saved HTML embeds the data and pins the graph library', () => {
  const r = run(withHealth());
  assert.equal(r.code, 0);
  assert.ok(r.out.includes('deployments (as of') && r.out.includes('health (168h'));
  const html = savedHtml(r);
  assert.ok(html.includes('"realm":"acme"'));
  assert.ok(html.includes(KEY['IT Assets Portal']) && html.includes('"drift":{') && html.includes('"noTraffic"'));
  // The pinned graph library: SRI + CORS on the tag, same hash for the fallback.
  const tag = html.match(/<script id="vis-lib"[^>]*>/s)[0];
  assert.ok(tag.includes(`integrity="${SRI}"`) && tag.includes('crossorigin="anonymous"'));
  assert.ok(tag.includes('vis-network@9.1.9/standalone/umd/vis-network.min.js'));
  assert.equal(html.split(SRI).length - 1, 2);                   // the tag and the fallback's hash
  assert.ok(html.includes('Graph library could not load'));     // offline fallback message
  assert.ok(html.includes("connect-src 'none'"));
  // Same data in, same page out.
  assert.equal(savedHtml(r), html);
  assert.equal(B.savedFileName(r.bundle), 'tenant-architecture-acme.html');
});

test('script-breaking names are escaped in the embedded JSON', () => {
  const p = load('apps-page.json');
  p.results[0].name = 'x</script><script>alert(1)</script>';
  p.results[1].name = 'Legacy note <!--<script> keep';
  p.results[2].name = '</script><img src=x onerror=alert(1)>';
  const r = run({}, { apps: [page(p)] });
  assert.equal(r.code, 0);
  const html = savedHtml(r);
  const line = html.split('\n').find(l => l.trimStart().startsWith('const BUNDLE '));
  assert.ok(!line.includes('<'));
  assert.ok(line.includes('\\u003c/script>') && line.includes('\\u003c!--\\u003cscript>'));
  assert.ok(!html.includes('</script><img'));
});

test('placeholder-like text in an asset name stays a name', () => {
  const p = load('apps-page.json');
  p.results[0].name = 'Report /*__DEPLOYMENTS__*/null const BUNDLE = null;';
  const r = run(allDeployments(), { apps: [page(p)] });
  assert.equal(r.code, 0);
  const html = savedHtml(r);
  assert.ok(html.includes('Report /*__DEPLOYMENTS__*/null const BUNDLE = null;'));
  assert.equal(html.split('\n').filter(l => l.trimStart().startsWith('const BUNDLE = ')).length, 1);
  assert.match(html, /"deployments":\{"fetched_at"/);
});

test('composeHtml refuses sources that would break the inline script', () => {
  const r = run();
  const args = { css: 'body{}', appTemplate: '<template id="tpl-app"></template>', bundle: r.bundle };
  assert.throws(() => B.composeHtml({ ...args, renderSource: 'function f(){ "</script>" }' }));
  assert.throws(() => B.composeHtml({ ...args, renderSource: 'function f(){ "<!--" }' }));
  assert.throws(() => B.composeHtml({ ...args, css: 'a{}</style>', renderSource: 'function f(){}' }));
});

// ---------------------------------------------------------------------------
// AI governance
// ---------------------------------------------------------------------------

test('AI rows join assets by key and unlisted rows are kept', () => {
  const r = runAi();
  assert.equal(r.code, 0);
  const ai = r.bundle.ai;
  assert.ok(ai.status === 'complete' && ai.stats.totalAgents === 6 && ai.stats.totalConnections === 8);
  const listed = Object.fromEntries([...ai.agents, ...ai.connections].map(x => [x.k, x.listed]));
  assert.equal(listed[UNLISTED], false);
  assert.equal(Object.values(listed).filter(Boolean).length, 13);
  assert.deepEqual(ai.unlisted, [UNLISTED]);
  assert.deepEqual(ai.coveredTypes, ['AIModelConnection', 'Agent']);
});

test('an unreported AI provider and entitlement say so instead of landing in a wrong bucket', () => {
  const ai = runAi().bundle.ai;
  const bare = ai.connections.find(c => c.n === 'legacy_connection_test');  // no provider/entitlement
  assert.ok(bare.provider === 'not reported' && bare.entitlement === 'not reported');
  assert.ok(ai.stats.unreportedEntitlementConns >= 1 && ai.stats.unreportedProviderConns >= 1);
});

test('AI pages follow the chain and report incomplete in the same listing', () => {
  const agents = load('ai-agents.json');
  const p1 = { ...agents, data: agents.data.slice(0, 3), truncated: true, next_offset: 3, pagination: { limit: 3, offset: 0, nextPageOffset: 3 } };
  const p2 = { ...agents, data: agents.data.slice(3), truncated: false, pagination: { limit: 3, offset: 3, nextPageOffset: null } };
  delete p2.next_offset;
  const apps = [page(appsWithAi(), 'apps.json')];
  // page 1 alone: INCOMPLETE naming the offset
  let r = run({ ai_agents: [page(p1, 'a1.json')], ai_connections: [fx('ai-connections.json')] }, { apps });
  assert.equal(r.code, 3);
  assert.ok(r.err.includes('INCOMPLETE: context_agents') && r.err.includes('offset: 3'));
  // both pages, listed in reverse: complete
  r = run({ ai_agents: [page(p2, 'a2.json'), page(p1, 'a1.json')], ai_connections: [fx('ai-connections.json')] }, { apps });
  assert.ok(r.code === 0 && r.bundle.ai.stats.totalAgents === 6);
  // a repeated page is refused
  r = run({ ai_agents: [page(p1, 'r1.json'), page(p1, 'r2.json')], ai_connections: [fx('ai-connections.json')] }, { apps });
  assert.equal(r.code, 1);
});

test('AI skipped still builds and says why', () => {
  const r = run({ ai_skipped: 'context_agents failed: 503' });
  assert.equal(r.code, 0);
  assert.deepEqual(r.bundle.ai, { status: 'skipped', reason: 'context_agents failed: 503' });
  assert.ok(r.out.includes('ai governance: skipped (context_agents failed: 503)'));
});

test('AI needs both sections or a skip reason', () => {
  let r = run({ ai_agents: [fx('ai-agents.json')] });
  assert.ok(r.code === 2 && r.err.includes('both ai_agents and ai_connections'));
  r = run({ ...aiPages(), ai_skipped: 'boom' });
  assert.equal(r.code, 2);
});

test('the AI truncation marker and script-breaking names are safe', () => {
  const conns = load('ai-connections.json');
  conns.data[0].providerName = { _truncated: true, _originalBytes: 3000 };
  conns.data[1].name = 'evil </script><!--<script>';
  const r = run({ ai_agents: [fx('ai-agents.json')], ai_connections: [page(conns)] }, { apps: [page(appsWithAi())] });
  assert.equal(r.code, 0);
  assert.ok(r.bundle.ai.connections.some(c => c.provider === 'not reported'));
  const line = savedHtml(r).split('\n').find(l => l.trimStart().startsWith('const BUNDLE '));
  assert.ok(!line.includes('<') && line.includes('\\u003c/script>'));
});

test('an AI page with the Codex header is rejected, names with the words are accepted', () => {
  let r = run({ ai_agents: [page(codexTruncated(fixtureText('ai-agents.json')))], ai_connections: [fx('ai-connections.json')] });
  assert.equal(r.code, 1);
  const agents = load('ai-agents.json'); agents.data[0].name = 'Agent 12 tokens truncated';
  r = run({ ai_agents: [page(agents)], ai_connections: [fx('ai-connections.json')] });
  assert.equal(r.code, 0);
});

test('the skill is marked Beta', () => {
  const skill = skillDoc();
  assert.match(skill, /^\s*maturity: beta$/m);
  assert.match(skill, /^description: "\[Beta\] /m);
});

// ---------------------------------------------------------------------------
// Review fixes
// ---------------------------------------------------------------------------

test('a newer env_apps page without total but with a next_offset is incomplete', () => {
  const p = load('env-apps-test-p1.json');
  delete p.total;
  const r = run({ deployments: { [TEST]: [page(p)] } });
  assert.ok(r.code === 3 && r.err.includes('INCOMPLETE') && r.err.includes('offset: 4'));
});

test('an app_list page of fifty without its envelope is a bad page', () => {
  const p = load('apps-page.json');
  const rows = Array.from({ length: 50 }, (_, i) => ({ ...p.results[i % p.results.length], assetKey: `b${String(i).padStart(7, '0')}-0000-4000-8000-000000000000` }));
  const r = run({}, { apps: [page({ results: rows }, 'bare.json')] });
  assert.equal(r.code, 1);
  assert.ok(r.err.includes('no envelope'));
});

test('ISO timestamps with five-digit fractions parse', () => {
  const ms = B.parseIso('2026-01-01T00:00:00.12345Z');
  assert.equal(ms, Date.UTC(2026, 0, 1) + 123.45);
  assert.equal(B.parseIso('2026-01-01'), Date.UTC(2026, 0, 1));
  assert.throws(() => B.parseIso('not a date'), RangeError);
});

test('the health fallback never says "not deployed" for untracked types', () => {
  const src = viewerText('render.js');
  const i = src.indexOf('deployment not tracked for this type');
  const block = src.slice(i - 400, i + 300);
  assert.ok(block.includes('!listedTypes.has(a.t)'));
  assert.ok(block.indexOf('!listedTypes.has(a.t)') < block.indexOf("'not deployed here'"));
});
