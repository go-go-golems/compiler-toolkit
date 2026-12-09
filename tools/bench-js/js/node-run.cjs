// node-run.cjs — the node builds of a JS workload (../js.ts): `node [V8 flags] node-run.cjs PROGRAM.js` runs the program
// as apps/js's capture does (src/driver.cjs): compiled as the body of a function without parameters, as node compiles
// a CommonJS module, and called with an undefined receiver; an uncaught exception is printed as `uncaught <value>`. On
// standard error `run_ns <ns>`: the time of the compilation and the run, without node's own startup.
'use strict';
const fs = require('node:fs');
const vm = require('node:vm');
const file = process.argv[2];
const source = fs.readFileSync(file, 'utf8');
const t0 = process.hrtime.bigint();
try {
  vm.compileFunction(source, [], { filename: file }).call(undefined);
} catch (e) {
  process.stdout.write(`uncaught ${String(e)}\n`);
}
process.stderr.write(`run_ns ${process.hrtime.bigint() - t0}\n`);
