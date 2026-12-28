// What the page adds over build.py: manifest.json (the folder describing
// itself), matching its paths to the files the user picked, the checks that
// keep two runs from mixing, the saved report, and the page's own promises
// (one pinned library, no other request).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  B, APP, DEV, TEST, PROD, SRI, FX, ref, missing, fixture, viewerText, buildFixture, thrown, reportParts,
} from './helpers.mjs';

const failure = fn => B.describeError(thrown(fn));

/** A manifest over the sample fixtures, as the skill writes it; `over` replaces keys (undefined drops one). */
function manifest(over = {}) {
  const m = {
    schema: 1, skill: 'outsystems-app-architecture', complete: true,
    app_key: APP, app_name: 'IT Assets Portal', revision: 13, fetched_on: '2026-09-29',
    app_info: 'app-info.json', screens: ['screens.json'], actions: ['actions.json'], entities: ['entities.json'],
    structures: ['structures.json'], roles: ['roles.json'], connections: ['connections.json'],
    refs: 'refs.json', revisions: 'revisions.json', env_list: 'env-list.json',
    env_apps: { [DEV]: 'env-apps-dev.json', [TEST]: 'env-apps-test.json', [PROD]: 'env-apps-prod.json' },
  };
  for (const [k, v] of Object.entries(over)) {
    if (v === undefined) delete m[k]; else m[k] = v;
  }
  return m;
}
const text = m => JSON.stringify(m);
/** A path in the manifest to a sample fixture, or a missing file. */
const lookup = p => (fs.existsSync(path.join(FX, p)) ? fixture(p) : missing(p));

// ---- parseManifest -----------------------------------------------------------

test('a complete schema-1 manifest is read as written', () => {
  assert.deepEqual(B.parseManifest(text(manifest())), manifest());
  // A single page may be a bare string, and the optional roles may be left out.
  const minimal = manifest({ screens: 'screens.json', connections: undefined, refs: undefined, revisions: undefined,
    env_list: undefined, env_apps: undefined, app_key: undefined, revision: undefined });
  assert.deepEqual(B.parseManifest(text(minimal)), minimal);
});

test('a manifest of an unknown schema is refused with what to do', () => {
  let d = failure(() => B.parseManifest(text(manifest({ schema: undefined }))));
  assert.equal(d.code, 'MANIFEST');
  assert.match(d.message, /no "schema" number/);
  d = failure(() => B.parseManifest(text(manifest({ schema: 2 }))));
  assert.match(d.message, /schema 2; this page reads schema 1/);
  assert.match(d.message, /newer version of the skill: reload this page/);
  d = failure(() => B.parseManifest(text(manifest({ schema: 0 }))));
  assert.match(d.message, /run the outsystems-app-architecture skill again/);
  d = failure(() => B.parseManifest(text(manifest({ schema: '1' }))));
  assert.match(d.message, /schema "1"/);
});

test("another skill's manifest points at that skill's viewer", () => {
  let d = failure(() => B.parseManifest(text(manifest({ skill: 'outsystems-tenant-architecture' }))));
  assert.match(d.message, /written by "outsystems-tenant-architecture"/);
  assert.ok(d.message.includes('https://outsystems.github.io/outsystems-mcp/outsystems-tenant-architecture/'));
  d = failure(() => B.parseManifest(text(manifest({ skill: 'something <else>' }))));
  assert.ok(!d.message.includes('https://'));          // only a skill-shaped name becomes a link
});

test('an unfinished run is refused, so files of two runs never mix', () => {
  // The skill overwrites the manifest with this stub when a fresh fetch starts.
  const d = failure(() => B.parseManifest(text({ schema: 1, skill: 'outsystems-app-architecture', complete: false })));
  assert.equal(d.code, 'MANIFEST');
  assert.match(d.message, /did not finish/);
});

