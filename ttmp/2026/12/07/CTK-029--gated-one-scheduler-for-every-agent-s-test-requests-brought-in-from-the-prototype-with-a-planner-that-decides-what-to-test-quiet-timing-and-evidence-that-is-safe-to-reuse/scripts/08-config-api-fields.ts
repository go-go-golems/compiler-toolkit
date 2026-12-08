// 08-config-api-fields.ts — the field tables of tools/gate/docs/config-api.md, generated from the code so that they are
// exact: each declaration's fields, their TypeScript types and doc comments from tools/gate/types.ts, and whether the
// configuration's checks require them, from the KEYS table of tools/gate/config.ts. It also says where the two
// disagree (a field optional in the type but required by the checks, or a key the checks know that the type lacks).
//
//   node scripts/08-config-api-fields.ts [GATE_DIR]                   print the tables
//   node scripts/08-config-api-fields.ts [GATE_DIR] --write FILE      replace the text between FILE's markers
//       <!-- fields:NAME --> … <!-- /fields:NAME -->   with NAME's table (NAME: suite, inputs, expectation, host, …)
//
// GATE_DIR defaults to this repository's tools/gate. It reads the two files as text; it runs no code of the gate.

import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';

const args = process.argv.slice(2);
const wi = args.indexOf('--write');
const write = wi >= 0 ? args[wi + 1] : undefined;
const rest = args.filter((_, i) => i !== wi && i !== wi + 1);
const root = execFileSync('git', ['-C', import.meta.dirname, 'rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
const gate = resolve(rest[0] ?? join(root, 'tools/gate'));

interface Field {
  name: string;
  optional: boolean;
  type: string;
  doc: string;
}

/** the interfaces of types.ts: name → its own fields, and what it extends */
function interfaces(text: string): Map<string, { ext: string | null; fields: Field[] }> {
  const out = new Map<string, { ext: string | null; fields: Field[] }>();
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const m = /^export interface (\w+)(?: extends (\w+))? \{$/.exec(lines[i]!);
    if (!m) continue;
    const fields: Field[] = [];
    let doc: string[] = [];
    let inDoc = false;
    for (i++; i < lines.length && lines[i] !== '}'; i++) {
      const l = lines[i]!.trim();
      if (inDoc || l.startsWith('/**')) {
        const body = l.replace(/^\/\*\*\s?/, '').replace(/\*\/$/, '').replace(/^\*\s?/, '').trim();
        if (body) doc.push(body);
        inDoc = !l.endsWith('*/');
        continue;
      }
      const f = /^(\w+)(\??): (.+);$/.exec(l);
      if (f) {
        fields.push({ name: f[1]!, optional: f[2] === '?', type: f[3]!, doc: doc.join(' ') });
        doc = [];
      }
    }
    out.set(m[1]!, { ext: m[2] ?? null, fields });
  }
  return out;
}

/** config.ts's KEYS: kind → required and optional keys */
function keys(text: string): Map<string, { required: string[]; optional: string[] }> {
  const out = new Map<string, { required: string[]; optional: string[] }>();
  const block = /const KEYS = \{([\s\S]*?)\} as const;/.exec(text)![1]!;
  for (const m of block.matchAll(/^\s*(\w+): \{ required: \[([^\]]*)\], optional: \[([^\]]*)\] \},$/gm)) {
    const list = (s: string) => [...s.matchAll(/'(\w+)'/g)].map(x => x[1]!);
    out.set(m[1]!, { required: list(m[2]!), optional: list(m[3]!) });
  }
  return out;
}

const types = interfaces(readFileSync(join(gate, 'types.ts'), 'utf8'));
const checks = keys(readFileSync(join(gate, 'config.ts'), 'utf8'));

/** the tables: NAME → the interface and the KEYS kind that checks it (null: no key check) */
const TABLES: Record<string, { iface: string; kind: string | null }> = {
  suite: { iface: 'Suite', kind: 'suite' },
  inputs: { iface: 'InputDecl', kind: 'inputs' },
  expectation: { iface: 'Expectation', kind: null },
  host: { iface: 'Host', kind: 'host' },
  server: { iface: 'ServerConfig', kind: 'server' },
  event: { iface: 'EventPolicy', kind: 'event' },
  take: { iface: 'Take', kind: 'take' },
  campaign: { iface: 'Campaign', kind: 'campaign' },
  timing: { iface: 'Timing', kind: 'timing' },
  proposal: { iface: 'Proposal', kind: 'proposal' },
  fetch: { iface: 'Fetch', kind: 'fetch' },
};

const problems: string[] = [];
const esc = (s: string) => s.replaceAll('|', '\\|');

function table(name: string): string {
  const { iface, kind } = TABLES[name]!;
  const t = types.get(iface);
  if (!t) throw new Error(`no interface ${iface} in types.ts`);
  const fields = [...(t.ext ? (types.get(t.ext)?.fields ?? []) : []), ...t.fields];
  const k = kind ? checks.get(kind) : null;
  if (kind && !k) throw new Error(`no KEYS.${kind} in config.ts`);
  const rows = ['| field | type | required | what it is |', '|---|---|:-:|---|'];
  for (const f of fields) {
    const req = k ? k.required.includes(f.name) : !f.optional;
    if (k && !k.required.includes(f.name) && !k.optional.includes(f.name)) problems.push(`${iface}.${f.name}: in the type, not in KEYS.${kind} (the checks refuse it)`);
    if (k && req && f.optional) problems.push(`${iface}.${f.name}: optional in the type, required by KEYS.${kind}`);
    if (k && !req && !f.optional) problems.push(`${iface}.${f.name}: required in the type, optional in KEYS.${kind}`);
    rows.push(`| \`${f.name}\` | \`${esc(f.type)}\` | ${req ? 'yes' : ''} | ${esc(f.doc)} |`);
  }
  if (k) for (const n of [...k.required, ...k.optional]) if (!fields.some(f => f.name === n)) problems.push(`KEYS.${kind}.${n}: not a field of ${iface}`);
  return rows.join('\n');
}

const generated = Object.fromEntries(Object.keys(TABLES).map(n => [n, table(n)]));
if (write) {
  let text = readFileSync(write, 'utf8');
  for (const [n, t] of Object.entries(generated)) {
    const re = new RegExp(`(<!-- fields:${n} -->\\n)[\\s\\S]*?(\\n<!-- /fields:${n} -->)`);
    if (re.test(text)) text = text.replace(re, `$1${t}$2`);
  }
  writeFileSync(write, text);
  process.stderr.write(`${write}: ${Object.keys(generated).filter(n => text.includes(`<!-- fields:${n} -->`)).join(', ')}\n`);
} else for (const [n, t] of Object.entries(generated)) process.stdout.write(`### ${n}\n\n${t}\n\n`);
for (const p of problems) process.stderr.write(`note: ${p}\n`);
