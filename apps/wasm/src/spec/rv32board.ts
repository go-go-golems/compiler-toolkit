// spec/rv32board.ts — the spec scripts on the ESP32-P4: every module of a script compiled to an RV32 code image on the
// host (backend/rv32/compile.ts), uploaded over the serial console to the p4wasm firmware's runtime (apps/wasm/p4/
// firmware/main/wasmrt.c), instantiated and called there. The logic is rv32emu.ts's, command by command: the same
// values (bits), the same comparisons, the same messages (the firmware reports trap codes; the host turns them into
// emu.ts's messages; link errors come with the firmware's text, which follows emu.ts's).
//
// Imports are resolved on the host: it knows every instance's exports from the image metadata, so each import goes to
// the firmware as INSTANCE:EXPORT-INDEX (export names in the suite contain spaces and arbitrary UTF-8, which a console
// line cannot carry). Instance ids are predictable: `w reset` at the start of every script, then one id per `w inst`,
// failed or not; 0 is the firmware's spectest instance, whose export order SPECTEST below repeats.
//
// A crash of the board (a fault in compiled code panics and reboots the firmware) fails the command and every
// command after it in the script; the next script starts after the firmware answers again.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Port } from '../../p4/host/serial.ts';
import { uploadImage, wCall, wGet, wInst } from '../../p4/host/wasmrt.ts';
import type { CallResult } from '../../p4/host/wasmrt.ts';
import { compileRv32Image } from '../backend/rv32/compile.ts';
import { TRAP_MESSAGES } from '../backend/rv32/emu.ts';
import { TRAP } from '../backend/rv32/abi.ts';
import { RV32_ABI_HASH } from '../backend/rv32/module.ts';
import type { ImageMeta } from '../backend/rv32/module.ts';
import { CompileError } from '@go-go-golems/ctk-mid';
import { FEATURES, messageMatches, specDir } from './runner.ts';
import type { Command, ScriptResult } from './runner.ts';
import { Unsupported, argBits, resultMatches } from './rv32emu.ts';

export interface Rv32BoardOptions {
  suite: 'v1' | 'v2';
  verbose?: boolean;
  port: Port;
  /** the IR optimizations of compileRv32Image (default true; `--no-opt`) */
  opt?: boolean;
}

/** the firmware's spectest instance (id 0): its exports in wasmrt.c's order */
const SPECTEST = [
  'global_i32', 'global_i64', 'global_f32', 'global_f64', 'table', 'memory', 'print', 'print_i32', 'print_i64',
  'print_f32', 'print_f64', 'print_i32_f32', 'print_f64_f64',
];

interface BoardInstance {
  id: number;
  /** export name -> [index, kind] */
  exports: Map<string, [number, string]>;
}

class BoardTrap extends Error {}
class BoardDown extends Error {}

let checkedPort: Port | null = null;

/** Opens the board for a run: the firmware must answer and know the backend's ABI. */
export function openBoard(): Port {
  const p = new Port();
  p.waitReady(30_000);
  const info = Port.json(p.command('w info', 10_000))[0];
  if (!info || Number(info['abi_hash']) !== RV32_ABI_HASH >>> 0)
    throw new Error(`the firmware's runtime has ABI hash ${info?.['abi_hash']}, the backend 0x${(RV32_ABI_HASH >>> 0).toString(16)}`);
  checkedPort = p;
  return p;
}