test('a manifest names every problem at once', () => {
  const d = failure(() => B.parseManifest(text(manifest({ screens: undefined, actions: [], entities: [3],
    refs: ['refs.json'], env_apps: { [DEV]: '' }, app_key: 7 }))));
  for (const want of ['"screens" is missing', '"actions" must be a file path or a list', '"entities" must be a file path or a list',
    '"refs" must be a file path', '"env_apps" expects ENV_KEY: file path', '"app_key" must be the app\'s asset key']) {
    assert.ok(d.message.includes(want), want);
  }
});

test('a manifest that is not a JSON object is refused', () => {
  assert.match(failure(() => B.parseManifest('{"schema": 1,')).message, /not valid JSON/);
  assert.match(failure(() => B.parseManifest('[1]')).message, /does not hold a JSON object/);
});

// ---- manifestFiles and locateFiles ---------------------------------------------

test('the files a manifest names come in build order, each with its role', () => {
  const files = B.manifestFiles(manifest({ connections: ['c1.json', 'c2.json'] }));
  assert.deepEqual(files.map(f => f.label), ['app-info', 'screens', 'actions', 'entities', 'structures', 'roles',
    'connections', 'connections', 'refs', 'revisions', 'env-list', `env-apps ${DEV}`, `env-apps ${TEST}`, `env-apps ${PROD}`]);
  assert.deepEqual(files.filter(f => f.required).map(f => f.key),
    ['app_info', 'screens', 'actions', 'entities', 'structures', 'roles', 'connections', 'connections']);
  assert.deepEqual(files.filter(f => f.key === 'connections').map(f => f.page), [1, 2]);
  // One connections page may be missing (the section degrades); one of several may not.
  assert.equal(B.manifestFiles(manifest()).find(f => f.key === 'connections').required, false);
});

test('a path inside the folder matches exactly, never a file of another folder', () => {
  const picked = ['a0000077/manifest.json', 'a0000077/app-info.json', 'a0000077/screens.json',
    'a0000099/actions.json', 'a0000077/pages/entities.json'];
  const m = manifest({ actions: ['actions.json'], entities: ['pages/./entities.json'], structures: ['../a0000077/screens.json'] });
  const by = Object.fromEntries(B.locateFiles(m, 'a0000077', picked).map(f => [f.label, f]));
  assert.equal(by['app-info'].match, 'a0000077/app-info.json');
  assert.equal(by.screens.match, 'a0000077/screens.json');
  assert.equal(by.actions.match, null);                 // another app's folder holds that name
  assert.equal(by.entities.match, 'a0000077/pages/entities.json');
  assert.equal(by.structures.match, 'a0000077/screens.json');
  assert.ok(Object.values(by).every(f => !f.outside));
});

test('a file the harness saved elsewhere matches by its unique name', () => {
  const saved = '/Users/someone/.claude/projects/p/s/tool-results/mcp-outsystems-context_entities-1764770000000-abc123.txt';
  const m = manifest({ entities: [saved], roles: ['C:\\Users\\someone\\results\\roles-1.txt'] });
  const picked = ['app/app-info.json', 'mcp-outsystems-context_entities-1764770000000-abc123.txt', 'roles-1.txt'];
  const by = Object.fromEntries(B.locateFiles(m, 'app', picked).map(f => [f.label, f]));
  assert.equal(by.entities.outside, true);
  assert.equal(by.entities.match, 'mcp-outsystems-context_entities-1764770000000-abc123.txt');
  assert.equal(by.roles.outside, true);
  assert.equal(by.roles.match, 'roles-1.txt');
  // The longest shared tail wins; a tie is ambiguous, never a guess.
  const twice = ['tool-results/mcp-outsystems-context_entities-1764770000000-abc123.txt',
    'other/mcp-outsystems-context_entities-1764770000000-abc123.txt'];
  let f = B.locateFiles(m, 'app', twice).find(x => x.label === 'entities');
  assert.equal(f.match, 'tool-results/mcp-outsystems-context_entities-1764770000000-abc123.txt');
  f = B.locateFiles(m, 'app', ['a/x.txt', 'b/x.txt'].map(p => p.replace('x.txt', 'roles-1.txt'))).find(x => x.label === 'roles');
  assert.equal(f.match, null);
  assert.equal(f.ambiguous, true);
  assert.ok(B.isAbsolutePath('~/results/x.txt') && B.isAbsolutePath('D:/x.txt') && !B.isAbsolutePath('x/y.txt'));
  assert.equal(B.baseName('C:\\a\\b.txt'), 'b.txt');
});

