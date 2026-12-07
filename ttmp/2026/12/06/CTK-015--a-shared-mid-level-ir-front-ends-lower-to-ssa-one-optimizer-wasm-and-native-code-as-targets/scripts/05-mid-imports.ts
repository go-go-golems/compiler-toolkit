// 05-mid-imports.ts — phase 1's import rewrite: after the `git mv`s of a3b80b4, point every import of a moved file at
// its new place. Run from the repository root, with the files to rewrite as arguments (or none: every .ts file under
// apps/wasm, apps/c, tools/bench and packages/mid):
//
//   node ttmp/2026/12/06/CTK-015--*/scripts/05-mid-imports.ts [--dry] [FILE…]
//
// - A file outside packages/mid that imports a moved file imports `@go-go-golems/ctk-mid` instead; all such imports of
//   one file merge into one value import and one type import (a namespace import `* as S` stays its own statement).
// - A moved file that imports another moved file gets the relative path to its new place.
// - A moved file that imports a file which did not move is reported: mid must not import apps/wasm (fixed by hand).
// - An import from `@go-go-golems/ctk-wasm` (apps/c) is split: the names now exported by mid go to ctk-mid.
// Dynamic imports and `export … from` are only reported, for a hand edit.

import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

const ROOT = process.cwd();
const MOVES: Record<string, string> = {
  'apps/wasm/src/ir.ts': 'packages/mid/src/ir.ts',
  'apps/wasm/src/numeric.ts': 'packages/mid/src/numeric.ts',
  'apps/wasm/src/simd.ts': 'packages/mid/src/simd.ts',
  'apps/wasm/src/opcodes.ts': 'packages/mid/src/opcodes.ts',
  'apps/wasm/src/module.ts': 'packages/mid/src/module.ts',
  'apps/wasm/src/opt/checks.ts': 'packages/mid/src/opt/checks.ts',
  'apps/wasm/src/opt/clone.ts': 'packages/mid/src/opt/clone.ts',
  'apps/wasm/src/opt/ranges.ts': 'packages/mid/src/opt/ranges.ts',
  'apps/wasm/src/opt/unroll.ts': 'packages/mid/src/opt/unroll.ts',
  'apps/wasm/src/opt/vectorize.ts': 'packages/mid/src/opt/vectorize.ts',
  'apps/wasm/src/rv32/inline.ts': 'packages/mid/src/opt/inline.ts',
  'apps/wasm/src/rv32/retdup.ts': 'packages/mid/src/opt/retdup.ts',
  'apps/wasm/src/backend/legalize.ts': 'packages/mid/src/legalize.ts',
  'apps/wasm/src/opt/index.ts': 'packages/mid/src/index.ts',
  'apps/wasm/test/numeric.test.ts': 'packages/mid/test/numeric.test.ts',
};
const PKG = '@go-go-golems/ctk-mid';
const abs = (p: string) => resolve(ROOT, p);
const oldToNew = new Map(Object.entries(MOVES).map(([o, n]) => [abs(o), abs(n)]));
const newToOld = new Map([...oldToNew].map(([o, n]) => [n, o]));
const inMid = (f: string) => f.startsWith(abs('packages/mid') + '/');

/** the names mid exports: every top-level export of a moved file, plus what phase 1 adds by hand */
const MID_NAMES = new Set<string>(['ModuleMeta', 'MidRuntime', 'MidMemory', 'MidTable', 'MidGlobal', 'SsaBuilder', 'constOf']);
for (const n of oldToNew.values()) {
  if (n.endsWith('index.ts') || n.includes('/test/')) continue;
  const src = readFileSync(n, 'utf8');
  for (const m of src.matchAll(/^export (?:declare )?(?:const|function|class|type|interface|let|abstract class) ([A-Za-z0-9_$]+)/gm)) MID_NAMES.add(m[1]);
}

interface Item {
  name: string;
  alias?: string;
  type: boolean;
}
const parseItems = (list: string, allType: boolean): Item[] =>
  list
    .split(',')
    .map(s => s.trim())
    .filter(Boolean)
    .map(s => {
      const m = s.match(/^(type\s+)?([A-Za-z0-9_$]+)(?:\s+as\s+([A-Za-z0-9_$]+))?$/);
      if (!m) throw new Error(`cannot parse import item "${s}"`);
      return { name: m[2], alias: m[3], type: allType || !!m[1] };
    });
const itemText = (i: Item) => (i.alias ? `${i.name} as ${i.alias}` : i.name);

