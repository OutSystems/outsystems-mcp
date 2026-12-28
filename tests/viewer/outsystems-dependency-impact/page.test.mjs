// The page's own files: it loads nothing but them, and nothing is sent
// anywhere. These are static checks; the browser check is done by hand
// (see the PR that added the viewer).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { viewerFile } from './support.mjs';

const VIEWER_DIR = fileURLToPath(new URL('../../../viewer/outsystems-dependency-impact/', import.meta.url));

test('the viewer folder holds only the page and its own scripts and stylesheet', () => {
  assert.deepEqual(readdirSync(VIEWER_DIR).sort(),
    ['bundle.js', 'index.html', 'report.js', 'viewer.css', 'viewer.js']);
});

test('index.html loads only its own files, under a policy that allows nothing else', () => {
  const html = viewerFile('index.html');
  const csp = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1];
  assert.equal(csp, "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; " +
                    "connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'");
  assert.ok(html.includes('<meta name="referrer" content="no-referrer" />'));
  const srcs = [...html.matchAll(/\s(?:src|href)="([^"]*)"/g)].map(m => m[1]);
  assert.deepEqual(srcs, ['data:,', 'viewer.css', 'bundle.js', 'report.js', 'viewer.js']);
  assert.ok(!/<script>/.test(html), 'no inline script (the policy would block it)');
});

test('no page file names a remote address or an analytics service', () => {
  for (const name of ['index.html', 'viewer.css', 'bundle.js', 'report.js', 'viewer.js']) {
    const text = viewerFile(name);
    assert.ok(!/https?:\/\//i.test(text), `${name} names a remote URL`);
    assert.ok(!/@import|fonts\.googleapis|gtag|analytics|sendBeacon|XMLHttpRequest|WebSocket/i.test(text),
      `${name} loads or sends something`);
  }
  // The one fetch reads the page's own stylesheet for the saved file.
  const fetches = viewerFile('viewer.js').match(/fetch\([^)]*\)/g) || [];
  assert.deepEqual(fetches, ['fetch(link.href)']);
});
