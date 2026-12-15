import { readSync } from 'node:fs';
import { isatty } from 'node:tty';
import type { DebugStop } from './world/debugger.ts';
import { printer } from './world/printer.ts';
import { Repl } from './world/repl.ts';

const repl = new Repl();
const { session } = repl;
const output = printer(session.world);
const interactive = isatty(0) || process.argv.includes('--interactive');

// One buffered reader owns stdin. An outer REPL submission can synchronously
// request more input for a live stop, without consuming the following command.
const buffer = Buffer.alloc(Buffer.poolSize);
let begin = 0, end = 0;
function line(prompt: string) {
  if (interactive) process.stdout.write(prompt);
  const chunks: Buffer[] = [];
  for (;;) {
    if (begin === end) {
      begin = 0;
      end = readSync(0, buffer, 0, buffer.length, null);
      if (!end) return chunks.length ? Buffer.concat(chunks).toString() : undefined;
    }
    const pos = buffer.subarray(begin, end).indexOf(10);
    if (pos >= 0) {
      chunks.push(buffer.subarray(begin, begin + pos));
      begin += pos + 1;
      return Buffer.concat(chunks).toString().replace(/\r$/, '');
    }
    chunks.push(Buffer.from(buffer.subarray(begin, end)));
    begin = end;
  }
}

function debug(stop: DebugStop) {
  const actions = stop.restarts(), frames = stop.frames();
  const show = (values: bigint[]) => {
    for (const word of values) console.log(output.print(word, 'escape'));
  };
  console.log(stop.type + ' ' + stop.report());
  for (const action of actions) console.log('[' + action.id + '] ' + action.name + '  ' + action.report());
  console.log(':stack   :locals ID   :eval FORM   :invoke ID [FORMS]   :interactive ID   :abort');
  for (;;) {
    const input = line('debug> ');
    if (input === undefined) return;
    const [op, id = '0', ...args] = input.trim().split(/\s+/);
    try {
      switch (op) {
        case ':abort': return;
        case ':stack':
          for (const f of frames.describe()) console.log('[' + f.id + '] ' + f.name + '  ' + f.file + ':' + f.start);
          break;
        case ':locals': {
          const f = frames.get(id).describe();
          for (const a of f.args) console.log('arg ' + a.name + ' = ' + a.value);
          for (const a of f.locals) console.log(a.kind + ' ' + a.name + ' = ' + a.value);
          break;
        }
        case ':eval': show(stop.evaluate(input.trim().slice(op.length))); break;
        case ':invoke': {
          const action = actions.get(id);
          const source = args.length ? input.trim().replace(/^:invoke\s+\S+\s+/, '') : '';
          show(action.invoke(...stop.evaluate('(values ' + source + ')')));
          break;
        }
        case ':interactive': show(actions.get(id).interactive()); break;
        default: console.log('Unknown debugger command');
      }
    } catch (error) {
      // A successful nonlocal transfer crosses this loop without returning.
      if (!(error instanceof Error)) throw error;
      console.error(error.message);
    }
  }
}

session.output((text, channel) => {
  (channel === 'error' ? process.stderr : process.stdout).write(text);
});
if (interactive) session.debug(debug).prompt(line);
try {
  for (;;) {
    const input = line(repl.incomplete ? '      ' : session.world.current.name + '> ');
    if (input === undefined) break;
    try { repl.submit(input, text => console.log(text)); }
    catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      if (!interactive) process.exitCode = 1;
    }
  }
  if (repl.incomplete) {
    console.error('incomplete form at end of input');
    process.exitCode = 1;
  }
} finally { session.close(); }
