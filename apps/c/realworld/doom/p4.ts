// p4.ts — ctk-c's Doom on the PicoCalc's ESP32-P4 (CTK-019 D5). The firmware is apps/wasm/p4's p4wasm built with
// Doom's component (apps/c/realworld/doom/p4/ctkdoom: the LCD, the keyboard, the SD card, the host module ctk_dg):
//
//   source ~/esp/esp-idf-5.4.2/export.sh; cd apps/wasm/p4/firmware
//   idf.py -B build-doom -D P4_DOOM=1 -D P4_NATIVE_BENCH=OFF -D SDKCONFIG=build-doom/sdkconfig \
//     -D SDKCONFIG_DEFAULTS="sdkconfig.defaults;../../../c/realworld/doom/p4/sdkconfig.doom" build
//   idf.py -B build-doom (the same -D options) -p PORT app-flash
//
// Take the board lease first (gb-riscv32's tools/board-lock.sh acquire <role>); one process on the port at a time.
//
//   node --conditions=ctk-source --stack-size=4000 apps/c/realworld/doom/p4.ts build
//        the playable module (build.ts) compiled by ctk-backend's RV32 backend: apps/c/out/doom/doom.rv32.img and .json
//   … p4.ts put [--iwad freedoom2.wad] [--baud 4000000]
//        the WAD and the image to the SD card's /sd/doom (skipped when the card has the same bytes)
//   … p4.ts play [--iwad freedoom2.wad] [--sync | --no-lcd] [--lcd-hz N] [--watch SECONDS] [DOOM ARG…]
//        (play pushes frames asynchronously unless --sync: 53 fps against 30 in the timedemo, CTK-019 diary Step 11)
//        starts Doom (it keeps running after the script ends; quit from Doom's menu, or reset the board)
//   … p4.ts timedemo [--iwad freedoom2.wad] [--demo demo1] [--no-lcd | --async] [--lcd-hz N] [--image NAME]
//   … p4.ts gcc-timedemo [--iwad …] [--demo …] [--no-lcd | --async] [--lcd-hz N]
//        the reference: the same Doom compiled by gcc -O2 into the firmware (gccdoom); reboots the board first
//        (--async: the frame is handed to a task on core 0 that pushes it; --lcd-hz: the panel's SPI clock, which the
//        firmware keeps until the next one or a reset; the default is 60 MHz)
//        Doom's -timedemo to its end: Doom's "timed" line, frames per second, the time spent drawing
// $P4_PORT overrides the port (default: the CH343's by-id path).

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { crc32 } from 'node:zlib';
import { compileRv32Mid } from '@go-go-golems/ctk-backend/rv32';
import { loadProject } from '../manifest.ts';
import { readProgram } from '../../src/midfile.ts';
import { buildDoom, DEFAULT_OUT } from './build.ts';
import { Port } from '../../../wasm/p4/host/serial.ts';
import { WASI_FUNCS } from '../../../wasm/p4/host/wasi.ts';
import { wInst } from '../../../wasm/p4/host/wasmrt.ts';

const IMG = join(DEFAULT_OUT, 'doom.rv32.img');
const META = join(DEFAULT_OUT, 'doom.rv32.json');
/** images on the card: NAME.img from apps/c/out/doom/NAME.rv32.img (`build` writes doom; keep others by copying, e.g.
 * doom-noopt.rv32.img and .json: a build before a compiler change, for comparisons) */
const imageFiles = (name: string) => ({ img: join(DEFAULT_OUT, `${name}.rv32.img`), meta: join(DEFAULT_OUT, `${name}.rv32.json`) });
const CTK_DG = ['init', 'set_palette', 'draw_frame', 'sleep_ms', 'ticks_ms', 'get_key', 'set_title']; // doom_p4.c's order

interface Meta {
  imports: { module: string; name: string; kind: string }[];
  image_bytes: number;
  code_bytes: number;
  compile_ms: number;
}

export async function buildImage(): Promise<Meta> {
  const b = await buildDoom(DEFAULT_OUT, []);
  const t0 = performance.now();
  const prog = readProgram(b.mid);
  const out = compileRv32Mid(prog.module, prog.ir, {});
  const meta: Meta = {
    imports: out.meta.imports.map(i => ({ module: i.module, name: i.name, kind: i.kind })),
    image_bytes: out.image.length,
    code_bytes: out.assembled.bytes.length,
    compile_ms: Math.round(performance.now() - t0),
  };
  writeFileSync(IMG, out.image);
  writeFileSync(META, JSON.stringify(meta, null, 1) + '\n');
  process.stderr.write(`doom: ${IMG}: ${meta.image_bytes} bytes (code ${meta.code_bytes}), ${meta.compile_ms} ms\n`);
  return meta;
}

const stty = (p: Port, baud: number) => execFileSync('stty', ['-F', p.path, String(baud)]);

