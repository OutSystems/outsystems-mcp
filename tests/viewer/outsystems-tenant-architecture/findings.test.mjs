// The fixes from the 2026-10-02 live run on a dev tenant (ported from
// build.py's test_build_findings.py): deployments of assets missing from
// app_list, the fetch time taken from the page files (and the warning for a
// page reused from an earlier run), the test/demo name heuristic, the
// flagged names on the summary, the compact AI governance pages, and the
// view's keyboard and URL rules.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  B, run, runAi, fx, page, load, fixtureText, allDeployments, aiPages, appsWithAi, viewerText,
  TEST, PROD, KEY, UNLISTED
} from './helpers.mjs';

// ---------------------------------------------------------------------------
// Deployments of assets that app_list does not list
// ---------------------------------------------------------------------------

test('deployed assets missing from app_list are kept, not dropped', () => {
  const r = run(allDeployments());
  assert.equal(r.code, 0);
  const dep = r.bundle.deployments;
  assert.equal(dep.envs[TEST].unmatched, 1);
  assert.equal(dep.unlisted.length, 1);
  assert.deepEqual(Object.keys(dep.unlisted[0]).sort(), ['deps', 'k', 'n']);
  assert.ok(dep.unlisted[0].k === UNLISTED && dep.unlisted[0].n === 'ProductionMonitoringAgent');
  const entry = dep.unlisted[0].deps[0];
  assert.ok(entry.env === TEST);
  assert.deepEqual(new Set(Object.keys(entry)), new Set(['env', 'rev', 'date', 'url']));
  assert.ok(!(UNLISTED in dep.assets));  // still no node: no type, no drift
  assert.ok(r.out.includes('1 deployed asset(s) with no app_list record') && r.out.includes('acme-test 1'));
});

test('unlisted Production deployments are named on the summary line', () => {
  const prod = load('env-apps-prod.json');
  prod.results.push({ ...prod.results[0], applicationKey: UNLISTED, name: 'ProductionMonitoringAgent', deploymentKey: 'd-unlisted' });
  prod.total = prod.displayed = prod.results.length;
  const r = run({ deployments: { [PROD]: [page(prod)] } });
  assert.equal(r.code, 0);
  assert.ok(r.out.includes('acme 1: ProductionMonitoringAgent'));
});

test('the view lists unlisted deployments and keeps the table clear of the panel', () => {
  const src = viewerText('render.js');
  assert.ok(src.includes('DEPLOYMENTS.unlisted') && src.includes('Deployed, not in the asset list'));
  assert.ok(viewerText('style.css').includes('.graph-wrap.has-detail .table-view'));
  assert.ok(src.split('const showOverlay')[1].slice(0, 200).includes("overlay.classList.add('is-visible')"));
  assert.equal(src.split("overlay.classList.add('is-visible')").length - 1, 1);  // every panel opens through showOverlay
});

test('unlisted rows carry the asset type when the server sends it', () => {
  const p2 = load('env-apps-test-p2.json');
  for (const x of p2.results) if (x.applicationKey === UNLISTED) x.assetType = 'AgentDefinition';
  let r = run({ deployments: { [TEST]: [fx('env-apps-test-p1.json'), page(p2)] } });
  assert.equal(r.code, 0);
  assert.equal(r.bundle.deployments.unlisted[0].t, 'AgentDefinition');
  assert.ok(r.out.includes('with no app_list record, AgentDefinition 1'));
  // without the field (servers before it): no `t`, no type in the line
  r = run(allDeployments());
  assert.ok(!('t' in r.bundle.deployments.unlisted[0]));
});

test('a renamed asset keeps its deployed name', () => {
  const prod = load('env-apps-prod.json');
  prod.results.find(x => x.name === 'ZooApp').name = 'ZooAppOld';  // the name at the deployed revision
  const r = run({ deployments: { [PROD]: [page(prod)] } });
  assert.equal(r.code, 0);
  const assets = r.bundle.deployments.assets;
  assert.equal(assets[KEY.ZooApp][0].as, 'ZooAppOld');
  const others = Object.entries(assets).filter(([k]) => k !== KEY.ZooApp).flatMap(([, v]) => v);
  assert.ok(others.every(e => !('as' in e)));
});