/** Run one script on the board; never throws for a failing assertion. */
export function runScriptRv32Board(name: string, opts: Rv32BoardOptions): ScriptResult {
  const p = opts.port;
  if (p !== checkedPort) throw new Error('runScriptRv32Board: open the port with openBoard()');
  const dir = specDir(opts.suite);
  const features = FEATURES[opts.suite];
  const script = JSON.parse(readFileSync(join(dir, `${name}.json`), 'utf8')) as { commands: Command[] };
  const r: ScriptResult = { name, passed: 0, failed: 0, skipped: 0, unsupported: 0, mismatches: 0, failures: [], notes: [] };
  const spectest: BoardInstance = { id: 0, exports: new Map(SPECTEST.map((n, i) => [n, [i, n.startsWith('global') ? 'global' : n === 'table' ? 'table' : n === 'memory' ? 'memory' : 'func']])) };
  const registered = new Map<string, BoardInstance>([['spectest', spectest]]);
  const named = new Map<string, BoardInstance>();
  let current: BoardInstance | null = null;
  let nextId = 1;
  let down: string | null = null;
  const images = new Map<string, { image: Uint8Array; meta: ImageMeta }>();
  const load = (file: string) => {
    let img = images.get(file);
    if (!img) {
      const out = compileRv32Image(new Uint8Array(readFileSync(join(dir, file))), { features, opt: opts.opt });
      images.set(file, (img = { image: out.image, meta: out.meta }));
    }
    return img;
  };
  /** a board command; a timeout marks the board down for the rest of the script */
  const board = <T>(f: () => T): T => {
    if (down) throw new BoardDown(down);
    try {
      return f();
    } catch (e) {
      if (!/^no "#OK /.test((e as Error).message)) throw e; // an answer, not a timeout
      down = `the board stopped answering (${(e as Error).message.split('\n')[0]})`;
      try {
        p.waitReady(30_000);
        down += '; it answers again (rebooted)';
      } catch {
        down += '; it does not answer';
      }
      throw new BoardDown(down);
    }
  };
  const instantiate = (file: string) => {
    const { image, meta } = load(file);
    const refs = meta.imports.map((im) => {
      const src = registered.get(im.module);
      const x = src?.exports.get(im.name);
      return src && x ? `${src.id}:${x[0]}` : '-';
    });
    const res = board(() => {
      uploadImage(p, image);
      return wInst(p, refs);
    });
    const id = nextId++;
    if (res.id !== id) throw new Error(`the board gave instance id ${res.id}, expected ${id} (${JSON.stringify(res)})`);
    const inst: BoardInstance = { id, exports: new Map(meta.exports.map((e, i) => [e.name, [i, e.kind]])) };
    return { res, inst };
  };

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
  /** emu.ts's message for a trap: element traps carry the element's index */
  const trapMessage = (code: number, index: number) => {
    const msg = TRAP_MESSAGES[code] ?? `trap ${code}`;
    return code === TRAP.undefinedElement || code === TRAP.uninitializedElement ? `${msg} ${index}` : msg;
  };
  /** the action's result bits; throws BoardTrap for a trap */
  const act = (c: Command): bigint[] => {
    const a = c.action!;
    const inst = a.module ? named.get(a.module) : current;
    if (!inst) throw new Error(`no module ${a.module ?? '(current)'}`);
    const ex = inst.exports.get(a.field);
    let res: CallResult;
    if (a.type === 'get') {
      if (!ex || ex[1] !== 'global') throw new Error(`no exported global ${a.field}`);
      res = board(() => wGet(p, inst.id, `#${ex[0]}`));
    } else {
      if (!ex || ex[1] !== 'func') throw new Error(`no exported function ${a.field}`);
      const args = (a.args ?? []).map(argBits);
      res = board(() => wCall(p, inst.id, `#${ex[0]}`, args));
    }
    if (res.kind === 'trap') throw new BoardTrap(trapMessage(res.code, res.index));
    if (res.kind === 'error') throw new Error(res.message);
    return res.values;
  };
  const call = (c: Command) => `${c.action!.field}(${(c.action!.args ?? []).map((a) => a.value).join(', ')})`;
  const hex = (v: bigint) => v.toString(16);

  board(() => {
    const lines = p.command('w reset', 30_000);
    if (!lines.some((l) => l.startsWith('#JSON '))) throw new Error(`w reset: ${lines.join(' | ')}`);
  });

  for (const c of script.commands) {
    try {
      switch (c.type) {
        case 'module': {
          current = null;
          const { res, inst } = instantiate(c.filename!);
          if (res.kind === 'ok') {
            current = inst;
            if (c.name) named.set(c.name, inst);
            r.passed++;
          } else fail(c, `${c.filename}: ${res.kind === 'trap' ? `trap: ${trapMessage(res.code, res.index)}` : res.message}`);
          break;
        }
        case 'register': {
          const inst = c.name ? named.get(c.name) : current;
          if (inst) registered.set(c.as!, inst);
          break;
        }
        case 'action':
          act(c);
          r.passed++;
          break;
        case 'assert_return': {
          const exp = c.expected ?? [];
          for (const e of exp) if (!['i32', 'i64', 'f32', 'f64', 'externref', 'funcref'].includes(e.type)) throw new Unsupported(`values of type ${e.type}`);
          let got: bigint[];
          try {
            got = act(c);
          } catch (e) {
            if (e instanceof BoardTrap) {
              fail(c, `${call(c)} trapped "${e.message}", expected [${exp.map((e) => `${e.type}:${e.value}`).join(', ')}]`);
              break;
            }
            throw e;
          }
          if (got.length === exp.length && exp.every((e, i) => resultMatches(got[i], e))) r.passed++;
          else fail(c, `${call(c)} = [${got.map(hex).join(', ')}], expected [${exp.map((e) => `${e.type}:${e.value}`).join(', ')}]`);
          break;
        }
        case 'assert_trap':
        case 'assert_exhaustion':
          try {
            const got = act(c);
            fail(c, `${call(c)} returned [${got.map(hex).join(', ')}], expected a trap "${c.text}"`);
          } catch (e) {
            if (e instanceof BoardTrap) refused(c, e.message);
            else if (e instanceof Unsupported || e instanceof BoardDown) throw e;
            else fail(c, `${call(c)} threw ${(e as Error).message}, expected a trap "${c.text}"`);
          }
          break;
        case 'assert_malformed':
        case 'assert_invalid':
          if (c.module_type === 'text') {
            r.skipped++;
            break;
          }
          try {
            load(c.filename!);
            fail(c, `${c.filename} was accepted, expected "${c.text}"`);
          } catch (e) {
            if (e instanceof CompileError) refused(c, e.message);
            else fail(c, `${c.filename} threw ${(e as Error).stack}`);
          }
          break;
        case 'assert_unlinkable':
        case 'assert_uninstantiable': {
          const { res } = instantiate(c.filename!);
          if (res.kind === 'ok') fail(c, `${c.filename} was instantiated, expected "${c.text}"`);
          else if (c.type === 'assert_unlinkable' && res.kind === 'link') refused(c, res.message);
          else if (c.type === 'assert_uninstantiable' && res.kind === 'trap') refused(c, trapMessage(res.code, res.index));
          else fail(c, `${c.filename}: ${res.kind === 'trap' ? `trap: ${trapMessage(res.code, res.index)}` : `${res.kind}: ${res.message}`}`);
          break;
        }
        default:
          throw new Unsupported(`command ${c.type}`);
      }
    } catch (e) {
      if (e instanceof Unsupported) {
        r.skipped++;
        r.notes.push(`${name}:${c.line} ${c.type}: skipped: ${e.message}`);
      } else fail(c, e instanceof BoardDown ? e.message : ((e as Error).stack ?? String(e)));
    }
  }
  return r;
}
