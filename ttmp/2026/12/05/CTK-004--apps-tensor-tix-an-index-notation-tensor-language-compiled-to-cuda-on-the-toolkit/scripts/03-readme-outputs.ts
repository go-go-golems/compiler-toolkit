// CTK-004 script 03: regenerate, or check, the output blocks and code excerpts of apps/tensor/README.md, so every
// output the README shows comes from a real run and every excerpt is the file's current text.
//
//   node 03-readme-outputs.ts            check: exit 1 and name each block that is not current
//   node 03-readme-outputs.ts --write    rewrite the blocks in place
//   add --gpu to also run the blocks that need the GPU machine (CUDA_REMOTE_HOST); without it they are left as is
//   add --only TEXT to run only the blocks whose command or excerpt contains TEXT
//
// Markers (HTML comments, which GitHub does not render), each directly above a fenced block:
//   <!-- output: CMD -->        the block is "$ CMD" and what CMD prints (bash, in apps/tensor; add 2>&1 for stderr)
//   <!-- output gpu: CMD -->    the same, run only with --gpu
//   <!-- excerpt: FILE /START/ /END/ -->   FILE's lines (FILE relative to apps/tensor) from the first line matching
//                               START through the next line matching END
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const app = fileURLToPath(new URL('../../../../../../apps/tensor/', import.meta.url));
const readme = app + 'README.md';
const write = process.argv.includes('--write'),
  gpu = process.argv.includes('--gpu');
const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1] : undefined;

function run(command: string): string {
  try {
    return execFileSync('bash', ['-c', command], { cwd: app, encoding: 'utf8', maxBuffer: 1 << 26 });
  } catch (error) {
    // a command that fails on purpose (a syntax error) still prints what the README shows
    const e = error as { stdout?: string; status?: number };
    if (typeof e.stdout === 'string') return e.stdout;
    throw error;
  }
}
function excerpt(spec: string): string {
  const m = /^(\S+) \/(.*?)\/ \/(.*)\/$/.exec(spec);
  if (!m) throw Error(`bad excerpt marker: ${spec}`);
  const [, file, start, end] = m;
  const lines = readFileSync(app + file, 'utf8').split('\n');
  const from = lines.findIndex(l => new RegExp(start).test(l));
  if (from < 0) throw Error(`${file}: no line matches /${start}/`);
  const to = lines.findIndex((l, i) => i >= from && new RegExp(end).test(l));
  if (to < 0) throw Error(`${file}: no line after ${from + 1} matches /${end}/`);
  return lines.slice(from, to + 1).join('\n');
}

const text = readFileSync(readme, 'utf8');
// the block's body runs to the first line that is only ``` (an empty body included)
const marker = /<!-- (output gpu|output|excerpt): (.*?) -->\n(```[\w+-]*)\n((?:(?!```\n)[^\n]*\n)*?)```$/gm;
let stale = 0,
  blocks = 0;
const out = text.replace(marker, (whole, kind: string, spec: string, fence: string, lines: string) => {
  blocks++;
  const body = lines.replace(/\n$/, '');
  if ((kind === 'output gpu' && !gpu) || (only !== undefined && !spec.includes(only))) return whole;
  const fresh =
    kind === 'excerpt' ? excerpt(spec) : `$ ${spec}\n${run(spec).replace(/\s+$/, '')}`;
  if (fresh !== body) {
    stale++;
    const a = body.split('\n'),
      b = fresh.split('\n');
    const i = a.findIndex((l, k) => l !== b[k]);
    console.log(`${kind} ${spec}\n  first difference at line ${i + 1}: ${JSON.stringify(a[i])} -> ${JSON.stringify(b[i])}`);
  }
  return `<!-- ${kind}: ${spec} -->\n${fence}\n${fresh}\n\`\`\``;
});
if (write) writeFileSync(readme, out);
console.log(`${blocks} blocks, ${stale} ${write ? 'rewritten' : 'not current'}${gpu ? '' : ' (GPU blocks not run)'}`);
if (stale && !write) process.exitCode = 1;
