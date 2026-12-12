// node-script.ts — test262.ts's `node` reference column: the program on stdin as a classic script (vm.Script,
// runInThisContext), in this process; `compile` only compiles it. An uncaught exception ends the process with status
// 1 and the line `uncaught <constructor name>: <String(e)>` on stderr, as apps/qjs's qjs-main.c reports one. No
// imports but node's, so that a process per test starts quickly.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const report = (e: unknown): never => {
  let name = 'value',
    s = '?';
  try {
    const c = (e as { constructor?: { name?: unknown } })?.constructor?.name;
    if (typeof c === 'string') name = c;
    s = String(e);
  } catch {}
  process.stderr.write(`uncaught ${name}: ${s}\n`);
  process.exit(1);
};
process.on('uncaughtException', report);
try {
  const script = new vm.Script(readFileSync(0, 'utf8'), { filename: 'test.js' });
  if (process.argv[2] !== 'compile') script.runInThisContext();
} catch (e) {
  report(e);
}