function rewrite(file: string, dry: boolean): void {
  const src = readFileSync(file, 'utf8');
  const oldFile = newToOld.get(file) ?? file;
  const fromMid = inMid(file);
  const stmt = /^import\s+(type\s+)?([^;]*?)\s+from\s+'([^']+)';[ \t]*\n/gm;
  const pkgItems: Item[] = [];
  const namespaces: string[] = [];
  let first = -1;
  const notes: string[] = [];
  const out = src.replace(stmt, (whole, typeKw: string | undefined, clause: string, spec: string, offset: number) => {
    const allType = !!typeKw;
    const toPkg = (items: Item[] | null, ns?: string) => {
      if (first < 0) first = offset;
      if (items) pkgItems.push(...items);
      if (ns) namespaces.push(ns);
      return '\u0000';
    };
    if (spec === '@go-go-golems/ctk-wasm' && !fromMid) {
      const m = clause.match(/^\{([\s\S]*)\}$/);
      if (!m) return whole;
      const items = parseItems(m[1], allType);
      const mid = items.filter(i => MID_NAMES.has(i.name));
      const rest = items.filter(i => !MID_NAMES.has(i.name));
      if (!mid.length) return whole;
      toPkg(mid);
      if (!rest.length) return '\u0000';
      return `import ${allType ? 'type ' : ''}{ ${rest.map(i => (i.type && !allType ? 'type ' : '') + itemText(i)).join(', ')} } from '${spec}';\n\u0000`;
    }
    if (!spec.startsWith('.')) return whole;
    const target = resolve(dirname(oldFile), spec);
    const moved = oldToNew.get(target);
    if (fromMid) {
      if (moved) {
        let rel = relative(dirname(file), moved);
        if (!rel.startsWith('.')) rel = './' + rel;
        return whole.replace(`'${spec}'`, `'${rel}'`);
      }
      if (!inMid(target)) notes.push(`mid imports a file that stays: ${spec} (${relative(ROOT, target)})`);
      return whole;
    }
    if (!moved) return whole;
    if (moved.endsWith('/test/numeric.test.ts')) return whole;
    const ns = clause.match(/^\*\s+as\s+([A-Za-z0-9_$]+)$/);
    if (ns) return toPkg(null, ns[1]);
    const m = clause.match(/^\{([\s\S]*)\}$/);
    if (!m) throw new Error(`${file}: cannot parse import clause "${clause}"`);
    return toPkg(parseItems(m[1], allType));
  });
  if (/import\('\.[^']*'\)/.test(src)) notes.push('dynamic imports: check by hand');
  if (/^export\s[^;]*from\s+'\./m.test(src)) notes.push('export … from: check by hand');
  let text = out;
  if (first >= 0) {
    // one value import, one type import, one statement per namespace import, where the first rewritten import was
    const seen = new Map<string, Item>();
    for (const i of pkgItems) {
      const key = i.alias ?? i.name;
      const had = seen.get(key);
      if (!had || (had.type && !i.type)) seen.set(key, i);
    }
    const vals = [...seen.values()].filter(i => !i.type);
    const types = [...seen.values()].filter(i => i.type);
    const lines = [
      ...namespaces.map(n => `import * as ${n} from '${PKG}';`),
      ...(vals.length ? [`import { ${vals.map(itemText).join(', ')} } from '${PKG}';`] : []),
      ...(types.length ? [`import type { ${types.map(itemText).join(', ')} } from '${PKG}';`] : []),
    ];
    let k = 0;
    text = text.replace(/\u0000/g, () => (k++ === 0 ? lines.join('\n') + '\n' : ''));
  }
  // an import of the package longer than 150 characters gets one name per line, as binary.ts had its long import
  text = text.replace(/^import (type )?\{ ([^}\n]*) \} from '@go-go-golems\/ctk-mid';$/gm, (line, t: string | undefined, names: string) =>
    line.length <= 150 ? line : `import ${t ?? ''}{\n${names.split(', ').map(n => `  ${n},`).join('\n')}\n} from '${PKG}';`,
  );
  for (const n of notes) console.log(`${relative(ROOT, file)}: ${n}`);
  if (text !== src) {
    console.log(`${dry ? 'would rewrite' : 'rewrote'} ${relative(ROOT, file)}`);
    if (!dry) writeFileSync(file, text);
  }
}

function walk(dir: string, out: string[]): string[] {
  if (!existsSync(dir)) return out;
  for (const e of readdirSync(dir)) {
    if (e === 'node_modules' || e === 'dist') continue;
    const p = join(dir, e);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (p.endsWith('.ts')) out.push(p);
  }
  return out;
}

const args = process.argv.slice(2);
const dry = args.includes('--dry');
const files = args.filter(a => a !== '--dry').map(abs);
const all = files.length ? files : ['apps/wasm', 'apps/c', 'tools/bench', 'packages/mid'].flatMap(d => walk(abs(d), []));
for (const f of all) rewrite(f, dry);
