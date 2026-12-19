// cli.ts — courier from the command line.
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { basename, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { compile } from '@go-go-golems/ctk-wasm';
import { assemble, sum, tree } from '../examples/programs.ts';
import { Home, engines, persistent, planStops, serve } from './index.ts';
import type { StopPlan } from './index.ts';
import { attach, connect } from './channel.ts';

const USAGE = `courier describe PROGRAM
    where PROGRAM can stop, and what each stop keeps
courier run PROGRAM [ENTRY [ARGUMENT…]] [options]
    run it as a process; it moves from node to node and its output appears here
    --node NAME=COMMAND   a node: a shell command that runs "courier node" somewhere (default: two on this machine)
    --every K             move it on after every K requests (default 1; 0: never)
    --file GUEST=HOST     a file the process can open
    --journal FILE        keep every decision; the same command continues where the journal ends
courier node [--engine ${Object.keys(engines).join('|')}]
    a node that talks on its standard input and output
PROGRAM is a .wat or .wasm file whose imports are requests, or one of the examples sum and tree.`;

async function load(name: string): Promise<StopPlan> {
  if (name === 'sum') return planStops(sum());
  if (name === 'tree') return planStops(tree());
  if (!existsSync(name)) throw new Error(`no file ${name}`);
  if (name.endsWith('.wat')) return planStops(await assemble(basename(name), readFileSync(name, 'utf8')));
  return planStops(compile(readFileSync(name), undefined, { importsThrow: false }));
}
const pair = (what: string) => (text: string): [string, string] => {
  const at = text.indexOf('=');
  if (at < 1) throw new Error(`--${what} NAME=VALUE, not ${text}`);
  return [text.slice(0, at), text.slice(at + 1)];
};

async function run(args: string[]): Promise<number> {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: {
    node: { type: 'string', multiple: true }, every: { type: 'string', default: '1' }, file: { type: 'string', multiple: true, default: [] }, journal: { type: 'string' },
  } });
  const [name, given, ...rest] = positionals;
  if (!name) throw new Error(USAGE);
  const plan = await load(name);
  const { entries } = plan.describe();
  const entry = given === undefined ? entries[0] : entries.find(e => e.name === given);
  if (!entry) throw new Error(`${name} has no export ${given ?? ''}: it has ${entries.map(e => e.name).join(', ')}`);
  const self = `${JSON.stringify(process.execPath)} --conditions=ctk-source ${JSON.stringify(fileURLToPath(import.meta.url))} node`;
  const nodes = new Map(values.node?.map(pair('node')) ?? [['native', `${self} --engine native`], ['web', `${self} --engine web`]]);
  const names = [...nodes.keys()], every = Number(values.every), alive = new Set(names);
  const files = Object.fromEntries(values.file.map(pair('file')).map(([guest, host]) => [guest, new Uint8Array(readFileSync(host))]));
  const place = (_: string, n: number) => {
    const to = every && n % every === 0 ? names[(n / every) % names.length] : undefined;
    return to !== undefined && alive.has(to) ? to : undefined;
  };
  const home = values.journal ? Home.open(values.journal, { files, place }) : new Home({ files, place });
  const id = relative('.', name) || name;
  const info = () => home.describe().find(p => p.process === id)!;
  if (!home.describe().some(p => p.process === id))
    home.spawn({ process: id, program: plan.text, entry: entry.name, args: entry.params.map((t, i) => t === 'i64' ? BigInt(rest[i] ?? 0) : Number(rest[i] ?? 0)), node: names[0] });
  else if (info().state === 'running') home.recover(id, names[0]); // the worker the journal knows ended with that run

  let shown = 0;
  const show = () => {
    const { output } = info();
    process.stdout.write(output.slice(shown));
    shown = output.length;
  };
  const children = names.map(node => {
    const child = spawn('sh', ['-c', nodes.get(node)!], { stdio: ['pipe', 'pipe', 'inherit'] });
    child.stdin.on('error', () => {}); // its end is seen below
    attach(home, node, child.stdout, child.stdin);
    child.on('exit', () => {
      alive.delete(node);
      const { state, node: at } = info();
      if (state === 'done' || at !== node) return;
      const [next] = alive;
      console.error(`${node} is gone${next ? `: ${id} goes on at ${next}` : ', and no node is left'}`);
      if (next && state === 'running') home.recover(id, next);
      else if (next) home.offer(node, id, next);
    });
    return child;
  });
  while (info().state !== 'done' && alive.size) {
    await new Promise(done => setTimeout(done, 20));
    show();
  }
  show();
  for (const child of children) child.stdin.end();
  home.close();
  const { state, results, trap, n, generation } = info();
  console.error(`${id}: ${trap ? `trapped: ${trap}` : state === 'done' ? `returned ${results!.length ? results!.join(', ') : 'nothing'}` : 'unfinished'} after ${n} requests and ${generation - 1} moves`);
  return state === 'done' && !trap ? 0 : 1;
}

async function main([command, ...args]: string[]): Promise<number> {
  switch (command) {
    case 'describe': {
      if (!args[0]) throw new Error(USAGE);
      const plan = await load(args[0]);
      const { values } = plan.lower();
      console.log(`${plan.help()}\n${values.before} values, ${values.after} able to stop`);
      return 0;
    }
    case 'run': return run(args);
    case 'node': {
      const { values } = parseArgs({ args, options: { engine: { type: 'string', default: 'native' } } });
      const open = engines[values.engine];
      if (!open) throw new Error(`no engine ${values.engine}: ${Object.keys(engines).join(', ')}`);
      const where = `${values.engine} on ${process.arch}`;
      let listening = true;
      process.stdin.on('end', () => (listening = false));
      // the channel is a pipe: it loses nothing, so a question is repeated only to find out that it has closed
      await serve(persistent(connect(process.stdin, process.stdout), 30_000), { open, worker: randomUUID(), more: () => listening, idle: 10, log: line => console.error(`  ${where}: ${line}`) })
        .catch(e => { if (listening || !/closed the channel/.test((e as Error).message)) throw e; });
      return 0;
    }
  }
  console.error(USAGE);
  return 2;
}

main(process.argv.slice(2)).then(code => (process.exitCode = code), e => {
  console.error((e as Error).message);
  process.exitCode = 2;
});
