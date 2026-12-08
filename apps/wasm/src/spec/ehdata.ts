// spec/ehdata.ts — the exception-handling spec suite's test data: where it is, and the script that fetches and
// converts it (the gate's `eh-spec` fetch runs this; the suite's pins name both archives).
//
// The sources are the official WebAssembly spec repository's test/core/exceptions scripts (tag, throw, throw_ref,
// try_table), converted to JSON scripts and binary modules by wabt's wast2json, as apps/wasm/src/spec/data.ts does
// for v1 and v2 out of wazero's copy. Two adjustments, made here and only here:
//
//   - tag.wast and try_table.wast use constructs of the proposals merged after exception handling (recursion
//     groups, subtyping, typed function references) that wabt does not read: `(rec …)` groups are spliced out,
//     tag.wast is cut before its `(sub …)` typing tests, and try_table.wast before its typed-reference module;
//   - cast.wast (ref.cast, GC) is not converted at all.
//
// The conversion runs on every host that fetches (uu x86-64, bling AArch64): wabt is fetched per architecture,
// both archives pinned by sha256. wast2json's output is deterministic, so every host converts the same bytes.
//
//   $CTK_EH_SPEC_DIR                 a directory with the four scripts' .json and .wasm, used as it is
//   $CTK_THIRD_PARTY/eh-spec         otherwise (default: _third_party beside the repository, as apps/c/realworld);
//                                    the directory is the fetch's name, which is what a gate host's data probe
//                                    looks for
//
//   node apps/wasm/src/spec/ehdata.ts   download (once), check, convert; prints the directory

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const EH_SPEC = {
  name: 'wasm-eh-spectest',
  /** the WebAssembly spec repository at the commit the scripts come from */
  spec: {
    url: 'https://github.com/WebAssembly/spec/archive/4be0857b2e017869ed4c1e7e834a08bdada5caf8.tar.gz',
    archive: 'wasm-spec-4be0857.tar.gz',
    sha256: 'e4c303ac6999a62dc6e300be324fde957128edfc825ceda8e0504325b4177a7a',
    dir: 'spec-4be0857b2e017869ed4c1e7e834a08bdada5caf8/test/core/exceptions',
  },
  /** wabt, whose wast2json converts; per architecture, as the gate's hosts are */
  wabt: {
    version: '1.0.42',
    archives: {
      x64: { file: 'wabt-1.0.42-linux-x64.tar.gz', url: 'https://github.com/WebAssembly/wabt/releases/download/1.0.42/wabt-1.0.42-linux-x64.tar.gz', sha256: '84895407a6bbb80e918f33b16b2fb2206021c150b6bc9ff6f761263a745ab131' },
      arm64: { file: 'wabt-1.0.42-linux-arm64.tar.gz', url: 'https://github.com/WebAssembly/wabt/releases/download/1.0.42/wabt-1.0.42-linux-arm64.tar.gz', sha256: 'a7632c1cc66f70886441842ecf5a2ffa91a98c79e026059458451234ad013ea8' },
    },
  },
  /** the scripts converted, and how many files each leaves behind (the .json and its modules) */
  scripts: { tag: 7, throw: 5, throw_ref: 5, try_table: 14 },
  /** the commands' counts, checked after the conversion (what the suites expect is in the gate's scripts) */
} as const;

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');

function thirdParty(): string {
  return process.env['CTK_THIRD_PARTY'] || join(REPO, '..', '_third_party');
}

export function ehSpecRoot(): string {
  // the fetch's name (`eh-spec`) is also the directory a gate host's data probe checks, so the fetched data lives
  // there rather than under the archive's long name
  return process.env['CTK_EH_SPEC_DIR'] || join(thirdParty(), 'eh-spec');
}

/** the machine the fetch runs on: wabt's archive for it */
function arch(): 'x64' | 'arm64' {
  return process.arch === 'arm64' ? 'arm64' : 'x64';
}

