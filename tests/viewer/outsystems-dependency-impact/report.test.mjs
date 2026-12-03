// report.js: the render code and the self-contained HTML file the viewer's
// "Save as HTML" button downloads. The render itself is compared with the
// former template's output in a browser; these tests hold the parts that do
// not need one.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { R, fx, build, coreRecord, uiRecord, LIB_CORE, OS_UI } from './support.mjs';

const payloadOf = (html) => {
  const m = html.match(/const IMPACT_DATA = (\{.*?\});\n/s);
  assert.ok(m, 'IMPACT_DATA not injected');
  return m[1];
};
const inlineScript = html => html.match(/<script>\n([\s\S]*?)\n {2}<\/script>/)[1];

test('the saved HTML escapes the data so no asset name can end the script', () => {
  const status = fx('status-deletion-inventory-core.json');
  status.report.impactedAssets[0].name = 'Evil </script><b>x <!--<script> y';
  const b = build({ [LIB_CORE]: { launch: fx('launch-deletion-inventory-core.json'), result: status } });
  const html = R.standaloneHtml(b, 'body { color: red }');
  assert.ok(html.includes('Evil \\u003c/script>'));
  assert.ok(!html.includes('Evil </script>'));
  // "<!--<script" inside the inline script would put the HTML parser into
  // its double-escaped state and blank the page; no literal "<" survives.
  const payload = payloadOf(html);
  assert.ok(!payload.includes('<'));
  assert.ok(JSON.parse(payload).byTarget[LIB_CORE].users[0].n.endsWith('<!--<script> y'));
});

test('the saved HTML carries the bundle unchanged, non-ASCII included', () => {
  const b = build({ [LIB_CORE]: coreRecord(), [OS_UI]: uiRecord() });
  b.byTarget[LIB_CORE].n = 'Biblioteca de Inventário ✓ 📦';
  const payload = payloadOf(R.standaloneHtml(b, ''));
  assert.ok(/^[\x00-\x7f]*$/.test(payload), 'payload is ASCII');
  assert.deepEqual(JSON.parse(payload), b);
});

test('the saved HTML loads nothing and its script compiles', () => {
  const b = build({ [LIB_CORE]: coreRecord() });
  const html = R.standaloneHtml(b, '.x { color: red } </style><script>alert(1)</script>');
  assert.ok(html.startsWith('<!DOCTYPE html>'));
  assert.ok(html.includes("content=\"default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; " +
                          "img-src data:; base-uri 'none'; form-action 'none'\""));
  assert.ok(!/(src|href)=["']?(https?:)?\/\//i.test(html), 'no remote resource');
  assert.ok(!html.includes('</style><script>alert'), 'the stylesheet cannot close its own tag');
  // The stylesheet ends at the one real </style>; what it holds is text.
  assert.equal((html.match(/<\/style/gi) || []).length, 1);
  const outsideStyle = html.replace(/<style>[\s\S]*?<\/style>/i, '');
  assert.equal((outsideStyle.match(/<script>/g) || []).length, 1);
  new vm.Script(inlineScript(html));   // throws on a syntax error
  assert.ok(html.includes(`viewer v${R.VIEWER_VERSION}`));
});

test('a foreign or partial bundle is not rendered', () => {
  // build.py's cached mode answered STALE for these; the page refuses them.
  for (const foreign of [null, {}, { tenant: {}, byTarget: {} }, { tenant: {}, byTarget: {}, stats: { targetCount: '1' } }]) {
    assert.equal(R.isRenderable(foreign), false, JSON.stringify(foreign));
    assert.throws(() => R.standaloneHtml(foreign, ''), /not a dependency-impact bundle/);
  }
  assert.equal(R.isRenderable(build({ [LIB_CORE]: coreRecord() })), true);
});

test('the render keeps the wording the old template showed', () => {
  const src = R.renderImpactReport.toString();
  assert.ok(src.includes('showing ${t.shown} of ${t.total}'));   // table header wording
  // An older bundle without the certainty fields reads as a floor, not exact.
  assert.ok(src.includes("S.edgeCountIsLowerBound !== false ? '≥'"));
  assert.ok(src.includes('t.totalKnown !== true'));
  // Target rows and sortable headers work from the keyboard (moved here from
  // tenant-architecture's test_every_page_control_works_from_the_keyboard).
  assert.ok(src.includes("row.setAttribute('role', 'button')"));
  assert.ok(src.includes('aria-sort'));
  // Self-contained: the saved file carries this source and nothing else.
  for (const outside of ['DependencyImpactBundle', 'DependencyImpactViewer', 'require(', 'fetch(', 'import(']) {
    assert.ok(!src.includes(outside), outside);
  }
});

test('the saved file is named by the scan date', () => {
  assert.equal(R.savedFileName({ tenant: { scannedAt: 1_800_000_000 } }), 'dependency-impact-2027-01-15.html');
  assert.equal(R.savedFileName({ tenant: {} }), 'dependency-impact-report.html');
});
