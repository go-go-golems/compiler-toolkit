// 11-readme-blocks.mjs — regenerates (or, with --check, verifies) the blocks of apps/typed/README.md that show output or
// code, so that every one is what a real run prints or what a real file holds.
//
//   node 11-readme-blocks.mjs <apps/typed> [--check] [--quick]
//
// Markers in the README, each followed by its generated content and a closing marker:
//
//   <!-- run: ARGS [| FILTER]… -->     the CLI (node --conditions=ctk-source src/cli.ts ARGS, which is what
//   …                                   `npm run typed --` runs), shown as `$ typed ARGS` and its output
//   <!-- /run -->
//   <!-- sh: COMMAND [| FILTER]… -->   a shell command run in apps/typed (`slow` before the colon: skipped by --quick)
//   <!-- /sh -->
//   <!-- code: FILE /REGEX/ N -->      N lines of FILE from the first line matching REGEX, labelled with FILE
//   <!-- /code -->
//
// FILTERs apply to the output in order: `lines A-B` (1-based, inclusive), `from REGEX N` (N lines from the first line
// matching REGEX), `grep REGEX`, `drop REGEX`.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [app, ...flags] = process.argv.slice(2);
if (!app) throw new Error('usage: 11-readme-blocks.mjs <apps/typed> [--check] [--quick]');
const check = flags.includes('--check'),
  quick = flags.includes('--quick');
const readmePath = join(app, 'README.md');
const readme = readFileSync(readmePath, 'utf8');

const filter = (text, filters) => {
  let lines = text.replace(/\n+$/, '').split('\n');
  for (const f of filters) {
    const [, op, arg] = /^(\w+)\s+(.*)$/.exec(f.trim()) ?? [];
    if (op === 'lines') {
      const [a, b] = arg.split('-').map(Number);
      lines = lines.slice(a - 1, b);
    } else if (op === 'from') {
      const [, re, n] = /^(.*) (\d+)$/.exec(arg);
      const at = lines.findIndex(l => new RegExp(re).test(l));
      lines = at < 0 ? [] : lines.slice(at, at + +n);
    } else if (op === 'grep') lines = lines.filter(l => new RegExp(arg).test(l));
    else if (op === 'drop') lines = lines.filter(l => !new RegExp(arg).test(l));
    else throw new Error(`unknown filter '${f}'`);
  }
  return lines.join('\n');
};
const fence = (lang, body) => '```' + lang + '\n' + body + '\n```';

let stale = 0;
const out = readme.replace(
  /<!-- (run|sh|slow sh|code): (.*?) -->\n([\s\S]*?)<!-- \/(run|sh|code) -->/g,
  (whole, kind, spec, old) => {
    let body;
    if (kind === 'code') {
      const [, file, re, n] = /^(\S+) \/(.*)\/ (\d+)$/.exec(spec) ?? [];
      if (!file) throw new Error(`bad code marker: ${spec}`);
      const lines = readFileSync(join(app, file), 'utf8').split('\n');
      const at = lines.findIndex(l => new RegExp(re).test(l));
      if (at < 0) throw new Error(`${file}: no line matches /${re}/`);
      body = `\`${file}\`:\n\n` + fence('ts', lines.slice(at, at + +n).join('\n'));
    } else {
      if (kind === 'slow sh' && quick) return whole;
      const [cmd, ...filters] = spec.split(' | ');
      // what the command prints, stdout then stderr (a compile error, the -o message), whatever its exit status
      const r =
        kind === 'run'
          ? spawnSync('node', ['--conditions=ctk-source', 'src/cli.ts', ...cmd.match(/"[^"]*"|\S+/g).map(a => a.replace(/^"|"$/g, ''))], {
              cwd: app,
              encoding: 'utf8',
            })
          : spawnSync('/bin/bash', ['-c', cmd], { cwd: app, encoding: 'utf8' });
      const text = (r.stdout ?? '') + (r.stderr ?? '');
      const note = filters.length ? `   # excerpt: ${filters.join(', ')}` : '';
      body = fence('text', `$ ${kind === 'run' ? 'typed ' : ''}${cmd}${note}\n${filter(text, filters)}`);
    }
    const next = `<!-- ${kind}: ${spec} -->\n${body}\n<!-- /${kind === 'slow sh' ? 'sh' : kind} -->`;
    if (next !== whole) {
      stale++;
      if (check) console.log(`stale: ${kind}: ${spec}`);
    }
    return next;
  },
);
if (check) {
  console.log(stale ? `${stale} blocks are stale` : 'every block is current');
  process.exitCode = stale ? 1 : 0;
} else {
  writeFileSync(readmePath, out);
  console.log(`${stale} blocks rewritten`);
}
