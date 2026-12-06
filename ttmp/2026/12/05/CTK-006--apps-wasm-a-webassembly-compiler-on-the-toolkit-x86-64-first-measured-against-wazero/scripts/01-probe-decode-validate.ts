// 01-probe-decode-validate.ts — decode and validate every binary module of the wazero spec scripts and compare with
// what each script expects: `module` must be accepted, `assert_malformed`/`assert_invalid` refused with the script's
// message (after the v1 → v2 renames). Used to calibrate apps/wasm's decoder and validator before the spec runner
// existed; `npm run spec` (apps/wasm) checks the same and runs the modules too.
//
//   node <this file> v1 v2        (the app is found relative to this file: ../../../../../../apps/wasm)

import { readFileSync, readdirSync } from 'node:fs';
import { execSync } from 'node:child_process';

const app = new URL('../../../../../../apps/wasm/src/', import.meta.url);
const { decode } = await import(new URL('binary.ts', app).href);
const { validate } = await import(new URL('validate.ts', app).href);
const { WASM1, WASM2 } = await import(new URL('module.ts', app).href);

const root =
  (process.env.GOMODCACHE ?? execSync('go env GOMODCACHE').toString().trim()) +
  '/github.com/tetratelabs/wazero@v1.9.0/internal/integration_test/spectest';
const alias: Record<string, string> = {
  'invalid UTF-8 encoding': 'malformed UTF-8 encoding',
  'zero flag expected': 'zero byte expected',
  'invalid mutability': 'malformed mutability',
  'invalid section id': 'malformed section id',
  'invalid value type': 'malformed value type',
};
for (const v of process.argv.slice(2)) {
  const dir = `${root}/${v}/testdata`;
  const features = v === 'v1' ? WASM1 : WASM2;
  let ok = 0,
    bad = 0;
  for (const f of readdirSync(dir).filter(f => f.endsWith('.json') && !f.startsWith('simd'))) {
    const s = JSON.parse(readFileSync(`${dir}/${f}`, 'utf8'));
    for (const c of s.commands) {
      const kind =
        c.type === 'module' ? 'ok' : c.type === 'assert_malformed' ? 'malformed' : c.type === 'assert_invalid' ? 'invalid' : null;
      if (!kind || c.module_type === 'text') continue;
      let got = 'ok';
      try {
        validate(decode(readFileSync(`${dir}/${c.filename}`), { features }), features);
      } catch (e: any) {
        got = (e.kind ?? 'error') + ': ' + e.message;
        if (!e.kind) got += '\n' + e.stack;
      }
      const exp = kind === 'ok' ? 'ok' : kind + ': ' + (alias[c.text] ?? c.text);
      if (got === exp || (kind !== 'ok' && got.startsWith(exp))) ok++;
      else {
        bad++;
        console.log(`${f}:${c.line} ${c.filename} expected ${exp} got ${got}`);
      }
    }
  }
  console.log(v, 'ok', ok, 'bad', bad);
}
