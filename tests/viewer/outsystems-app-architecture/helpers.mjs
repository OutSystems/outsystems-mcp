// Shared by the viewer's tests: build.js, the recorded fixtures of the former
// build.py suite (read in place, never copied), and file references in the
// shape the page hands to build.js.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const REPO = path.resolve(here, '../../..');
export const VIEWER = path.join(REPO, 'viewer', 'outsystems-app-architecture');
export const FX = path.join(REPO, 'tests', 'skills', 'app-architecture', 'fixtures', 'sample');
export const B = createRequire(import.meta.url)(path.join(VIEWER, 'build.js'));

export const APP = 'a0000077-0000-4000-8000-000000000077';
export const DEV = 'a00000b6-0000-4000-8000-0000000000b6';
export const TEST = 'a000011f-0000-4000-8000-00000000011f';
export const PROD = 'a000003f-0000-4000-8000-00000000003f';
export const SRI = 'sha384-yxKDWWf0wwdUj/gPeuL11czrnKFQROnLgY8ll7En9NYoXibgg3C6NK/UDHNtUgWJ';

/** A file reference: {name, text, mtime}. `content` is text, or a value written as JSON. */
export function ref(name, content, mtime = Date.now()) {
  return { name, text: typeof content === 'string' ? content : JSON.stringify(content), mtime };
}

/** A file that was not provided. */
export const missing = name => ({ name, text: null, mtime: 0 });

export const fixtureText = name => fs.readFileSync(path.join(FX, name), 'utf8');
export const fixtureJson = name => JSON.parse(fixtureText(name));
export const fixture = name => ref(name, fixtureText(name), fs.statSync(path.join(FX, name)).mtimeMs);

export const viewerText = name => fs.readFileSync(path.join(VIEWER, name), 'utf8');

/**
 * The report's styles and markup, as the page reads them from its DOM
 * (#report-style's text and #tpl-app's outerHTML). The elements start their
 * own line; the header comment names them mid-line.
 */
export function reportParts() {
  const html = viewerText('index.html');
  const css = /^[ \t]*<style id="report-style">([\s\S]*?)<\/style>/m.exec(html)[1];
  const markup = /^[ \t]*(<template id="tpl-app">[\s\S]*?<\/template>)/m.exec(html)[1];
  return { css, markup, viewSource: viewerText('view.js') };
}

/** buildBundle over the sample fixtures; `over` replaces any input. Returns {bundle, log}. */
export function buildFixture(over = {}) {
  return B.buildBundle(Object.assign({
    appInfo: fixture('app-info.json'), screens: [fixture('screens.json')], actions: [fixture('actions.json')],
    entities: [fixture('entities.json')], structures: [fixture('structures.json')], roles: [fixture('roles.json')],
    connections: null, refs: null, refsCache: null, revisions: null, envList: null, envApps: null,
  }, over));
}

/** A one-page context_* envelope holding `rows`. */
export const page = (rows, extra = {}) => Object.assign({ data: rows }, extra);

/** buildBundle over rows given inline; each section is one complete page. */
export function buildRows({ entities = [], actions = [], screens = [], structures = [], roles = [], info } = {}) {
  const full = rows => [ref('page.json', { data: rows, total: rows.length, truncated: false,
    pagination: { limit: 100, offset: 0, total: rows.length } })];
  return B.buildBundle({
    appInfo: ref('info.json', info || { assetKey: APP, name: 'App', revision: 3 }),
    screens: full(screens), actions: full(actions), entities: full(entities), structures: full(structures),
    roles: full(roles),
  });
}

export function entity(bundle, name) {
  for (const group of ['entities', 'enums', 'inheritedEntities', 'inheritedEnums']) {
    const hit = bundle[group].find(e => e.n === name);
    if (hit) return hit;
  }
  throw new Error(`no entity ${name}`);
}

export const attr = (e, name) => e.attrs.find(a => a.n === name);

/** The error a call throws (fails the test when it throws none). */
export function thrown(fn) {
  try { fn(); } catch (e) { return e; }
  throw new Error('expected an error');
}
