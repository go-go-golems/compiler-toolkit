import { createInterface } from 'node:readline';
import { Repl } from './world/repl.ts';

const repl = new Repl();
const lines = createInterface({ input: process.stdin, output: process.stdout });
function prompt() {
  if (process.stdin.isTTY) {
    lines.setPrompt(repl.incomplete ? '      ' : repl.session.world.current.name + '> ');
    lines.prompt();
  }
}
prompt();
for await (const line of lines) {
  try {
    repl.submit(line, text => console.log(text));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    if (!process.stdin.isTTY) process.exitCode = 1;
  }
  prompt();
}
if (repl.incomplete) {
  console.error('incomplete form at end of input');
  process.exitCode = 1;
}