// ---- buildFromManifest -----------------------------------------------------------

test('a manifest builds the same bundle as the inputs it names', () => {
  const now = Date.now();
  const viaManifest = B.buildFromManifest(manifest(), lookup, { now }).bundle;
  const direct = B.buildBundle({
    appInfo: fixture('app-info.json'), screens: [fixture('screens.json')], actions: [fixture('actions.json')],
    entities: [fixture('entities.json')], structures: [fixture('structures.json')], roles: [fixture('roles.json')],
    connections: [fixture('connections.json')], refs: fixture('refs.json'), revisions: fixture('revisions.json'),
    envList: fixture('env-list.json'),
    envApps: [[DEV, fixture('env-apps-dev.json')], [TEST, fixture('env-apps-test.json')], [PROD, fixture('env-apps-prod.json')]],
  }, { now }).bundle;
  assert.deepEqual(viaManifest, direct);
  assert.equal(viaManifest.deps.filter(d => d.cat === 'AIModel').length, 1);
});

test('app-info of another app or another revision means the folder mixes runs', () => {
  let d = failure(() => B.buildFromManifest(manifest({ app_key: 'a0000099-0000-4000-8000-000000000099' }), lookup));
  assert.equal(d.code, 'BAD INPUT');
  assert.match(d.message, /mixes two apps' results/);
  d = failure(() => B.buildFromManifest(manifest({ revision: 12 }), lookup));
  assert.match(d.message, /revision 13, but manifest\.json was written for revision 12/);
});

test('a missing required file fails, a missing optional one degrades', () => {
  const d = failure(() => B.buildFromManifest(manifest({ roles: ['roles-raw.json'] }), lookup));
  assert.equal(d.code, 'MISSING');
  assert.match(d.message, /roles: roles-raw\.json was not found/);
  const { bundle, log } = B.buildFromManifest(manifest({ refs: 'refs-raw.json', revisions: 'revisions-raw.json' }), lookup);
  assert.deepEqual(bundle.depsUnavailable, ['libraries']);
  assert.equal(bundle.revisions, null);
  assert.ok(log.some(l => l.includes('refs-raw.json does not exist')));
});

test('an INCOMPLETE section tells the agent what to add to manifest.json', () => {
  const rows = Array.from({ length: 100 }, (_, i) => ({ key: `k${i}`, name: `E${i}`, isReferenced: false, additionalData: {} }));
  const page1 = ref('entities-raw.json', { data: rows, total: 130, truncated: true, next_offset: 100 });
  const d = failure(() => buildFixture({ entities: [page1] }));
  assert.equal(d.code, 'INCOMPLETE');
  assert.match(d.message, /offset: 100/);
  assert.match(d.message, /under "entities" in manifest\.json/);
});

// ---- saved bundles and the saved report ---------------------------------------------

test('a saved app-data.json opens, and a broken one is refused', () => {
  const b = buildFixture().bundle;
  assert.deepEqual(B.readSavedBundle(JSON.stringify(b)), b);
  assert.equal(failure(() => B.readSavedBundle('{')).code, 'BAD INPUT');
  assert.match(failure(() => B.readSavedBundle('{"schema": 3}')).message, /holds no app bundle/);
  assert.match(failure(() => B.readSavedBundle(JSON.stringify(Object.assign({}, b, { schema: undefined })))).message,
    /schema 2/);
});

test("the saved report allows its own inline script by hash, and the library's hosts only", async () => {
  const bundle = buildFixture().bundle;
  const parts = reportParts();
  const script = B.savedReportScript(bundle, parts.viewSource);
  const hash = await B.sha256Base64(script);
  assert.equal(hash, createHash('sha256').update(script, 'utf8').digest('base64'));
  const html = B.savedReportHtml(Object.assign({ bundle, scriptHash: hash }, parts));
  const csp = /http-equiv="Content-Security-Policy" content="([^"]*)"/.exec(html)[1];
  assert.equal(csp, `default-src 'none'; script-src 'sha256-${hash}' https://unpkg.com https://cdn.jsdelivr.net; ` +
    "style-src 'unsafe-inline'; img-src data: blob:; base-uri 'none'; form-action 'none'");
  assert.ok(html.includes(`<script>${script}</script>`));
  assert.ok(html.includes(`integrity="${SRI}"`) && html.includes('crossorigin="anonymous"'));
  assert.ok(html.includes('<title>IT Assets Portal — App Architecture</title>'));
  assert.ok(B.savedReportHtml(Object.assign({ bundle }, parts)).includes("script-src 'unsafe-inline' https://unpkg.com"));
  assert.equal(B.reportFileName(bundle), 'IT-Assets-Portal-app-architecture.html');
  assert.throws(() => B.savedReportScript(bundle, 'x("</script>")'));
});

