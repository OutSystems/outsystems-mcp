/*
 * build.js: turns the tool results the outsystems-app-architecture skill
 * saved into the bundle that view.js draws.
 *
 * It is a JavaScript port of the skill's former scripts/build.py: the same
 * rules, the same bundle (schema 3), the same refusals. It runs in the
 * browser (as window.AppArchBuild) and in Node (module.exports, for the
 * tests in tests/viewer/outsystems-app-architecture), has no dependency and
 * never touches the network: the page hands it the text of each file.
 *
 * What the skill writes: a folder holding manifest.json and the saved tool
 * results. The manifest names each file by its role (the roles are build.py's
 * former command-line flags); see parseManifest below and the skill's
 * SKILL.md, "Step 4".
 *
 * Bundle (schema 3). Fields marked ? are left out when empty or false.
 *
 *   {
 *     schema: 3,
 *     app: { key, name, type, revision, mainRevision?, description, date },
 *                     // mainRevision: app_info's, when an integer; revision can be a branch's
 *     uiFlows: [{ key, name }],
 *     screens: [{ k, n, flow, desc, pub, date, title?, inputs: [{ n, t, req? }] }],
 *     actions: [{ k, n, kind: "action"|"client"|"service", desc, pub,
 *                 in: [{ n, t, req?, d? }], out: [{ n, t, req?, d? }] }],
 *     entities: [{ k, n, desc, attrs: [Attr] }],                       // owned
 *     inheritedEntities: [{ k, n, desc, fromModule, attrs: [Attr] }],  // user libraries
 *     enums: [{ k, n, desc, attrs, records: [string], recordCount, recordsTruncatedBytes? }],
 *     inheritedEnums: [{ k, n, desc, fromModule, attrs, records, recordCount, recordsTruncatedBytes? }],
 *     structures: [{ k, n, desc, attrs: [Attr] }],
 *     roles: [{ k, n, desc, pub }],
 *     deps: [{ k, n, kind, cat: "AIModel"|"Library", rev, origin?: "indexed"|"declared" }],
 *     depsSource: "app_refs"|"dependency-impact cache"|null,
 *     refsCoverage: { source, indexedKinds: [string]|null,
 *                     coverage: { declared, reason?, revision?, latestRevision? }|null }|null,
 *     depsUnavailable: ["libraries"?, "AI model connections"?],
 *     deployments: { fetchedAt, latestRevision,
 *                    envs: [{ k, n, purpose, status: "deployed"|"not-deployed"|"unknown"|"n/a",
 *                             rev?, at?, behind? (a count, true when behind by an unknown count, absent when whether it is behind is unknown), reason? }] }|null,
 *     revisions: { rows: [{ rev, at, digest, tag?, branch? }], total }|null,   // newest first, at most 10;
 *                     // branch: { rev|null } on a row app_revisions marks isMain: false
 *     inheritedCount: number,         // every inherited entity row, platform modules included
 *     inheritedBuiltinCount: number   // inherited rows from platform modules: counted, not listed
 *   }
 *   Attr = { n, t, pk?, req?, len?, d?,
 *            fk?: { n, in: "owned"|"inherited"|"platform"|"external", k?, from? } }
 *
 * Screens carry no roles on purpose: the payload's additionalData.roles lacks
 * the screen's access mode, so it cannot say who may open a screen.
 *
 * Python semantics: build.py read JSON with Python's rules, so the helpers
 * below reproduce them where they change a result (truthiness, dict.get,
 * str(), str.strip(), slicing by character, the errors a malformed payload
 * raised). As in Python, a JSON boolean passes an integer check (True is 1).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.AppArchBuild = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const SKILL = 'outsystems-app-architecture';
  const VIEWER_URL = 'https://outsystems.github.io/outsystems-mcp/outsystems-app-architecture/';
  // The manifest.json the skill writes. Bump it when its shape changes in a
  // way this page cannot read; the page refuses any other number.
  const MANIFEST_SCHEMA = 1;
  // The bundle this page draws. 2 = ownership by isReferenced (v1.5.0);
  // 3 = attributes, signatures, AI model connections, deployments and
  // revisions (v1.6.0). A saved bundle below 3 is refused as stale.
  const BUNDLE_SCHEMA = 3;

  // The graph library, the only thing the page downloads. The same file and
  // hash are named in index.html and view.js; a test keeps the three equal.
  const VIS_SRC = 'https://unpkg.com/vis-network@9.1.9/standalone/umd/vis-network.min.js';
  const VIS_FALLBACK = 'https://cdn.jsdelivr.net/npm/vis-network@9.1.9/standalone/umd/vis-network.min.js';
  const VIS_SRI = 'sha384-yxKDWWf0wwdUj/gPeuL11czrnKFQROnLgY8ll7En9NYoXibgg3C6NK/UDHNtUgWJ';

  // ---- errors ---------------------------------------------------------------

  class BuildError extends Error {
    constructor(code, message) { super(message); this.code = code; }
  }
  /** A file that cannot be used as-is: not JSON, or cut by the harness. */
  class BadInput extends BuildError { constructor(m) { super('BAD INPUT', m); } }
  /** A saved page that repeats an earlier one (the offset was not passed). */
  class BadPage extends BuildError { constructor(m) { super('BAD PAGE', m); } }
  /**
   * A context_* section's pages do not cover the inventory. nextOffset is the
   * offset to fetch next when the last page is truncated, null when a page is
   * missing or the chain is broken; totalIsFloor says the server's total was
   * only a lower bound (the owned_only: false calls).
   */
  class TruncatedSection extends BuildError {
    constructor(section, received, total, nextOffset, totalIsFloor) {
      super('INCOMPLETE', section);
      Object.assign(this, { section, received, total, nextOffset, totalIsFloor: !!totalIsFloor });
    }
  }
  /** A file that was not provided (build.py's FileNotFoundError). */
  class MissingFile extends BuildError {
    constructor(label, name) { super('MISSING', `${label}: ${name} was not found`); this.label = label; this.fileName = name; }
  }
  /** A payload without a key build.py read with x["key"] (its KeyError). */
  class KeyErr extends BuildError {
    constructor(key) { super('KEY', `'${key}'`); this.key = key; }
  }
  /** A payload of a shape build.py could not read (its TypeError, AttributeError, ValueError). */
  class ShapeError extends BuildError { constructor(m) { super('SHAPE', m); } }
  /** manifest.json is missing, unreadable, or of a schema this page does not read. */
  class ManifestError extends BuildError { constructor(m) { super('MANIFEST', m); } }
  /** A saved bundle from an older build: it lacks what this page draws. */
  class StaleBundle extends BuildError {
    constructor(schema) { super('STALE', String(schema)); this.schema = schema; }
  }

  // ---- Python semantics -----------------------------------------------------

  const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const isDict = v => v !== null && typeof v === 'object' && !Array.isArray(v);
  const isStr = v => typeof v === 'string';
  const isInt = v => typeof v === 'number' && Number.isInteger(v);
  /** isinstance(v, int): Python's bool is an int. */
  const pyInt = v => isInt(v) || typeof v === 'boolean';
  /** The number a Python int (or bool) stands for. */
  const num = v => (typeof v === 'boolean' ? Number(v) : v);
  /** a == b for None and Python ints. */
  const pyEq = (a, b) => (a === null || b === null ? a === b : num(a) === num(b));

  function pyType(v) {
    if (v === null || v === undefined) return 'NoneType';
    if (Array.isArray(v)) return 'list';
    if (typeof v === 'string') return 'str';
    if (typeof v === 'boolean') return 'bool';
    if (typeof v === 'number') return Number.isInteger(v) ? 'int' : 'float';
    return 'dict';
  }

  /** Python truthiness of a JSON value. */
  function truthy(v) {
    if (v === null || v === undefined || v === false || v === 0 || v === '') return false;
    if (Array.isArray(v)) return v.length > 0;
    if (isDict(v)) return Object.keys(v).length > 0;
    return true;
  }

  /** dict.get(k, dflt): null for a missing key; raises on a non-dict. */
  function get(o, k, dflt) {
    if (!isDict(o)) throw new ShapeError(`'${pyType(o)}' object has no attribute 'get'`);
    return hasOwn(o, k) ? o[k] : (dflt === undefined ? null : dflt);
  }

  /** dict[k]: KeyError for a missing key; raises on a non-dict. */
  function req(o, k) {
    if (!isDict(o)) throw new ShapeError(`'${pyType(o)}' object is not subscriptable`);
    if (!hasOwn(o, k)) throw new KeyErr(k);
    return o[k];
  }

  /** `x or {}`. */
  const orDict = v => (truthy(v) ? v : {});

  /** Iterate a value the way a Python for loop does. */
  function iter(v) {
    if (Array.isArray(v)) return v;
    if (isStr(v)) return Array.from(v);
    if (isDict(v)) return Object.keys(v);
    throw new ShapeError(`'${pyType(v)}' object is not iterable`);
  }

  /** A hashable value's identity for a set or dict key. */
  function hk(v) {
    if (v === null || v === undefined) return 'N';
    if (isStr(v)) return 's' + v;
    if (typeof v === 'boolean') return 'n' + (v ? 1 : 0);
    if (typeof v === 'number') return 'n' + v;
    throw new ShapeError(`unhashable type: '${pyType(v)}'`);
  }

  function pyRepr(v) {
    if (isStr(v)) {
      const q = v.includes("'") && !v.includes('"') ? '"' : "'";
      return q + v.replace(/\\/g, '\\\\').replace(new RegExp(q, 'g'), '\\' + q).replace(/\n/g, '\\n') + q;
    }
    if (Array.isArray(v)) return '[' + v.map(pyRepr).join(', ') + ']';
    if (isDict(v)) return '{' + Object.keys(v).map(k => `${pyRepr(k)}: ${pyRepr(v[k])}`).join(', ') + '}';
    return pyStr(v);
  }

  /** str(v). */
  function pyStr(v) {
    if (isStr(v)) return v;
    if (v === null || v === undefined) return 'None';
    if (typeof v === 'boolean') return v ? 'True' : 'False';
    if (typeof v === 'number') return String(v);
    return pyRepr(v);
  }

  const PY_SPACE = '\\t\\n\\x0b\\x0c\\r\\x1c-\\x1f \\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000';
  const STRIP = new RegExp(`^[${PY_SPACE}]+|[${PY_SPACE}]+$`, 'g');
  const LSTRIP = new RegExp(`^[${PY_SPACE}]+`);
  /** str.strip() with no argument (Python's whitespace, not JavaScript's). */
  const pyStrip = s => s.replace(STRIP, '');

  /** v[:n] on a str (by character, as Python counts) or a list. */
  function pySlice(v, n) {
    if (isStr(v)) return Array.from(v).slice(0, n).join('');
    if (Array.isArray(v)) return v.slice(0, n);
    throw new ShapeError(`'${pyType(v)}' object is not subscriptable`);
  }

  function pyLower(v) {
    if (!isStr(v)) throw new ShapeError(`'${pyType(v)}' object has no attribute 'lower'`);
    return v.toLowerCase();
  }

  /** json.dumps(v, separators=(",", ":")) with Python's ASCII escapes. */
  function pyJsonDumps(v) {
    return JSON.stringify(v).replace(/[\u007f-\uffff]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
  }

  // ---- reading saved tool results -------------------------------------------

  // Codex truncates an MCP tool result above ~10K tokens: it keeps the head
  // and the tail, prefixes "Warning: truncated output (original token count:
  // N)" and replaces the middle with "…N tokens truncated…" (older byte-based
  // policy: "…N chars truncated…"; line-oriented output: "[... omitted N of
  // M lines ...]"). A response saved from that text has lost rows. The header
  // is only ever at the start and the mid-marker makes the JSON invalid, so
  // only those two places are read: a tenant-chosen name that happens to hold
  // the words must not fail the build.
  const CODEX_HEADER = 'Warning: truncated output';
  const CODEX_MID_MARKER = /…[0-9]+ (?:tokens|chars) truncated…|\[\.\.\. omitted [0-9]+ of [0-9]+ lines \.\.\.\]/;
  const CODEX_ADVICE = 'Codex cuts MCP results above ~10K tokens and does not save the rest: ' +
    're-fetch this call with a smaller `limit` (25 on Codex) and page with ' +
    '`offset`, writing each page to its own file.';

  /**
   * Accept a raw payload, an MCP {structuredContent} / {content: [...]}
   * result, or a bare content-block list (what Claude Code saves when a result
   * has no structuredContent). An isError result is returned as-is so it is
   * still recognised as an error. Anything else is returned as-is.
   */
  function unwrapToolResult(page) {
    if (isDict(page) && page.isError === true) return page;
    if (isDict(page) && !['results', 'data', 'references', 'report'].some(k => hasOwn(page, k))) {
      if (isDict(get(page, 'structuredContent'))) return page.structuredContent;
      if (Array.isArray(get(page, 'content'))) page = page.content;
    }
    if (Array.isArray(page) && page.length && page.every(isDict) && page.every(b => truthy(b.type))) {
      const texts = page.filter(b => b.type === 'text').map(b => get(b, 'text'));
      if (texts.length === 1 && isStr(texts[0])) {
        try { return JSON.parse(texts[0]); } catch (e) { /* not JSON: keep the blocks */ }
      }
    }
    return page;
  }

  /**
   * One saved MCP response. `ref` is { name, text, mtime }: text null means
   * the file was not provided. Raises BadInput for a file that starts with
   * Codex's truncation header and for a file that is not JSON (naming the
   * mid-marker when one is present).
   */
  function readJson(ref, label) {
    if (!ref || ref.text === null || ref.text === undefined) throw new MissingFile(label, ref ? ref.name : '(none)');
    const text = ref.text;
    if (text.replace(LSTRIP, '').startsWith(CODEX_HEADER)) {
      throw new BadInput(`${label}: ${ref.name} starts with the harness's output-truncation header, so rows ` +
        `are missing. ${CODEX_ADVICE}`);
    }
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch (e) {
      const seen = CODEX_MID_MARKER.exec(text);
      if (seen) {
        throw new BadInput(`${label}: ${ref.name} is not valid JSON and carries the harness's truncation ` +
          `marker '${seen[0]}', so rows are missing. ${CODEX_ADVICE}`);
      }
      throw new BadInput(`${label}: ${ref.name} is not valid JSON (${e.message}). Save the tool's response ` +
        `unchanged (or a compact write of it) and re-run.`);
    }
    return unwrapToolResult(parsed);
  }

  /** An MCP isError result, or a bare {error: ...} with no payload list. */
  function isErrorResult(raw) {
    if (!isDict(raw)) return false;
    if (raw.isError === true) return true;
    // The server's error shape also carries `data` ({category, code}): a
    // payload key only counts when it holds the list a successful answer has.
    return hasOwn(raw, 'error') && !['results', 'data', 'references'].some(k => Array.isArray(raw[k]));
  }

  /**
   * An optional input: a missing file or a saved error result degrades that
   * section instead of failing the build. Returns null and says why in `log`.
   */
  function readOptional(ref, label, log) {
    if (ref === null || ref === undefined) return null;
    if (ref.text === null || ref.text === undefined) {
      log.push(`note: ${label}: ${ref.name} does not exist; that section is rendered as unavailable`);
      return null;
    }
    const raw = readJson(ref, label);
    if (isErrorResult(raw)) {
      log.push(`note: ${label}: ${ref.name} is an error result, not data; that section is rendered as unavailable`);
      return null;
    }
    return raw;
  }

  // The server replaces any string over 2048 bytes inside additionalData with
  // {"_truncated": true, "_originalBytes": N}. Every string read from
  // additionalData goes through s(), so a marker never reaches the page as
  // if it were text.

  /** N for the server's truncation marker, else null. */
  function truncatedBytes(v) {
    if (isDict(v) && v._truncated === true) return pyInt(v._originalBytes) ? v._originalBytes : 0;
    return null;
  }

  /** A string field that may be absent, non-string or the truncation marker. */
  function s(v) {
    if (isStr(v)) return v;
    if (v === null || v === undefined || truncatedBytes(v) !== null) return '';
    return pyStr(v);
  }

  const TEXT_KEEP = 160;     // attribute / parameter descriptions
  const RECORDS_KEEP = 50;   // static-entity records kept per entity
  const REVISIONS_KEEP = 10;

  /** A description: the text, or a note when the server truncated it. */
  function desc(v) {
    const n = truncatedBytes(v);
    if (n !== null) return `[not shown: the server truncated it (${pyStr(n)} bytes)]`;
    return pySlice(pyStrip(s(v)), TEXT_KEEP);
  }

  // ---- context_* pages ------------------------------------------------------

  /**
   * Load one or more saved pages of a context_* response and merge them.
   *
   * Each file is the tool's envelope {data: [...], total?, truncated?,
   * next_offset?, pagination?: {limit, offset, nextPageOffset, total?}}; a
   * compact-written file keeps those top-level keys. Rows merge by `key`.
   * Completeness is judged from the page chain, not from `total`: on an
   * owned_only: false call the server's total is only a floor (offset + rows
   * + 1 while more pages exist). When every page echoes a distinct
   * pagination.offset the pages are sorted by it and must run contiguously
   * from 0 through each page's next_offset; otherwise they are taken in the
   * order listed. The first page must start at 0 and the last must not be
   * truncated. Owned-only pages carry a real pagination.total, also checked.
   */
  function loadSection(refs, section, log) {
    if (!Array.isArray(refs)) refs = [refs];
    const pages = refs.map(ref => {
      const page = readJson(ref, section);
      if (!isDict(page) || !Array.isArray(page.data)) {
        throw new BadInput(`${section}: ${ref.name} is valid JSON but has no \`data\` list; save the ` +
          `tool result verbatim (envelope included) and re-run`);
      }
      return page;
    });

    const offset = p => { const o = get(orDict(get(p, 'pagination')), 'offset'); return pyInt(o) ? o : null; };
    const next = p => {
      let n = get(p, 'next_offset');
      if (!pyInt(n)) n = get(orDict(get(p, 'pagination')), 'nextPageOffset');
      return pyInt(n) ? n : null;
    };
    const truncated = p => get(p, 'truncated') === true || (get(p, 'truncated') === null && next(p) !== null);

    // pagination.offset has only been observed live for offset 0, so it is
    // trusted as a page position only when every page carries a distinct
    // value (a faithful echo). Otherwise pages are taken in the order listed
    // and linked through each page's next_offset.
    const offsets = pages.map(offset);
    const hasPagination = offsets.every(o => o !== null);
    const faithful = hasPagination && new Set(offsets.map(hk)).size === offsets.length;
    if (faithful) pages.sort((a, b) => num(offset(a)) - num(offset(b)));
    if (!hasPagination) {
      log.push(`warning: a saved ${section} page has no \`pagination\` block; completeness can only be ` +
        `checked against \`total\`, which may be a lower bound`);
    }

    const rows = [];
    const seen = new Set();
    pages.forEach((page, i) => {
      let added = 0;
      for (const r of page.data) {
        const k = hk(get(r, 'key'));
        if (seen.has(k)) continue;
        seen.add(k);
        rows.push(r);
        added += 1;
      }
      if (i > 0 && added === 0 && page.data.length) {
        throw new BadPage(`${section} page ${i + 1} added no new rows: it repeats an earlier page. ` +
          `Was offset passed to the context tool?`);
      }
    });

    const last = pages[pages.length - 1];
    const total = get(last, 'total');
    const lastPagination = orDict(get(last, 'pagination'));
    const totalIsFloor = !(isDict(lastPagination) ? hasOwn(lastPagination, 'total') : iter(lastPagination).includes('total'));
    const firstOffset = offset(pages[0]);

    if (firstOffset !== null && num(firstOffset) !== 0) {
      // The first page does not start at 0: the page(s) before it are missing.
      throw new TruncatedSection(section, rows.length, total, null, totalIsFloor);
    }
    if (faithful) {
      let expected = 0;
      for (const page of pages) {
        if (!pyEq(offset(page), expected)) throw new TruncatedSection(section, rows.length, total, null, totalIsFloor);
        expected = next(page);
      }
    } else if (hasPagination) {
      for (let i = 1; i < pages.length; i++) {
        if (!truncated(pages[i - 1])) {
          log.push(`warning: a ${section} page was listed after a page that was not truncated; the pages ` +
            `may not belong together`);
        }
      }
    } else if (pyInt(total) && rows.length >= num(total)) {
      // Legacy pages without a pagination block: a full row count against the
      // (owned-only, real) total is the only evidence available.
      return { data: rows };
    }
    if (truncated(last)) {
      throw new TruncatedSection(section, rows.length, total, next(last) !== null ? next(last) : rows.length, totalIsFloor);
    }
    // A floor total is still a lower bound: fewer rows than total means rows
    // are missing whatever the page order.
    if (pyInt(total) && rows.length < num(total)) throw new TruncatedSection(section, rows.length, total, null, totalIsFloor);
    return { data: rows };
  }

  // ---- ownership and action kinds -------------------------------------------
  //
  // The Context Service indexes by visibility, not ownership: on an
  // app-scoped query every row, inherited ones included, carries the visiting
  // app's key in ownerAppKey (and assetKey). The ownership signal is
  // isReferenced (false = defined in this app; true = from a referenced
  // library, named by producerAssetKey / producerAssetName).

  function isOwned(row, appKey) {
    const ref = get(row, 'isReferenced');
    if (typeof ref === 'boolean') return !ref;
    // isReferenced is nullable: producerAssetKey names the producing library
    // on inherited rows and equals the app on owned ones.
    const producer = get(row, 'producerAssetKey');
    if (truthy(producer) && producer !== appKey && producer !== get(row, 'assetKey')) return false;
    return get(row, 'ownerAppKey') === appKey;
  }

  function producerName(row) {
    const a = get(row, 'producerAssetName');
    if (truthy(a)) return a;
    const b = get(orDict(get(row, 'additionalData')), 'producerAssetName');
    return truthy(b) ? b : '<unknown module>';
  }

  // additionalData.actionTypeStr labels the action kind; the numeric
  // actionType mirrors it (0 = ServerAction, 1 = ClientAction, observed
  // 2026-09-03). No code is assumed for ServiceAction: an unknown code without
  // a label is a server action rather than a guess.
  const ACTION_KINDS = { ServerAction: 'action', ClientAction: 'client', ServiceAction: 'service' };

  function actionKind(row) {
    const ad = orDict(get(row, 'additionalData'));
    const label = get(ad, 'actionTypeStr');
    if (isStr(label) && hasOwn(ACTION_KINDS, label)) return ACTION_KINDS[label];
    return get(ad, 'actionType') === 1 ? 'client' : 'action';
  }

  // Built-in OutSystems modules: inherited rows from them are counted but not
  // listed, and they are left out of Dependencies (virtually every app
  // inherits them).
  const BUILTIN_MODULES = new Set(['(System)', 'OutSystemsUI', 'OutSystemsCharts', 'OutSystemsMaps',
    'OutSystemsSampleData', 'OutSystemsSecurity', 'OutSystemsPipelines', 'OutSystemsServerlessAddon']);
  const isBuiltin = v => { hk(v); return isStr(v) && BUILTIN_MODULES.has(v); };

  // ---- timestamps -----------------------------------------------------------

  const ISO_TS = /^([0-9]{4})-([0-9]{2})-([0-9]{2})[T ]([0-9]{2}):([0-9]{2}):([0-9]{2})(?:\.([0-9]+))?(Z|[+-][0-9]{2}:?[0-9]{2})?$/;

  /**
   * Microseconds since the epoch (UTC) for an ISO-8601 string, null if it does
   * not parse. The server writes 'Z' and 5 to 7 fraction digits. A date that
   * matches the pattern but does not exist (month 13) is a malformed payload,
   * as it was for build.py.
   */
  function parseTs(value) {
    if (!isStr(value)) return null;
    const m = ISO_TS.exec(pyStrip(value));
    if (!m) return null;
    const [y, mo, d, h, mi, sec] = m.slice(1, 7).map(Number);
    const us = Number((m[7] || '0').slice(0, 6).padEnd(6, '0'));
    const dim = [31, (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    if (y < 1 || mo < 1 || mo > 12) throw new ShapeError('month must be in 1..12');
    if (d < 1 || d > dim[mo - 1]) throw new ShapeError('day is out of range for month');
    if (h > 23 || mi > 59 || sec > 59) throw new ShapeError('time is out of range');
    let ms = Date.UTC(y, mo - 1, d, h, mi, sec);
    if (y < 100) { const t = new Date(ms); t.setUTCFullYear(y); ms = t.getTime(); }
    let total = ms * 1000 + us;
    const tz = m[8];
    if (tz && tz !== 'Z') {
      const digits = tz.slice(1).replace(':', '');
      const offset = (Number(digits.slice(0, 2)) * 60 + Number(digits.slice(2))) * 60e6;
      total = tz[0] === '+' ? total - offset : total + offset;
    }
    return total;
  }

  /** YYYY-MM-DDTHH:MM:SSZ for a time in milliseconds (seconds floored). */
  function isoUtc(ms) {
    return new Date(Math.floor(ms / 1000) * 1000).toISOString().replace(/\.[0-9]{3}Z$/, 'Z');
  }

  // ---- entities, attributes, foreign keys, records --------------------------
  //
  // additionalData.attributes[] carries {name, dataType, isPrimaryKey,
  // isMandatory, length, decimals, description, key}. A reference attribute's
  // dataType is "<Entity> Identifier"; the target resolves by name against
  // every entity row the app can see: owned first, then user libraries, then
  // platform modules. A name that matches none is "external".

  const FK_TYPE = /^([^\n]+?) Identifier\n?$/;

  function attr(a) {
    const out = { n: s(get(a, 'name')), t: s(get(a, 'dataType')) };
    if (truthy(get(a, 'isPrimaryKey'))) out.pk = true;
    if (truthy(get(a, 'isMandatory'))) out.req = true;
    const length = pyStrip(s(get(a, 'length')));
    if (length) out.len = length;
    const d = desc(get(a, 'description'));
    if (d) out.d = d;
    return out;
  }

  function attrs(row) {
    const list = get(orDict(get(row, 'additionalData')), 'attributes');
    return iter(truthy(list) ? list : []).filter(isDict).map(attr);
  }

  /** name -> {in, k, from?}, owned names winning over user libraries over platform modules. */
  function entityIndex(rows, appKey) {
    const index = new Map();
    const rank = { owned: 0, inherited: 1, platform: 2 };
    for (const e of rows) {
      const name = get(e, 'name');
      if (!truthy(name)) continue;
      let hit;
      if (isOwned(e, appKey)) {
        hit = { in: 'owned', k: get(e, 'key') };
      } else {
        const module = producerName(e);
        hit = { in: isBuiltin(module) ? 'platform' : 'inherited', k: get(e, 'key'), from: module };
      }
      const key = hk(name);
      const prev = index.get(key);
      if (!prev || rank[hit.in] < rank[prev.in]) index.set(key, hit);
    }
    return index;
  }

  /** {n, in, k?, from?} for a "<Entity> Identifier" type, else null. */
  function resolveFk(dataType, index) {
    const m = FK_TYPE.exec(truthy(dataType) ? dataType : '');
    if (!m) return null;
    const target = m[1];
    const hit = index.get(hk(target));
    if (!hit) return { n: target, in: 'external' };
    const fk = { n: target, in: hit.in, k: hit.k };
    if (truthy(hit.from)) fk.from = hit.from;
    return fk;
  }

  function recordLabel(item) {
    if (isStr(item)) return item;
    if (typeof item === 'number') return pyStr(item);
    if (isDict(item)) {
      for (const k of ['identifier', 'Identifier', 'name', 'Name', 'label', 'Label']) {
        const v = get(item, k);
        if (v !== null && v !== '') return pyStr(v);
      }
      return pySlice(pyJsonDumps(item), 80);
    }
    return '';
  }

  /**
   * [labels (at most RECORDS_KEEP), count, truncatedBytes] from
   * additionalData.records. A static entity with many records arrives as the
   * server's truncation marker: that returns [[], null, N], and the page says
   * the records were truncated, never that there are none. The field is a JSON
   * string ("[]", '["InStock","Assigned"]'); one that is not a JSON list is
   * reported and treated as no records. "[]" is common on inherited static
   * entities the Context Service did not index: "none recorded", not "none".
   */
  function parseRecords(raw, entity, log) {
    const cut = truncatedBytes(raw);
    if (cut !== null) return [[], null, cut];
    if (raw === null || raw === undefined || raw === '') return [[], 0, null];
    let items = raw;
    if (isStr(raw)) {
      try { items = JSON.parse(raw); } catch (e) { items = null; }
    }
    if (!Array.isArray(items)) {
      log.push(`warning: entity ${pyStr(entity)}: additionalData.records is not a JSON list; rendered without records`);
      return [[], 0, null];
    }
    const labels = items.map(recordLabel).filter(l => l);
    return [labels.slice(0, RECORDS_KEEP), labels.length, null];
  }

  // ---- actions and screens --------------------------------------------------

  /** [inputs, outputs] from additionalData.parameters[], in payload order. */
  function signature(row) {
    const ins = [], outs = [];
    const list = get(orDict(get(row, 'additionalData')), 'parameters');
    for (const p of iter(truthy(list) ? list : [])) {
      if (!isDict(p)) continue;
      const item = { n: s(get(p, 'name')), t: s(get(p, 'dataType')) };
      if (truthy(get(p, 'isMandatory'))) item.req = true;
      const d = desc(get(p, 'description'));
      if (d) item.d = d;
      let kind = s(get(p, 'parameterTypeStr'));
      if (!kind) { const code = get(p, 'parameterType'); kind = code === 0 ? 'Input' : code === 1 ? 'Output' : null; }
      (kind === 'Output' ? outs : ins).push(item);
    }
    return [ins, outs];
  }

  // additionalData.title can hold a serialised expression instead of text:
  // '"Change password" [TitleExpression[ServiceStudio.Expressions.AbstractExpression]]'.
  // Keep a plain string literal; drop anything that still looks like an expression.
  const TITLE_EXPR = /\s*\[TitleExpression\[[^\]]*\]\]\s*$/g;

  function cleanTitle(raw, name) {
    if (!isStr(raw)) return '';
    let t = pyStrip(raw.replace(TITLE_EXPR, ''));
    const chars = Array.from(t);
    if (chars.length >= 2 && chars[0] === '"' && chars[chars.length - 1] === '"' && !chars.slice(1, -1).includes('"')) {
      t = pyStrip(chars.slice(1, -1).join(''));
    } else if (t.includes('"') || t.includes('[') || t.includes('ServiceStudio.')) {
      return '';
    }
    return t === name ? '' : pySlice(t, 120);
  }

  // Screen roles are deliberately not read: additionalData.roles comes from
  // the model's screen roles list, which lacks the screen's access mode (a
  // screen "Accessible by: Everyone" can still list the app role).

  function screenInputs(row) {
    const out = [];
    const list = get(orDict(get(row, 'additionalData')), 'inputParameters');
    for (const p of iter(truthy(list) ? list : [])) {
      if (!isDict(p)) continue;
      const item = { n: s(get(p, 'name')), t: s(get(p, 'dataType')) };
      if (truthy(get(p, 'isRequired')) || truthy(get(p, 'isMandatory'))) item.req = true;
      out.push(item);
    }
    return out;
  }

  // ---- dependencies: app_refs, the dependency-impact cache, connections ----

  /**
   * A reference's kind -> category. Only the legacy producer kind ever said
   * "AIModelConnection"; the Context Service reports imported element kinds,
   * which never identify an AI model, so those are libraries. AI model
   * connections come from context_connections.
   */
  const categorizeDep = kind => (kind === 'AIModelConnection' ? 'AIModel' : 'Library');

  /** The best scalar kind across every app_refs shape. */
  function refKind(r) {
    const k = get(r, 'kind');
    const scalar = truthy(k) ? k : get(r, 'importedKind');
    if (truthy(scalar)) return scalar;
    const kinds = get(r, 'kinds');
    if (Array.isArray(kinds)) return kinds.filter(truthy).map(pyStr).join(', ');
    if (isStr(kinds)) return kinds;
    return '';
  }

  /**
   * Dependency rows from one app_refs response, tolerant of every reference
   * shape: legacy {moduleKey, name, kind, revision}; schemaVersion 3
   * stored-xre and schemaVersion 2 oml-fallback {producerAssetKey,
   * producerAssetName, importedKind}; schemaVersion 2 context-service
   * {producerAssetKey, producerAssetName, kinds: [...]}. A reference keeps its
   * origin when it is "indexed" or "declared". Built-in modules are dropped. A
   * failed placeholder yields [].
   */
  function refsDeps(raw) {
    if (!isDict(raw) || truthy(raw.failed)) return [];
    const deps = [];
    const list = get(raw, 'references', []);
    for (const r of iter(truthy(list) ? list : [])) {
      const nm = get(r, 'name');
      const name = truthy(nm) ? nm : (truthy(get(r, 'producerAssetName')) ? r.producerAssetName : '');
      if (!truthy(name) || isBuiltin(name)) continue;
      const kind = refKind(r);
      const mk = get(r, 'moduleKey');
      const key = truthy(mk) ? mk : (truthy(get(r, 'producerAssetKey')) ? r.producerAssetKey : '');
      const rev = get(r, 'revision');
      const dep = { k: key, n: name, kind, cat: categorizeDep(kind), rev: pyStr(truthy(rev) ? rev : '') };
      const origin = get(r, 'origin');
      if (origin === 'indexed' || origin === 'declared') dep.origin = origin;
      deps.push(dep);
    }
    return deps;
  }

  /** The coverage object of a context-service answer, reduced to what the page reads. */
  function declaredCoverage(raw) {
    if (!isDict(raw) || !isStr(raw.declared)) return null;
    const out = { declared: raw.declared };
    if (isStr(raw.reason)) out.reason = raw.reason;
    for (const field of ['revision', 'latestRevision']) if (isInt(raw[field])) out[field] = raw[field];
    return out;
  }

  /**
   * {source, indexedKinds, coverage} of an app_refs answer, or null.
   * indexedKinds is null when a context-service answer does not report it
   * (unknown coverage); coverage is null when the answer has none.
   */
  function refsCoverage(raw) {
    if (!isDict(raw) || !isStr(raw.source)) return null;
    const kinds = raw.indexedKinds;
    return {
      source: raw.source,
      indexedKinds: Array.isArray(kinds) ? kinds.filter(isStr) : null,
      coverage: declaredCoverage(get(raw, 'coverage')),
    };
  }

  const REFS_CACHE_MAX_AGE_MS = 24 * 3600 * 1000;

  /**
   * [raw, null] when the outsystems-dependency-impact refs file may stand in
   * for a fresh app_refs call, else [null, reason]. Refused: an unreadable
   * file, a failed-scan placeholder, a file for another app, a file older than
   * 24h, and a file written before the app's current revision was saved.
   */
  function refsCacheVerdict(ref, appKey, revisionAtUs, nowMs) {
    let raw;
    try { raw = JSON.parse(ref.text); } catch (e) { return [null, `unreadable (${e.message})`]; }
    if (!isDict(raw)) return [null, 'not an app_refs object'];
    if (truthy(raw.failed)) return [null, 'a failed-scan placeholder'];
    const owner = get(raw, 'assetKey');
    if (owner !== null && owner !== appKey) return [null, `for another app (${pyStr(owner)})`];
    if (nowMs - ref.mtime > REFS_CACHE_MAX_AGE_MS) return [null, 'older than 24h'];
    if (revisionAtUs !== null && ref.mtime * 1000 < revisionAtUs) return [null, "written before the app's current revision"];
    return [raw, null];
  }

  /**
   * AI model connections the app uses, from context_connections scoped with
   * app and owned_only: false. A connection is its own asset, so on an
   * app-scoped query it is a referenced row that owned_only: true would hide.
   * The row's own key and name identify it (the producer fields are only a
   * fallback). A row naming the app itself is skipped.
   */
  function connectionDeps(rows, appKey) {
    const deps = [];
    for (const r of rows) {
      const key = s(get(r, 'key')) || s(get(r, 'producerAssetKey'));
      if (key === appKey) continue;
      const name = s(get(r, 'name')) || s(get(r, 'producerAssetName'));
      if (!name) continue;
      deps.push({ k: key, n: name, kind: s(get(r, 'providerName')) || 'AIModelConnection', cat: 'AIModel', rev: '' });
    }
    return deps;
  }

  /** Connections first (their AIModel category wins), then app_refs rows not already present by key or name. */
  function mergeDeps(connections, refs) {
    const out = [], keys = new Set(), names = new Set();
    for (const d of connections.concat(refs)) {
      if ((truthy(d.k) && keys.has(hk(d.k))) || names.has(pyLower(d.n))) continue;
      if (truthy(d.k)) keys.add(hk(d.k));
      names.add(pyLower(d.n));
      out.push(d);
    }
    return out;
  }

  // ---- deployments and revisions --------------------------------------------

  function results(raw) {
    if (Array.isArray(raw)) return raw;
    if (isDict(raw)) for (const k of ['results', 'data']) if (Array.isArray(raw[k])) return raw[k];
    return [];
  }

  function envAppsTruncated(raw) {
    if (!isDict(raw)) return false;
    const total = get(raw, 'total'), shown = get(raw, 'displayed');
    return raw.truncated === true || (pyInt(total) && pyInt(shown) && num(shown) < num(total));
  }

  /**
   * Why env_apps can say nothing about this asset type, or null. The server
   * drops Workflow rows from env_apps, so a workflow's absence is no evidence;
   * libraries have no deployment of their own; connections and knowledge
   * bases have never been seen there.
   */
  function notListedReason(appType) {
    const t = truthy(appType) ? appType : '';
    if (!isStr(t)) throw new ShapeError(`'${pyType(t)}' object has no attribute 'endswith'`);
    if (t === 'Workflow') return ['unknown', 'env_apps does not list workflows'];
    if (t.endsWith('Library')) return ['n/a', 'libraries are not deployed on their own'];
    if (t.endsWith('Connection') || t === 'KnowledgeBase') return ['unknown', 'env_apps does not list this asset type'];
    return null;
  }

  /**
   * Per-environment deployment state of this app. `envApps` is a Map from env
   * key to the saved env_apps {env_key, search: <app name>} response. search
   * is a name substring, so rows for other apps come back too: only a row
   * whose applicationKey equals the app key counts. The tool takes no
   * offset, so a truncated response without a match is "unknown", never "not
   * deployed"; so is an environment whose response was not fetched or was an
   * error, and every environment for an asset type env_apps cannot list. A
   * matching row whose revision is null is deployed at an unknown revision.
   */
  function buildDeployments(envList, envApps, appKey, latest, fetchedAt, appType, revisionsRaw, mainState) {
    const behindOf = behindCounter(latest, revisionsRaw, mainState);
    if (!(envApps instanceof Map)) envApps = new Map(Object.entries(envApps || {}));
    const byKey = new Map();
    for (const [k, v] of envApps) byKey.set(hk(k), v);
    const listed = results(envList).filter(e => isDict(e) && truthy(get(e, 'key')));
    const envs = listed.map((e, i) => [pyInt(e.order) ? num(e.order) : 2 ** 30, i, e])
      .sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(x => x[2]);
    const known = new Set(envs.map(e => hk(e.key)));
    for (const k of envApps.keys()) if (!known.has(hk(k))) envs.push({ key: k, name: k });
    if (!envs.length) return null;
    const blind = notListedReason(appType === undefined ? '' : appType);
    const out = envs.map(e => {
      const name = get(e, 'name');
      const purpose = get(e, 'purpose');
      const item = { k: e.key, n: truthy(name) ? name : e.key, purpose: truthy(purpose) ? purpose : '' };
      const raw = byKey.has(hk(e.key)) ? byKey.get(hk(e.key)) : null;
      const match = results(raw).filter(r => isDict(r) && get(r, 'applicationKey') === appKey);
      if (blind !== null) {
        item.status = blind[0]; item.reason = blind[1];
      } else if (raw === null) {
        item.status = 'unknown'; item.reason = 'not fetched';
      } else if (match.length) {
        let row = match[0];
        const revOf = r => (pyInt(get(r, 'revision')) ? num(r.revision) : -1);
        for (const r of match) if (revOf(r) > revOf(row)) row = r;
        const rev = get(row, 'revision');
        item.status = 'deployed';
        item.rev = pyInt(rev) ? rev : null;
        item.at = s(get(row, 'deploymentDateTime'));
        const behind = pyInt(rev) && pyInt(latest) ? behindOf(num(rev)) : null;
        if (behind !== null) item.behind = behind;
      } else if (envAppsTruncated(raw)) {
        item.status = 'unknown'; item.reason = 'env_apps response truncated before a match';
      } else {
        item.status = 'not-deployed';
      }
      return item;
    });
    return { fetchedAt, latestRevision: latest, envs: out };
  }

  /**
   * Newest-first compact rows from an app_revisions page: {rev, at, digest, tag?, branch?}.
   * A row the server marks `isMain: false` is a branch's revision, which no
   * environment runs: it keeps its place and gets `branch: { rev }`, the
   * branch's own number (`branchRevision`) or null. A row without `isMain`
   * (an older server, or branch information it could not read) is left as is.
   */
  function buildRevisions(raw) {
    if (raw === null || raw === undefined) return null;
    const rows = [];
    for (const r of results(raw)) {
      if (!isDict(r) || !pyInt(get(r, 'revision'))) continue;
      const at = get(r, 'revisionDateTime'), digest = get(r, 'modelDigest');
      const item = { rev: r.revision, at: truthy(at) ? at : '', digest: truthy(digest) ? digest : '' };
      if (truthy(get(r, 'tag'))) item.tag = r.tag;
      if (get(r, 'isMain') === false) {
        const branchRev = get(r, 'branchRevision');
        item.branch = { rev: pyInt(branchRev) ? branchRev : null };
      }
      rows.push(item);
    }
    rows.sort((a, b) => num(b.rev) - num(a.rev));
    const total = isDict(raw) ? get(raw, 'total') : null;
    return { rows: rows.slice(0, REVISIONS_KEEP), total: pyInt(total) ? total : rows.length };
  }

  // ---- the transform --------------------------------------------------------

  /**
   * Transform the saved responses into the bundle (schema 3).
   *
   * `input` holds one file reference ({name, text, mtime}; text null when the
   * file was not provided) per role: appInfo, and the pages of screens,
   * actions, entities, structures and roles (required); connections (pages),
   * refs, refsCache, revisions, envList, and envApps as [envKey, ref] pairs
   * (optional: null when not listed). Returns {bundle, log}; `log` holds the
   * notes and warnings build.py printed on stderr. Throws a BuildError.
   */
  function buildBundle(input, opts) {
    const now = opts && isInt(opts.now) ? opts.now : Date.now();
    const log = [];
    const appInfo = readJson(input.appInfo, 'app-info');
    const screensRaw = loadSection(input.screens, 'screens', log);
    const actionsRaw = loadSection(input.actions, 'actions', log);
    const entitiesRaw = loadSection(input.entities, 'entities', log);
    const structuresRaw = loadSection(input.structures, 'structures', log);
    const rolesRaw = loadSection(input.roles, 'roles', log);
    const connections = input.connections || null;
    let connectionsRaw = { data: [] };
    let connectionsUnavailable = !(connections && connections.length);
    if (connections && connections.length) {
      // Optional like refs and revisions: a single missing file or saved error
      // result degrades the AI-model part of Dependencies, never the build.
      if (connections.length === 1 && readOptional(connections[0], 'connections', log) === null) {
        connectionsUnavailable = true;
        log.push('warning: AI model connections unavailable: the Dependencies layer lists libraries only');
      } else {
        connectionsRaw = loadSection(connections, 'connections', log);
      }
    }

    const appKey = req(appInfo, 'assetKey');
    const revisionAt = parseTs(get(appInfo, 'revisionDateTime'));
    const description = get(appInfo, 'description', '');
    const revisionDateTime = get(appInfo, 'revisionDateTime');
    const app = {
      key: req(appInfo, 'assetKey'),
      name: req(appInfo, 'name'),
      type: get(appInfo, 'assetType', 'WebApplication'),
      revision: req(appInfo, 'revision'),
      description: truthy(description) ? description : '',
      date: pySlice(truthy(revisionDateTime) ? revisionDateTime : '', 10),
    };
    // `revision` is the app's latest, which can be a branch's; `mainRevision`
    // is main's, the one environments can run.
    const mainRevision = get(appInfo, 'mainRevision');
    if (pyInt(mainRevision)) app.mainRevision = mainRevision;

    // UI flows (derived from the screens) and screens.
    const uiFlows = new Map();
    const screens = [];
    for (const sc of screensRaw.data) {
      if (!isOwned(sc, appKey)) continue;
      const ad = orDict(get(sc, 'additionalData'));
      const flowKey = get(ad, 'uiFlowKey', 'default');
      const flowName = get(ad, 'uiFlowName', 'Default');
      if (!uiFlows.has(hk(flowKey))) uiFlows.set(hk(flowKey), { key: flowKey, name: flowName });
      const d = get(sc, 'description'), ts = get(sc, 'timestamp', '');
      const item = {
        k: req(sc, 'key'),
        n: req(sc, 'name'),
        flow: flowKey,
        desc: pySlice(truthy(d) ? d : '', 200),
        pub: truthy(get(sc, 'isPublic', false)),
        date: pySlice(truthy(ts) ? ts : '', 10),
        inputs: screenInputs(sc),
      };
      const title = cleanTitle(get(ad, 'title'), sc.name);
      if (title) item.title = title;
      screens.push(item);
    }

    // Actions: server, client or service, as the Context Service labels them.
    const actions = [];
    for (const a of actionsRaw.data) {
      if (!isOwned(a, appKey)) continue;
      const [ins, outs] = signature(a);
      const d = get(a, 'description');
      actions.push({
        k: req(a, 'key'), n: req(a, 'name'), kind: actionKind(a),
        desc: pySlice(truthy(d) ? d : '', 240), pub: truthy(get(a, 'isPublic', false)), in: ins, out: outs,
      });
    }

    // Entities and static entities. Owned rows and rows from user libraries
    // are listed with their attributes; rows from platform modules are
    // counted, not listed, so they cannot drown the app's own model. Foreign
    // keys resolve against all of them ("User Identifier" included).
    const index = entityIndex(entitiesRaw.data, appKey);
    const entities = [], inheritedEntities = [], enums = [], inheritedEnums = [];
    let inheritedBuiltinCount = 0;
    for (const e of entitiesRaw.data) {
      const owned = isOwned(e, appKey);
      const d = get(e, 'description');
      const item = { k: req(e, 'key'), n: req(e, 'name'), desc: pySlice(truthy(d) ? d : '', 200) };
      if (!owned) {
        item.fromModule = producerName(e);
        if (isBuiltin(item.fromModule)) { inheritedBuiltinCount += 1; continue; }
      }
      const list = attrs(e);
      for (const at of list) {
        const fk = resolveFk(at.t, index);
        if (fk !== null) at.fk = fk;
      }
      item.attrs = list;
      if (truthy(get(e, 'isStatic', false))) {
        const [records, count, cut] = parseRecords(get(orDict(get(e, 'additionalData')), 'records'), e.name, log);
        item.records = records;
        item.recordCount = count;
        if (cut !== null) item.recordsTruncatedBytes = cut;
        (owned ? enums : inheritedEnums).push(item);
      } else {
        (owned ? entities : inheritedEntities).push(item);
      }
    }
    const inheritedCount = inheritedEntities.length + inheritedEnums.length + inheritedBuiltinCount;

    const structures = structuresRaw.data.filter(st => isOwned(st, appKey)).map(st => {
      const d = get(st, 'description');
      return { k: req(st, 'key'), n: req(st, 'name'), desc: pySlice(truthy(d) ? d : '', 200), attrs: attrs(st) };
    });

    const roles = rolesRaw.data.filter(r => isOwned(r, appKey)).map(r => {
      const d = get(r, 'description');
      return { k: req(r, 'key'), n: req(r, 'name'), desc: truthy(d) ? d : '', pub: truthy(get(r, 'isPublic', false)) };
    });

    // Dependencies: the fresh app_refs answer, else the dependency-impact cache.
    let refsRaw = null, depsSource = null;
    if (input.refs) {
      const fresh = readOptional(input.refs, 'refs', log);
      if (isDict(fresh) && !truthy(fresh.failed)) {
        refsRaw = fresh; depsSource = 'app_refs';
      } else {
        log.push('warning: no usable app_refs response (missing, an error or a failed placeholder); trying ' +
          'the dependency-impact cache');
      }
    }
    if (refsRaw === null && input.refsCache) {
      const cache = input.refsCache;
      if (cache.text === null || cache.text === undefined) {
        log.push('note: no dependency-impact refs cache for this app');
      } else {
        const [raw, reason] = refsCacheVerdict(cache, appKey, revisionAt, now);
        if (raw === null) log.push(`note: dependency-impact refs cache ${cache.name} not used: ${reason}`);
        else { refsRaw = raw; depsSource = 'dependency-impact cache'; }
      }
    }
    const deps = mergeDeps(connectionDeps(connectionsRaw.data, appKey), refsDeps(refsRaw));

    // Deployments and recent revisions.
    const envApps = new Map();
    const appsMtimes = [];
    for (const [envKey, ref] of input.envApps || []) {
      const raw = readOptional(ref, `env-apps ${envKey}`, log);
      if (raw !== null) {     // a missing or failed call stays out: "unknown (not fetched)"
        envApps.set(envKey, raw);
        appsMtimes.push(ref.mtime);
      }
    }
    const envList = readOptional(input.envList || null, 'env-list', log);
    const revisionsRaw = readOptional(input.revisions || null, 'revisions', log);
    let deployments = null;
    if (envApps.size || envList !== null) {
      // The env_apps files were saved as the calls returned: the oldest one
      // dates the snapshot, shown "as of" because deployments change without
      // the app's revision changing.
      deployments = buildDeployments(envList, envApps, appKey, mainRevisionOf(app),
        isoUtc(appsMtimes.length ? Math.min(...appsMtimes) : now), app.type, revisionsRaw, mainRevisionState(appInfo));
    }
    const revisions = buildRevisions(revisionsRaw);

    const depsUnavailable = (depsSource ? [] : ['libraries']).concat(connectionsUnavailable ? ['AI model connections'] : []);
    const bundle = {
      schema: BUNDLE_SCHEMA,
      app,
      uiFlows: Array.from(uiFlows.values()),
      screens,
      actions,
      entities,
      inheritedEntities,
      enums,
      inheritedEnums,
      structures,
      roles,
      deps,
      depsSource,
      refsCoverage: refsCoverage(refsRaw),
      depsUnavailable,
      deployments,
      revisions,
      inheritedCount,
      inheritedBuiltinCount,
    };
    return { bundle, log };
  }

  /** Schema of a saved bundle. Bundles before 3 carry no schema key: with inheritedBuiltinCount they are 2, else 1. */
  function bundleSchema(bundle) {
    if (pyInt(bundle.schema)) return num(bundle.schema);
    return hasOwn(bundle, 'inheritedBuiltinCount') ? 2 : 1;
  }

  /**
   * A bundle a former build.py run wrote as app-data.json. The page draws one
   * of schema 3 or later and refuses an older one as stale.
   */
  function readSavedBundle(text) {
    let bundle;
    try { bundle = JSON.parse(text); } catch (e) { throw new BadInput(`app-data.json is not valid JSON: ${e.message}`); }
    if (!isDict(bundle) || !isDict(bundle.app)) throw new BadInput('app-data.json holds no app bundle');
    if (bundleSchema(bundle) < BUNDLE_SCHEMA) throw new StaleBundle(bundleSchema(bundle));
    return bundle;
  }

  /** The counts build.py printed after a build, for the page's build notes. */
  function summaryLines(bundle) {
    const fkEdges = bundle.entities.concat(bundle.enums || [])
      .reduce((n, e) => n + (e.attrs || []).filter(a => a.fk && (a.fk.in === 'owned' || a.fk.in === 'inherited')).length, 0);
    const deps = bundle.deps || [];
    const counts = [
      ['uiFlows', bundle.uiFlows.length], ['screens', bundle.screens.length],
      ['serverActions', bundle.actions.filter(a => a.kind === 'action').length],
      ['clientActions', bundle.actions.filter(a => a.kind === 'client' || a.kind === 'function').length],
      ['serviceActions', bundle.actions.filter(a => a.kind === 'service').length],
      ['entities', bundle.entities.length], ['inheritedEntities', (bundle.inheritedEntities || []).length],
      ['enums', bundle.enums.length], ['structures', bundle.structures.length], ['roles', bundle.roles.length],
      ['fkEdges', fkEdges], ['aiModels', deps.filter(d => d.cat === 'AIModel').length],
      ['libraries', deps.filter(d => d.cat === 'Library').length],
    ];
    const lines = [`app: ${pyStr(bundle.app.name)} (rev ${pyStr(bundle.app.revision)})`,
      counts.map(([k, v]) => `${k}:${v}`).join(' · ')];
    const dep = bundle.deployments;
    if (dep) {
      lines.push('deployed: ' + dep.envs.map(e => `${pyStr(e.n)} ` +
        (e.status === 'deployed' ? `r${pyStr(e.rev === undefined ? null : e.rev)}` : e.status)).join(' · ') +
        ` (as of ${dep.fetchedAt})`);
    }
    if ((bundle.depsUnavailable || []).length) lines.push('dependencies not fetched: ' + bundle.depsUnavailable.join(', '));
    const cov = bundle.refsCoverage;
    if (cov && cov.source === 'context-service') {
      const kinds = cov.indexedKinds;
      const declared = cov.coverage || {};
      if (declared.declared === 'merged') {
        lines.push('library coverage: references indexed for ' + (kinds && kinds.length ? kinds.join(', ') : 'no kind') +
          ', plus the modules the app declares (declared, not proof of use)');
      } else {
        lines.push(kinds && kinds.length
          ? 'library coverage: references indexed for ' + kinds.join(', ') + ' only; the list may be incomplete, even for those kinds'
          : 'library coverage: unknown (the server does not report indexedKinds)');
      }
    }
    return lines;
  }

  // ---- manifest.json --------------------------------------------------------
  //
  // The skill writes manifest.json last, with its Write tool, next to the
  // files it saved. Its keys mirror build.py's former flags (--app-info ->
  // app_info, --env-apps ENV_KEY=PATH -> env_apps {ENV_KEY: path}). Schema 1:
  //
  //   { "schema": 1, "skill": "outsystems-app-architecture", "complete": true,
  //     "app_key": "<asset key>", "app_name": "<name>", "revision": 13,
  //     "fetched_on": "YYYY-MM-DD",
  //     "app_info": "app-info-raw.json",
  //     "screens": ["screens-raw.json"],          // one entry per page, in order
  //     "actions": [...], "entities": [...], "structures": [...], "roles": [...],
  //     "connections": [...],                      // optional from here on
  //     "refs": "refs-raw.json", "refs_cache": "<a dependency-impact refs file>",
  //     "revisions": "revisions-raw.json", "env_list": "env-list.json",
  //     "env_apps": { "<env key>": "env-apps-<env key>.json" } }
  //
  // A page list may also be a single string. A path is relative to the
  // manifest's folder, or absolute for a result the harness saved elsewhere
  // (the page then asks the user to add that file). At the start of a fresh
  // fetch the skill overwrites the manifest with {"complete": false}, so a run
  // that stops half-way never leaves a manifest naming files from two runs.

  const ROLES = [
    // [manifest key, input key, label, paged, required]
    ['app_info', 'appInfo', 'app-info', false, true],
    ['screens', 'screens', 'screens', true, true],
    ['actions', 'actions', 'actions', true, true],
    ['entities', 'entities', 'entities', true, true],
    ['structures', 'structures', 'structures', true, true],
    ['roles', 'roles', 'roles', true, true],
    ['connections', 'connections', 'connections', true, false],
    ['refs', 'refs', 'refs', false, false],
    ['refs_cache', 'refsCache', 'refs-cache', false, false],
    ['revisions', 'revisions', 'revisions', false, false],
    ['env_list', 'envList', 'env-list', false, false],
  ];

  const nonEmptyStr = v => isStr(v) && v.trim() !== '';
  const SKILL_NAME = /^outsystems-[a-z-]+$/;

  /** Read and check manifest.json; throws ManifestError naming every problem. */
  function parseManifest(text) {
    let m;
    try { m = JSON.parse(text); } catch (e) { throw new ManifestError(`manifest.json is not valid JSON (${e.message}).`); }
    if (!isDict(m)) throw new ManifestError('manifest.json does not hold a JSON object.');
    if (hasOwn(m, 'skill') && m.skill !== SKILL) {
      const other = isStr(m.skill) && SKILL_NAME.test(m.skill)
        ? ` Open it in that skill's viewer: https://outsystems.github.io/outsystems-mcp/${m.skill}/` : '';
      throw new ManifestError(`This manifest.json was written by ${JSON.stringify(m.skill)}, not by ${SKILL}.${other}`);
    }
    if (!hasOwn(m, 'schema')) {
      throw new ManifestError('manifest.json has no "schema" number, so this page cannot tell how to read it. ' +
        `Ask your agent to run the ${SKILL} skill again with the current OutSystems plugin.`);
    }
    if (m.schema !== MANIFEST_SCHEMA) {
      throw new ManifestError(`manifest.json is schema ${JSON.stringify(m.schema)}; this page reads schema ` +
        `${MANIFEST_SCHEMA}. ` + (isInt(m.schema) && m.schema > MANIFEST_SCHEMA
        ? 'It was written by a newer version of the skill: reload this page to get the current viewer.'
        : `Ask your agent to run the ${SKILL} skill again with the current OutSystems plugin.`));
    }
    if (m.complete !== true) {
      throw new ManifestError('The last run of the skill in this folder did not finish (manifest.json does not say ' +
        '"complete": true), so the saved files may come from two different runs. Ask your agent to run the ' +
        `${SKILL} skill again for this app.`);
    }
    const problems = [];
    for (const [key, , , paged, required] of ROLES) {
      const v = hasOwn(m, key) ? m[key] : null;
      if (v === null) { if (required) problems.push(`"${key}" is missing`); continue; }
      if (nonEmptyStr(v)) continue;
      if (!paged) problems.push(`"${key}" must be a file path`);
      else if (!Array.isArray(v) || !v.length || !v.every(nonEmptyStr)) {
        problems.push(`"${key}" must be a file path or a list of file paths, one per page`);
      }
    }
    if (hasOwn(m, 'env_apps') && m.env_apps !== null) {
      if (!isDict(m.env_apps)) problems.push('"env_apps" must map each environment key to a file path');
      else for (const [k, v] of Object.entries(m.env_apps)) {
        if (!nonEmptyStr(k) || !nonEmptyStr(v)) problems.push(`"env_apps" expects ENV_KEY: file path, got ${JSON.stringify(k)}: ${JSON.stringify(v)}`);
      }
    }
    if (hasOwn(m, 'app_key') && m.app_key !== null && !nonEmptyStr(m.app_key)) problems.push('"app_key" must be the app\'s asset key');
    if (problems.length) throw new ManifestError(`manifest.json cannot be used: ${problems.join('; ')}.`);
    return m;
  }

  /** Every file the manifest names: [{key, label, path, page?, env?, required}], in build order. */
  function manifestFiles(m) {
    const out = [];
    for (const [key, , label, paged, required] of ROLES) {
      const v = hasOwn(m, key) ? m[key] : null;
      if (v === null) continue;
      const list = Array.isArray(v) ? v : [v];
      list.forEach((path, i) => out.push({
        key, label, path, page: paged ? i + 1 : undefined,
        // A single connections page may be missing (the section degrades);
        // a missing page of several fails, as it did for build.py.
        required: required || (key === 'connections' && list.length > 1),
      }));
    }
    for (const [env, path] of Object.entries(isDict(m.env_apps) ? m.env_apps : {})) {
      out.push({ key: 'env_apps', label: `env-apps ${env}`, path, env, required: false });
    }
    return out;
  }

  const splitPath = p => p.split(/[\\/]+/).filter(x => x !== '' && x !== '.');
  /** An absolute path: a result the harness saved outside the folder. */
  const isAbsolutePath = p => /^(?:[\\/]|[A-Za-z]:[\\/]|~[\\/])/.test(p);
  const baseName = p => { const s = splitPath(p); return s.length ? s[s.length - 1] : p; };

  function normalize(segments) {
    const out = [];
    for (const seg of segments) {
      if (seg === '..') out.pop();
      else out.push(seg);
    }
    return out;
  }

  /**
   * Match each file the manifest names to one of the files the user gave.
   * `paths` are their paths inside what was picked (a folder's relative
   * paths, or bare names for files picked or dropped one by one). A path
   * inside the manifest's folder must match exactly: a same-named file of
   * another app's folder is never taken instead. An absolute path (a file the
   * harness saved elsewhere) matches the given file whose path shares the
   * longest tail with it, file name included; the harness gives those files
   * unique names. Returns manifestFiles() entries with `outside`, `match` (a
   * path from `paths`, or null) and `ambiguous`.
   */
  function locateFiles(m, manifestDir, paths) {
    const dir = splitPath(manifestDir || '');
    const entries = paths.map(p => ({ p, segs: splitPath(p) }));
    const exact = new Map(entries.map(e => [e.segs.join('/'), e.p]));
    return manifestFiles(m).map(want => {
      const outside = isAbsolutePath(want.path);
      let match = null, ambiguous = false;
      if (!outside) {
        match = exact.get(normalize(dir.concat(splitPath(want.path))).join('/')) || null;
      } else {
        const segs = splitPath(want.path);
        let best = 0, found = [];
        for (const e of entries) {
          let n = 0;
          while (n < e.segs.length && n < segs.length && e.segs[e.segs.length - 1 - n] === segs[segs.length - 1 - n]) n++;
          if (n === 0) continue;
          if (n > best) { best = n; found = [e.p]; } else if (n === best) found.push(e.p);
        }
        if (found.length === 1) match = found[0];
        else if (found.length > 1) ambiguous = true;
      }
      return Object.assign({}, want, { outside, match, ambiguous });
    });
  }

  /**
   * Build from a parsed manifest. `lookup(path)` returns the file reference
   * for a path the manifest names ({name, text, mtime}; text null when the
   * file is missing). The app-info file must be the manifest's app, at the
   * manifest's revision: otherwise the folder mixes two runs.
   */
  function buildFromManifest(m, lookup, opts) {
    const input = { envApps: null };
    for (const [key, inputKey, , paged] of ROLES) {
      const v = hasOwn(m, key) ? m[key] : null;
      input[inputKey] = v === null ? null : paged ? (Array.isArray(v) ? v : [v]).map(lookup) : lookup(v);
    }
    if (isDict(m.env_apps)) input.envApps = Object.entries(m.env_apps).map(([k, p]) => [k, lookup(p)]);
    const out = buildBundle(input, opts);
    const app = out.bundle.app;
    if (nonEmptyStr(m.app_key) && m.app_key !== app.key) {
      throw new BadInput(`app-info: ${m.app_info} is for app ${pyStr(app.key)}, but manifest.json is for app ` +
        `${m.app_key}: the folder mixes two apps' results. Ask your agent to run the ${SKILL} skill again.`);
    }
    if (hasOwn(m, 'revision') && m.revision !== null && !pyEq(m.revision, app.revision)) {
      throw new BadInput(`app-info: ${m.app_info} is revision ${pyStr(app.revision)}, but manifest.json was written ` +
        `for revision ${pyStr(m.revision)}: the folder mixes two runs. Ask your agent to run the ${SKILL} skill again.`);
    }
    return out;
  }

  /**
   * What the page says when a build fails: {code, title, message}. The
   * message keeps build.py's wording, with manifest.json in place of the
   * command line, and is written to the agent: the page offers it for the
   * user to hand over as it is.
   */
  function describeError(err) {
    if (err instanceof TruncatedSection) {
      let ofTotal = '';
      if (err.total !== null && err.total !== undefined) ofTotal = err.totalIsFloor ? ` of at least ${pyStr(err.total)}` : ` of ${pyStr(err.total)}`;
      const message = err.nextOffset !== null
        ? `INCOMPLETE: ${err.section} page(s) hold ${err.received} rows${ofTotal} and more exist. Call ` +
          `context_${err.section} again with the same arguments plus offset: ${pyStr(err.nextOffset)}, save the ` +
          `response, list it after the other pages under "${err.section}" in manifest.json, and repeat while a ` +
          `page is truncated.`
        : `INCOMPLETE: ${err.section} page(s) hold ${err.received} rows${ofTotal} but do not form a contiguous ` +
          `chain from offset 0 (a page is missing, or the inventory changed between fetches). Check that ` +
          `manifest.json lists EVERY saved page under "${err.section}", in order; if they are all there, ` +
          `re-fetch the section from offset 0 (same limit) with fresh file names and list the new pages.`;
      return { code: err.code, title: `The ${err.section} results are incomplete`, message };
    }
    if (err instanceof BadPage) {
      return { code: err.code, title: 'A results page repeats another', message: `BAD PAGE: ${err.message} ` +
        'Fetch that page again with the right offset; do not list the same file twice.' };
    }
    if (err instanceof BadInput) return { code: err.code, title: 'A saved file cannot be used', message: `BAD INPUT: ${err.message}` };
    if (err instanceof ShapeError) {
      return { code: err.code, title: 'A saved file has an unexpected shape', message: `BAD INPUT: a saved response ` +
        `has an unexpected shape (${err.message}). Re-fetch the responses unchanged, and report the file if it persists.` };
    }
    if (err instanceof KeyErr) {
      return { code: err.code, title: 'A saved file lacks a field', message: `build failed: '${err.key}' is missing ` +
        'from a saved response. Re-fetch the responses unchanged.' };
    }
    if (err instanceof MissingFile) return { code: err.code, title: 'A file is missing', message: `build failed: ${err.message}.` };
    if (err instanceof ManifestError) return { code: err.code, title: 'This folder cannot be read', message: err.message };
    if (err instanceof StaleBundle) {
      return { code: err.code, title: 'These results are from an older version', message: `STALE: this cache is ` +
        `bundle schema ${err.schema}, written by an older build.py; this page draws schema ${BUNDLE_SCHEMA} ` +
        `(attributes, signatures, deployments). Run the ${SKILL} skill again.` };
    }
    return { code: 'ERROR', title: 'Something went wrong', message: `build failed: ${err && err.message ? err.message : err}` };
  }

  // ---- the saved report -----------------------------------------------------

  const escapeHtml = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

  /**
   * The saved report's one inline script: the bundle, the view's code, and the
   * call that draws it. Every `<` in the bundle is written as the JSON escape
   * \u003c (the same character once parsed), so a description holding
   * "</script>" or "<!--<script" can neither end nor confuse the element.
   */
  function savedReportScript(bundle, viewSource) {
    if (/<\/script|<!--/i.test(viewSource)) throw new Error('the view code holds </script or <!--');
    const payload = JSON.stringify(bundle).replace(/</g, '\\u003c');
    return `\nconst APP_DATA = ${payload};\n${viewSource}\nappArchitectureView(APP_DATA);\n`;
  }

  /** Base64 SHA-256 of a string, for the saved report's Content-Security-Policy; null without Web Crypto. */
  async function sha256Base64(text) {
    const subtle = typeof crypto !== 'undefined' && crypto.subtle;
    if (!subtle) return null;
    const bytes = new Uint8Array(await subtle.digest('SHA-256', new TextEncoder().encode(text)));
    let bin = '';
    for (const b of bytes) bin += String.fromCharCode(b);
    return btoa(bin);
  }

  /**
   * One self-contained HTML file: the report's styles and markup (the same
   * the viewer draws with), and savedReportScript()'s script. It loads the same
   * pinned graph library, and nothing else. With `scriptHash` the policy
   * allows that one inline script only; without, any inline script.
   */
  function savedReportHtml({ bundle, css, markup, viewSource, scriptHash }) {
    if (/<\/style/i.test(css)) throw new Error('the report styles hold </style');
    const script = savedReportScript(bundle, viewSource);
    const inline = scriptHash ? `'sha256-${scriptHash}'` : "'unsafe-inline'";
    const name = bundle.app && bundle.app.name;
    return [
      '<!DOCTYPE html>',
      '<!--',
      `  Saved from the OutSystems App Architecture viewer, ${VIEWER_URL}`,
      '  The app data is inlined. The graph library (vis-network 9.1.9, pinned with a',
      '  Subresource Integrity hash) loads from unpkg.com, or from cdn.jsdelivr.net when',
      '  unpkg fails; offline, the page lists the same data as plain HTML.',
      '-->',
      '<html lang="en">',
      '<head>',
      '  <meta charset="UTF-8" />',
      `  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src ${inline} https://unpkg.com https://cdn.jsdelivr.net; style-src 'unsafe-inline'; img-src data: blob:; base-uri 'none'; form-action 'none'" />`,
      '  <meta name="viewport" content="width=device-width, initial-scale=1.0" />',
      '  <meta name="referrer" content="no-referrer" />',
      `  <title>${escapeHtml(name ? `${name} — App Architecture` : 'OutSystems App Architecture')}</title>`,
      `  <script src="${VIS_SRC}"`,
      `          integrity="${VIS_SRI}"`,
      '          crossorigin="anonymous"></script>',
      '  <style>',
      css.replace(/^\n+|\s+$/g, ''),
      '  </style>',
      '</head>',
      '<body>',
      '  <div id="app-root"></div>',
      markup.replace(/^\n+|\s+$/g, ''),
      `  <script>${script}</script>`,
      '</body>',
      '</html>',
      '',
    ].join('\n');
  }

  /**
   * How many of main's revisions are newer than a deployed revision, up to
   * `latest`. Branch revisions share the asset's numbers, so the count comes
   * from the app_revisions page, from its rows marked `isMain: true`. The
   * page counts only when the server marked every row and it holds every
   * revision after the deployed one, that is when its oldest row is at most
   * one past it. Otherwise it depends on what app_info said about main
   * (`mainState`, from mainRevisionState):
   * - 'unsure' (it couldn't read main's latest, so `latest` may be a
   *   branch's): whether main moved past the deployed revision is unknown,
   *   and the result is null;
   * - nothing (a server with Developer Isolation off, so every revision is
   *   main's), with no page or a page that marks no row and has no
   *   `branchNote`: the numbers subtract;
   * - anything else ('main' with no usable page, a page partly marked, with
   *   `branchNote`, or too short): `true`, behind with no number.
   */
  function behindCounter(latest, revisionsRaw, mainState) {
    const rows = revisionsRaw === null || revisionsRaw === undefined ? []
      : results(revisionsRaw).filter(r => isDict(r) && pyInt(get(r, 'revision')));
    const marked = rows.filter(r => typeof get(r, 'isMain') === 'boolean').length;
    const pageNote = isDict(revisionsRaw) && truthy(get(revisionsRaw, 'branchNote'));
    const oldest = rows.length ? Math.min(...rows.map(r => num(r.revision))) : null;
    return rev => {
      const top = num(latest);
      if (top <= rev) return 0;
      if (rows.length && marked === rows.length && oldest <= rev + 1) {
        return rows.filter(r => get(r, 'isMain') === true && num(r.revision) > rev).length;
      }
      if (mainState === 'unsure') return null;
      if (!mainState && marked === 0 && !pageNote) return top - rev;
      return true;
    };
  }

  /**
   * What the app_info response says about main's latest revision: 'main' when
   * it sent `mainRevision` (Developer Isolation on, so branch revisions share
   * the numbers), 'unsure' when it says it couldn't read it, so `revision` may
   * be a branch's, and null when it says neither.
   */
  function mainRevisionState(appInfo) {
    if (!isDict(appInfo)) return null;
    if (pyInt(appInfo.mainRevision)) return 'main';
    return truthy(get(appInfo, 'branchNote')) ? 'unsure' : null;
  }

  /** Main's latest revision: `mainRevision` when the server sent it, else `revision`. */
  function mainRevisionOf(app) {
    return app && pyInt(app.mainRevision) ? app.mainRevision : app && app.revision;
  }

  /** A download name for the saved report. */
  function reportFileName(bundle) {
    const name = String((bundle.app && bundle.app.name) || 'app').normalize('NFKD').replace(/[^\w.-]+/g, '-')
      .replace(/^-+|-+$/g, '').slice(0, 60) || 'app';
    return `${name}-app-architecture.html`;
  }

  return {
    SKILL, VIEWER_URL, MANIFEST_SCHEMA, BUNDLE_SCHEMA, VIS_SRC, VIS_FALLBACK, VIS_SRI, RECORDS_KEEP, TEXT_KEEP,
    BuildError, BadInput, BadPage, TruncatedSection, MissingFile, KeyErr, ShapeError, ManifestError, StaleBundle,
    unwrapToolResult, readJson, isErrorResult, readOptional, loadSection, isOwned, actionKind, parseTs, isoUtc,
    parseRecords, signature, cleanTitle, screenInputs, refsDeps, refsCoverage, refsCacheVerdict, connectionDeps,
    mergeDeps, buildDeployments, buildRevisions, mainRevisionOf, mainRevisionState, buildBundle, bundleSchema, readSavedBundle, summaryLines,
    parseManifest, manifestFiles, locateFiles, isAbsolutePath, baseName, buildFromManifest, describeError,
    savedReportScript, savedReportHtml, reportFileName, sha256Base64,
  };
});
