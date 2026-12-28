// Lets `node --test tests/viewer/outsystems-tenant-architecture` run this
// folder's tests on every Node version. Node 20 searches a folder it is
// given for *.test.mjs files and never runs this one. Node 22 and later
// take the folder as a module to run instead, which loads this file, and
// it loads each *.test.mjs file here in turn.
'use strict';
const { readdirSync } = require('node:fs');
const { join } = require('node:path');
const { pathToFileURL } = require('node:url');

(async () => {
  for (const name of readdirSync(__dirname).filter(n => n.endsWith('.test.mjs')).sort()) {
    await import(pathToFileURL(join(__dirname, name)).href);
  }
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
