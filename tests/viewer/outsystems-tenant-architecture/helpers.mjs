// Shared fixtures and helpers for the outsystems-tenant-architecture viewer
// tests. Not a test file itself: `node --test <dir>` runs *.test.mjs only.
//
// The fixtures are build.py's, reused in place from
// tests/skills/tenant-architecture/fixtures/ (each carries a `_provenance`
// key; names, keys and hostnames are invented).
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const VIEWER = new URL('../../../viewer/outsystems-tenant-architecture/', import.meta.url);
export const B = require(fileURLToPath(new URL('build.js', VIEWER)));
export const FIX = new URL('../../skills/tenant-architecture/fixtures/', import.meta.url);
export const SKILL_DIR = new URL('../../../claude/skills/outsystems-tenant-architecture/', import.meta.url);

export const viewerText = name => readFileSync(new URL(name, VIEWER), 'utf8');
export const skillDoc = () => readFileSync(new URL('SKILL.md', SKILL_DIR), 'utf8');

export const TENANT = 'a0000093-0000-4000-8000-000000000093';
export const HOSTNAME = 'acme.outsystems.dev';
export const DEV = 'a00000b6-0000-4000-8000-0000000000b6';
export const TEST = 'a000011f-0000-4000-8000-00000000011f';
export const PROD = 'a000003f-0000-4000-8000-00000000003f';
export const SRI = 'sha384-yxKDWWf0wwdUj/gPeuL11czrnKFQROnLgY8ll7En9NYoXibgg3C6NK/UDHNtUgWJ';

// Every asset type app_list returns (apps-page.json has one row of each).
export const REAL_TYPES = new Set([
  'AgentDefinition', 'KnowledgeBase', 'WebApplication', 'MobileLibrary',
  'AIModelConnection', 'LowCodeLibrary', 'ExternalConnection', 'ExternalLibrary',
  'Agent', 'MobileApplication', 'ExtensionLibrary', 'Workflow',
  'SearchServiceConnection', 'MCPConnection', 'A2AConnection', 'WidgetLibrary', 'AgentSkill'
]);

export const KEY = {  // asset keys used by the fixtures
  'IT Assets Portal': 'a0000077-0000-4000-8000-000000000077',
  TestApp: 'a0000035-0000-4000-8000-000000000035',
  RequestFlowTestApp: 'a0000010-0000-4000-8000-000000000010',
  ZooApp: 'a0000082-0000-4000-8000-000000000082',
  'Banking Account Services': 'a0000018-0000-4000-8000-000000000018',
  'People Onboarding': 'a0000101-0000-4000-8000-000000000101',
  'Lending Policy Agent': 'a000000a-0000-4000-8000-00000000000a',
  'Ops Advisor': 'a0000094'  // prefix
};
// AgentMonitoring / ProductionMonitoringAgent: indexed and deployed, not in app_list.
export const UNLISTED = 'a00000df-0000-4000-8000-0000000000df';

export const fixtureText = name => readFileSync(new URL(name, FIX), 'utf8');
export const load = name => JSON.parse(fixtureText(name));

// A file the manifest lists. `fx` is a fixture as saved; `page` is any
// object or text. Both take an optional save time (epoch seconds), which
// stands in for the File.lastModified the browser reports.
let counter = 0;
const FILE = Symbol('file');
export const fx = (name, mtime) => ({ [FILE]: true, name, text: fixtureText(name), mtime });
export const page = (content, name, mtime) => ({
  [FILE]: true,
  name: name || `page-${++counter}.json`,
  text: typeof content === 'string' ? content : JSON.stringify(content),
  mtime
});

