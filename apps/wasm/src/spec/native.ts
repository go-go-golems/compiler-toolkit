// spec/native.ts — the spec scripts on native code: every module of a script compiled to x86-64 or AArch64 (the
// machine's own target unless `target` says otherwise; src/compile.ts),
// linked into a shared object against the runtime, and the script's commands run by the native host (native/host.c),
// one host process per script. Results are compared bit for bit, as the interpreter runner does (a v128 lane by lane,
// with the NaN classes per float lane); malformed and invalid modules are refused by the front end, as there. A module
// the backend does not support (an UnsupportedError) is counted as unsupported, with every command on its instance.

import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { compileWasm } from '../compile.ts';
import { CompileError, UnsupportedError, v128 } from '@go-go-golems/ctk-mid';
import type { V128 } from '@go-go-golems/ctk-mid';
import { hostTarget, linkAll } from '../native/build.ts';
import type { NativeTarget } from '@go-go-golems/ctk-backend';
import { FEATURES, messageMatches, parseValue, specDir, v128Matches } from './runner.ts';
import type { Command, JsonValue, ScriptResult, Suite } from './runner.ts';
import { readModule } from './modules.ts';

export interface NativeOptions {
  suite: Suite;
  /** run every valid module after Wasm → mid → Wasm (spec/modules.ts) */
  roundtrip?: boolean;
  verbose?: boolean;
  /** compile with explicit bounds checks */
  checked?: boolean;
  /** where the shared objects go (a directory per suite and script) */
  work: string;
  /** the directory of libctkwasm.so */
  libDir: string;
  /** the host binary (native/build.ts buildHost) */
  host: string;
  /** links at a time */
  jobs?: number;
  /** tk.std.verifySSA in compileWasm (src/compile.ts) */
  verify?: boolean;
  /** the IR optimizations (default on) */
  opt?: boolean;
  /** the directory of the script and its modules (default: the suite's, specDir) */
  dir?: string;
  /** the target (default: this machine's, native/build.ts hostTarget) */
  target?: NativeTarget;
}

class Unsupported extends Error {}

const hexName = (s: string): string => 'x' + Buffer.from(s, 'utf8').toString('hex');

/** a v128 as the host writes it: 32 hex digits, byte 15 first */
const hex128 = (x: V128): string => [...x].reverse().map(b => b.toString(16).padStart(2, '0')).join('');
/** the host's v128 token, read back as bytes */
const fromBits128 = (bits: bigint): V128 => v128(Array.from({ length: 16 }, (_, i) => Number((bits >> BigInt(8 * i)) & 0xffn)));

function encodeArg(v: JsonValue): string {
  const s = v.value as string;
  switch (v.type) {
    case 'v128':
      return hex128(parseValue(v) as V128);
    case 'i32':
    case 'f32':
      return (Number(s) >>> 0).toString(16);
    case 'i64':
    case 'f64':
      return BigInt.asUintN(64, BigInt(s)).toString(16);
    case 'externref':
      return s === 'null' ? '0' : (BigInt(s) + 1n).toString(16);
    case 'funcref':
      if (s === 'null') return '0';
  }
  throw new Unsupported(`values of type ${v.type}`);
}

function resultMatches(bits: bigint, e: JsonValue): boolean {
  const s = e.value as string;
  const lo = Number(bits & 0xffffffffn);
  switch (e.type) {
    case 'v128':
      return v128Matches(fromBits128(bits), e);
    case 'i32':
      return lo === Number(s) >>> 0;
    case 'i64':
      return bits === BigInt.asUintN(64, BigInt(s));
    case 'f32':
      if (s === 'nan:canonical') return (lo & 0x7fffffff) === 0x7fc00000;
      if (s === 'nan:arithmetic') return (lo & 0x7f800000) === 0x7f800000 && (lo & 0x00400000) !== 0;
      return lo === Number(s) >>> 0;
    case 'f64':
      if (s === 'nan:canonical') return (bits & 0x7fffffffffffffffn) === 0x7ff8000000000000n;
      if (s === 'nan:arithmetic') return (bits & 0x7ff0000000000000n) === 0x7ff0000000000000n && (bits & 0x0008000000000000n) !== 0n;
      return bits === BigInt(s);
    case 'externref':
      return s === 'null' ? bits === 0n : bits === BigInt(s) + 1n;
    case 'funcref':
      return s === 'null' ? bits === 0n : bits !== 0n;
  }
  throw new Unsupported(`values of type ${e.type}`);
}

