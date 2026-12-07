"use strict";
// Lets `node --test tests/viewer/outsystems-app-architecture` run every
// *.test.mjs here: Node 22 and later take a directory argument as a module
// and load this file. (Node 20 searches the directory for test files itself
// and never loads this one, so each file still runs once.)
const fs = require("node:fs");
for (const name of fs.readdirSync(__dirname).filter((f) => f.endsWith(".test.mjs")).sort()) {
  require("./" + name);
}