/** a file to /sd/doom/REL with doom_p4.c's recv (blocks of 4096 bytes and their CRC-32), unless it is there already */
export function put(p: Port, data: Uint8Array, rel: string, baud = 4_000_000): void {
  const crc = crc32(data) >>> 0;
  const hex = crc.toString(16).padStart(8, '0');
  const have = p.command(`sd crc ${rel}`, 120_000).find(l => l.startsWith('#CRC '));
  if (have === `#CRC ${rel} ${data.length} ${hex}`) {
    process.stderr.write(`doom: ${rel}: on the card already\n`);
    return;
  }
  p.drain();
  p.write(`\nrecv ${rel} ${data.length} ${hex} ${baud}\n`);
  for (;;) {
    const l = p.line(10_000);
    if (l === null) throw new Error('recv: no "#RECV ready"');
    if (l.startsWith('#RECV ready')) break;
    if (l.startsWith('#RECV ')) throw new Error(l);
  }
  const t0 = Date.now();
  if (baud !== 115200) {
    stty(p, baud);
    p.drain();
  }
  const B = 4096;
  try {
    for (let k = 0, off = 0, tries = 0; off < data.length; ) {
      const blk = data.subarray(off, off + B);
      const c = Buffer.alloc(4);
      c.writeUInt32LE(crc32(blk) >>> 0);
      p.write(Buffer.concat([blk, c]).toString('latin1'));
      const l = p.line(3000);
      if (l === `#A ${k}`) {
        off += blk.length;
        k++;
        tries = 0;
        if (k % 512 === 0) process.stderr.write(`  ${rel}: ${off >> 20} MB\n`);
      } else if (++tries > 8) throw new Error(`recv: block ${k}: ${l}`);
    }
  } finally {
    if (baud !== 115200) {
      execFileSync('sleep', ['0.1']);
      stty(p, 115200);
    }
  }
  for (;;) {
    const l = p.line(300_000);
    if (l === null) throw new Error('recv: no result');
    if (l.startsWith('#RECV ')) {
      process.stderr.write(`doom: ${rel}: ${l} (${((Date.now() - t0) / 1000).toFixed(1)} s)\n`);
      if (l.includes('"error"')) throw new Error(l);
    }
    if (l.endsWith('#OK recv')) return;
  }
}

const hexArg = (a: string) => `x${Buffer.from(a, 'latin1').toString('hex')}`;

/** sets up Doom with ARGS (the program's name first) and sends `w call ID _start`; returns the board's id for it */
export function start(p: Port, args: string[], opts: { lcd: 'on' | 'off' | 'async'; hz?: number; image?: string }): void {
  const image = opts.image ?? 'doom';
  const { meta: metaFile } = imageFiles(image);
  if (!existsSync(metaFile)) throw new Error(`${metaFile}: run p4.ts build`);
  const meta = JSON.parse(readFileSync(metaFile, 'utf8')) as Meta;
  p.command('w reset', 10_000);
  const check = (lines: string[]) => {
    const e = lines.find(l => l.startsWith('#ERR'));
    if (e) throw new Error(`board: ${e}`);
    return lines;
  };
  if (opts.hz) process.stderr.write(`doom: ${check(p.command(`dg lcd hz ${opts.hz}`)).join(' ')}\n`);
  check(p.command(`dg lcd ${opts.lcd}`));
  check(p.command('w wasi-root /sd/doom'));
  const w = check(p.command(`w wasi ${args.map(hexArg).join(' ')}`));
  const wasi = Number(/^#WASI (\d+)$/.exec(w.find(l => l.startsWith('#WASI')) ?? '')?.[1] ?? NaN);
  const h = check(p.command('w host ctk_dg'));
  const dg = Number(/^#HOST (\d+)$/.exec(h.find(l => l.startsWith('#HOST')) ?? '')?.[1] ?? NaN);
  if (Number.isNaN(wasi) || Number.isNaN(dg)) throw new Error(`board: ${[...w, ...h].join(' | ')}`);
  check(p.command(`w load /sd/doom/${image}.img`, 60_000));
  const refs = meta.imports.map(im => {
    const k = im.module === 'wasi_snapshot_preview1' ? WASI_FUNCS.indexOf(im.name) : im.module === 'ctk_dg' ? CTK_DG.indexOf(im.name) : -1;
    if (k < 0) throw new Error(`no board function for ${im.module}.${im.name}`);
    return `${im.module === 'ctk_dg' ? dg : wasi}:${k}`;
  });
  const inst = wInst(p, refs);
  if (inst.kind !== 'ok') throw new Error(`board: instantiation: ${JSON.stringify(inst)}`);
  process.stderr.write(`doom: instantiated in ${(inst.us / 1000).toFixed(0)} ms (code ${inst.codeBytes} bytes)\n`);
  p.drain();
  p.write(`\nw call ${inst.id} _start\n`);
}

const unescape = (s: string) => s.replace(/\\x([0-9a-f]{2})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)));

