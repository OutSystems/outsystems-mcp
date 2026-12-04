// The page writes the AI counts and the stale window into HTML, so a bundle
// opened alone must carry whole numbers there. A string count would reach the
// page's innerHTML unescaped.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { B } from './helpers.mjs';

const bundleWithStats = stats => ({
  schema: 1,
  tenant: { id: 'a0000093-0000-4000-8000-000000000093' },
  envs: [],
  assets: [],
  ai: {
    status: 'complete', agents: [], connections: [], unlisted: [], coveredTypes: [],
    stats: { totalAgents: 0, totalConnections: 0, staleDays: 180, ...stats }
  }
});

test('a bundle with whole-number AI counts is accepted', () => {
  // Arrange
  const bundle = bundleWithStats({});
  // Act
  const loaded = B.loadBundleText(JSON.stringify(bundle), 'tenant-data.json');
  // Assert
  assert.equal(loaded.ai.stats.totalAgents, 0);
});

test('a markup string in a count is refused before it reaches the page', () => {
  // Arrange
  const bundle = bundleWithStats({ totalAgents: '<img src=x onerror=alert(1)>' });
  // Act and assert
  assert.throws(() => B.loadBundleText(JSON.stringify(bundle), 'tenant-data.json'), /ai\.stats\.totalAgents/);
});

test('a fractional stale window is refused', () => {
  // Arrange
  const bundle = bundleWithStats({ staleDays: 1.5 });
  // Act and assert
  assert.throws(() => B.loadBundleText(JSON.stringify(bundle), 'tenant-data.json'), /ai\.stats\.staleDays/);
});