/** Run one script natively; never throws for a failing assertion. */
export async function runScriptNative(name: string, opts: NativeOptions): Promise<ScriptResult> {
  const dir = opts.dir ?? specDir(opts.suite);
  const features = FEATURES[opts.suite];
  const script = JSON.parse(readFileSync(join(dir, `${name}.json`), 'utf8')) as { commands: Command[] };
  const r: ScriptResult = { name, passed: 0, failed: 0, skipped: 0, unsupported: 0, mismatches: 0, failures: [], notes: [] };
  const work = join(opts.work, opts.suite, name);
  mkdirSync(work, { recursive: true });

  const fail = (c: Command, what: string) => {
    r.failed++;
    const msg = `${name}:${c.line} ${c.type}: ${what}`;
    r.failures.push(msg);
    if (opts.verbose) console.log('FAIL', msg);
  };
  const refused = (c: Command, actual: string) => {
    r.passed++;
    if (!messageMatches(actual, c.text ?? '')) {
      r.mismatches++;
      r.notes.push(`${name}:${c.line} ${c.type}: expected "${c.text}", got "${actual}"`);
    }
  };

  // compile every module the script instantiates, then link them all
  type Built = { so: string; imports: string[] } | { error: Error } | { unsupported: string };
  const built = new Map<string, Built>();
  const toLink: { asm: string; so: string; file: string }[] = [];
  for (const c of script.commands) {
    if (!['module', 'assert_unlinkable', 'assert_uninstantiable'].includes(c.type) || built.has(c.filename!)) continue;
    const file = c.filename!;
    try {
      const out = compileWasm(readModule(dir, file, features, opts.roundtrip), {
        features,
        checked: opts.checked,
        name: file,
        verify: opts.verify,
        opt: opts.opt,
        target: opts.target ?? hostTarget(),
      });
      const base = join(work, file.replace(/\.wasm$/, ''));
      writeFileSync(`${base}.s`, out.asm);
      toLink.push({ asm: `${base}.s`, so: `${base}.so`, file });
      built.set(file, { so: `${base}.so`, imports: out.module.imports.map(i => i.module) });
    } catch (e) {
      built.set(file, e instanceof UnsupportedError ? { unsupported: e.message } : { error: e as Error });
    }
  }
  const linked = await linkAll(toLink, opts.libDir, opts.jobs ?? 4);
  toLink.forEach((t, i) => {
    if (linked[i] !== null) built.set(t.file, { error: new Error(`cc: ${linked[i]}`) });
  });

  // the host's commands, and what to do with each reply
  const lines: string[] = [];
  const handlers: { c: Command; on: (reply: string) => void }[] = [];
  const send = (c: Command, line: string, on: (reply: string) => void) => {
    lines.push(line);
    handlers.push({ c, on });
  };
  const named = new Map<string, number>();
  let current: number | null = null;
  let nextId = 0;
  /** the id of an instance the backend could not make (an unsupported module), and the names it was registered as */
  const UNSUPPORTED = -1;
  const unsupportedNames = new Set<string>();
  /** a command on an unsupported instance counts as unsupported */
  const onUnsupported = (c: Command): boolean => {
    if (instanceOf(c) !== UNSUPPORTED) return false;
    r.unsupported++;
    return true;
  };
  /** a built module, or why it is unsupported: its own content, or an import from an unsupported module */
  const unsupportedWhy = (b: Built): string | null =>
    'unsupported' in b ? b.unsupported : 'imports' in b && b.imports.some(m => unsupportedNames.has(m)) ? 'imports from an unsupported module' : null;
  const instanceOf = (c: Command): number | null => (c.action!.module ? (named.get(c.action!.module) ?? null) : current);
  const action = (c: Command, on: (reply: string) => void) => {
    const a = c.action!;
    const id = instanceOf(c);
    if (id === null) return fail(c, `no module ${a.module ?? '(current)'}`);
    if (a.type === 'get') return send(c, `get ${id} ${hexName(a.field)}`, on);
    send(c, `invoke ${id} ${hexName(a.field)} ${(a.args ?? []).map(encodeArg).join(' ')}`, on);
  };
  const call = (c: Command) => `${c.action!.field}(${(c.action!.args ?? []).map(a => a.value).join(', ')})`;

  for (const c of script.commands) {
    try {
      switch (c.type) {
        case 'module': {
          current = null;
          const b = built.get(c.filename!)!;
          const why = unsupportedWhy(b);
          if (why !== null) {
            r.unsupported++;
            r.notes.push(`${name}:${c.line} module: unsupported: ${why}`);
            current = UNSUPPORTED;
            if (c.name) named.set(c.name, UNSUPPORTED);
            break;
          }
          if ('error' in b) {
            fail(c, `${c.filename}: ${b.error.message}`);
            break;
          }
          const id = nextId++;
          current = id;
          if (c.name) named.set(c.name, id);
          send(c, `instantiate ${id} ${(b as { so: string }).so}`, reply => (reply === 'ok' ? r.passed++ : fail(c, `${c.filename}: ${reply}`)));
          break;
        }
        case 'register': {
          const id = c.name ? named.get(c.name) : current;
          if (id === UNSUPPORTED) unsupportedNames.add(c.as!);
          else if (id !== undefined && id !== null) send(c, `register ${id} ${hexName(c.as!)}`, () => {});
          break;
        }
        case 'action':
          if (onUnsupported(c)) break;
          action(c, reply => (reply.startsWith('ok') ? r.passed++ : fail(c, `${call(c)}: ${reply}`)));
          break;
        case 'assert_return': {
          if (onUnsupported(c)) break;
          const exp = c.expected ?? [];
          for (const e of exp) if (!['i32', 'i64', 'f32', 'f64', 'v128', 'externref', 'funcref'].includes(e.type)) throw new Unsupported(`values of type ${e.type}`);
          action(c, reply => {
            const [k, ...vals] = reply.split(' ');
            const expected = `expected [${exp.map(e => `${e.type}:${e.value}`).join(', ')}]`;
            // a trap or a host error: its words are a message, not results
            if (k !== 'ok') return fail(c, `${call(c)} = ${reply}, ${expected}`);
            const got = vals.map(v => BigInt('0x' + v));
            if (got.length === exp.length && exp.every((e, i) => resultMatches(got[i], e))) r.passed++;
            else fail(c, `${call(c)} = [${vals.join(', ')}], ${expected}`);
          });
          break;
        }
        case 'assert_exception':
          // an uncaught exception: the host answers `exception`, which is not a trap and not a result
          if (onUnsupported(c)) break;
          action(c, reply => {
            if (reply === 'exception') r.passed++;
            else fail(c, `${call(c)}: ${reply}, expected an exception`);
          });
          break;
        case 'assert_trap':
        case 'assert_exhaustion':
          if (onUnsupported(c)) break;
          action(c, reply => {
            const m = /^trap (\d+) (.*)$/.exec(reply);
            if (m) refused(c, m[2]);
            else fail(c, `${call(c)}: ${reply}, expected a trap "${c.text}"`);
          });
          break;
        case 'assert_malformed':
        case 'assert_invalid':
          if (c.module_type === 'text') {
            r.skipped++;
            break;
          }
          try {
            compileWasm(readModule(dir, c.filename!, features, opts.roundtrip), { features, name: c.filename });
            fail(c, `${c.filename} was accepted, expected "${c.text}"`);
          } catch (e) {
            // a module the front end cannot read at all (a proposal it does not have) is not a verdict on its validity,
            // as in the interpreter's runner
            if (e instanceof UnsupportedError) throw e;
            if (e instanceof CompileError) refused(c, e.message);
            else fail(c, `${c.filename} threw ${(e as Error).stack}`);
          }
          break;
        case 'assert_unlinkable':
        case 'assert_uninstantiable': {
          const b = built.get(c.filename!)!;
          if (unsupportedWhy(b) !== null) {
            r.unsupported++;
            break;
          }
          if ('error' in b) {
            fail(c, `${c.filename}: ${b.error.message}`);
            break;
          }
          const want = c.type === 'assert_unlinkable' ? 'link' : 'trap';
          send(c, `instantiate ${nextId++} ${(b as { so: string }).so}`, reply => {
            const m = /^(link|trap \d+) (.*)$/.exec(reply);
            if (m && m[1].startsWith(want)) refused(c, m[2]);
            else fail(c, `${c.filename}: ${reply}, expected ${want} "${c.text}"`);
          });
          break;
        }
        default:
          throw new Unsupported(`command ${c.type}`);
      }
    } catch (e) {
      if (e instanceof Unsupported) {
        r.skipped++;
        r.notes.push(`${name}:${c.line} ${c.type}: skipped: ${e.message}`);
      } else if (e instanceof UnsupportedError) {
        r.unsupported++;
        r.notes.push(`${name}:${c.line} ${c.type}: unsupported: ${e.message}`);
      } else fail(c, (e as Error).stack ?? String(e));
    }
  }

  if (lines.length) {
    const input = lines.join('\n') + '\n';
    writeFileSync(join(work, 'commands.txt'), input);
    const p = spawnSync(opts.host, [], { input, encoding: 'utf8', timeout: 300_000, maxBuffer: 1 << 28 });
    const replies = (p.stdout ?? '').split('\n');
    const end = p.error ? p.error.message : p.signal ? `the host died of ${p.signal}` : `the host exited with ${p.status}`;
    const stderr = (p.stderr ?? '').trim().split('\n').slice(-3).join(' | ');
    handlers.forEach((h, i) => {
      const reply = replies[i];
      if (reply === undefined || (i === replies.length - 1 && reply === '')) fail(h.c, `no reply: ${end}${stderr ? ` (${stderr})` : ''}`);
      else {
        // a reply a handler cannot read fails its command, not the replies after it
        try {
          h.on(reply);
        } catch (e) {
          fail(h.c, `reply "${reply}": ${(e as Error).message}`);
        }
      }
    });
  }
  return r;
}
