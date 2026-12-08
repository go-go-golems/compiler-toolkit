// 26-p4-doom-hashes.ts — Doom's frame hashes on the PicoCalc's ESP32-P4 (CTK-015 phase 4c): the headless program of
// the realworld manifest (doomgeneric_ctk_headless.c: every frame hashed, a running digest, a deterministic clock),
// compiled by a tree's RV32 backend and run on the board as a WASI command, as p4.ts runs the playable Doom. Its
// `final FRAMES DIGEST` must be the native reference's (the manifest's check: freedoom2 DEMO1, `final 2702 a565931c`).
// Run from a tree with apps/c (this one); the board needs ../p4.ts's firmware (the Doom component) and the WAD on the
// card (`p4.ts put`). Take the board lease first.
//
//   node --conditions=ctk-source --stack-size=4000 26-p4-doom-hashes.ts mid OUT.mid
//        the headless program in mid, by this tree's ctk-c
//   … 26-p4-doom-hashes.ts image TREE IN.mid OUT_PREFIX
//        TREE's RV32 backend: OUT_PREFIX.img and OUT_PREFIX.json (the imports)
//   … 26-p4-doom-hashes.ts run PREFIX [--demo demo1] [--iwad freedoom2.wad]
//        PREFIX.img and the demo's list of undefined frames to /sd/doom, then the timedemo; prints its digests
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(here, '../../../../../..');
const [cmd, ...args] = process.argv.slice(2);