test('every remaining env_apps window is named at once', () => {
  // A paging server (offset + next_offset): 280 rows in windows of 100.
  const base = load('env-apps-test-p1.json');
  const row = base.results[0];
  const p = { ...base, total: 280, displayed: 100, truncated: true, next_offset: 100,
    results: Array.from({ length: 100 }, (_, i) => ({ ...row, deploymentKey: `d${i}` })) };
  const r = run({ deployments: { [TEST]: [page(p)] } });
  assert.equal(r.code, 3);
  assert.ok(r.err.includes('has 2 more pages'));
  assert.ok(r.err.includes(`env_key: ${TEST}, offset: 100, and again with env_key: ${TEST}, offset: 200`));
  assert.ok(r.err.includes('all in one parallel message'));
});

// ---------------------------------------------------------------------------
// Fetch time from the page files (File.lastModified in the browser)
// ---------------------------------------------------------------------------

test('the data is dated by the page files, not by when the page opened', () => {
  const now = Math.floor(Date.now() / 1000);
  const fetched = now - 600;  // fetched 10 min before the folder was opened
  const r = run({ deployments: { [PROD]: [fx('env-apps-prod.json', fetched + 30)] } },
    { apps: [fx('apps-page.json', fetched)], now });
  assert.equal(r.code, 0);
  // envs-raw.json carries `now` here, so the oldest page is the app_list one
  assert.equal(r.bundle.tenant.fetched_at, fetched);
  assert.equal(r.meta.fetched_at, fetched);
  assert.equal(r.meta.overlays_fetched_at, fetched + 30);
  assert.equal(r.bundle.deployments.fetched_at, fetched + 30);
});

test('a page from an earlier run is warned about', () => {
  const now = Math.floor(Date.now() / 1000);
  const r = run({ deployments: { [PROD]: [fx('env-apps-prod.json', now - 3 * 3600)] } },
    { apps: [fx('apps-page.json', now)], now });
  assert.equal(r.code, 0);
  assert.ok(r.err.includes('warning: the page files were saved 180 min apart') && r.err.includes('env-apps-prod.json'));
  assert.equal(r.meta.fetched_at, now - 3 * 3600);
});

test('pages from one fetch carry no warning', () => {
  const now = Math.floor(Date.now() / 1000);
  const r = run({ deployments: { [PROD]: [fx('env-apps-prod.json', now)] } },
    { apps: [fx('apps-page.json', now - 60)], now });
  assert.ok(r.code === 0 && !r.err.includes('warning: the page files'));
});

// ---------------------------------------------------------------------------
// The test/demo heuristic
// ---------------------------------------------------------------------------

for (const [name, flag] of [
  ['AgenticApp_Test', true], ['TestAgent1_0ulh', true], ['Test Agent 1.0 ulh', true],
  ['AgenticIstioRegressionTest', true], ['DemoApp', true], ['XMLTest', true],
  ['test2', true], ['everything_rename_test__', true], ['WIPAgent', true], ['HR Assistant (demo)', true],
  ['Latest Orders', false], ['Contest', false], ['Protester', false],
  ['Temperature', false], ['CloneofLendingFraudAgent', false], ['AgentMonitoring', false]
]) {
  test(`the test/demo heuristic sees whole words: ${name} → ${flag}`, () => {
    assert.equal(B.looksTestDemo(name), flag);
  });
}

test('agents show, and are judged by, their asset-list name', () => {
  const apps = appsWithAi();
  const hr = load('ai-agents.json').data.find(x => x.name === 'HRAssistant');
  for (const a of apps.results) if (a.assetKey === hr.key) a.name = 'HR Assistant (demo)';  // the index says HRAssistant
  const r = run(aiPages(), { apps: [page(apps)] });
  assert.equal(r.code, 0);
  const row = r.bundle.ai.agents.find(a => a.k === hr.key);
  assert.ok(row.n === 'HR Assistant (demo)' && row.testDemo === true);
  assert.equal(r.bundle.ai.agents.find(a => a.k === UNLISTED).n, 'AgentMonitoring');  // not listed: the indexed name
});

