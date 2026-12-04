/*
 * build.js: turns the outsystems-tenant-architecture skill's saved MCP tool
 * results into the data the page renders. Plain browser JavaScript, no
 * dependencies; Node loads the same file with require() for the tests.
 *
 * It is the JavaScript port of the skill's former scripts/build.py. The
 * agent writes the tool results and a manifest.json into one folder in the
 * user's workspace; the user picks that folder in the viewer, which reads
 * the files in the browser (nothing is uploaded) and calls build() below.
 *
 * manifest.json (schema 1), written last by the agent:
 *   {schema: 1, skill: "outsystems-tenant-architecture",
 *    tenant_id, tenant_hostname?, fetched_on?, apps_total?,
 *    envs: "envs-raw.json",                         env_list response
 *    apps: [file, ...],                              app_list pages, in order
 *    deployments?: {"<env key>": [file, ...]},       env_apps pages per environment
 *    deployments_skipped?: {"<env key>": "<error>"},
 *    health?: {"<env key>": [file, ...]},            app_health pages per environment
 *    health_skipped?: {"<env key>": "<error>"},
 *    ai_agents?: [file, ...], ai_connections?: [file, ...],   context_* pages
 *    ai_skipped?: "<error>"}
 *   A file is a name relative to the manifest's folder, or an absolute path
 *   (a result the harness saved outside the folder). Keys starting with "_"
 *   are ignored; any other unknown key is refused (it is most likely a typo).
 *
 * The bundle build() returns (schema 1) is the interface between fetching
 * and rendering, unchanged from build.py's tenant-data.json:
 *   {schema: 1,
 *    tenant:      {id, realm, hostname, region, hosting, fetched_at},
 *    envs:        [{key, name, purpose, host}],
 *    assets:      [{k, n, t, r, d, x}],
 *    deployments: null | {fetched_at, envs, listedTypes, assets, drift, unlisted},
 *    health:      null | {fetched_at, since, to, hours, envs, assets} | {..., skipped},
 *    ai:          null | {status: "complete", ...} | {status: "skipped", reason}}
 * Adding a field keeps the schema; removing, renaming or changing the
 * meaning of one bumps it.
 *
 * Errors carry a `kind` the page shows as the first word of each line:
 *   USAGE       the manifest does not describe a build (build.py's exit 2)
 *   BAD PAGE    a page cannot be trusted (exit 1)
 *   INCOMPLETE  a page set is missing its next page; one line per set (exit 3)
 *   BAD BUNDLE  the built data breaks the contract (exit 1)
 *   STALE       a bundle older than this viewer renders (exit 3)
 *   BUILD       a page lacks a field the transform needs (exit 1)
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TenantBuild = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const SKILL = 'outsystems-tenant-architecture';
  const MANIFEST_SCHEMA = 1;
  const BUNDLE_SCHEMA = 1;
  const BUNDLE_NAME = 'tenant-data.json';
  // The cache files build.py wrote before the bundle existed (1.6, early 1.7).
  const LEGACY_CACHE_FILES = ['assets.json', 'envs.json', 'tenant.json', 'deployments.json', 'health.json'];

  // AI governance (context_agents / context_connections, tenant-wide).
  // context_agents searches assetType AIAgent only (never AgentDefinition);
  // context_connections only AIModelConnection (never MCP / search-service /
  // A2A / AI-native connections). Other AI-ish asset types are shown as "not
  // reported by the governance source", not hidden.
  const AI_NOT_REPORTED = 'not reported';
  const AI_COVERED_TYPES = ['AIModelConnection', 'Agent'];
  const AI_STALE_DAYS = 180;
  const AI_TEST_DEMO = /(?<![A-Za-z0-9])(test|tmp|temp|demo|untitled|xxx|123|sample|scratch|wip)(?![A-Za-z0-9])/i;
  // How many names a summary line lists before it says "+N more".
  const SUMMARY_NAMES = 10;
  // Page files saved further apart than this cannot come from one fetch.
  const PAGE_SPAN_WARN_S = 30 * 60;
  const AI_PROVIDER_LABELS = {
    amazonbedrock: 'Amazon Bedrock', azureopenai: 'Azure OpenAI', openai: 'OpenAI',
    anthropic: 'Anthropic', gemini: 'Gemini', googlevertex: 'Google Vertex AI',
    customconnection: 'Custom connection'
  };

  const APP_LIST_MAX_LIMIT = 500;   // server-side cap; larger values are clamped
  const APP_LIST_SMALL_LIMIT = 50;  // the page size the skill gives truncating harnesses

  // Asset type -> category hub. Mirrors `TYPES` in render.js (a test keeps
  // the two in step). Types outside this map render grey under "Other".
  const ASSET_TYPE_HUBS = {
    WebApplication: 'Applications',
    MobileApplication: 'Applications',
    Workflow: 'Applications',
    Agent: 'AI',
    AgentDefinition: 'AI',
    AIModelConnection: 'AI',
    KnowledgeBase: 'AI',
    AINativeConnection: 'AI',
    LowCodeLibrary: 'Libraries',
    ExtensionLibrary: 'Libraries',
    MobileLibrary: 'Libraries',
    ExternalLibrary: 'Libraries',
    WidgetLibrary: 'Libraries',
    ExternalConnection: 'Integrations',
    MCPConnection: 'Integrations',
    SearchServiceConnection: 'Integrations',
    A2AConnection: 'Integrations'
  };
  const HUB_ORDER = ['Applications', 'AI', 'Libraries', 'Integrations', 'Other'];

  // Asset types observed in real env_apps rows. Only these can be called
  // "not deployed anywhere": libraries never get a deployment record (they
  // ship inside their consumers), env_apps drops Workflow rows server-side,
  // and connection / knowledge-base types have never been seen in the
  // listing. Any other type that shows up in a deployment row is added.
  const DEPLOYMENT_LISTED_TYPES = ['WebApplication', 'MobileApplication', 'Agent', 'AgentDefinition'];

  // Higher rank = further along the pipeline. Drift is measured against the
  // highest-ranked environment an asset is deployed in.
  const PURPOSE_RANK = { Production: 3, NonProduction: 2, Development: 1 };

  // The metrics the page shows per app. `appScore` is left out on purpose:
  // it is a latency score (a zero-traffic app scores 100), not a verdict.
  const HEALTH_FIELDS = ['requests', 'errors', 'errorPercent', 'responseTimeP95',
    'uniqueUsers', 'lastErrorOccurred'];
  // Asset-level class across environments; the first match wins.
  const CLASS_PRIORITY = ['errors', 'traffic', 'noReading', 'noTraffic'];

  // Codex truncates tool results above its output budget head+tail: the text
  // STARTS with this header and carries a "…N tokens truncated…" marker in
  // the middle, which makes the JSON invalid. Only the header position and
  // the parse failure are tested: the words alone can occur in a name.
  const TRUNCATION_HEADER = 'Warning: truncated output';
  const TRUNCATION_MID_MARKER = /\d+ (?:tokens|chars) truncated/;

  const MANIFEST_KEYS = new Set(['schema', 'skill', 'tenant_id', 'tenant_hostname', 'fetched_on',
    'apps_total', 'envs', 'apps', 'deployments', 'deployments_skipped', 'health', 'health_skipped',
    'ai_agents', 'ai_connections', 'ai_skipped']);

  // ---------------------------------------------------------------------------
  // Errors
  // ---------------------------------------------------------------------------

  class BuildFailure extends Error {
    constructor(kind, message, lines) {
      super(message);
      this.kind = kind;
      this.lines = lines || [message];
    }
  }
  class UsageError extends BuildFailure { constructor(m) { super('USAGE', m); this.name = 'UsageError'; } }
  class BadPage extends BuildFailure { constructor(m) { super('BAD PAGE', m); this.name = 'BadPage'; } }
  class BadBundle extends BuildFailure { constructor(m) { super('BAD BUNDLE', m); this.name = 'BadBundle'; } }
  class StaleBundle extends BuildFailure { constructor(m) { super('STALE', m); this.name = 'StaleBundle'; } }
  class BadInput extends BuildFailure { constructor(m) { super('BUILD', m); this.name = 'BadInput'; } }
  class Incomplete extends BuildFailure {
    constructor(lines) { super('INCOMPLETE', lines.join('; '), lines); this.name = 'Incomplete'; }
  }
  // Internal: one page set short of its next page (becomes an INCOMPLETE line).
  class IncompleteOverlay extends Error {}
  class IncompletePages extends Error {
    constructor(received, total, nextOffset, pageSize) {
      super(`received ${received} of ${total}, next offset ${nextOffset}`);
      Object.assign(this, { received, total, nextOffset, pageSize });
    }
  }

  // The lines the page shows for a failure, each prefixed with its kind.
  function formatError(err) {
    if (err instanceof BuildFailure) {
      if (err.kind === 'INCOMPLETE') return err.lines.map(l => `INCOMPLETE: ${l}`);
      return [`${err.kind}: ${err.message}`];
    }
    return [`BUILD: ${err && err.message ? err.message : String(err)}`];
  }

  // ---------------------------------------------------------------------------
  // Python-compatible helpers (the port keeps build.py's semantics)
  // ---------------------------------------------------------------------------

  const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
  const isInt = v => typeof v === 'number' && Number.isInteger(v);
  const has = (o, k) => isObj(o) && Object.prototype.hasOwnProperty.call(o, k);
  // dict.get(key, default): a key that is present but null stays null.
  const pyGet = (o, k, dflt) => (has(o, k) ? o[k] : dflt);
  // Python truthiness: empty lists and objects are false too.
  function truthy(v) {
    if (Array.isArray(v)) return v.length > 0;
    if (isObj(v)) return Object.keys(v).length > 0;
    return !!v;
  }
  const or = (...vals) => { for (const v of vals) if (truthy(v)) return v; return vals[vals.length - 1]; };
  function pyStr(v) {
    if (v === null || v === undefined) return 'None';
    if (v === true) return 'True';
    if (v === false) return 'False';
    return String(v);
  }
  function pyRepr(v) {
    if (typeof v === 'string') return `'${v}'`;
    return pyStr(v);
  }
  function pyType(v) {
    if (typeof v === 'boolean') return 'bool';
    if (typeof v === 'number') return Number.isInteger(v) ? 'int' : 'float';
    if (typeof v === 'string') return 'str';
    if (Array.isArray(v)) return 'list';
    return 'dict';
  }
  // A number for Python's `isinstance(v, (int, float))`, which counts bools.
  const isNumLike = v => typeof v === 'number' || typeof v === 'boolean';
  const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  const sortBy = (arr, key) => arr.slice().sort((x, y) => {
    const a = key(x), b = key(y);
    if (Array.isArray(a)) {
      for (let i = 0; i < a.length; i++) { const c = cmp(a[i], b[i]); if (c) return c; }
      return 0;
    }
    return cmp(a, b);
  });
  const lower = s => String(s).toLowerCase();
  const baseName = p => String(p).split(/[\\/]/).pop();

  // A string field, or "" when absent, null or the server's
  // `{"_truncated": true, "_originalBytes": N}` marker.
  const aiStr = v => (typeof v === 'string' ? v : '');

  // ---------------------------------------------------------------------------
  // The manifest
  // ---------------------------------------------------------------------------

  function isFileRef(v) { return typeof v === 'string' && v.trim() !== ''; }

  /**
   * Validate manifest.json and return the build's arguments, in build.py's
   * argument shape: {tenant_id, tenant_hostname, envs, apps,
   * deployments: [[env_key, file]], deployments_skipped: [[env_key, reason]],
   * health, health_skipped, ai_agents, ai_connections, ai_skipped}.
   */
  function parseManifest(m) {
    if (!isObj(m)) throw new UsageError('manifest.json is not a JSON object');
    const schema = m.schema;
    if (schema !== MANIFEST_SCHEMA) {
      if (isInt(schema) && schema > MANIFEST_SCHEMA) {
        throw new UsageError(`manifest.json has schema ${schema}, which is newer than this viewer `
          + `(schema ${MANIFEST_SCHEMA}). Reload the viewer page to get its latest version`);
      }
      throw new UsageError(`manifest.json has ${has(m, 'schema') ? `schema ${pyRepr(schema)}` : 'no schema'}, `
        + `which this viewer does not know (it reads schema ${MANIFEST_SCHEMA}). Ask your agent to `
        + `rewrite manifest.json as the ${SKILL} skill describes`);
    }
    if (has(m, 'skill') && m.skill !== SKILL) {
      throw new UsageError(`this folder was written by ${pyRepr(m.skill)}, not ${SKILL}: open it in `
        + `that skill's viewer`);
    }
    const unknown = Object.keys(m).filter(k => !MANIFEST_KEYS.has(k) && !k.startsWith('_'));
    if (unknown.length) {
      throw new UsageError(`manifest.json has unknown key${unknown.length > 1 ? 's' : ''} `
        + `${unknown.map(k => `'${k}'`).join(', ')}; the keys are ${[...MANIFEST_KEYS].join(', ')}`);
    }
    if (typeof m.tenant_id !== 'string' || !m.tenant_id.trim()) {
      throw new UsageError('manifest.json needs tenant_id (auth_status.tenant_id)');
    }
    const tenantId = m.tenant_id.trim();
    if (/\.json$/i.test(tenantId)) {
      throw new UsageError(`tenant_id must be the tenant id, not a page file ('${tenantId}')`);
    }
    if (has(m, 'tenant_hostname') && m.tenant_hostname !== null && typeof m.tenant_hostname !== 'string') {
      throw new UsageError('tenant_hostname must be a string (auth_status.tenant_hostname)');
    }
    const envs = has(m, 'envs') ? m.envs : 'envs-raw.json';
    if (!isFileRef(envs)) throw new UsageError('envs must name the saved env_list response (envs-raw.json)');

    const fileList = (key) => {
      if (!has(m, key) || m[key] === null) return [];
      const v = m[key];
      if (!Array.isArray(v) || !v.every(isFileRef)) {
        throw new UsageError(`${key} must be a list of page files, in order`);
      }
      return v.map(s => s.trim());
    };
    const apps = fileList('apps');
    if (!apps.length) throw new UsageError('manifest.json needs apps: the app_list page files, in order');

    const perEnv = (key) => {
      if (!has(m, key) || m[key] === null) return [];
      const v = m[key];
      if (!isObj(v)) throw new UsageError(`${key} must map each env_key to its list of page files`);
      const pairs = [];
      for (const [envKey, files] of Object.entries(v)) {
        if (!envKey.trim() || !Array.isArray(files) || !files.length || !files.every(isFileRef)) {
          throw new UsageError(`${key} takes "<env_key>": [<page file>, ...], got ${JSON.stringify(envKey)}: ${JSON.stringify(files)}`);
        }
        files.forEach(f => pairs.push([envKey.trim().toLowerCase(), f.trim()]));
      }
      return pairs;
    };
    const skipped = (key) => {
      if (!has(m, key) || m[key] === null) return [];
      const v = m[key];
      if (!isObj(v)) throw new UsageError(`${key} must map each env_key to the failed call's error`);
      return Object.entries(v).map(([envKey, reason]) => {
        if (!envKey.trim() || typeof reason !== 'string' || !reason.trim()) {
          throw new UsageError(`${key} takes "<env_key>": "<error>", got ${JSON.stringify(envKey)}: ${JSON.stringify(reason)}`);
        }
        return [envKey.trim().toLowerCase(), reason];
      });
    };

    const args = {
      tenant_id: tenantId,
      tenant_hostname: typeof m.tenant_hostname === 'string' ? m.tenant_hostname.trim() : '',
      fetched_on: typeof m.fetched_on === 'string' ? m.fetched_on : null,
      apps_total: isInt(m.apps_total) ? m.apps_total : null,
      envs: envs.trim(),
      apps,
      deployments: perEnv('deployments'),
      deployments_skipped: skipped('deployments_skipped'),
      health: perEnv('health'),
      health_skipped: skipped('health_skipped'),
      ai_agents: fileList('ai_agents'),
      ai_connections: fileList('ai_connections'),
      ai_skipped: null
    };
    if (has(m, 'ai_skipped') && m.ai_skipped !== null) {
      if (typeof m.ai_skipped !== 'string' || !m.ai_skipped.trim()) {
        throw new UsageError('ai_skipped must be the failed call\'s error, one line');
      }
      args.ai_skipped = m.ai_skipped.trim();
    }
    if (args.ai_skipped && (args.ai_agents.length || args.ai_connections.length)) {
      throw new UsageError('ai_skipped cannot be combined with ai_agents / ai_connections');
    }
    if (!!args.ai_agents.length !== !!args.ai_connections.length) {
      throw new UsageError('the AI governance view needs both ai_agents and ai_connections pages '
        + '(or ai_skipped with the error when either call failed)');
    }
    return args;
  }

  // Every file the build reads, in manifest order.
  function manifestFiles(args) {
    return [args.envs, ...args.apps, ...args.deployments.map(p => p[1]),
      ...args.health.map(p => p[1]), ...args.ai_agents, ...args.ai_connections];
  }

  // An absolute path (POSIX, a Windows drive, or a UNC share): a result the
  // harness saved outside the folder.
  const isAbsolutePath = p => /^(?:\/|[A-Za-z]:[\\/]|\\\\)/.test(p);

  function normalizePath(p) {
    const out = [];
    for (const part of String(p).split(/[\\/]+/)) {
      if (!part || part === '.') continue;
      if (part === '..') out.pop(); else out.push(part);
    }
    return out.join('/');
  }

  /**
   * Find the file a manifest entry names among the files the user picked or
   * dropped. `pool` is [{path, ...}] with paths relative to what was picked;
   * `baseDir` is the manifest's folder in the same terms. A relative entry
   * must sit at its place under baseDir; an absolute one is matched by its
   * file name, the longest common path tail winning when several match.
   */
  function resolveFile(ref, baseDir, pool) {
    if (isAbsolutePath(ref)) {
      const name = baseName(ref);
      const matches = pool.filter(f => baseName(f.path) === name);
      if (matches.length <= 1) return matches[0] || null;
      const want = normalizePath(ref).split('/').reverse();
      const tail = f => {
        const got = normalizePath(f.path).split('/').reverse();
        let n = 0;
        while (n < got.length && n < want.length && got[n] === want[n]) n++;
        return n;
      };
      return matches.reduce((best, f) => (tail(f) > tail(best) ? f : best));
    }
    const want = normalizePath((baseDir ? baseDir + '/' : '') + ref);
    return pool.find(f => normalizePath(f.path) === want) || null;
  }

  /**
   * What a picked folder holds: the manifests to offer, a bundle written by
   * the former build.py, or that older script's pre-bundle cache layout.
   */
  function classifyPaths(paths) {
    const byName = name => paths.filter(p => baseName(p) === name);
    const manifests = byName('manifest.json');
    if (manifests.length) return { kind: 'manifest', paths: manifests };
    const bundles = byName(BUNDLE_NAME);
    if (bundles.length) return { kind: 'bundle', paths: bundles };
    if (paths.some(p => LEGACY_CACHE_FILES.includes(baseName(p)))) return { kind: 'legacy', paths: [] };
    return { kind: 'none', paths: [] };
  }

  // ---------------------------------------------------------------------------
  // Page readers
  // ---------------------------------------------------------------------------

  /**
   * Parse one saved tool result. `file` is {name, text, mtime}. Refuses
   * harness-truncated or non-JSON files (BAD PAGE) and unwraps an MCP result
   * envelope if one was saved whole.
   */
  function readPage(file, what) {
    const text = file.text;
    if (text.replace(/^\s+/, '').startsWith(TRUNCATION_HEADER)) {
      throw new BadPage(`${file.name} (${what}) starts with the harness truncation header `
        + `('${TRUNCATION_HEADER} ...'): the harness (Codex) cut rows out of the middle of the `
        + 'tool result. Re-fetch that page with a smaller `limit` (50) and page with the offset instead');
    }
    let page;
    try {
      page = JSON.parse(text);
    } catch (exc) {
      const seen = text.match(TRUNCATION_MID_MARKER);
      const hint = seen
        ? ` It carries the harness truncation marker '…${seen[0]}…': the harness (Codex) cut rows `
          + 'out of the middle; re-fetch with a smaller `limit` (50) and page with the offset'
        : ' Save the tool result verbatim; if it arrived cut short, re-fetch with a smaller `limit`';
      throw new BadPage(`${file.name} (${what}) is not valid JSON (${exc.message}).${hint}`);
    }
    return unwrapToolResult(page);
  }

  // Accept a raw payload, an MCP `{structuredContent}` / `{content: [...]}`
  // result, or a bare content-block list. Anything else is returned as-is.
  function unwrapToolResult(page) {
    if (isObj(page) && !has(page, 'results')) {
      if (isObj(page.structuredContent)) return page.structuredContent;
      if (Array.isArray(page.content)) page = page.content;
    }
    if (Array.isArray(page) && page.length && page.every(isObj)) {
      const texts = page.filter(b => b.type === 'text').map(b => b.text);
      if (texts.length === 1 && typeof texts[0] === 'string') {
        try { return JSON.parse(texts[0]); } catch (e) { /* not JSON: keep the blocks */ }
      }
    }
    return page;
  }

  // Environment domain: `builtinDomain` today, `hostname` on older payloads.
  const envHost = e => or(pyGet(e, 'builtinDomain'), pyGet(e, 'defaultDomain'), pyGet(e, 'hostname'), '');

  function need(row, key, what) {
    if (!has(row, key)) throw new BadInput(`${what} has no \`${key}\`: save the response verbatim`);
    return row[key];
  }

  // ---------------------------------------------------------------------------
  // app_list
  // ---------------------------------------------------------------------------

  // Concatenate app_list pages, de-duplicated by assetKey, in order. Returns
  // {rows, total} where `total` is the server-reported tenant-wide count.
  function mergePages(pages, warnings) {
    const rows = [];
    const seen = new Set();
    let total = null;
    pages.forEach((page, idx) => {
      const i = idx + 1;
      if (!isObj(page) || !Array.isArray(page.results)) {
        throw new BadPage(`app_list page ${i} has no \`results\` list; save the app_list response `
          + 'verbatim (envelope included) and list it again');
      }
      if (!has(page, 'truncated')) {
        // A page as long as either page size the skill uses (500, or 50 on a
        // truncating harness) without its envelope is almost certainly a
        // clamped page that was re-shaped.
        if (page.results.length >= APP_LIST_SMALL_LIMIT) {
          throw new BadPage(`page ${i} has ${page.results.length} rows but no envelope `
            + '(truncated/total/next_offset missing); save the app_list response verbatim');
        }
        warnings.push(`app_list page ${i} has no \`truncated\` field; assuming it is complete`);
      }
      let added = 0;
      for (const a of page.results) {
        const key = need(a, 'assetKey', `a row of app_list page ${i}`);
        if (seen.has(key)) continue;
        seen.add(key);
        rows.push(a);
        added++;
      }
      if (i > 1 && added === 0 && page.results.length) {
        throw new BadPage(`page ${i} added no new assets: it repeats an earlier page. Was offset `
          + 'passed to app_list?');
      }
      if (isInt(page.total)) total = page.total;  // the latest page's figure is the freshest
    });
    const last = pages[pages.length - 1];
    const pageSize = pages[0].results.length || APP_LIST_MAX_LIMIT;
    if (total !== null && rows.length >= total) return { rows, total };
    if (last.truncated === true) {
      let next = last.next_offset;
      if (!isInt(next)) next = rows.length;
      throw new IncompletePages(rows.length, total !== null ? total : -1, next, pageSize);
    }
    if (total !== null && rows.length < total) throw new IncompletePages(rows.length, total, null, pageSize);
    return { rows, total: total !== null ? total : rows.length };
  }

  function appListIncompleteLine(inc) {
    if (inc.nextOffset !== null) {
      return `app_list returned ${inc.received} of ${inc.total} assets (the last page is truncated). `
        + `Call app_list with limit: ${inc.pageSize}, offset: ${inc.nextOffset}, save the response, `
        + 'and add it to `apps` in manifest.json after the earlier pages, in order.';
    }
    return `the app_list pages listed in manifest.json cover ${inc.received} of ${inc.total} assets but `
      + 'the last page is not truncated. Either a page from offset 0 upward is not listed, or the '
      + 'tenant changed between page fetches (a later page overlapped or skipped rows). If every '
      + 'saved page is already listed in order, discard them and re-fetch ALL pages from offset 0 '
      + 'with the same limit, then rewrite `apps`.';
  }

  // ---------------------------------------------------------------------------
  // env_apps (deployments overlay)
  // ---------------------------------------------------------------------------

  // Merge one environment's env_apps pages. Returns [rows, status].
  function mergeDeployments(env, pages) {
    const label = `${env.name} (${env.key})`;
    const rows = [];
    const seen = new Set();
    let total = null;
    let cutShort = false;
    pages.forEach((page, idx) => {
      const i = idx + 1;
      if (!isObj(page) || !Array.isArray(page.results)) {
        throw new BadPage(`env_apps page ${i} for ${label} has no \`results\` list; save the `
          + 'env_apps response verbatim');
      }
      if (!has(page, 'truncated')) {
        throw new BadPage(`env_apps page ${i} for ${label} has no envelope (truncated/total `
          + 'missing); save the env_apps response verbatim');
      }
      let added = 0;
      for (const r of page.results) {
        const ident = `${lower(pyStr(need(r, 'applicationKey', `a row of env_apps page ${i} for ${label}`)))}\u0000${pyStr(or(r.deploymentKey, ''))}`;
        if (seen.has(ident)) continue;
        seen.add(ident);
        rows.push(r);
        added++;
      }
      if (i > 1 && added === 0 && page.results.length) {
        throw new BadPage(`env_apps page ${i} for ${label} added no new deployments: it repeats an `
          + 'earlier page. Was offset passed to env_apps?');
      }
      if (isInt(page.total)) total = page.total;
      // Truncated with no cursor: an older server (no offset input) or a
      // listing cut short upstream. Either way the rest cannot be fetched.
      if (page.truncated === true && !isInt(page.next_offset)) cutShort = true;
    });
    if (total === null) total = rows.length;
    const last = pages[pages.length - 1];
    if (cutShort) {
      return [rows, {
        status: 'partial', shown: rows.length, total,
        reason: `env_apps listed ${rows.length} of ${total} deployments and offered no next page `
          + '(this server takes no offset, or the listing was cut short upstream); the rest could '
          + 'not be fetched'
      }];
    }
    // A last page that says more rows exist wins over a count that looks whole.
    if (rows.length >= total && !(last.truncated === true && isInt(last.next_offset))) {
      return [rows, { status: 'complete', shown: rows.length, total }];
    }
    if (last.truncated === true) {
      // Every remaining window at once, so the agent fetches them in one round.
      const step = pages[0].results.length || 100;
      let offsets = [];
      for (let o = last.next_offset; o < total; o += step) offsets.push(o);
      if (!offsets.length) offsets = [last.next_offset];
      const calls = offsets.map(o => `env_key: ${env.key}, offset: ${o}`).join(', and again with ');
      throw new IncompleteOverlay(`env_apps for environment ${label} returned ${rows.length} of `
        + `${total} deployments and has ${offsets.length === 1 ? 'a next page' : `${offsets.length} more pages`}. `
        + `Call env_apps with ${calls} (all in one parallel message), save each response, and add `
        + `each page to \`deployments\` under ${env.key} in manifest.json, in offset order, after `
        + 'this environment\'s earlier pages.');
    }
    throw new IncompleteOverlay(`the env_apps pages listed for environment ${label} cover `
      + `${rows.length} of ${total} deployments but the last page is not truncated: a page is `
      + 'missing or out of order. List every page from the first (no offset) upward, in order.');
  }

  // A deployment URL kept only when it is an absolute http(s) URL: the page
  // turns it into a link, and a "javascript:" value must never become one.
  const webUrl = v => (typeof v === 'string' && /^https?:\/\/[^\s]+$/i.test(v) ? v : '');

  function envRank(envsRaw) {
    const rank = new Map();
    for (const e of envsRaw) {
      const order = pyGet(e, 'order', 0);
      rank.set(e.key, [PURPOSE_RANK[pyGet(e, 'purpose', '')] || 0, typeof order === 'number' ? order : 0]);
    }
    return d => rank.get(d.env) || [0, 0];
  }

  function deploymentsPart(ctx, envsRaw, assets, args) {
    const envByKey = new Map(envsRaw.map(e => [lower(e.key), e]));
    const pagesByEnv = new Map();
    for (const [key, ref] of args.deployments) {
      if (!envByKey.has(key)) {
        throw new UsageError(`deployments names env key '${key}', which is not in ${args.envs}; use `
          + 'the key values from the env_list response');
      }
      if (!pagesByEnv.has(key)) pagesByEnv.set(key, []);
      pagesByEnv.get(key).push(ref);
    }
    const skipped = new Map();
    for (const [key, reason] of args.deployments_skipped) {
      if (!envByKey.has(key)) {
        throw new UsageError(`deployments_skipped names env key '${key}', which is not in ${args.envs}`);
      }
      skipped.set(key, reason);
    }

    const byKey = new Map(assets.map(a => [lower(a.k), a]));
    const latest = new Map(assets.map(a => [a.k, a.r]));
    const listedTypes = new Set(DEPLOYMENT_LISTED_TYPES);
    const envStatus = {};
    const perAsset = new Map();
    // Deployed assets that app_list does not list (seen on agents): kept by
    // their env_apps key and name, so the page can show them.
    const unlisted = new Map();
    const incomplete = [];
    const files = [];

    for (const e of envsRaw) {
      const key = e.key;
      const refs = pagesByEnv.get(lower(key));
      if (!refs) {
        envStatus[key] = { status: 'skipped', reason: skipped.has(lower(key)) ? skipped.get(lower(key)) : 'not fetched' };
        continue;
      }
      const pageFiles = refs.map(ctx.file);
      files.push(...pageFiles);
      const pages = pageFiles.map(f => readPage(f, `env_apps ${e.name}`));
      let rows, status;
      try {
        [rows, status] = mergeDeployments(e, pages);
      } catch (inc) {
        if (inc instanceof IncompleteOverlay) { incomplete.push(inc.message); continue; }
        throw inc;
      }
      let unmatched = 0;
      for (const r of rows) {
        const entry = {
          env: key,
          rev: pyGet(r, 'revision', null),
          date: String(or(r.deploymentDateTime, '')).slice(0, 10),
          url: webUrl(r.url)
        };
        const appKey = pyStr(r.applicationKey);
        const deployedName = aiStr(r.name);
        const asset = byKey.get(lower(appKey));
        if (!asset) {
          unmatched++;   // deployed, but not in the app_list pages listed
          if (!unlisted.has(lower(appKey))) {
            unlisted.set(lower(appKey), { k: appKey, n: deployedName || '—', t: '', byEnv: new Map() });
          }
          const u = unlisted.get(lower(appKey));
          // `assetType` on env_apps rows (newer servers): an orphaned
          // deployment is typically an AgentDefinition.
          u.t = u.t || aiStr(r.assetType);
          if (u.t) listedTypes.add(u.t);
          const prev = u.byEnv.get(key);
          if (!prev || entry.date > prev.date) u.byEnv.set(key, entry);
          continue;
        }
        // A row's name is the deployed revision's name, so a renamed asset
        // runs under its old name: keep it when it differs.
        if (deployedName && deployedName !== asset.n) entry.as = deployedName;
        if (!perAsset.has(asset.k)) perAsset.set(asset.k, new Map());
        const prev = perAsset.get(asset.k).get(key);
        if (!prev || entry.date > prev.date) perAsset.get(asset.k).set(key, entry);
        listedTypes.add(asset.t);
      }
      status.unmatched = unmatched;
      envStatus[key] = status;
    }

    const rank = envRank(envsRaw);
    const assetsOut = {};
    const drift = {};
    for (const [k, byEnv] of perAsset) {
      const entries = sortBy([...byEnv.values()], rank);
      assetsOut[k] = entries;
      const top = entries[entries.length - 1];
      const lat = latest.get(k);
      if (isInt(top.rev) && isInt(lat) && lat > top.rev) {
        drift[k] = { env: top.env, deployed: top.rev, latest: lat };
      }
    }
    const unlistedOut = sortBy([...unlisted.values()], u => [lower(u.n), u.k]).map(u => {
      const out = { k: u.k, n: u.n, deps: sortBy([...u.byEnv.values()], rank) };
      if (u.t) out.t = u.t;
      return out;
    });
    const data = {
      fetched_at: oldestMtime(files),
      envs: envStatus,
      listedTypes: [...listedTypes].sort(),
      assets: assetsOut,
      drift,
      unlisted: unlistedOut
    };
    return { data, incomplete, files };
  }

  // ---------------------------------------------------------------------------
  // app_health (health overlay)
  // ---------------------------------------------------------------------------

  // Merge one environment's app_health pages (whole-stage, `apps: ""`).
  function mergeHealth(env, pages) {
    const label = `${env.name} (${env.key})`;
    const rows = [];
    const seen = new Set();
    let keyless = 0;
    pages.forEach((page, idx) => {
      const i = idx + 1;
      if (!isObj(page) || !Array.isArray(page.results) || !isInt(page.nextPageOffset)) {
        throw new BadPage(`app_health page ${i} for ${label} is not an app_health response `
          + '(`results` / `nextPageOffset` missing); save it verbatim');
      }
      const stage = page.stageKey;
      if (typeof stage === 'string' && stage && lower(stage) !== lower(env.key)) {
        throw new BadPage(`app_health page ${i} listed for ${label} ran against environment `
          + `${stage}; list each page under the env_key it was fetched for`);
      }
      let added = 0;
      for (const r of page.results) {
        const raw = isObj(r) ? r.applicationKey : undefined;
        const key = truthy(raw) ? lower(pyStr(raw)) : '';
        if (!key) { keyless++; added++; continue; }
        if (seen.has(key)) continue;
        seen.add(key);
        rows.push(r);
        added++;
      }
      if (i > 1 && added === 0 && page.results.length) {
        throw new BadPage(`app_health page ${i} for ${label} added no new rows: it repeats an `
          + 'earlier page. Was offset passed to app_health?');
      }
    });
    const first = pages[0];
    const last = pages[pages.length - 1];
    if (last.nextPageOffset > 0) {
      throw new IncompleteOverlay(`app_health for environment ${label} has a further page. Call `
        + `app_health with the same arguments (env_key: ${env.key}, apps: "", hours: 168, same `
        + `limit) plus offset: ${last.nextPageOffset}, save the response, and add it to \`health\` `
        + `under ${env.key} in manifest.json after this environment's earlier pages.`);
    }
    const status = {
      // The echo tells "unavailable" (requested, no reading) from "not
      // requested"; only the fields the page shows are kept.
      metrics: (Array.isArray(first.metrics) ? first.metrics : []).filter(m => HEALTH_FIELDS.includes(m)),
      since: pyGet(first, 'since', null),
      to: pyGet(first, 'to', null),
      rows: rows.length,
      keyless,
      unresolved: or(first.unresolved, [])
    };
    if (truthy(first.metricsAdvisory)) status.advisory = first.metricsAdvisory;
    const total = isInt(last.total) ? last.total : rows.length + keyless;
    const noData = pages.length === 1 ? last.noData : null;
    if (pages.length === 1 && isObj(noData) && noData.status === 'undetermined') {
      status.status = 'partial';
      status.reason = pyStr(or(noData.reason, 'undetermined'));
    } else if (keyless) {
      status.status = 'partial';
      status.reason = `${keyless} row(s) carried no application key and cannot be matched`;
    } else if (rows.length < total) {
      status.status = 'partial';
      status.reason = `the pages passed carry ${rows.length} of ${total} rows`;
    } else if (pages.length > 1 && !isInt(last.total)) {
      // Several pages add up only against the server's `total`; without it a
      // missing middle page would pass as complete.
      status.status = 'partial';
      status.reason = 'the pages carry no total, so their completeness cannot be checked';
    } else {
      // One page with no noData is the server's own proof. Several pages that
      // end on nextPageOffset 0 and add up to `total` are complete by count.
      status.status = 'complete';
    }
    return [rows, status];
  }

  // One app's reading in one environment. Never a health verdict: the
  // classes are "had errors", "had traffic", "no traffic" and "no reading".
  function classify(row) {
    const errors = row.errors, pct = row.errorPercent, req = row.requests;
    if ((isNumLike(errors) && errors > 0) || (isNumLike(pct) && pct > 0) || truthy(row.lastErrorOccurred)) {
      return 'errors';
    }
    if (typeof req === 'number') return req > 0 ? 'traffic' : 'noTraffic';
    return 'noReading';  // `requests` absent: unavailable, not zero
  }

  function healthPart(ctx, envsRaw, assets, deployments, args) {
    const envByKey = new Map(envsRaw.map(e => [lower(e.key), e]));
    const pagesByEnv = new Map();
    for (const [key, ref] of args.health) {
      if (!envByKey.has(key)) {
        throw new UsageError(`health names env key '${key}', which is not in ${args.envs}; use the `
          + 'key values from the env_list response');
      }
      if (!pagesByEnv.has(key)) pagesByEnv.set(key, []);
      pagesByEnv.get(key).push(ref);
    }
    const skipped = new Map();
    for (const [key, reason] of args.health_skipped) {
      if (!envByKey.has(key)) {
        throw new UsageError(`health_skipped names env key '${key}', which is not in ${args.envs}`);
      }
      skipped.set(key, reason);
    }

    // Production environments are the overlay's subject; any other env that
    // was listed explicitly is included too.
    const subject = envsRaw.filter(e => pyGet(e, 'purpose') === 'Production'
      || pagesByEnv.has(lower(e.key)) || skipped.has(lower(e.key)));
    const byKey = new Map(assets.map(a => [lower(a.k), a]));
    const envStatus = {};
    const perAsset = new Map();
    const incomplete = [];
    const files = [];

    for (const e of subject) {
      const key = e.key;
      const refs = pagesByEnv.get(lower(key));
      if (!refs) {
        envStatus[key] = { status: 'skipped', reason: skipped.has(lower(key)) ? skipped.get(lower(key)) : 'not fetched' };
        continue;
      }
      const pageFiles = refs.map(ctx.file);
      files.push(...pageFiles);
      const pages = pageFiles.map(f => readPage(f, `app_health ${e.name}`));
      let rows, status;
      try {
        [rows, status] = mergeHealth(e, pages);
      } catch (inc) {
        if (inc instanceof IncompleteOverlay) { incomplete.push(inc.message); continue; }
        throw inc;
      }
      let unmatched = 0;
      for (const r of rows) {
        const asset = byKey.get(lower(pyStr(r.applicationKey)));
        if (!asset) { unmatched++; continue; }
        const reading = {};
        for (const f of HEALTH_FIELDS) if (has(r, f) && r[f] !== null) reading[f] = r[f];
        reading.cls = classify(reading);
        if (!perAsset.has(asset.k)) perAsset.set(asset.k, new Map());
        perAsset.get(asset.k).set(key, reading);
      }
      // An app deployed here with no row: no traffic in the window if the
      // result set is complete, otherwise nothing can be said.
      const depAssets = (deployments && deployments.assets) || {};
      for (const [k, entries] of Object.entries(depAssets)) {
        if (!entries.some(d => d.env === key)) continue;
        if (!perAsset.has(k)) perAsset.set(k, new Map());
        if (!perAsset.get(k).has(key)) {
          perAsset.get(k).set(key, { cls: status.status === 'complete' ? 'noTraffic' : 'noReading', absent: true });
        }
      }
      status.unmatched = unmatched;
      envStatus[key] = status;
    }

    const assetsOut = {};
    for (const [k, byEnv] of perAsset) {
      const classes = new Set([...byEnv.values()].map(r => r.cls));
      assetsOut[k] = { cls: CLASS_PRIORITY.find(c => classes.has(c)), by_env: Object.fromEntries(byEnv) };
    }
    const firstOk = Object.values(envStatus).find(s => truthy(s.since)) || {};
    const data = {
      fetched_at: oldestMtime(files),
      since: pyGet(firstOk, 'since', null),
      to: pyGet(firstOk, 'to', null),
      hours: windowHours(pyGet(firstOk, 'since', null), pyGet(firstOk, 'to', null)),
      envs: envStatus,
      assets: assetsOut
    };
    if (!subject.length) data.skipped = 'no Production-purpose environment in this tenant';
    return { data, incomplete, files };
  }

  // Epoch milliseconds for an ISO-8601 string (5- to 7-digit fractions
  // included); throws for anything else, as build.py's _parse_iso did.
  const ISO_TS = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?)?(Z|[+-]\d{2}:?\d{2})?$/;
  function parseIso(value) {
    const m = typeof value === 'string' ? value.trim().match(ISO_TS) : null;
    if (!m) throw new RangeError(`not an ISO-8601 timestamp: ${pyRepr(value)}`);
    const [, y, mo, d, h, mi, sec, frac, tz] = m;
    const num = v => parseInt(v || '0', 10);
    const days = new Date(Date.UTC(num(y), num(mo), 0)).getUTCDate();
    if (num(mo) < 1 || num(mo) > 12 || num(d) < 1 || num(d) > days || num(h) > 23 || num(mi) > 59 || num(sec) > 59) {
      throw new RangeError(`not an ISO-8601 timestamp: ${pyRepr(value)}`);
    }
    const micro = parseInt((frac || '0').slice(0, 6).padEnd(6, '0'), 10);
    let ms = Date.UTC(num(y), num(mo) - 1, num(d), num(h), num(mi), num(sec)) + micro / 1000;
    if (tz && tz !== 'Z') {
      const digits = tz.slice(1).replace(':', '');
      const offset = (parseInt(digits.slice(0, 2), 10) * 60 + parseInt(digits.slice(2), 10)) * 60000;
      ms = tz[0] === '+' ? ms - offset : ms + offset;
    }
    return ms;
  }

  // Python's round(): halves go to the even neighbour.
  function roundHalfEven(x) {
    const r = Math.round(x);
    return Math.abs(x % 1) === 0.5 && r % 2 !== 0 ? r - 1 : r;
  }

  function windowHours(since, to) {
    try {
      return roundHalfEven((parseIso(to) - parseIso(since)) / 3600000);
    } catch (e) {
      return null;
    }
  }

  // When the data was fetched: the oldest page's save time (epoch seconds).
  function oldestMtime(files) {
    if (!files.length) return null;
    return Math.floor(Math.min(...files.map(f => f.mtime)));
  }

  // Warn when the page files cannot come from one fetch (a page saved by an
  // earlier run was listed again, or a saved page was touched).
  function pageSpanWarning(files) {
    const stamped = sortBy(files.filter(f => typeof f.mtime === 'number'), f => [f.mtime, f.name]);
    if (stamped.length < 2) return null;
    const old = stamped[0], newest = stamped[stamped.length - 1];
    if (newest.mtime - old.mtime > PAGE_SPAN_WARN_S) {
      return `the page files were saved ${Math.floor((newest.mtime - old.mtime) / 60)} min apart `
        + `(oldest: ${baseName(old.name)}, ${fmtTs(Math.floor(old.mtime))}); the data is dated by the `
        + 'oldest one. A page from an earlier run was reused: ask your agent to refetch that call '
        + 'and write its response, then pick the folder again';
    }
    return null;
  }

  // ---------------------------------------------------------------------------
  // AI governance (context_agents / context_connections, tenant-wide)
  // ---------------------------------------------------------------------------

  function ctxOffset(p) {
    const pg = isObj(p.pagination) ? p.pagination : {};
    return isInt(pg.offset) ? pg.offset : null;
  }

  function ctxNext(p) {
    let n = p.next_offset;
    if (!isInt(n)) n = (isObj(p.pagination) ? p.pagination : {}).nextPageOffset;
    return isInt(n) ? n : null;
  }

  // Merge one tenant-wide context_* section. Returns [rows, incomplete line].
  // On `owned_only: false` the server's `total` is only a lower bound while
  // more pages exist, so completeness is judged from the page chain: pages
  // ordered by `pagination.offset` when each echoes a distinct one, the first
  // at 0, each where the previous one's `next_offset` pointed, the last not
  // truncated.
  function mergeCtxPages(pages, tool) {
    for (const p of pages) {
      if (!isObj(p) || !Array.isArray(p.data)) {
        throw new BadPage(`${tool} page has no \`data\` list (was it saved without its envelope?)`);
      }
    }
    const offsets = pages.map(ctxOffset);
    const chained = offsets.every(o => o !== null) && new Set(offsets).size === offsets.length;
    if (chained) pages = sortBy(pages, ctxOffset);
    const rows = [];
    const seen = new Set();
    pages.forEach((page, idx) => {
      const i = idx + 1;
      let added = 0;
      for (const r of page.data) {
        if (!isObj(r)) continue;
        const key = has(r, 'key') ? r.key : null;
        if (seen.has(key)) continue;
        seen.add(key);
        rows.push(r);
        added++;
      }
      if (i > 1 && page.data.length && added === 0) {
        throw new BadPage(`${tool} page ${i} added no new rows: it repeats an earlier page. Pass `
          + '`offset` (the previous page\'s `next_offset`)');
      }
    });
    const last = pages[pages.length - 1];
    const firstOffset = ctxOffset(pages[0]);
    let broken = firstOffset !== null && firstOffset !== 0;
    if (chained && !broken) {
      let expected = 0;
      for (const page of pages) {
        if (ctxOffset(page) !== expected) { broken = true; break; }
        expected = ctxNext(page);
      }
    }
    if (broken) {
      return [rows, `${tool}: the pages listed do not form a chain from offset 0; re-fetch `
        + `${tool} {owned_only: false, limit: 100, offset: 0} and page with \`next_offset\`, listing `
        + 'every page'];
    }
    if (last.truncated === true) {
      const nxt = ctxNext(last);
      return [rows, `${tool}: ${rows.length} rows received, more exist; fetch ${tool} with the same `
        + `arguments plus offset: ${nxt !== null ? nxt : rows.length}`];
    }
    if (isInt(last.total) && rows.length < last.total) {
      return [rows, `${tool}: ${rows.length} rows received of ${last.total}; a page is missing, `
        + 're-fetch from offset 0'];
    }
    return [rows, null];
  }

  function aiDate(row) {
    const ad = isObj(row.additionalData) ? row.additionalData : {};
    return aiStr(ad.revisionDateTime) || aiStr(row.timestamp);
  }

  // Split a compact name at case and digit boundaries ("TestAgent1_0" ->
  // "Test Agent 1_0", "XMLTest" -> "XML Test") so the heuristic sees words.
  function nameWords(name) {
    let s = name.replace(/([a-z0-9])([A-Z])/g, '$1 $2');
    s = s.replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2');
    return s.replace(/([A-Za-z])([0-9])|([0-9])([A-Za-z])/g,
      (m, a, b, c, d) => `${a || c} ${b || d}`);
  }

  // The test/demo name heuristic: a whole word, never a substring ("Latest"
  // and "Contest" stay unflagged).
  function looksTestDemo(...names) {
    return names.some(n => n && AI_TEST_DEMO.test(nameWords(n)));
  }

  function aiPart(ctx, assets, args) {
    const incomplete = [];
    const files = [];
    const undated = [];  // agent keys whose last-update date does not parse
    const sections = {};
    for (const [tool, refs] of [['context_agents', args.ai_agents], ['context_connections', args.ai_connections]]) {
      const pageFiles = refs.map(ctx.file);
      files.push(...pageFiles);
      const [rows, inc] = mergeCtxPages(pageFiles.map(f => readPage(f, tool)), tool);
      if (inc) incomplete.push(inc);
      sections[tool] = rows;
    }
    const assetKeys = new Set(assets.map(a => a.k));
    const assetNames = new Map(assets.map(a => [a.k, a.n]));
    const now = ctx.now;

    let connections = sections.context_connections.map(c => {
      const ad = isObj(c.additionalData) ? c.additionalData : {};
      const pid = aiStr(ad.providerId);
      const label = Object.prototype.hasOwnProperty.call(AI_PROVIDER_LABELS, pid) ? AI_PROVIDER_LABELS[pid] : pid;
      return {
        k: aiStr(c.key), n: aiStr(c.name) || '—',
        provider: aiStr(c.providerName) || label || AI_NOT_REPORTED,
        providerId: pid,
        entitlement: aiStr(ad.entitlement) || AI_NOT_REPORTED,
        date: aiDate(c).slice(0, 10),
        listed: assetKeys.has(aiStr(c.key))
      };
    });
    connections = sortBy(connections, c => [c.provider, c.n.toLowerCase()]);

    let agents = sections.context_agents.map(a => {
      const key = aiStr(a.key);
      const indexedName = aiStr(a.name);
      // The asset list carries the display name ("Test Agent 1.0"), the index
      // a compact one ("TestAgent1_0"): show the first, test both.
      const name = or(assetNames.get(key), indexedName, '—');
      const date = aiDate(a);
      let stale = false;
      if (date) {
        try {
          stale = Math.floor((now - parseIso(date)) / 86400000) >= AI_STALE_DAYS;  // "180+ days" includes 180
        } catch (e) {
          undated.push(key);  // not a date: not stale, but the build says so
        }
      }
      return {
        k: key, n: name,
        pub: a.isPublic === true,
        date: date.slice(0, 10),
        testDemo: looksTestDemo(name, indexedName),
        stale,
        listed: assetKeys.has(key)
      };
    });
    agents = sortBy(agents, a => a.n.toLowerCase());

    const counts = new Map();
    for (const c of connections) counts.set(c.provider, (counts.get(c.provider) || 0) + 1);
    const stats = {
      totalAgents: agents.length, totalConnections: connections.length,
      trialConns: connections.filter(c => c.entitlement === 'Trial').length,
      customerConns: connections.filter(c => c.entitlement === 'Customer').length,
      unreportedEntitlementConns: connections.filter(c => c.entitlement === AI_NOT_REPORTED).length,
      unreportedProviderConns: connections.filter(c => c.provider === AI_NOT_REPORTED).length,
      publicAgents: agents.filter(a => a.pub).length,
      testDemoAgents: agents.filter(a => a.testDemo).length,
      staleAgents: agents.filter(a => a.stale).length,
      staleDays: AI_STALE_DAYS,
      providers: sortBy([...counts.entries()], e => -e[1]).map(([name, count]) => ({ name, count }))
    };
    const unlisted = [...agents, ...connections].filter(r => !r.listed).map(r => r.k);
    return {
      data: { status: 'complete', agents, connections, stats, unlisted, coveredTypes: AI_COVERED_TYPES.slice() },
      incomplete, files, undated
    };
  }

  // ---------------------------------------------------------------------------
  // The build
  // ---------------------------------------------------------------------------

  /**
   * Build the bundle from the manifest's files. `args` is parseManifest()'s
   * result; `getFile(ref)` returns {name, text, mtime} (mtime in epoch
   * seconds, the file's save time) for each entry manifestFiles() lists.
   * Returns {bundle, meta, warnings}; throws a BuildFailure.
   */
  function build(args, getFile, options) {
    const opts = options || {};
    const nowMs = typeof opts.now === 'number' ? opts.now : Date.now();
    const ctx = {
      now: nowMs,
      file: ref => {
        const f = getFile(ref);
        if (!f) throw new BadInput(`${ref} is listed in manifest.json but was not provided`);
        return f;
      }
    };
    const warnings = [];
    const incomplete = [];

    // ----- assets (compact list with single-letter keys) -----
    const appFiles = args.apps.map(ctx.file);
    const pages = appFiles.map(f => readPage(f, 'app_list'));
    let rows = [];
    let total = 0;
    try {
      ({ rows, total } = mergePages(pages, warnings));
    } catch (inc) {
      if (!(inc instanceof IncompletePages)) throw inc;
      incomplete.push(appListIncompleteLine(inc));
    }
    const assets = rows.map(a => ({
      k: a.assetKey,
      n: need(a, 'name', `app_list row ${a.assetKey}`),
      t: or(a.assetType, ''),
      r: pyGet(a, 'revision', null),
      d: String(or(a.revisionDateTime, '')).slice(0, 10),
      x: truthy(pyGet(a, 'isExternal', false))
    }));

    // ----- environments -----
    const envsFile = ctx.file(args.envs);
    const envsPage = readPage(envsFile, 'env_list');
    if (!isObj(envsPage) || !Array.isArray(envsPage.results)) {
      throw new BadPage(`${envsFile.name} (env_list) has no \`results\` list; save the env_list response verbatim`);
    }
    const envsRaw = envsPage.results;
    envsRaw.forEach((e, i) => {
      need(e, 'key', `env_list row ${i + 1}`);
      need(e, 'name', `env_list row ${i + 1}`);
      if (typeof e.key !== 'string') throw new BadInput(`env_list row ${i + 1} has a key that is not a string`);
    });
    const envs = envsRaw.map(e => ({
      key: e.key,
      name: e.name,
      purpose: pyGet(e, 'purpose', ''),
      host: envHost(e)
    }));

    // ----- overlays (deployments first: health reads it) -----
    let deployments = null;
    const overlayFiles = [];
    if (args.deployments.length || args.deployments_skipped.length) {
      const part = deploymentsPart(ctx, envsRaw, assets, args);
      deployments = part.data;
      incomplete.push(...part.incomplete);
      overlayFiles.push(...part.files);
    }
    // With no Production environment there is nothing to fetch; the health
    // part still records why, so the page and the summary can say so.
    const hasProd = envsRaw.some(e => pyGet(e, 'purpose') === 'Production');
    let health = null;
    if (args.health.length || args.health_skipped.length || !hasProd) {
      const part = healthPart(ctx, envsRaw, assets, deployments, args);
      health = part.data;
      incomplete.push(...part.incomplete);
      overlayFiles.push(...part.files);
    }
    let ai = null;
    if (args.ai_skipped) {
      ai = { status: 'skipped', reason: args.ai_skipped };
    } else if (args.ai_agents.length) {
      const part = aiPart(ctx, assets, args);
      ai = part.data;
      incomplete.push(...part.incomplete);
      overlayFiles.push(...part.files);
      if (part.undated.length) {
        warnings.push(`${part.undated.length} agent(s) have no readable last-update date, so they are not counted as stale`);
      }
    }

    if (incomplete.length) throw new Incomplete(incomplete);

    // ----- when the data was fetched: the page files' save times -----
    const now = Math.floor(nowMs / 1000);
    const assetsAt = oldestMtime(appFiles) || now;
    const span = pageSpanWarning([...appFiles, envsFile, ...overlayFiles]);
    if (span) warnings.push(span);

    // ----- tenant (realm from auth_status.tenant_hostname, else envs) -----
    let region = 'us-east-1';
    let realm = args.tenant_id.slice(0, 8);
    let hosting = 'oscloud';
    if (envsRaw.length) {
      const first = envsRaw[0];
      region = pyGet(first, 'region', region);
      hosting = pyGet(first, 'hosting', hosting);
      const host = envHost(first);
      if (host) realm = String(host).split('.')[0].replace(/-(?:dev|test)$/, '');
    }
    if (args.tenant_hostname) realm = args.tenant_hostname.split('.')[0];
    const tenant = {
      id: args.tenant_id,
      realm,
      hostname: args.tenant_hostname || '',
      region,
      hosting,
      fetched_at: assetsAt
    };

    let overlaysAt = null;
    if (deployments !== null || health !== null || (ai && ai.status === 'complete')) {
      overlaysAt = oldestMtime(overlayFiles) || now;
    }
    if (ai && ai.status === 'complete') ai.fetched_at = overlaysAt;
    // What build.py kept in meta.json: `total` is the server-reported count,
    // the figure the agent's app_list {limit: 1} probe compares.
    const meta = {
      schema: BUNDLE_SCHEMA, total, count: assets.length,
      fetched_at: Math.min(assetsAt, overlaysAt || assetsAt),
      overlays_fetched_at: overlaysAt
    };
    if (args.apps_total !== null && args.apps_total !== undefined && args.apps_total !== total) {
      warnings.push(`manifest.json says the tenant has ${args.apps_total} assets (apps_total), but the `
        + `app_list pages report ${total}: the tenant changed between the agent's probe and its fetch, `
        + 'so its next freshness check will refetch');
    }
    const bundle = { schema: BUNDLE_SCHEMA, tenant, envs, assets, deployments, health, ai };
    validateBundle(bundle);  // the producer is held to the same contract as the renderer
    return { bundle, meta, warnings };
  }

  // ---------------------------------------------------------------------------
  // The bundle contract (also checked for a tenant-data.json opened directly)
  // ---------------------------------------------------------------------------

  // Throw StaleBundle for an older schema, BadBundle naming the first missing
  // or mistyped field. Only what the page reads is checked; unknown extra
  // fields are allowed (additive changes keep the schema).
  function validateBundle(b) {
    if (!isObj(b)) throw new BadBundle('the bundle is not a JSON object');
    const schema = b.schema;
    if (!isInt(schema) || schema < BUNDLE_SCHEMA) {
      throw new StaleBundle(`bundle schema ${pyRepr(schema === undefined ? null : schema)}; this viewer renders schema ${BUNDLE_SCHEMA}`);
    }
    if (schema > BUNDLE_SCHEMA) {
      throw new BadBundle(`schema: bundle schema ${schema} is newer than this viewer (${BUNDLE_SCHEMA})`);
    }
    const kinds = {
      object: [isObj, 'an object'], string: [v => typeof v === 'string', 'a string'],
      list: [Array.isArray, 'a list'], count: [isInt, 'a whole number']
    };
    const expect = (path, value, kind, name) => {
      if (!kinds[kind][0](value)) {
        const got = value === null || value === undefined ? 'missing' : pyType(value);
        throw new BadBundle(`${path}: expected ${name || kinds[kind][1]}, got ${got}`);
      }
    };
    const expectList = (obj, key, path) => {
      const v = obj[key];
      expect(path || key, v, 'list');
      return v;
    };
    const t = b.tenant;
    expect('tenant', t, 'object');
    expect('tenant.id', t.id, 'string');
    expectList(b, 'envs').forEach((e, i) => {
      expect(`envs[${i}]`, e, 'object');
      expect(`envs[${i}].key`, e.key, 'string');
      expect(`envs[${i}].name`, e.name, 'string');
    });
    expectList(b, 'assets').forEach((a, i) => {
      expect(`assets[${i}]`, a, 'object');
      for (const f of ['k', 'n', 't']) expect(`assets[${i}].${f}`, a[f], 'string');
    });
    const dep = b.deployments;
    if (dep !== null && dep !== undefined) {
      expect('deployments', dep, 'object', 'an object or null');
      expect('deployments.envs', dep.envs, 'object');
      expect('deployments.assets', dep.assets, 'object');
    }
    const health = b.health;
    if (health !== null && health !== undefined) {
      expect('health', health, 'object', 'an object or null');
      if (!truthy(health.skipped)) {
        expect('health.envs', health.envs, 'object');
        expect('health.assets', health.assets, 'object');
      }
    }
    const ai = b.ai;
    if (ai !== null && ai !== undefined) {
      expect('ai', ai, 'object', 'an object or null');
      expect('ai.status', ai.status, 'string');
      if (ai.status === 'complete') {
        for (const part of ['agents', 'connections']) {
          expectList(ai, part, `ai.${part}`).forEach((row, i) => {
            expect(`ai.${part}[${i}]`, row, 'object');
            expect(`ai.${part}[${i}].k`, row.k, 'string');
          });
        }
        expect('ai.stats', ai.stats, 'object');
        // The page writes these three into HTML, so they must be whole numbers.
        for (const key of ['totalAgents', 'totalConnections', 'staleDays']) {
          expect(`ai.stats.${key}`, ai.stats[key], 'count');
        }
      } else if (ai.status !== 'skipped') {
        throw new BadBundle(`ai.status: expected 'complete' or 'skipped', got ${pyRepr(ai.status)}`);
      }
    }
  }

  // A tenant-data.json written by the former build.py, opened directly.
  function loadBundleText(text, name) {
    let b;
    try {
      b = JSON.parse(text);
    } catch (exc) {
      throw new BadBundle(`${name || BUNDLE_NAME} is not valid JSON: ${exc.message}`);
    }
    validateBundle(b);
    return b;
  }

  // ---------------------------------------------------------------------------
  // Summary lines (what build.py printed for the agent's report)
  // ---------------------------------------------------------------------------

  function names(list) {
    const shown = list.slice(0, SUMMARY_NAMES).join(', ');
    return shown + (list.length > SUMMARY_NAMES ? ` (+${list.length - SUMMARY_NAMES} more)` : '');
  }

  function fmtTs(ts) {
    if (!isInt(ts)) return 'unknown';
    return new Date(ts * 1000).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
  }

  const shown = v => (v === null || v === undefined ? 'unknown' : String(v));

  function summary(bundle) {
    const assets = bundle.assets || [];
    const envs = bundle.envs || [];
    const envNames = new Map(envs.map(e => [e.key, e.name]));
    const nameOf = k => (envNames.has(k) ? envNames.get(k) : k);
    const hubs = new Map(HUB_ORDER.map(h => [h, 0]));
    const unknown = new Map();
    for (const a of assets) {
      let hub = Object.prototype.hasOwnProperty.call(ASSET_TYPE_HUBS, a.t) ? ASSET_TYPE_HUBS[a.t] : null;
      if (hub === null) {
        hub = 'Other';
        const t = a.t || '(none)';
        unknown.set(t, (unknown.get(t) || 0) + 1);
      }
      hubs.set(hub, hubs.get(hub) + 1);
    }
    let line = 'assets: ' + [...hubs].filter(([h, n]) => n || h !== 'Other').map(([h, n]) => `${h} ${n}`).join(' · ');
    if (unknown.size) {
      line += ' (unknown types under Other: '
        + sortBy([...unknown], e => [e[0], e[1]]).map(([t, n]) => `${t} ${n}`).join(', ') + ')';
    }
    const out = [line];

    const dep = bundle.deployments;
    if (!dep) {
      out.push('deployments: not fetched');
    } else {
      const parts = Object.entries(dep.envs).map(([key, s]) => {
        const name = nameOf(key);
        if (s.status === 'complete') return `${name} complete (${s.shown})`;
        if (s.status === 'partial') return `${name} PARTIAL (${s.shown} of ${s.total} listed; the rest could not be fetched)`;
        return `${name} SKIPPED (${shown(s.reason)})`;
      });
      let text = `deployments (as of ${fmtTs(dep.fetched_at)}): ${parts.join(' · ')}; `
        + `${Object.keys(dep.drift || {}).length} asset(s) with revision drift`;
      const unlisted = dep.unlisted || [];
      if (unlisted.length) {
        const perEnv = [];
        for (const e of envs) {
          const here = unlisted.filter(u => u.deps.some(d => d.env === e.key)).map(u => u.n);
          if (!here.length) continue;
          let item = `${e.name} ${here.length}`;
          if (e.purpose === 'Production') item += ': ' + names(here);
          perEnv.push(item);
        }
        const types = new Map();
        for (const u of unlisted) if (u.t) types.set(u.t, (types.get(u.t) || 0) + 1);
        const typed = types.size ? ', ' + sortBy([...types], e => -e[1]).map(([t, n]) => `${t} ${n}`).join(', ') : '';
        text += `; ${unlisted.length} deployed asset(s) with no app_list record${typed}, shown apart on `
          + `the page (${perEnv.join(' · ')})`;
      }
      out.push(text);
    }

    const health = bundle.health;
    if (!health) {
      out.push('health: not fetched');
    } else if (truthy(health.skipped)) {
      out.push(`health: skipped (${health.skipped})`);
    } else if (Object.values(health.envs).every(s => s.status === 'skipped')) {
      out.push('health: skipped (' + Object.entries(health.envs)
        .map(([k, s]) => `${nameOf(k)}: ${shown(s.reason)}`).join('; ') + ')');
    } else {
      const parts = [];
      for (const [key, s] of Object.entries(health.envs)) {
        const name = nameOf(key);
        if (s.status === 'skipped') { parts.push(`${name} SKIPPED (${shown(s.reason)})`); continue; }
        const counts = Object.fromEntries(CLASS_PRIORITY.map(c => [c, 0]));
        for (const entry of Object.values(health.assets)) {
          const r = entry.by_env[key];
          if (r) counts[r.cls] += 1;
        }
        let text = `${name} ${s.status !== 'complete' ? String(s.status).toUpperCase() : 'complete'}: `
          + `${counts.errors} had errors, ${counts.traffic} traffic without recorded errors, `
          + `${counts.noTraffic} no traffic, ${counts.noReading} no reading`;
        if (s.status !== 'complete') text += ` (no-traffic claims withheld: ${shown(s.reason)})`;
        if (truthy(s.advisory)) text += ` (advisory: ${s.advisory})`;
        if (truthy(s.unresolved)) text += ` (${s.unresolved.length} unresolved)`;
        parts.push(text);
      }
      const window = `${shown(health.hours)}h, ${shown(health.since)} → ${shown(health.to)}`;
      out.push(`health (${window}; not an incident view): ${parts.join(' · ')}`);
    }

    const ai = bundle.ai;
    if (!ai) {
      out.push('ai governance: not fetched');
    } else if (ai.status === 'skipped') {
      out.push(`ai governance: skipped (${shown(ai.reason)})`);
    } else {
      const st = ai.stats;
      const prov = st.providers.map(p => `${p.name} ${p.count}`).join(', ') || 'none';
      let text = `ai governance: ${st.totalAgents} agents (${st.testDemoAgents} test/demo-named, `
        + `${st.staleAgents} not updated in ${AI_STALE_DAYS}+ days), `
        + `${st.totalConnections} model connections (${st.trialConns} Trial, `
        + `${st.customerConns} Customer, ${st.unreportedEntitlementConns} entitlement not `
        + `reported; providers: ${prov})`;
      if (truthy(ai.unlisted)) text += `; ${ai.unlisted.length} not in the asset list`;
      const flagged = [
        ['test/demo-named agents', ai.agents.filter(a => a.testDemo).map(a => a.n)],
        [`agents stale ${AI_STALE_DAYS}+ days`, ai.agents.filter(a => a.stale).map(a => a.n)],
        ['Trial connections', ai.connections.filter(c => c.entitlement === 'Trial').map(c => c.n)]
      ];
      for (const [label, list] of flagged) if (list.length) text += `; ${label}: ${names(list)}`;
      out.push(text + '. Agent definitions and non-model connections are not covered by this source');
    }
    return out;
  }

  // ---------------------------------------------------------------------------
  // The saved page: one self-contained HTML file with the data embedded
  // ---------------------------------------------------------------------------

  // Same pinned file and hash as the viewer loads; render.js repeats them for
  // its jsDelivr fallback.
  const VIS_URL = 'https://unpkg.com/vis-network@9.1.9/standalone/umd/vis-network.min.js';
  const VIS_SRI = 'sha384-yxKDWWf0wwdUj/gPeuL11czrnKFQROnLgY8ll7En9NYoXibgg3C6NK/UDHNtUgWJ';
  const FONTS_URL = 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=JetBrains+Mono:wght@500&display=swap';

  // JSON for an inline <script>: `<` only occurs inside JSON strings, where
  // < is the same character; escaping every `<` stops an asset named
  // "</script>" from closing the script and "<!--<script" from putting the
  // HTML parser into its double-escaped script state.
  const scriptJson = v => JSON.stringify(v).replace(/</g, '\\u003c');
  const escText = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  /**
   * The HTML file "Save as HTML" downloads: the view's CSS, its markup, the
   * renderer's source and the bundle, in one file, like the page build.py
   * wrote. `renderSource` is the source of render.js's TenantViewFactory.
   */
  function composeHtml({ css, appTemplate, renderSource, bundle, summary: lines, warnings }) {
    if (/<\/style/i.test(css)) throw new Error('the view CSS must not contain a closing style tag');
    if (/<\/?script|<!--/i.test(renderSource)) throw new Error('the renderer source must not contain script tags or comments');
    const realm = (bundle.tenant && bundle.tenant.realm) || 'Tenant';
    const opts = { summary: lines || [], warnings: warnings || [] };
    return `<!DOCTYPE html>
<!--
  Generated by the outsystems-tenant-architecture viewer.
  The tenant data is embedded in this file, but the graph library
  (vis-network 9.1.9, pinned by Subresource Integrity, unpkg with a jsDelivr
  fallback) and the web fonts load from public CDNs. Without them the page
  falls back to the asset table and system fonts. The page sends nothing.
-->
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' https://unpkg.com https://cdn.jsdelivr.net; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'" />
  <title>${escText(realm)} — OutSystems Architecture</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="${FONTS_URL.replace(/&/g, '&amp;')}" rel="stylesheet" media="print" onload="this.media='all'" />
  <script id="vis-lib" async
          src="${VIS_URL}"
          integrity="${VIS_SRI}"
          crossorigin="anonymous"
          onload="window.__visState='ok'" onerror="window.__visState='error'"></script>
  <style>
${css}
  </style>
</head>
<body>
  <div id="app-root"></div>
  ${appTemplate}
  <script>
    const BUNDLE = ${scriptJson(bundle)};
    const VIEW_OPTS = ${scriptJson(opts)};
    ${renderSource}
    TenantViewFactory().start(BUNDLE, VIEW_OPTS);
  </script>
</body>
</html>
`;
  }

  function savedFileName(bundle) {
    const realm = String((bundle.tenant && bundle.tenant.realm) || 'tenant').replace(/[^A-Za-z0-9._-]+/g, '-');
    return `tenant-architecture-${realm}.html`;
  }

  return {
    SKILL, MANIFEST_SCHEMA, MANIFEST_KEYS, BUNDLE_SCHEMA, BUNDLE_NAME, ASSET_TYPE_HUBS, HUB_ORDER,
    VIS_URL, VIS_SRI, FONTS_URL,
    UsageError, BadPage, BadBundle, StaleBundle, BadInput, Incomplete, BuildFailure,
    parseManifest, manifestFiles, resolveFile, classifyPaths, isAbsolutePath, normalizePath,
    build, validateBundle, loadBundleText, summary, formatError, composeHtml, savedFileName,
    // exposed for the tests
    readPage, unwrapToolResult, parseIso, windowHours, looksTestDemo, nameWords, names, fmtTs,
    classify, webUrl
  };
});
