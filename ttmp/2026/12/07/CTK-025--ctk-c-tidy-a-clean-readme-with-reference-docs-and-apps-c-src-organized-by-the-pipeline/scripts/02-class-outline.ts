// 02-class-outline.ts — CTK-025's split of sema.ts and lower.ts: an outline of a TypeScript file as prettier formats
// it, line based (the repository's TypeScript 7 has no JS API). Lists the top-level declarations and each class's
// members with their line ranges (leading comments included), what each references (`this.x`, the file's top-level
// names), and, given an assignment of members to modules, which top-level names each module would need from
// elsewhere. The split itself is done by 03-split-class.ts, which uses parse() from here.
//
//   node 02-class-outline.ts FILE                      the outline
//   node 02-class-outline.ts FILE --plan PLAN.json     per module: members, free names used, names from other modules
//
// PLAN.json: { "<module file>": ["Class.method", "freeName", …], … }; what no module names stays in FILE.

import { readFileSync } from 'node:fs';

export interface Chunk {
  name: string;
  kind: string;
  /** first line (0-based) including leading comments, and the line after the last */
  start: number;
  end: number;
  /** the line of the declaration itself */
  decl: number;
  owner: string | null;
}

export interface Outline {
  lines: string[];
  tops: Chunk[];
  members: Chunk[];
  classes: Map<string, { start: number; end: number; open: number }>;
}

// leading(): back up over the comments directly above line i (no blank line between): `//` lines and whole
// block comments
function leading(lines: string[], i: number, indent: string): number {
  let s = i;
  for (;;) {
    const p = s > 0 ? lines[s - 1] : '';
    if (p.startsWith(indent + '//')) s--;
    else if (p.startsWith(indent) && p.trim().endsWith('*/')) {
      s--;
      while (!lines[s].trim().startsWith('/*')) s--;
    } else return s;
  }
}

export function parse(file: string): Outline {
  const lines = readFileSync(file, 'utf8').split('\n');
  const tops: Chunk[] = [];
  const members: Chunk[] = [];
  const classes = new Map<string, { start: number; end: number; open: number }>();
  const topRe = /^(?:export\s+)?(?:declare\s+)?(function|const|let|class|type|interface)\s+([A-Za-z_$][\w$]*)/;
  for (let i = 0; i < lines.length; i++) {
    const m = topRe.exec(lines[i]);
    if (!m) continue;
    // the statement runs until the next line that starts a new statement at column 0
    // (a class, function or interface: to its closing brace at column 0; else to the next line that is not indented)
    let e = i + 1;
    if (/\{$/.test(lines[i]) && m[1] !== 'const' && m[1] !== 'let') {
      while (!/^\}/.test(lines[e - 1])) e++;
    } else if (!lines[i].endsWith(';')) {
      while (e < lines.length && lines[e] !== '' && /^[\s})\]]/.test(lines[e])) {
        e++;
        if (/^[})\]]/.test(lines[e - 1])) break;
      }
    }
    const start = leading(lines, i, '');
    const c: Chunk = { name: m[2], kind: m[1], start, end: e, decl: i, owner: null };
    tops.push(c);
    // `const A = 0,\n  B = 4;`: each name declared by the statement
    if (m[1] === 'const' || m[1] === 'let') for (let j = i; j < e; j++) for (const mm of lines[j].matchAll(/(?:^  |, )([A-Za-z_$][\w$]*) = /g)) if (j > i && lines[j].startsWith('  ')) tops.push({ ...c, name: mm[1] });
    if (m[1] === 'class') {
      classes.set(m[2], { start, end: e, open: i });
      for (let j = i + 1; j < e - 1; j++) {
        const mm = /^  (get |static )?([A-Za-z_$][\w$]*)\s*(<[^>]*>)?\(/.exec(lines[j]);
        if (!mm || mm[2] === 'constructor') continue;
        let k = j;
        while (lines[k] !== '  }' && !(k === j && lines[k].endsWith('}') && lines[k].includes('{'))) k++;
        members.push({ name: (mm[1] === 'get ' ? 'get ' : '') + mm[2], kind: 'method', start: leading(lines, j, '  '), end: k + 1, decl: j, owner: m[2] });
        j = k;
      }
    }
    i = e - 1;
  }
  return { lines, tops, members, classes };
}

/** the code of lines [s, e) without comments, string contents kept (good enough for name references) */
export function code(lines: string[], s: number, e: number): string {
  return lines
    .slice(s, e)
    .join('\n')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
}

export function refs(o: Outline, c: Chunk) {
  const text = code(o.lines, c.decl, c.end);
  const thisRefs = new Set([...text.matchAll(/this\.([A-Za-z_$][\w$]*)/g)].map(m => m[1]));
  const words = new Set(text.match(/[A-Za-z_$][\w$]*/g) ?? []);
  const free = new Set(o.tops.filter(t => t !== c && words.has(t.name)).map(t => t.name));
  return { thisRefs, free, words };
}

if (import.meta.main) {
  const [file, ...rest] = process.argv.slice(2);
  const o = parse(file);
  const planAt = rest.indexOf('--plan');
  if (planAt < 0) {
    for (const t of o.tops) {
      const r = refs(o, t);
      console.log(`${t.start + 1}-${t.end} ${t.kind} ${t.name}  free: ${[...r.free].join(' ')}`);
      if (t.kind === 'class')
        for (const m of o.members.filter(x => x.owner === t.name)) {
          const rm = refs(o, m);
          console.log(`   ${m.start + 1}-${m.end} ${m.name}  this: ${[...rm.thisRefs].join(' ')}  free: ${[...rm.free].join(' ')}`);
        }
    }
  } else {
    const plan: Record<string, string[]> = JSON.parse(readFileSync(rest[planAt + 1], 'utf8'));
    const where = new Map<string, string>();
    for (const [mod, names] of Object.entries(plan)) for (const n of names) where.set(n, mod);
    const key = (c: Chunk) => (c.owner ? `${c.owner}.${c.name}` : c.name);
    const all = [...o.tops.filter(t => t.kind !== 'class'), ...o.members];
    for (const n of where.keys()) if (!all.some(c => key(c) === n)) console.log(`!! unknown in plan: ${n}`);
    const home = (c: Chunk) => where.get(key(c)) ?? '(stays)';
    const mods = [...new Set([...Object.keys(plan), '(stays)'])];
    for (const mod of mods) {
      const mine = all.filter(c => home(c) === mod);
      const lines = mine.reduce((n, c) => n + c.end - c.start, 0);
      const need = new Map<string, Set<string>>();
      const calls = new Map<string, Set<string>>();
      for (const c of mine) {
        const r = refs(o, c);
        for (const f of r.free) {
          const t = o.tops.find(x => x.name === f)!;
          const h = t.kind === 'class' ? `class ${f}` : home(t);
          if (h !== mod) (need.get(h) ?? need.set(h, new Set()).get(h)!).add(f);
        }
        if (c.owner)
          for (const t of r.thisRefs) {
            const m = o.members.find(x => x.owner === c.owner && x.name === t);
            if (m && home(m) !== mod) (calls.get(home(m)) ?? calls.set(home(m), new Set()).get(home(m))!).add(t);
          }
      }
      console.log(`== ${mod}: ${mine.length} chunks, ${lines} lines`);
      console.log(`   ${mine.map(key).join(' ')}`);
      for (const [h, s] of need) console.log(`   needs from ${h}: ${[...s].join(' ')}`);
      for (const [h, s] of calls) console.log(`   calls into ${h}: ${[...s].join(' ')}`);
    }
  }
}