test('the summary names the flagged agents and trial connections', () => {
  const r = runAi();
  assert.equal(r.code, 0);
  assert.ok(r.out.includes('Trial connections: TrialClaudeHaiku4_5, TrialGPT5'));
});

test('long name lists are capped', () => {
  assert.ok(B.names(Array.from({ length: 12 }, (_, i) => `n${i}`)).endsWith('n9 (+2 more)'));
});

// ---------------------------------------------------------------------------
// Compact AI governance pages
// ---------------------------------------------------------------------------

function compact(p) {
  const keep = ['key', 'name', 'isPublic', 'timestamp', 'providerName'];
  const adKeep = ['revisionDateTime', 'providerId', 'entitlement'];
  const rows = p.data.map(r => {
    const c = Object.fromEntries(keep.filter(k => k in r).map(k => [k, r[k]]));
    const ad = r.additionalData || {};
    if (adKeep.some(k => k in ad)) c.additionalData = Object.fromEntries(adKeep.filter(k => k in ad).map(k => [k, ad[k]]));
    return c;
  });
  const env = Object.fromEntries(['total', 'truncated', 'next_offset', 'pagination'].filter(k => k in p).map(k => [k, p[k]]));
  return { ...env, data: rows };
}

test('compact AI pages build the same governance view', () => {
  const apps = [page(appsWithAi(), 'apps.json')];
  const full = run(aiPages(), { apps });
  assert.equal(full.code, 0);
  const agents = JSON.stringify(compact(load('ai-agents.json')));
  const conns = JSON.stringify(compact(load('ai-connections.json')));
  const small = run({ ai_agents: [page(agents)], ai_connections: [page(conns)] }, { apps });
  assert.equal(small.code, 0);
  const a = { ...full.bundle.ai }, b = { ...small.bundle.ai };
  delete a.fetched_at; delete b.fetched_at;
  assert.deepEqual(a, b);
  assert.ok(conns.length < 0.6 * fixtureText('ai-connections.json').length);
});

// ---------------------------------------------------------------------------
// Error paths the page shows
// ---------------------------------------------------------------------------

test('an app_list page without results is a bad page', () => {
  const r = run({}, { apps: [page({ data: [] })] });
  assert.ok(r.code === 1 && r.err.includes('BAD PAGE: app_list page 1 has no `results` list'));
});

test('every view control works from the keyboard', () => {
  // Filter rows, table rows and target rows are not native controls: the view
  // gives them a role, a tab stop and Enter / Space handling.
  const src = viewerText('render.js');
  assert.ok(src.includes("role', 'checkbox'") && src.includes('role="radio"') && src.includes('radiogroup'));
  assert.ok(src.split('keyActivate(').length - 1 >= 5);  // helper + type rows + radios + two tables
  assert.ok(viewerText('index.html').includes('aria-live="polite"'));
});

test('only http(s) deployment URLs reach the page', () => {
  const prod = load('env-apps-prod.json');
  prod.results[0].url = 'javascript:alert(document.domain)';
  prod.results[1].url = 'https://acme.outsystems.app/RequestFlowTestApp';
  const r = run({ deployments: { [PROD]: [page(prod)] } });
  assert.equal(r.code, 0);
  const urls = new Set(Object.values(r.bundle.deployments.assets).flat().map(e => e.url));
  assert.ok(urls.has('https://acme.outsystems.app/RequestFlowTestApp'));
  assert.ok(![...urls].some(u => u.toLowerCase().startsWith('javascript:')));
  const src = viewerText('render.js');
  assert.ok(src.includes('const safeUrl') && !src.includes('href="${esc(d.url)}"'));
});

test('an agent exactly 180 days old is stale', () => {
  const agents = load('ai-agents.json');
  const when = new Date(Date.now() - (180 * 24 + 1) * 3600 * 1000).toISOString().replace(/\.\d+Z$/, 'Z');
  agents.data[0].additionalData = { ...(agents.data[0].additionalData || {}), revisionDateTime: when };
  const r = run({ ai_agents: [page(agents)], ai_connections: [fx('ai-connections.json')] }, { apps: [page(appsWithAi())] });
  assert.equal(r.code, 0);
  assert.equal(r.bundle.ai.agents.find(a => a.k === agents.data[0].key).stale, true);
});