// What the page would do with a folder: parse manifest.json, read every
// file it lists, build. Returns {code, ...} with build.py's exit codes, so
// the ported assertions read the same: 0 built, 1 bad page or bundle,
// 2 usage (the manifest), 3 incomplete or stale.
export function run(extra = {}, { apps, envs, now, manifest } = {}) {
  const nowMs = now === undefined ? Date.now() : now * 1000;
  const files = new Map();
  const place = f => {
    let name = f.name;
    for (let i = 2; files.has(name) && files.get(name).text !== f.text; i++) name = `${i}-${f.name}`;
    files.set(name, { name, text: f.text, mtime: f.mtime === undefined ? nowMs / 1000 : f.mtime });
    return name;
  };
  const resolve = v => {
    if (v && v[FILE]) return place(v);
    if (Array.isArray(v)) return v.map(resolve);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, resolve(x)]));
    return v;
  };
  const m = manifest || resolve({
    schema: 1, skill: B.SKILL, tenant_id: TENANT, tenant_hostname: HOSTNAME,
    fetched_on: '2026-10-01',
    envs: envs ? page(envs, 'envs-raw.json') : fx('envs-raw.json'),
    apps: apps || [fx('apps-page.json')],
    ...extra
  });
  let args;
  try {
    args = B.parseManifest(m);
    const r = B.build(args, ref => files.get(ref), { now: nowMs });
    return {
      code: 0, ...r, files, manifest: m,
      out: B.summary(r.bundle).join('\n'),
      err: r.warnings.map(w => `warning: ${w}`).join('\n')
    };
  } catch (e) {
    const code = e instanceof B.UsageError ? 2
      : (e instanceof B.Incomplete || e instanceof B.StaleBundle) ? 3 : 1;
    return { code, error: e, files, manifest: m, out: '', err: B.formatError(e).join('\n') };
  }
}

// The deployments of all three environments the fixtures cover.
export const allDeployments = () => ({
  deployments: {
    [DEV]: [fx('env-apps-dev-old-server.json')],
    [TEST]: [fx('env-apps-test-p1.json'), fx('env-apps-test-p2.json')],
    [PROD]: [fx('env-apps-prod.json')]
  }
});

export const aiPages = () => ({ ai_agents: [fx('ai-agents.json')], ai_connections: [fx('ai-connections.json')] });

// apps-page.json plus asset rows for every fixture agent/connection except
// UNLISTED, as app_list returns them (assetType Agent / AIModelConnection).
export function appsWithAi() {
  const p = load('apps-page.json');
  const have = new Set(p.results.map(a => a.assetKey));
  for (const [name, t] of [['ai-agents.json', 'Agent'], ['ai-connections.json', 'AIModelConnection']]) {
    for (const r of load(name).data) {
      if (r.key !== UNLISTED && !have.has(r.key)) {
        p.results.push({
          assetKey: r.key, assetType: t, isExternal: false, name: r.name, revision: 1,
          revisionDateTime: '2026-09-01T00:00:00Z'
        });
      }
    }
  }
  p.total = p.displayed = p.results.length;
  return p;
}

export const runAi = (extra = {}) => run({ ...aiPages(), ...extra }, { apps: [page(appsWithAi(), 'apps.json')] });

// The shape Codex gives an over-budget tool result: header, head, marker, tail.
export const codexTruncated = text => 'Warning: truncated output (original token count: 24310)\nTotal output lines: 1\n\n'
  + text.slice(0, 1500) + '…22000 tokens truncated…' + text.slice(-800);

// The renderer, its markup and its CSS, as "Save as HTML" puts them together.
export function renderFactorySource() {
  const factory = vm.runInNewContext(`${viewerText('render.js')};TenantViewFactory`, {});
  return factory.toString();
}
export function appTemplate() {
  const html = viewerText('index.html');
  const start = html.indexOf('<template id="tpl-app">');
  const end = html.indexOf('</template>', start) + '</template>'.length;
  return html.slice(start, end);
}
export function savedHtml(r) {
  return B.composeHtml({
    css: viewerText('style.css'),
    appTemplate: appTemplate(),
    renderSource: renderFactorySource(),
    bundle: r.bundle,
    summary: B.summary(r.bundle),
    warnings: r.warnings || []
  });
}

// {type: hub} from the TYPES object literal in render.js.
export function viewTypes() {
  const src = viewerText('render.js');
  let block = src.slice(src.indexOf('const TYPES = {'));
  block = block.slice(0, block.indexOf('};'));
  const re = /^\s*(\w+):\s*\{\s*label:\s*"[^"]+",\s*color:\s*"#[0-9A-Fa-f]{6}",\s*hub:\s*"(\w+)"/gm;
  return Object.fromEntries([...block.matchAll(re)].map(m => [m[1], m[2]]));
}