if (cmd === 'mid') {
  const { loadProject, programs } = await import(pathToFileURL(join(REPO, 'apps/c/realworld/manifest.ts')).href);
  const { buildCtkc } = await import(pathToFileURL(join(REPO, 'apps/c/realworld/build.ts')).href);
  const p = loadProject('doom');
  const prog = programs(p.m).find((x: { name: string }) => x.name === 'doom');
  const r = buildCtkc(p, prog, resolve(args[0]!));
  if (!r.ok) throw new Error(`ctk-c: ${r.class}: ${r.error}`);
  process.stderr.write(`doom (headless): ${r.lines} lines in ${Math.round(r.ms)} ms -> ${args[0]}\n`);
} else if (cmd === 'image') {
  const [tree, mid, prefix] = args;
  const T = resolve(tree!);
  const { readProgram } = await import(pathToFileURL(join(T, 'apps/c/src/run/midfile.ts')).href);
  const { compileRv32Mid } = await import(pathToFileURL(join(T, 'packages/backend/src/rv32/index.ts')).href);
  const prog = readProgram(resolve(mid!));
  const out = compileRv32Mid(prog.module, prog.ir, {});
  writeFileSync(`${prefix}.img`, out.image);
  const meta = { imports: out.meta.imports.map((i: any) => ({ module: i.module, name: i.name, kind: i.kind })), image_bytes: out.image.length, code_bytes: out.assembled.bytes.length };
  writeFileSync(`${prefix}.json`, JSON.stringify(meta, null, 1) + '\n');
  process.stderr.write(`${prefix}.img: ${meta.image_bytes} bytes (code ${meta.code_bytes})\n`);
} else if (cmd === 'run') {
  const opt = (name: string, dflt: string) => {
    const i = args.indexOf(name);
    if (i < 0) return dflt;
    const v = args[i + 1]!;
    args.splice(i, 2);
    return v;
  };
  const demo = opt('--demo', 'demo1');
  const iwad = opt('--iwad', 'freedoom2.wad');
  const prefix = resolve(args[0]!);
  const name = basename(prefix);
  const { put } = await import(pathToFileURL(join(REPO, 'apps/c/realworld/doom/p4.ts')).href);
  const { Port } = await import(pathToFileURL(join(REPO, 'apps/wasm/p4/host/serial.ts')).href);
  const { WASI_FUNCS } = await import(pathToFileURL(join(REPO, 'apps/wasm/p4/host/wasi.ts')).href);
  const { wInst } = await import(pathToFileURL(join(REPO, 'apps/wasm/p4/host/wasmrt.ts')).href);
  const meta = JSON.parse(readFileSync(`${prefix}.json`, 'utf8')) as { imports: { module: string; name: string }[] };
  const p = new Port();
  try {
    p.waitReady();
    put(p, readFileSync(`${prefix}.img`), `${name}.img`);
    put(p, readFileSync(join(REPO, `apps/c/realworld/doom/undefined/${iwad.replace('.wad', '')}-${demo}.txt`)), 'undefined.txt');
    const check = (lines: string[]) => {
      const e = lines.find(l => l.startsWith('#ERR'));
      if (e) throw new Error(`board: ${e}`);
      return lines;
    };
    p.command('w reset', 10_000);
    check(p.command('w wasi-root /sd/doom'));
    const argv = ['doom', '-iwad', iwad, '-timedemo', demo, '-nogui', '-ctkquiet', '-ctkskip', 'undefined.txt'];
    const w = check(p.command(`w wasi ${argv.map(a => `x${Buffer.from(a, 'latin1').toString('hex')}`).join(' ')}`));
    const wasi = Number(/^#WASI (\d+)$/.exec(w.find(l => l.startsWith('#WASI')) ?? '')?.[1] ?? NaN);
    if (Number.isNaN(wasi)) throw new Error(`board: ${w.join(' | ')}`);
    check(p.command(`w load /sd/doom/${name}.img`, 60_000));
    const refs = meta.imports.map(im => {
      let k = im.module === 'wasi_snapshot_preview1' ? WASI_FUNCS.indexOf(im.name) : -1;
      // poll_oneoff (nanosleep) is imported but never called with the deterministic clock (which counts the sleeps it is
      // asked for, so the digests do not depend on them): the firmware has none, so it is bound to fd_write, the
      // firmware's function of its type (i32 i32 i32 i32) -> i32
      if (k < 0 && im.module === 'wasi_snapshot_preview1' && im.name === 'poll_oneoff') k = WASI_FUNCS.indexOf('fd_write');
      if (k < 0) throw new Error(`no board function for ${im.module}.${im.name}`);
      return `${wasi}:${k}`;
    });
    const inst = wInst(p, refs);
    if (inst.kind !== 'ok') throw new Error(`board: instantiation: ${JSON.stringify(inst)}`);
    p.drain();
    const t0 = Date.now();
    p.write(`\nw call ${inst.id} _start\n`);
    const unescape = (s: string) => s.replace(/\\x([0-9a-f]{2})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)));
    let code: number | null = null;
    const out: string[] = [];
    const partial = ['', '', ''];
    for (;;) {
      const l = p.line(1_800_000);
      if (l === null) throw new Error('no end');
      const o = /^#O ([12]) (.*)$/.exec(l);
      if (o) {
        // output arrives in pieces: keep whole lines
        const fd = Number(o[1]);
        partial[fd] += unescape(o[2]!);
        const parts = partial[fd]!.split('\n');
        partial[fd] = parts.pop()!;
        for (const t of parts) if (/^(digest|final|timed)/.test(t)) out.push(t);
      } else if (/^#EXIT (\d+)$/.test(l)) {
        code = Number(l.slice(6)) & 255;
        break;
      } else if (/^#TRAP /.test(l) || l.startsWith('#ERR')) throw new Error(`board: ${l}`);
    }
    for (const t of partial) if (/^(digest|final|timed)/.test(t)) out.push(t);
    process.stdout.write(`${name} ${iwad} ${demo}: exit ${code}; ${((Date.now() - t0) / 1000).toFixed(1)} s\n${out.filter(l => !l.startsWith('digest')).join('\n')}\n`);
    process.stdout.write(`${out.filter(l => l.startsWith('digest')).join('; ')}\n`);
  } finally {
    p.close();
  }
} else throw new Error('usage: 26-p4-doom-hashes.ts mid OUT.mid | image TREE IN.mid OUT_PREFIX | run PREFIX');