/** the program's output until it exits (or `ms` pass): its exit code, or null */
export function follow(p: Port, ms: number, onLine: (fd: number, text: string) => void): number | null {
  const end = Date.now() + ms;
  for (;;) {
    const l = p.line(Math.max(0, end - Date.now()));
    if (l === null) return null;
    const o = /^#O ([12]) (.*)$/.exec(l);
    if (o) onLine(Number(o[1]), unescape(o[2]!));
    else if (/^#EXIT (\d+)$/.test(l)) return Number(l.slice(6)) & 255; // proc_exit's code is a u32: exit(-1) is 255
    else if (/^#TRAP /.test(l) || l.startsWith('#ERR')) throw new Error(`board: ${l}`);
    else if (l.startsWith('dg: ')) process.stderr.write(`${l}\n`);
  }
}

if (process.argv[1] && new URL(import.meta.url).pathname === resolve(process.argv[1])) {
  const argv = process.argv.slice(2);
  const opt = (name: string, dflt: string) => {
    const i = argv.indexOf(name);
    if (i < 0) return dflt;
    const v = argv[i + 1]!;
    argv.splice(i, 2);
    return v;
  };
  const flag = (name: string) => {
    const i = argv.indexOf(name);
    if (i >= 0) argv.splice(i, 1);
    return i >= 0;
  };
  const cmd = argv.shift();
  const iwad = opt('--iwad', 'freedoom2.wad');
  const hz = Number(opt('--lcd-hz', '0')) || undefined;
  const image = opt('--image', 'doom');
  const lcdMode = (dflt: 'on' | 'async' = 'on'): 'on' | 'off' | 'async' =>
    flag('--no-lcd') ? 'off' : flag('--async') ? 'async' : flag('--sync') ? 'on' : dflt;
  if (cmd === 'build') {
    await buildImage();
  } else {
    const p = new Port();
    try {
      p.waitReady();
      if (cmd === 'put') {
        const baud = Number(opt('--baud', '4000000'));
        const wads = join(loadProject('doom').extract, '1', 'freedoom-0.13.0');
        put(p, readFileSync(join(wads, iwad)), iwad, baud);
        for (const name of ['doom', 'doom-noopt']) if (existsSync(imageFiles(name).img)) put(p, readFileSync(imageFiles(name).img), `${name}.img`, baud);
      } else if (cmd === 'play') {
        const watch = Number(opt('--watch', '30'));
        const lcd = lcdMode('async');
        start(p, ['doom', '-iwad', iwad, ...argv], { lcd, hz });
        const code = follow(p, watch * 1000, (fd, t) => process.stdout.write(t));
        process.stderr.write(code === null ? `doom: still running after ${watch} s; the board keeps playing\n` : `doom: exited with ${code}\n`);
      } else if (cmd === 'timedemo') {
        const demo = opt('--demo', 'demo1');
        const lcd = lcdMode();
        const t0 = Date.now();
        start(p, ['doom', '-iwad', iwad, '-timedemo', demo, '-nogui'], { lcd, hz, image });
        let timed = '';
        const code = follow(p, 1_800_000, (fd, t) => {
          if (fd === 2 && t.startsWith('timed')) timed = t.trim();
        });
        const ms = Date.now() - t0;
        const dg = p.command('dg').find(l => l.startsWith('#DG')) ?? '';
        process.stdout.write(`${image} ${iwad} ${demo} lcd ${lcd}: exit ${code}; ${timed}; ${dg}; ${(ms / 1000).toFixed(1)} s on the host's clock\n`);
      } else if (cmd === 'gcc-timedemo') {
        const demo = opt('--demo', 'demo1');
        const lcd = lcdMode();
        p.drain();
        p.write('\nreboot\n');
        execFileSync('sleep', ['3']);
        p.waitReady(30_000);
        if (hz) p.command(`dg lcd hz ${hz}`);
        p.command(`dg lcd ${lcd}`);
        const t0 = Date.now();
        p.drain();
        p.write(`\ndoomgcc -iwad /sd/doom/${iwad} -timedemo ${demo} -nogui\n`);
        let timed = '';
        let code: number | null = null;
        for (;;) {
          const l = p.line(1_800_000);
          if (l === null) throw new Error('doomgcc: no end');
          if (l.startsWith('timed')) timed = l.trim();
          else if (l.startsWith('dg: ') || l.startsWith('doomgcc: ')) process.stderr.write(`${l}\n`);
          else if (l.startsWith('#ERR')) throw new Error(l);
          const x = /^#EXIT (\d+)$/.exec(l);
          if (x) code = Number(x[1]);
          if (l.endsWith('#OK doomgcc')) break;
        }
        const ms = Date.now() - t0;
        const dg = p.command('dg').find(l => l.startsWith('#DG')) ?? '';
        process.stdout.write(`gcc ${iwad} ${demo} lcd ${lcd}: exit ${code}; ${timed}; ${dg}; ${(ms / 1000).toFixed(1)} s on the host's clock\n`);
      } else {
        throw new Error('p4.ts build | put | play | timedemo');
      }
    } finally {
      p.close();
    }
  }
}
