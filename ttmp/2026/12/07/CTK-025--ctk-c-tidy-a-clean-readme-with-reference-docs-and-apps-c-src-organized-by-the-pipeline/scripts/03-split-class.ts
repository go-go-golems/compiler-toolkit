// 03-split-class.ts — CTK-025's split of sema.ts and lower.ts: moves a file's top-level declarations and class methods
// into new modules of the same directory, as the design doc's "follow-up split" describes. A method that leaves its
// class's module goes, text unchanged but for a `this: Class` parameter and a trailing comma, into an object of
// methods (`export const declMethods = { … }`) in its new module; the class's module then declares the merge and
// attaches them:
//
//   export interface Sema extends Methods<typeof declMethods>, … {}
//   Object.assign(Sema.prototype, declMethods, …);
//
// Each module gets the imports its code names (from the source's import block, and from the other modules), and a
// declaration another module imports is exported. The result needs a header comment per new module (a placeholder is
// written) and a type check; unused imports a word match let through show up with `tsc --noUnusedLocals`.
//
//   node 03-split-class.ts PLAN.json            writes the modules and rewrites the source
//
// PLAN.json:
//   { "source": "apps/c/src/lower/lower.ts",
//     "modules": { "program.ts": ["ProgramLower", "trapStub", …], "sjlj.ts": ["FuncLower.padBlock", …], … },
//     "objects": { "sjlj.ts": { "FuncLower": "sjljMethods", "ProgramLower": "sjljProgramMethods" }, … } }
// Module paths are relative to the source's directory. What no module names stays in the source; a class's methods
// go with it unless named.

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { code, parse } from './02-class-outline.ts';
import type { Chunk } from './02-class-outline.ts';

const plan: { source: string; modules: Record<string, string[]>; objects: Record<string, Record<string, string>> } = JSON.parse(
  readFileSync(process.argv[2], 'utf8'),
);
const src = plan.source;
const dir = dirname(src);
const self = src.slice(dir.length + 1);
const o = parse(src);
const L = o.lines;
const key = (c: Chunk) => (c.owner ? `${c.owner}.${c.name}` : c.name);

// ---- where everything goes
const home = new Map<string, string>();
for (const [mod, names] of Object.entries(plan.modules)) for (const n of names) home.set(n, mod);
const all = [...o.tops, ...o.members];
for (const n of home.keys()) if (!all.some(c => key(c) === n)) throw new Error(`unknown in plan: ${n}`);
const homeOf = (c: Chunk): string => home.get(key(c)) ?? (c.owner ? homeOf(o.tops.find(t => t.name === c.owner)!) : self);
// a multi-name const (`const A = 0,\n B = 4;`) is one chunk: its names go together
const chunksOf = (mod: string) => {
  const seen = new Set<number>();
  return all.filter(c => homeOf(c) === mod && !seen.has(c.start * 1e6 + c.decl) && seen.add(c.start * 1e6 + c.decl)).sort((a, b) => a.start - b.start);
};
const modules = [self, ...Object.keys(plan.modules)];
const isTypeKind = (c: Chunk) => c.kind === 'interface' || c.kind === 'type';

// ---- the source's imports
interface Imp { names: string[]; from: string; type: boolean; order: number }
const imports: Imp[] = [];
let firstImport = -1, lastImport = -1;
for (let i = 0; i < L.length; i++) {
  if (!L[i].startsWith('import ')) continue;
  if (firstImport < 0) firstImport = i;
  let j = i;
  while (!L[j].trimEnd().endsWith(';')) j++;
  const text = L.slice(i, j + 1).join(' ');
  const m = /^import (type )?\{([^}]*)\} from '([^']+)';/.exec(text);
  if (!m) throw new Error(`import not understood: ${text}`);
  imports.push({ names: m[2].split(',').map(s => s.trim()).filter(Boolean), from: m[3], type: !!m[1], order: imports.length });
  lastImport = j;
  i = j;
}

// every line after the imports must belong to a declaration (or be blank): anything else would be lost
for (let i = lastImport + 1; i < L.length; i++)
  if (L[i].trim() !== '' && !o.tops.some(t => i >= t.start && i < t.end)) throw new Error(`line ${i + 1} is in no declaration: ${L[i]}`);

/** `pre a, b, c post` on one line if it fits in 120 columns, else the items filled into indented lines */
function wrap(pre: string, items: string[], post: string, comma = true): string[] {
  const one = pre + items.join(', ') + post;
  if (one.length <= 120) return [one];
  const out = [pre.trimEnd()];
  let line = ' ';
  for (const it of items) {
    if (line.length + it.length + 2 > 120) {
      out.push(line);
      line = ' ';
    }
    line += ` ${it},`;
  }
  out.push(comma ? line : line.slice(0, -1), post.trimStart());
  return out;
}

// ---- the text of each chunk in its module
const memberText = (c: Chunk, cls: string): string[] => {
  const out = L.slice(c.start, c.end);
  const d = c.decl - c.start;
  const line = out[d];
  const p = line.indexOf('(');
  out[d] = line.endsWith('(') ? line + `\n    this: ${cls},` : line.slice(0, p + 1) + `this: ${cls}` + (line[p + 1] === ')' ? '' : ', ') + line.slice(p + 1);
  out[out.length - 1] += ',';
  return out;
};

