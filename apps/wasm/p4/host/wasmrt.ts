// wasmrt.ts — the host side of the firmware's runtime for the RV32 backend's code images (firmware/main/wasmrt.c,
// console command `w`): upload an image, instantiate it, call an export. Used by p4.ts (the benchmarks) and by the spec
// suite's board engine (apps/wasm/src/spec/rv32board.ts).
//
// The protocol (wasmrt.c's header has the full list): `w up N`, then `w put OFF BASE64` lines, then `w inst REF...`
// with one REF per import (INSTANCE:EXPORT-INDEX, or "-"); every `w inst` takes the next instance id, failed or not,
// and `w reset` starts again at 1 (0 is the spectest instance). `w call ID EXPORT HEX...` passes Wasm values as their
// bits in hex and prints "#R HEX..." or "#TRAP CODE INDEX".

import type { Port } from './serial.ts';

/** bytes per `w put` line: 3,200 base64 characters (the console reads lines of up to 4,095 bytes) */
export const PUT_BYTES = 2400;

function check(lines: readonly string[]): readonly string[] {
  const e = lines.find((l) => l.startsWith('#ERR'));
  if (e) throw new Error(`board: ${e}`);
  return lines;
}

/** Sends an image to the board's upload buffer. */
export function uploadImage(p: Port, img: Uint8Array): void {
  check(p.command(`w up ${img.length}`, 10_000));
  for (let off = 0; off < img.length; off += PUT_BYTES)
    check(p.command(`w put ${off} ${Buffer.from(img.subarray(off, off + PUT_BYTES)).toString('base64')}`, 10_000));
}

export type InstResult =
  | { kind: 'ok'; id: number; us: number; codeBytes: number; ctxBytes: number; pages: number }
  | { kind: 'link'; id: number; message: string }
  | { kind: 'trap'; id: number; code: number; index: number }
  | { kind: 'error'; id: number; message: string };

/** Instantiates the uploaded image with its imports resolved to REFs (INSTANCE:EXPORT-INDEX or "-"). */
export function wInst(p: Port, refs: readonly string[], timeoutMs = 120_000): InstResult {
  const lines = p.command(`w inst${refs.map((r) => ` ${r}`).join('')}`, timeoutMs);
  for (const l of lines) {
    let m = /^#I (\d+) (\d+) (\d+) (\d+) (\d+)$/.exec(l);
    if (m) return { kind: 'ok', id: +m[1]!, us: +m[2]!, codeBytes: +m[3]!, ctxBytes: +m[4]!, pages: +m[5]! };
    m = /^#LINK (\d+) (.*)$/.exec(l);
    if (m) return { kind: 'link', id: +m[1]!, message: m[2]! };
    m = /^#TRAP (\d+) (\d+) (\d+)$/.exec(l);
    if (m) return { kind: 'trap', id: +m[1]!, code: +m[2]!, index: +m[3]! };
    m = /^#ERR (\d+) (.*)$/.exec(l);
    if (m) return { kind: 'error', id: +m[1]!, message: m[2]! };
  }
  return { kind: 'error', id: -1, message: `no answer to w inst: ${lines.join(' | ')}` };
}

export type CallResult =
  | { kind: 'ok'; values: bigint[] }
  | { kind: 'trap'; code: number; index: number }
  | { kind: 'error'; message: string };

/** Calls export EXPORT (#index or a name) of instance id with the bits of its arguments. */
export function wCall(p: Port, id: number, exportRef: string, args: readonly bigint[], timeoutMs = 60_000): CallResult {
  const lines = p.command(`w call ${id} ${exportRef}${args.map((a) => ` ${a.toString(16)}`).join('')}`, timeoutMs);
  return parseValues(lines);
}

/** Reads exported global EXPORT of instance id. */
export function wGet(p: Port, id: number, exportRef: string): CallResult {
  return parseValues(p.command(`w get ${id} ${exportRef}`, 10_000));
}

function parseValues(lines: readonly string[]): CallResult {
  for (const l of lines) {
    if (l === '#R' || l.startsWith('#R ')) return { kind: 'ok', values: l.split(' ').slice(1).filter(Boolean).map((h) => BigInt(`0x${h}`)) };
    const m = /^#TRAP (\d+) (\d+)$/.exec(l);
    if (m) return { kind: 'trap', code: +m[1]!, index: +m[2]! };
    if (l.startsWith('#ERR')) return { kind: 'error', message: l };
  }
  return { kind: 'error', message: `no answer: ${lines.join(' | ')}` };
}