// ---- the page's own promises ----------------------------------------------------------

test('build.js, view.js and index.html pin the same graph library', () => {
  const html = viewerText('index.html'), view = viewerText('view.js');
  assert.ok(html.includes(`<script src="${B.VIS_SRC}"`));
  assert.ok(html.includes(`integrity="${B.VIS_SRI}"`));
  assert.ok(view.includes(`const VIS_SRI      = "${B.VIS_SRI}";`));
  assert.ok(view.includes(`const VIS_FALLBACK = "${B.VIS_FALLBACK}";`));
  assert.equal(B.VIS_SRI, SRI);
});

test('the page requests nothing but its own files and the graph library', () => {
  const html = viewerText('index.html');
  const csp = /http-equiv="Content-Security-Policy" content="([^"]*)"/.exec(html)[1];
  assert.match(csp, /default-src 'none'/);
  assert.match(csp, /connect-src 'none'/);
  assert.match(csp, /script-src 'self' https:\/\/unpkg\.com https:\/\/cdn\.jsdelivr\.net;/);
  assert.ok(html.includes('<meta name="referrer" content="no-referrer" />'));
  const scripts = [...html.matchAll(/<script src="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(scripts, [B.VIS_SRC, 'build.js', 'view.js', 'app.js']);
  for (const name of ['build.js', 'view.js', 'app.js']) {
    const src = viewerText(name);
    assert.doesNotMatch(src, /\bfetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|\bimport\s*\(/, name);
    assert.doesNotMatch(src, /localStorage|sessionStorage|indexedDB|document\.cookie/, name);
  }
  const urls = ['index.html', 'build.js', 'view.js', 'app.js', 'viewer.css']
    .flatMap(n => [...viewerText(n).matchAll(/https?:\/\/[^\s"'`)<>;]+/g)].map(m => m[0]));
  for (const u of urls) {
    assert.ok(/^https:\/\/(unpkg\.com|cdn\.jsdelivr\.net)(\/|$)/.test(u) || u.startsWith('https://outsystems.github.io/outsystems-mcp/'), u);
  }
});

test('the view code can be inlined in a script element', () => {
  const view = viewerText('view.js');
  assert.doesNotMatch(view, /<\/script|<!--/i);
  assert.match(view, /^function appArchitectureView\(APP_DATA\) \{/m);
});

test('the report keeps its list view and accessible controls', () => {
  const html = viewerText('index.html'), view = viewerText('view.js');
  assert.ok(html.includes('id="view-list"'));
  assert.ok(view.includes('function renderListing'));
  assert.ok(html.includes('aria-live="polite"'));
  assert.ok(view.includes("row.setAttribute('role', 'checkbox')"));
  assert.ok(html.includes('webkitdirectory'));          // a folder can be picked, not only files
});