/** the sha256 of a file */
function sha256(file: string): string {
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

/** download `url` into the archives directory unless it is there with the pinned sha256 (a wrong one is deleted) */
function download(url: string, file: string, sum: string, log: string[]): void {
  if (!existsSync(file) || sha256(file) !== sum) {
    const part = `${file}.part`;
    rmSync(part, { force: true });
    execFileSync('curl', ['-fsSL', '--proto', '=https', '--proto-redir', '=https', '--max-redirs', '5', '--retry', '2', '-o', part, url], {
      stdio: ['ignore', 'ignore', 'inherit'],
    });
    if (sha256(part) !== sum) {
      rmSync(part, { force: true });
      throw new Error(`${url}: sha256 ${sha256(part)}, expected ${sum}; the download was deleted`);
    }
    renameSync(part, file);
    log.push(`downloaded ${url}`);
  }
  log.push(`sha256 ok: ${file}`);
}

/** splice the balanced `(rec …)` groups out of a .wast text, keeping their contents */
function spliceRec(text: string): string {
  const out: string[] = [];
  let i = 0;
  for (;;) {
    const j = text.indexOf('(rec', i);
    if (j < 0) {
      out.push(text.slice(i));
      return out.join('');
    }
    out.push(text.slice(i, j));
    let depth = 0,
      k = j;
    for (; k < text.length; k++) {
      if (text[k] === '(') depth++;
      else if (text[k] === ')') {
        depth--;
        if (depth === 0) break;
      }
    }
    out.push(text.slice(j + 4, k)); // without the `(rec` and its closing `)`
    i = k + 1;
  }
}

/** the converted .wast of one script, with the adjustments of the header comment */
function prepare(name: 'tag' | 'throw' | 'throw_ref' | 'try_table', text: string): string {
  if (name === 'throw' || name === 'throw_ref') return text;
  if (name === 'tag') {
    let t = spliceRec(text);
    // the link-time typing tests after `(register "M")` (and the `(sub …)` tests after them) decide type *identity*
    // (recursion groups, subtyping), which this engine does not model: its tag imports match structurally. Cut them.
    const m = t.indexOf('(register "M")');
    const k = m >= 0 ? t.indexOf('(assert_unlinkable', m) : -1;
    return k >= 0 ? t.slice(0, k) : t;
  }
  let t = text;
  // try_table's two return_call functions (the tail-call proposal, not implemented here) and their assertions
  for (;;) {
    const j = t.search(/\(func \(export "return-call/);
    if (j < 0) break;
    let depth = 0,
      q = j;
    for (; q < t.length; q++) {
      if (t[q] === '(') depth++;
      else if (t[q] === ')') {
        depth--;
        if (depth === 0) break;
      }
    }
    t = t.slice(0, j) + t.slice(q + 1);
  }
  t = t.replace(/\(assert_exception \(invoke "return-call[^)]*\)\)+\n?/g, '');
  const k = t.indexOf('(param (ref $t))'); // the typed-function-references module
  return k >= 0 ? t.slice(0, t.lastIndexOf('(module', k)) : t;
}

/** download, check, convert; returns what happened, one line each */
export function fetchEhSpecData(): string[] {
  const log: string[] = [];
  const root = ehSpecRoot();
  if (existsSync(root)) {
    const n = readdirSync(root).length;
    if (n !== 31 && !process.env['CTK_EH_SPEC_DIR'])
      throw new Error(`${root}: ${n} files, expected 31: remove ${root} and fetch again`);
    return [`extracted already: ${root}`];
  }
  const archives = join(thirdParty(), 'archives');
  mkdirSync(archives, { recursive: true });
  const specFile = join(archives, EH_SPEC.spec.archive);
  download(EH_SPEC.spec.url, specFile, EH_SPEC.spec.sha256, log);
  const wabt = EH_SPEC.wabt.archives[arch()];
  const wabtFile = join(archives, wabt.file);
  download(wabt.url, wabtFile, wabt.sha256, log);

  const tmp = `${root}.tmp-${process.pid}`;
  rmSync(tmp, { recursive: true, force: true });
  try {
    const src = join(tmp, 'src');
    mkdirSync(src, { recursive: true });
    execFileSync('tar', ['-xzf', specFile, '-C', src, '--no-same-owner', '--no-same-permissions', EH_SPEC.spec.dir], {
      stdio: ['ignore', 'ignore', 'inherit'],
    });
    const wabtDir = join(tmp, 'wabt');
    mkdirSync(wabtDir, { recursive: true });
    execFileSync('tar', ['-xzf', wabtFile, '-C', wabtDir, '--no-same-owner', '--no-same-permissions'], {
      stdio: ['ignore', 'ignore', 'inherit'],
    });
    const wast2json = join(wabtDir, `wabt-${EH_SPEC.wabt.version}`, 'bin', 'wast2json');
    for (const name of Object.keys(EH_SPEC.scripts) as (keyof typeof EH_SPEC.scripts)[]) {
      const prepared = prepare(name, readFileSync(join(src, EH_SPEC.spec.dir, `${name}.wast`), 'utf8'));
      // the .wast goes beside the output under its plain name, so wast2json's `source_filename` (the only host-
      // dependent part of its output) is the same everywhere
      writeText(join(tmp, `${name}.wast`), prepared);
      const out = join(tmp, name);
      mkdirSync(out, { recursive: true });
      execFileSync(wast2json, [`${name}.wast`, '-o', join(out, `${name}.json`)], { cwd: tmp, stdio: ['ignore', 'ignore', 'inherit'] });
      const n = readdirSync(out).length;
      if (n !== EH_SPEC.scripts[name]) throw new Error(`${name}: ${n} files, expected ${EH_SPEC.scripts[name]}`);
      log.push(`${name}: ${n} files`);
    }
    mkdirSync(dirname(root), { recursive: true });
    // the four scripts' files into one flat directory, as the v1/v2 suites read theirs (nothing else stays: the
    // prepared .wast files and the working directories go, so the extraction is exactly the 31 files)
    for (const name of Object.keys(EH_SPEC.scripts))
      for (const f of readdirSync(join(tmp, name))) renameSync(join(tmp, name, f), join(tmp, f));
    for (const name of Object.keys(EH_SPEC.scripts)) rmSync(join(tmp, name), { recursive: true, force: true });
    for (const name of Object.keys(EH_SPEC.scripts)) rmSync(join(tmp, `${name}.wast`), { force: true });
    rmSync(join(tmp, 'src'), { recursive: true, force: true });
    rmSync(wabtDir, { recursive: true, force: true });
    const total = readdirSync(tmp).length;
    if (total !== 31) throw new Error(`${tmp}: ${total} files after the assembly, expected 31`);
    renameSync(tmp, root);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  log.push(`extracted into ${root}`);
  return log;
}

function writeText(file: string, text: string): void {
  writeFileSync(file, text);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  for (const line of fetchEhSpecData()) console.error(line);
  console.log(ehSpecRoot());
}