const exported = new Set<string>(); // names another module imports
const texts = new Map<string, string[]>();
const objectsFor = new Map<string, { cls: string; obj: string; mod: string }[]>(); // class → its method objects
for (const mod of modules) {
  const body: string[] = [];
  const opened = new Set<string>();
  const chunks = chunksOf(mod);
  let prevEnd = -1; // where the last chunk written ended in the source: adjacent chunks stay adjacent
  for (const c of chunks) {
    const cls = c.owner;
    if (cls && homeOf(o.tops.find(t => t.name === cls)!) !== mod) {
      // a method away from its class: into the module's object for that class
      const obj = plan.objects[mod]?.[cls];
      if (!obj) throw new Error(`no object name for ${cls} in ${mod}`);
      if (!opened.has(cls)) {
        // in the plan's order (the source's, unless the plan moves a method next to its kin)
        const rest = chunks.filter(x => x.owner === cls).sort((a, b) => plan.modules[mod].indexOf(key(a)) - plan.modules[mod].indexOf(key(b)));
        if (body.length) body.push('');
        body.push(`export const ${obj} = {`);
        rest.forEach((m, i) => {
          if (i > 0) body.push('');
          body.push(...memberText(m, cls));
        });
        body.push('};');
        prevEnd = -1;
        opened.add(cls);
        (objectsFor.get(cls) ?? objectsFor.set(cls, []).get(cls)!).push({ cls, obj, mod });
      }
      continue;
    }
    if (cls) continue; // a member that stays: part of its class's text
    let text = L.slice(c.start, c.end);
    if (c.kind === 'class') {
      // the class without the members that left it
      const gone = o.members.filter(m => m.owner === c.name && homeOf(m) !== mod);
      text = L.slice(c.start, c.end).filter((_, i) => !gone.some(m => c.start + i >= m.start && c.start + i < m.end));
      // no double blank lines where members left
      text = text.join('\n').replace(/\n{3,}/g, '\n\n').replace(/\n\n+( {0,2}\})/g, '\n$1').replace(/\{\n\n+/g, '{\n').split('\n');
    }
    if (body.length && !(prevEnd === c.start)) body.push('');
    body.push(...text);
    prevEnd = c.end;
  }
  texts.set(mod, body);
}

// the merge and the attachment, after each class
for (const [cls, objs] of objectsFor) {
  const mod = homeOf(o.tops.find(t => t.name === cls)!);
  const body = texts.get(mod)!;
  const end = body.findIndex((l, i) => l === '}' && body.slice(0, i).some(x => new RegExp(`^(export )?class ${cls}\\b`).test(x)));
  body.splice(
    end + 1,
    0,
    '',
    `// the methods in this directory's other modules (each object's methods are ${cls}'s, \`this\` typed)`,
    ...wrap(`export interface ${cls} extends `, objs.map(x => `Methods<typeof ${x.obj}>`), ' {}', false),
    `Object.assign(${cls}.prototype, ${objs.map(x => x.obj).join(', ')});`,
  );
}

// ---- imports per module
const declOf = new Map<string, Chunk>();
for (const t of o.tops) declOf.set(t.name, t);
const out = new Map<string, string[]>();
for (const mod of modules) {
  const body = texts.get(mod)!;
  const words = new Set(code(body, 0, body.length).match(/[A-Za-z_$][\w$]*/g) ?? []);
  const own = new Set(chunksOf(mod).filter(c => !c.owner).flatMap(c => o.tops.filter(t => t.start === c.start && t.decl === c.decl).map(t => t.name)));
  const head: string[] = [];
  for (const imp of imports) {
    const names = imp.names.filter(n => words.has(n.replace(/^type /, '').replace(/^.* as /, '')));
    if (names.length) head.push(...wrap(`import ${imp.type ? 'type ' : ''}{ `, names, ` } from '${imp.from}';`));
  }
  // from the other modules
  const fromMods = new Map<string, { value: string[]; type: string[] }>();
  for (const w of words) {
    const t = declOf.get(w);
    if (!t || own.has(w)) continue;
    const there = homeOf(t);
    if (there === mod) continue;
    const asValue = t.kind !== 'class' ? !isTypeKind(t) : new RegExp(`(new ${w}\\b|\\b${w}\\.)`).test(code(body, 0, body.length));
    const e = fromMods.get(there) ?? fromMods.set(there, { value: [], type: [] }).get(there)!;
    (asValue ? e.value : e.type).push(w);
    exported.add(w);
  }
  for (const objs of objectsFor.values())
    for (const x of objs)
      if (homeOf(o.tops.find(t => t.name === x.cls)!) === mod && x.mod !== mod) {
        const e = fromMods.get(x.mod) ?? fromMods.set(x.mod, { value: [], type: [] }).get(x.mod)!;
        e.value.push(x.obj);
      }
  for (const [m, e] of fromMods) {
    if (e.value.length) head.push(...wrap('import { ', e.value, ` } from './${m}';`));
    if (e.type.length) head.push(...wrap('import type { ', e.type, ` } from './${m}';`));
  }
  if (objectsFor.size && [...objectsFor.keys()].some(c => homeOf(o.tops.find(t => t.name === c)!) === mod))
    head.push('', '/** the methods of an object of methods, as the class has them */', 'type Methods<T> = { [K in keyof T]: OmitThisParameter<T[K]> };');
  out.set(mod, head);
}

// ---- write
for (const mod of modules) {
  let body = texts.get(mod)!;
  // export what another module imports
  body = body.map(l => {
    const m = /^(function|const|let|class|type|interface) ([A-Za-z_$][\w$]*)/.exec(l);
    return m && exported.has(m[2]) ? `export ${l}` : l;
  });
  const header = mod === self ? L.slice(0, firstImport) : [`// ${mod} — TODO: what it holds and how it connects`, ''];
  const text = [...header, ...out.get(mod)!, '', ...body].join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
  writeFileSync(join(dir, mod), text);
  console.log(`${mod}: ${text.split('\n').length - 1} lines`);
}

