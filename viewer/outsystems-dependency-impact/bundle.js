/*
 * bundle.js: the outsystems-dependency-impact data bundle, built in the browser.
 *
 * A port of the skill's former scripts/build.py (build_bundle and the
 * functions it calls), producing the same data shape the report renders.
 * Plain JavaScript, no dependency: a classic script in the page (it sets
 * `window.DependencyImpactBundle`) and a CommonJS module under Node's test
 * runner. It reads files only through the `fs` object it is given, so the
 * same code runs over the files a user picked and over test fixtures.
 *
 * The data comes from the platform's deletion-impact analysis: one
 * `deploy_impact {key, delete: true}` per target, polled with
 * `deploy_impact_status {analysis_id, kind: "deletion"}` to a terminal state.
 * The analysis is read-only; nothing is deleted.
 *
 * Verdict rules (never weaker than the server's):
 *   - Only `result.impactKnown === true` with a `report` is a verdict.
 *   - `impactKnown: false`, `processStatus` Failed / Unknown / InProgress,
 *     a missing result, or a failed launch => "impact unknown". Never
 *     rendered as "no dependents".
 *   - A launch refused with `analysis_launch_rejected` (or a type skipped
 *     after such a refusal) => "analysis not available for this asset".
 *   - `report.impactedAssets` is capped (200): the count shown is
 *     `report.total`, and "Showing N of M" whenever N < M.
 *
 * Python semantics the port keeps on purpose: truthiness (`or`, `if x`),
 * `isinstance(x, int)` accepting booleans, and `json.dumps`'s ASCII
 * escaping in error_text, so a record renders the same as it did.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.DependencyImpactBundle = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const MANIFEST_SCHEMA = 1;
  const SKILL_NAME = 'outsystems-dependency-impact';

  const LAUNCH_REJECTED = 'analysis_launch_rejected';
  // Marks a record whose resultFile could not be read (not a record field).
  const UNREAD = '\u0000resultFileUnread';
  const LAUNCH_UNAVAILABLE = 'analysis_launch_unavailable';

  // Worst-first ordering for a dependent's severity across environments.
  const SEVERITY_RANK = { error: 3, warning: 2, info: 1 };

  // ------------------------------------------------------------------
  // Python value semantics
  // ------------------------------------------------------------------

  const isDict = v => v !== null && typeof v === 'object' && !Array.isArray(v);
  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const get = (o, k) => (isDict(o) && has(o, k) && o[k] !== undefined ? o[k] : null);

  function truthy(v) {
    if (v === null || v === undefined) return false;
    if (typeof v === 'boolean') return v;
    if (typeof v === 'number') return v !== 0 && !Number.isNaN(v);
    if (typeof v === 'string' || Array.isArray(v)) return v.length > 0;
    if (typeof v === 'object') return Object.keys(v).length > 0;
    return true;
  }

  // Python's `a or b or c`: the first truthy value, else the last one.
  function or(...vals) {
    for (const v of vals) if (truthy(v)) return v;
    return vals[vals.length - 1];
  }

  // Python's isinstance(v, int): booleans are ints there.
  const isInt = v => typeof v === 'boolean' || (typeof v === 'number' && Number.isInteger(v));
  const num = v => (typeof v === 'boolean' ? Number(v) : v);

  // Python's str() for the values a record can carry.
  function str(v) {
    if (v === null || v === undefined) return 'None';
    if (v === true) return 'True';
    if (v === false) return 'False';
    if (typeof v === 'string') return v;
    if (typeof v === 'number') return String(v);
    return dumps(v);
  }

  // json.dumps(v, separators=(",", ":")) with its default ensure_ascii.
  function dumps(v) {
    return asciiJson(JSON.stringify(v));
  }

  function asciiJson(text) {
    return text.replace(/[\u0080-￿]/g,
      c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
  }

  const lower = s => String(s).toLowerCase();
  const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

  // ------------------------------------------------------------------
  // Paths (posix-style, relative to the manifest's folder, or absolute)
  // ------------------------------------------------------------------

  function isAbsolute(p) {
    return /^(\/|~|[A-Za-z]:[\\/]|\\\\)/.test(p);
  }

  function baseName(p) {
    const parts = String(p).split(/[\\/]/);
    return parts[parts.length - 1];
  }

  function stem(p) {
    const name = baseName(p);
    const i = name.lastIndexOf('.');
    return i > 0 ? name.slice(0, i) : name;
  }

  function dirName(p) {
    const i = p.lastIndexOf('/');
    return i < 0 ? '' : p.slice(0, i);
  }

  // Joins a relative path onto a folder and resolves `.` and `..`. A result
  // that climbs above the starting point keeps its leading `..` parts.
  function joinPath(dir, rel) {
    if (isAbsolute(rel)) return rel;
    const out = [];
    for (const part of (dir ? dir + '/' : '').concat(rel.replace(/\\/g, '/')).split('/')) {
      if (part === '' || part === '.') continue;
      if (part === '..' && out.length && out[out.length - 1] !== '..') out.pop();
      else out.push(part);
    }
    return out.join('/');
  }

  // ------------------------------------------------------------------
  // Errors
  // ------------------------------------------------------------------

  // The asset list pages stop before the listing's end (build.py exit 3).
  class IncompleteAssets extends Error {
    constructor(message) { super(message); this.name = 'IncompleteAssets'; }
  }

  // Anything else that stops a build (build.py exit 1: "build failed").
  class BuildError extends Error {
    constructor(message) { super(message); this.name = 'BuildError'; }
  }

  function readJson(fs, path, role) {
    const entry = fs.read(path);
    if (!entry) throw new BuildError(`${role} ${path}: the file is missing`);
    try {
      return JSON.parse(entry.text);
    } catch (exc) {
      throw new BuildError(`${role} ${path}: not valid JSON (${exc.message})`);
    }
  }

  // ------------------------------------------------------------------
  // manifest.json
  // ------------------------------------------------------------------

  // The roles mirror build.py's arguments: --impact-dir, --tenant-assets
  // (repeated, in order), --env-list, --tenant-id and --targets.
  function readManifest(text) {
    let raw;
    try {
      raw = JSON.parse(text);
    } catch (exc) {
      throw new BuildError(`manifest.json is not valid JSON (${exc.message})`);
    }
    if (!isDict(raw)) throw new BuildError('manifest.json is not a JSON object');
    if (has(raw, 'skill') && raw.skill !== SKILL_NAME) {
      throw new BuildError(`manifest.json was written by the ${str(raw.skill)} skill, not ${SKILL_NAME}: ` +
                           `open that folder in the viewer for ${str(raw.skill)}`);
    }
    if (raw.schema !== MANIFEST_SCHEMA) {
      const said = has(raw, 'schema') ? `schema ${dumps(raw.schema)}` : 'no schema number';
      throw new BuildError(`manifest.json has ${said}; this page reads schema ${MANIFEST_SCHEMA} only, ` +
                           `so nothing was read. The skill that wrote the folder and this page are ` +
                           `different versions: reload the page, or update the OutSystems plugin and ` +
                           `run the skill again`);
    }
    // Relative paths are normalised (`./impact/` reads as `impact`); an
    // absolute one names a file saved outside the folder.
    const path = (v, role) => {
      if (typeof v !== 'string' || !v.trim()) throw new BuildError(`manifest.json: ${role} must be a file path`);
      const p = v.trim();
      return isAbsolute(p) ? p : joinPath('', p);
    };
    if (!has(raw, 'impactDir')) throw new BuildError('manifest.json: impactDir is required');
    if (!Array.isArray(raw.tenantAssets) || !raw.tenantAssets.length) {
      throw new BuildError('manifest.json: tenantAssets must list at least one asset list file');
    }
    let targets = null;
    if (has(raw, 'targets') && raw.targets !== null) {
      if (Array.isArray(raw.targets)) targets = raw.targets;
      else targets = path(raw.targets, 'targets');
    }
    return {
      schema: raw.schema,
      tenantId: typeof raw.tenantId === 'string' ? raw.tenantId : '',
      impactDir: path(raw.impactDir, 'impactDir'),
      tenantAssets: raw.tenantAssets.map(p => path(p, 'each tenantAssets entry')),
      envList: has(raw, 'envList') && raw.envList !== null ? path(raw.envList, 'envList') : null,
      targets,
    };
  }

  // The files a manifest names, before any record is read: the build needs
  // every one of them (envList excepted), so the page asks for the missing.
  function manifestFiles(m) {
    const files = m.tenantAssets.map(p => ({ role: 'tenantAssets', path: p }));
    if (m.envList) files.push({ role: 'envList', path: m.envList });
    if (typeof m.targets === 'string') files.push({ role: 'targets', path: m.targets });
    return files;
  }

  // ------------------------------------------------------------------
  // Build
  // ------------------------------------------------------------------

  // The keys in a targets work list (a list of keys, of {key|k|assetKey}
  // rows, or {targets: [...]}), or null when no list was given.
  function loadTargetKeys(fs, targets) {
    if (targets === null || targets === undefined) return null;
    let raw = typeof targets === 'string' ? readJson(fs, targets, 'targets') : targets;
    const label = typeof targets === 'string' ? `targets ${targets}` : 'targets';
    if (isDict(raw)) raw = has(raw, 'targets') ? raw.targets : get(raw, 'results');
    if (!Array.isArray(raw)) throw new BuildError(`${label}: expected a list of target keys or rows`);
    const keys = new Set();
    for (const r of raw) {
      let k = typeof r === 'string' ? r : null;
      if (isDict(r)) {
        for (const f of ['key', 'k', 'assetKey', 'targetKey']) {
          if (truthy(get(r, f))) { k = r[f]; break; }
        }
      }
      if (typeof k !== 'string') throw new BuildError(`${label}: a row has no key: ${str(r).slice(0, 80)}`);
      keys.add(k);
    }
    return keys;
  }

  function cutListing(chain) {
    const next = isInt(chain.next) ? num(chain.next) : chain.rows;
    return `the asset list pages starting at ${baseName(chain.path)} cover ${chain.keys.size} of ` +
           `${chain.total} assets; call app_list with the same arguments plus offset: ${next}, save ` +
           `the response, and list each listing's pages one after another, in offset order, under ` +
           `tenantAssets in manifest.json`;
  }

  // The asset list by key, from every tenantAssets file, with each app_list
  // listing checked as a whole page chain (IncompleteAssets).
  function loadAssets(fs, paths) {
    const byKey = new Map();
    // A truncated app_list page needs its later pages: without them targets
    // would be missing from the map without a word. Pages carry no offset or
    // query echo, so each listing's pages must be listed one after another:
    // a truncated page opens a chain that only its continuation (same total)
    // may extend, and the chain must reach that total on a page that is not
    // truncated. Two searches with equal totals never count as one listing.
    let chain = null;   // {path, total, keys, rows, next} while a listing is open
    for (const path of paths) {
      const tenant = unwrapToolResult(readJson(fs, path, 'tenantAssets'));
      const rows = normalizeTenantAssets(tenant, path);
      for (const a of rows) {
        if (!isDict(a)) throw new BuildError(`tenantAssets ${path}: an asset row is not an object`);
        if (!has(a, 'k')) throw new BuildError(`tenantAssets ${path}: an asset row has no "k" key`);
        byKey.set(String(a.k), a);
      }
      const paged = isDict(tenant) && Array.isArray(tenant.results) && isInt(tenant.total);
      if (isDict(tenant) && tenant.truncated === true && !isInt(get(tenant, 'total'))) {
        // Truncated with no total: nothing can say when the listing ends.
        throw new IncompleteAssets(
          `${baseName(path)} is a truncated app_list page with no \`total\`, so its listing cannot ` +
          `be checked; save the app_list responses verbatim (envelope included) and list every page`);
      }
      if (chain !== null && (!paged || num(tenant.total) !== chain.total)) {
        throw new IncompleteAssets(cutListing(chain));
      }
      if (!paged) continue;
      const total = num(tenant.total);
      if (chain === null && tenant.truncated === true) {
        chain = { path, total, keys: new Set(), rows: 0, next: null };
      }
      if (chain === null) {
        // A whole listing in one page carries all of its total. One that
        // carries fewer is a later page listed without its first.
        if (rows.length < total) {
          throw new IncompleteAssets(
            `${baseName(path)} holds ${rows.length} of ${total} assets but is not truncated: it is ` +
            `a later page of a listing whose earlier pages were not listed; list every page of ` +
            `that listing from offset 0, in order`);
        }
        continue;
      }
      for (const a of rows) chain.keys.add(String(a.k));
      chain.rows += rows.length;
      chain.next = get(tenant, 'next_offset');
      // One listing's pages add up to its total exactly; more rows than
      // that means another listing's page was taken as the continuation.
      if (chain.rows > chain.total) throw new IncompleteAssets(cutListing(chain));
      if (tenant.truncated !== true) {
        if (chain.rows < chain.total || chain.keys.size < chain.rows) {
          throw new IncompleteAssets(cutListing(chain));
        }
        chain = null;
      }
    }
    if (chain !== null) throw new IncompleteAssets(cutListing(chain));
    return byKey;
  }

  // One target's record, with its launch / result unwrapped and its
  // resultFile read, plus the files it came from. An unreadable record is a
  // `badRecord` (that target unknown); it never stops a build.
  function readRecord(fs, path) {
    const entry = fs.read(path);
    let record = null;
    if (entry) {
      try { record = JSON.parse(entry.text); } catch (exc) { record = null; }
    }
    if (!isDict(record)) return { record: { targetKey: stem(path), badRecord: true }, files: [path] };
    const files = [path];
    // A launch or result saved as the whole MCP result is unwrapped, the
    // same as a resultFile.
    for (const part of ['launch', 'result']) {
      if (has(record, part)) record[part] = unwrapToolResult(record[part]);
    }
    if (!has(record, 'result') && truthy(get(record, 'resultFile'))) {
      // A missing or unreadable file leaves no result: impact unknown.
      const rf = resultFilePath(path, record.resultFile);
      const saved = rf === null ? null : fs.read(rf);
      if (saved) {
        try {
          record.result = unwrapToolResult(JSON.parse(saved.text));
          files.push(rf);
        } catch (exc) { /* not JSON: no result */ }
      }
      // build.py said "never polled" here. In the browser the usual cause is
      // a file saved outside the folder that the user did not add, so the
      // summary names the file instead.
      if (!has(record, 'result')) record[UNREAD] = baseName(String(record.resultFile));
    }
    return { record, files };
  }

  // Relative paths resolve against the record's folder.
  function resultFilePath(recordPath, resultFile) {
    if (typeof resultFile !== 'string') return null;
    return isAbsolute(resultFile) ? resultFile : joinPath(dirName(recordPath), resultFile);
  }

  // The result files the records in a folder point at, so the page can ask
  // for the ones it does not have before it builds.
  function recordResultFiles(fs, impactDir) {
    const out = [];
    for (const path of listRecords(fs, impactDir)) {
      const entry = fs.read(path);
      let record = null;
      try { record = entry ? JSON.parse(entry.text) : null; } catch (exc) { record = null; }
      if (!isDict(record) || has(record, 'result') || !truthy(get(record, 'resultFile'))) continue;
      const rf = resultFilePath(path, record.resultFile);
      if (rf !== null) out.push({ role: 'resultFile', path: rf, record: path });
    }
    return out;
  }

  // build.py read `sorted(impact_dir.glob("*.json"))`. A browser lists only
  // files, so a folder with no file in it reads as an empty folder.
  function listRecords(fs, impactDir) {
    return (fs.list(impactDir) || []).filter(p => p.endsWith('.json')).sort(cmp);
  }

  function buildBundle({ fs, impactDir, tenantAssets, envList = null, tenantId = '', targets = null,
                         now = Date.now() / 1000 }) {
    const targetKeys = loadTargetKeys(fs, targets);
    const byKey = loadAssets(fs, tenantAssets);
    const envNames = loadEnvNames(fs, envList);

    const byTarget = {};
    const used = [];   // the record (and result) files this report reads
    for (const path of listRecords(fs, impactDir)) {
      const { record, files } = readRecord(fs, path);
      const key = String(or(get(record, 'targetKey'), stem(path)));
      if (targetKeys !== null && !targetKeys.has(key)) {
        continue;   // cached from another run's scope: kept on disk, not shown
      }
      used.push(...files);
      byTarget[key] = classifyTarget(record, byKey.get(key) || {}, envNames);
    }

    // A target of this run with no record file (the run stopped before it, or
    // its launch was never saved) is unknown, never left out: otherwise the
    // totals would understate the scope the user asked about.
    const missing = [...(targetKeys || [])].filter(k => !has(byTarget, k)).sort(cmp);
    for (const key of missing) {
      byTarget[key] = classifyTarget({ targetKey: key, noRecord: true }, byKey.get(key) || {}, envNames);
    }

    const all = Object.values(byTarget);
    const known = all.filter(t => t.state === 'known');
    const refused = all.filter(t => t.state === 'refused');
    const consumers = new Set();
    for (const t of known) for (const u of t.users) if (truthy(u.k)) consumers.add(u.k);
    // Dated by the oldest record it shows, not by the build: records reused
    // from an earlier run must not read as freshly scanned.
    const stamps = used.map(p => fs.read(p)).filter(Boolean).map(e => e.mtime)
      .filter(m => typeof m === 'number');
    return {
      tenant: { id: tenantId || '', scannedAt: Math.trunc(stamps.length ? Math.min(...stamps) : now) },
      stats: {
        targetCount: all.length,
        knownCount: known.length,
        unknownCount: all.length - known.length,
        refusedCount: refused.length,
        edgeCount: known.reduce((s, t) => s + t.total, 0),
        // True when a known target's count is only the rows that arrived.
        edgeCountIsLowerBound: known.some(t => t.totalKnown === false),
        consumerCount: consumers.size,
        missingCount: missing.length,   // targets with no record: counted as unknown
      },
      byTarget,
    };
  }

  // One target's verdict. Anything short of a recognised verdict is
  // 'unknown' (or 'refused'), never an empty dependents list.
  function classifyTarget(record, meta, envNames) {
    const typeName = or(get(meta, 't'), get(record, 'targetType'), '?');
    const base = {
      n: or(get(meta, 'n'), get(record, 'targetName'), get(record, 'targetKey'), '?'),
      kind: typeName,
      currentRev: get(meta, 'r'),
      analysisKey: null,
      processStatus: null,
      reportStatus: null,
      total: 0,
      shown: 0,
      truncated: false,
      users: [],
    };
    const done = (extra) => Object.assign({}, base, extra);
    const tail = " This is not the same as 'no dependents'.";

    if (truthy(get(record, 'badRecord'))) {
      return done({ state: 'unknown',
        summary: "Impact unknown: this target's record file is not a JSON object (it was cut or " +
                 "edited). Re-run the analysis for it. This is not the same as 'no dependents'." });
    }

    if (truthy(get(record, 'noRecord'))) {
      return done({ state: 'unknown',
        summary: 'Impact unknown: no analysis record was saved for this target (the run stopped ' +
                 'before it, or its launch was not saved). Re-run to analyse it. This is not the ' +
                 "same as 'no dependents'." });
    }

    if (get(record, 'skipped') === 'type-unsupported') {
      const why = or(errorText(get(record, 'probeError')), 'the platform refused it');
      return done({ state: 'refused',
        summary: `Deletion analysis not available for this asset type (${str(typeName)}): the ` +
                 `platform refused the same analysis for another ${str(typeName)} asset (${why}). ` +
                 "Dependents unknown, not 'no dependents'." });
    }

    let launch = get(record, 'launch');
    launch = isDict(launch) ? launch : {};
    const [code, message] = truthy(launch) ? launchError(launch) : ['', ''];
    if (code || message) {
      if (code === LAUNCH_REJECTED) {
        return done({ state: 'refused',
          summary: `Deletion analysis not available for this asset (${str(typeName)}): the platform ` +
                   `refused it (${code}: ${message}). Dependents unknown, not 'no dependents'.` });
      }
      const retry = code === LAUNCH_UNAVAILABLE ? ' Worth retrying later.' : '';
      return done({ state: 'unknown',
        summary: `Impact unknown: the analysis could not be started (${code || 'error'}: ${message}).` +
                 `${retry}${tail}` });
    }

    base.analysisKey = get(launch, 'analysisKey');
    const result = get(record, 'result');
    // A status saved for another analysis or asset (batched polls paired with
    // the wrong record) must not publish someone else's dependents here.
    if (isDict(result)) {
      const target = get(record, 'targetKey');
      if (!truthy(base.analysisKey)) {
        return done({ state: 'unknown',
          summary: 'Impact unknown: a status was saved without the launch record (its analysisKey) ' +
                   'to pair it with, so it cannot be trusted for this target. Re-run the analysis. ' +
                   "This is not the same as 'no dependents'." });
      }
      if (!same(get(result, 'analysisKey'), base.analysisKey)) {
        return done({ state: 'unknown',
          summary: `Impact unknown: the saved status is for analysis ` +
                   `${str(or(get(result, 'analysisKey'), '(none named)'))}, not this target's ` +
                   `${str(base.analysisKey)}. Re-poll this target.${tail}` });
      }
      if (truthy(target) && truthy(get(result, 'assetKey')) && !same(result.assetKey, target)) {
        return done({ state: 'unknown',
          summary: `Impact unknown: the saved status is for asset ${str(result.assetKey)}, not this ` +
                   `target. Re-poll this target.${tail}` });
      }
    }
    if (!isDict(result) && has(record, UNREAD)) {
      return done({ state: 'unknown',
        summary: `Impact unknown: its saved report (${record[UNREAD]}) was not read: the file was ` +
                 `not added, or it is not JSON. Add it in the viewer, or re-poll this target.${tail}` });
    }
    if (!isDict(result)) {
      return done({ state: 'unknown',
        summary: 'Impact unknown: the analysis was started but never polled to a result. This is ' +
                 "not the same as 'no dependents'." });
    }

    const status = get(result, 'processStatus');
    base.processStatus = status;
    const report = get(result, 'report');
    if (result.impactKnown !== true || !isDict(report)) {
      return done({ state: 'unknown', summary: unknownReason(status, result, get(record, 'gaveUp')) });
    }

    const assets = get(report, 'impactedAssets');
    const rows = (Array.isArray(assets) ? assets : []).filter(isDict).map(r => normalizeRow(r, envNames));
    rows.sort((a, b) => (b.rank - a.rank) || cmp(lower(a.n), lower(b.n)));
    const totalSeen = isInt(get(report, 'total'));
    const total = totalSeen && num(report.total) >= rows.length ? num(report.total) : rows.length;
    const truncated = truthy(get(report, 'truncated')) || rows.length < total;
    const harnessCut = truthy(get(record, 'harnessTruncated'));
    const reportStatus = or(get(report, 'status'), '?');
    const statusText = str(reportStatus);

    // The count is report.total. Without it (a cut response, or a server that
    // left it out) the rows that arrived are a floor, never proof of zero.
    if (!totalSeen && !rows.length) {
      return done({ state: 'unknown', reportStatus,
        summary: 'Impact unknown: the report arrived without its total and without rows' +
                 (harnessCut ? ' (the harness cut the response)' : '') +
                 ". This is not the same as 'no dependents'." });
    }
    if (!totalSeen) {
      // No total at all, with or without a truncation hint: the rows that
      // arrived are a floor, never an exact count.
      return done({ state: 'known', reportStatus,
        total: rows.length, totalKnown: false,
        shown: rows.length, truncated: true, users: rows,
        summary: `At least ${rows.length} dependent${rows.length === 1 ? '' : 's'} (${statusText}); ` +
                 "the total was not visible. The full list is in the ODC Portal's impact analysis view." });
    }

    let summary;
    if (total === 0) {
      summary = `No dependents: the platform's deletion analysis found none (${statusText}).`;
    } else if (truncated || harnessCut) {
      const why = harnessCut && rows.length < total ? 'the harness cut the response' : 'the list is capped';
      summary = `Showing ${rows.length} of ${total} dependents (${statusText}); ${why}. The full ` +
                "list is in the ODC Portal's impact analysis view.";
    } else {
      summary = `${total} dependent${total === 1 ? '' : 's'} (${statusText}).`;
    }

    return done({ state: 'known', reportStatus,
      total, totalKnown: true,
      shown: rows.length, truncated: truncated || harnessCut,
      users: rows, summary });
  }

  // Python `==` for the scalar keys compared here.
  function same(a, b) {
    if (isDict(a) || Array.isArray(a) || isDict(b) || Array.isArray(b)) {
      return JSON.stringify(a) === JSON.stringify(b);
    }
    return num(a) === num(b);
  }

  function unknownReason(status, result, gaveUp) {
    const tail = " This is not the same as 'no dependents'.";
    if (status === 'Failed') {
      const err = or(errorText(get(result, 'error')), 'no reason given');
      return `Impact unknown: the analysis failed (${err}).${tail}`;
    }
    if (status === 'Finished') {
      return 'Impact unknown: the analysis finished without a verdict the server recognises ' +
             `(impactKnown: false).${tail}`;
    }
    if (status === 'InProgress' || gaveUp === 'still-in-progress') {
      return 'Impact unknown: the analysis was still in progress when polling stopped; it ' +
             `continues server-side, re-run to read it.${tail}`;
    }
    if (status === 'Unknown' || gaveUp === 'unknown-status') {
      return 'Impact unknown: the platform returned a status this server does not recognise ' +
             `(processStatus: Unknown).${tail}`;
    }
    return `Impact unknown (processStatus: ${str(or(status, 'missing'))}).${tail}`;
  }

  function normalizeRow(row, envNames) {
    const envs = [];
    let worst = '';
    let worstRank = 0;
    let indirect = false;
    const revisions = get(row, 'deployedRevisions');
    for (const d of Array.isArray(revisions) ? revisions : []) {
      if (!isDict(d)) continue;
      const sev = or(get(d, 'severity'), '');
      const rank = SEVERITY_RANK[lower(str(sev))] || 0;
      if (rank > worstRank) { worst = sev; worstRank = rank; }
      const envKey = or(get(d, 'environmentKey'), '');
      envs.push({
        e: envKey,
        en: or(envNames.get(envKey), envKey ? String(envKey).slice(0, 8) + '…' : '?'),
        r: get(d, 'revision'),
        s: sev,
        c: or(get(d, 'consumerType'), ''),
      });
      if (truthy(get(d, 'indirectDependencies'))) indirect = true;
    }
    return {
      k: or(get(row, 'assetKey'), get(row, 'applicationKey'), ''),
      n: or(get(row, 'name'), '?'),
      t: or(get(row, 'type'), '?'),
      sev: worst,
      rank: worstRank,
      envs,
      indirect,
    };
  }

  // [code, message] when the deploy_impact call itself failed.
  function launchError(launch) {
    if (!isDict(launch)) return ['', ''];
    if (truthy(get(launch, 'analysisKey')) && !truthy(get(launch, 'isError'))) return ['', ''];
    const data = isDict(get(launch, 'data')) ? launch.data : {};
    const code = or(get(data, 'code'), get(launch, 'code'), '');
    let message = or(errorText(get(launch, 'error')), get(launch, 'message'), '');
    if (!(truthy(code) || truthy(message)) && !truthy(get(launch, 'analysisKey'))) {
      message = 'no analysisKey in the deploy_impact response';
    }
    return [str(code), str(message)];
  }

  function errorText(err) {
    if (err === null || err === undefined) return '';
    if (typeof err === 'string') return err;
    if (isDict(err)) {
      for (const k of ['message', 'detail', 'error', 'title']) {
        if (typeof err[k] === 'string' && err[k]) return err[k];
      }
    }
    return dumps(err).slice(0, 300);
  }

  // Accept a raw payload, an MCP `{structuredContent}` / `{content: [...]}`
  // result, or a bare content-block list (the form Claude Code saves when a
  // result has no structuredContent). An `isError` result is returned as-is
  // so it is still recognised as an error. Anything else is returned as-is.
  function unwrapToolResult(page) {
    if (isDict(page) && page.isError === true) return page;
    if (isDict(page) && !['results', 'data', 'references', 'report'].some(k => has(page, k))) {
      if (isDict(get(page, 'structuredContent'))) return page.structuredContent;
      if (Array.isArray(get(page, 'content'))) page = page.content;
    }
    if (Array.isArray(page) && page.length && page.every(isDict) && page.every(b => truthy(get(b, 'type')))) {
      const texts = page.filter(b => b.type === 'text').map(b => get(b, 'text'));
      if (texts.length === 1 && typeof texts[0] === 'string') {
        try { return JSON.parse(texts[0]); } catch (exc) { /* not JSON: as-is */ }
      }
    }
    return page;
  }

  // Accept the tenant-architecture bundle (tenant-data.json), its compact
  // asset list, or a raw app_list page.
  function normalizeTenantAssets(raw, path) {
    raw = unwrapToolResult(raw);
    if (Array.isArray(raw)) {
      // A compact list ({k, n, t, ...}) as is; a list of raw app_list rows
      // (several searches merged by hand) is converted like a page.
      if (raw.length && raw.every(a => isDict(a) && !has(a, 'k') && has(a, 'assetKey'))) raw = { results: raw };
      else return raw;
    }
    if (isDict(raw) && Array.isArray(get(raw, 'assets')) && has(raw, 'schema')) return raw.assets;
    if (isDict(raw) && has(raw, 'results')) {
      if (!Array.isArray(raw.results)) {
        throw new BuildError(`tenantAssets ${path}: "results" is not a list`);
      }
      return raw.results.map(a => {
        if (!isDict(a) || !has(a, 'assetKey')) {
          throw new BuildError(`tenantAssets ${path}: an app_list row has no assetKey`);
        }
        return {
          k: a.assetKey,
          n: or(get(a, 'name'), ''),
          t: or(get(a, 'assetType'), ''),
          r: get(a, 'revision'),
          d: String(or(get(a, 'revisionDateTime'), '')).slice(0, 10),
          x: truthy(has(a, 'isExternal') ? a.isExternal : false),
        };
      });
    }
    throw new BuildError(`tenantAssets ${path}: must be a list, {results: [...]} or a ` +
                         'tenant-data.json bundle (an app_list response saved verbatim)');
  }

  function loadEnvNames(fs, path) {
    const names = new Map();
    if (path === null || path === undefined) return names;
    if (!fs.read(path)) return names;   // like build.py: a missing env list leaves keys unnamed
    const raw = readJson(fs, path, 'envList');
    const rows = isDict(raw) ? (has(raw, 'results') ? raw.results : []) : raw;
    for (const e of Array.isArray(rows) ? rows : []) {
      if (isDict(e) && truthy(get(e, 'key'))) names.set(e.key, or(get(e, 'name'), e.key));
    }
    return names;
  }

  // The counts build.py printed after a build ("targets: 4 analysed · ..."),
  // worded for the page's toolbar.
  function summaryLines(bundle) {
    const s = bundle.stats;
    return [
      `${s.targetCount} target${s.targetCount === 1 ? '' : 's'} analysed · ${s.knownCount} impact known · ` +
      `${s.unknownCount} impact unknown (${s.refusedCount} not available` +
      (s.missingCount ? `, ${s.missingCount} with no saved record` : '') + ')',
      `dependents: ${s.edgeCountIsLowerBound ? 'at least ' : ''}${s.edgeCount} (sum of report totals) · ` +
      `${s.consumerCount} distinct consumer assets listed`,
    ];
  }

  // An in-memory `fs` over {path: {text, mtime}}: what the page builds from
  // the files it read, and what the tests build from fixtures. Relative
  // paths are looked up as given; an absolute path (a file saved outside the
  // picked folder) is matched by its file name among `outside`.
  function memoryFs(files, outside = {}) {
    const read = (path) => {
      if (isAbsolute(path)) return outside[baseName(path)] || null;
      return has(files, path) ? files[path] : null;
    };
    const list = (dir) => {
      const prefix = dir ? dir.replace(/\/+$/, '') + '/' : '';
      return Object.keys(files).filter(p => p.startsWith(prefix) && !p.slice(prefix.length).includes('/'));
    };
    return { read, list };
  }

  return {
    MANIFEST_SCHEMA, SKILL_NAME,
    IncompleteAssets, BuildError,
    readManifest, manifestFiles, recordResultFiles,
    buildBundle, classifyTarget, normalizeRow, unknownReason, launchError, errorText,
    unwrapToolResult, normalizeTenantAssets, loadAssets, loadTargetKeys, loadEnvNames,
    summaryLines, memoryFs, joinPath, isAbsolute, baseName, asciiJson,
  };
});
