#!/usr/bin/env -S node --conditions=ctk-source --stack-size=4000
// Answers of a goal, one on each line. Without a goal it reads goals from the terminal, one on each line.
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { parseArgs } from 'node:util';
import { prolog } from '../src/index.ts';

const usage = 'usage: prolog.mjs FILE [GOAL] [--engine mid|wasm|native|rv32] [--limit N] [--plan standard|none]';
const stop = message => { console.error(message); process.exit(1); };
const string = value => ({ type: 'string', default: value });
let args;
try { args = parseArgs({ allowPositionals: true, options: { engine: string('wasm'), limit: string('1000'), plan: string('standard') } }); } catch (e) { stop(`${e.message}\n${usage}`); }
const { values: { engine, limit, plan }, positionals: [file, goal, ...rest] } = args, most = Number(limit);
if (!file || rest.length || !(most > 0) || plan !== 'standard' && plan !== 'none') stop(usage);

/** Does what the program has written end in the middle of a line? An answer begins a new one. */
let open = false;
const write = text => { process.stdout.write(text); if (text) open = !text.endsWith('\n'); };
const fresh = () => { if (open) process.stdout.write('\n'); open = false; };
let program;
try {
  program = prolog.open(readFileSync(file, 'utf8'), {
    engine: engine === 'rv32' ? (await import('../src/rv32.ts')).rv32 : engine, plan: plan === 'none' ? false : undefined, write,
  });
} catch (e) { stop(`${file}: ${e.message}`); }

/** Print the answers. `...` stands for the ones behind the limit. False after an error. */
function ask(goal) {
  let n = 0;
  try {
    for (const answer of program.query(goal)) {
      fresh();
      console.log(String(answer));
      if (++n === most) { console.log('...'); return true; }
    }
    fresh();
    if (!n) console.log('no');
    return true;
  } catch (e) { fresh(); console.error(`goal: ${e.message}`); return false; }
}

if (goal !== undefined) process.exitCode = ask(goal) ? 0 : 1;
else {
  const lines = createInterface({ input: process.stdin, output: process.stdin.isTTY ? process.stdout : undefined, prompt: '?- ' }), prompt = () => { if (process.stdin.isTTY) lines.prompt(); };
  prompt();
  for await (const line of lines) {
    if (/^\s*[^\s%]/.test(line)) ask(line);
    prompt();
  }
}
