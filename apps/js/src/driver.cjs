// driver.cjs — what the capture runs under node (capture.ts): `node --allow-natives-syntax --print-bytecode driver.cjs`
// with CTK_PROGRAM (the program's path) and CTK_OUT (a file for what the program writes to stdout) in the environment.
//
// The program is compiled as the body of a function without parameters, as node compiles a CommonJS module: its
// top-level declarations are that function's locals, so every function the program defines is made by a CreateClosure
// bytecode the listing shows. %DebugPrint makes V8 print the function's SharedFunctionInfo address, which is how the
// importer finds the program's own listing among those of node's internal code. V8 prints to the process's stdout, so
// the program's own writes to stdout go to CTK_OUT instead: the two never mix. An exception the program does not catch
// ends it, as in node, and is printed to its output as `uncaught <the value as a string>`: the interpreter's harness
// (runtime.ts, runMain) does the same, so a program that ends by throwing is compared like any other.
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(process.env.CTK_PROGRAM, 'utf8');
const out = fs.openSync(process.env.CTK_OUT, 'w');
process.stdout.write = chunk => (fs.writeSync(out, typeof chunk === 'string' ? chunk : Buffer.from(chunk)), true);
// A program whose first line is `// ctk-js: block-coverage` is captured with V8's block coverage on, as node turns it on
// for its own coverage tools: functions compiled from then on count the blocks they run (the IncBlockCounter bytecode).
if (/^\/\/ ctk-js: block-coverage\b/.test(source)) {
  const session = new (require('node:inspector').Session)();
  session.connect();
  session.post('Profiler.enable');
  session.post('Profiler.startPreciseCoverage', { callCount: true, detailed: true });
}
const main = vm.compileFunction(source, [], { filename: process.env.CTK_PROGRAM });
%DebugPrint(main);
try {
  main.call(undefined);
} catch (e) {
  process.stdout.write(`uncaught ${String(e)}\n`);
}
