// viewer-pages.yml publishes the whole viewer/ folder to GitHub Pages, so a
// stray file (a fixture, a script, a note) would be served. This pins the
// exact list of published files; adding one means adding it here on purpose.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
const VIEWER = join(REPO, 'viewer');

const EXPECTED = [
  'outsystems-app-architecture/app.js',
  'outsystems-app-architecture/build.js',
  'outsystems-app-architecture/index.html',
  'outsystems-app-architecture/view.js',
  'outsystems-app-architecture/viewer.css',
  'outsystems-dependency-impact/bundle.js',
  'outsystems-dependency-impact/index.html',
  'outsystems-dependency-impact/report.js',
  'outsystems-dependency-impact/viewer.css',
  'outsystems-dependency-impact/viewer.js',
  'outsystems-tenant-architecture/build.js',
  'outsystems-tenant-architecture/index.html',
  'outsystems-tenant-architecture/render.js',
  'outsystems-tenant-architecture/style.css',
  'outsystems-tenant-architecture/viewer.css',
  'outsystems-tenant-architecture/viewer.js',
];

function listFiles(dir) {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? listFiles(path) : [relative(VIEWER, path).split('\\').join('/')];
  }).sort();
}

test('viewer/ publishes exactly the expected files', () => {
  // Arrange
  const expected = [...EXPECTED].sort();
  // Act
  const actual = listFiles(VIEWER);
  // Assert
  assert.deepEqual(actual, expected);
});

test('each viewer folder has an index.html entry page', () => {
  // Arrange
  const folders = readdirSync(VIEWER).filter(name => statSync(join(VIEWER, name)).isDirectory());
  // Act
  const missing = folders.filter(name => !EXPECTED.includes(`${name}/index.html`));
  // Assert
  assert.deepEqual(missing, []);
});
