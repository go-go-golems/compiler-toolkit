import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { WASM3 } from '@go-go-golems/ctk-mid';
import { Items, printItems } from '@go-go-golems/ctk-wasm/items';
import { buildHost } from '@go-go-golems/ctk-wasm/native';
import { runScriptNative } from '../../../../../../apps/wasm/src/spec/native.ts';
import { runScript } from '../../../../../../apps/wasm/src/spec/runner.ts';
import type { Command } from '../../../../../../apps/wasm/src/spec/runner.ts';
import { dataName, fetchData, runLegacyTool, scripts } from './01-eh-data.ts';

const [engine, thirdParty, work] = process.argv.slice(2);
if (engine === '--list-items') {
  printItems(scripts);
} else {
  fetchData(thirdParty);
  const items = Items.fromEnv();
  const dir = join(thirdParty, dataName);
  const host = engine === 'interp' ? '' : buildHost(work);
  for (const name of scripts) {
    if (!items.wants(name)) continue;
    const start = performance.now();
    const r = host
      ? await runScriptNative(name, { suite: 'v2', features: WASM3, dir, work, libDir: work, host, verify: true, checked: engine === 'checked' })
      : runScript(name, { suite: 'v2', features: WASM3, dir });
    // The compiler reads binary modules. Exercise the pinned text converter on the quoted malformed modules.
    const { commands } = JSON.parse(readFileSync(join(dir, `${name}.json`), 'utf8')) as { commands: Command[] };
    for (const c of commands) {
      if (c.type !== 'assert_malformed' || c.module_type !== 'text') continue;
      r.skipped--;
      let status: number;
      if (name.startsWith('legacy_')) {
        status = runLegacyTool(dir, 'wat2wasm', ['--enable-all', '--no-check', c.filename!, '-o', '/output/malformed.wasm'], work);
      } else {
        try {
          execFileSync(join(dir, 'wasm-tools'), ['parse', join(dir, c.filename!), '-o', '/dev/null'], { stdio: 'pipe' });
          status = 0;
        } catch (error) {
          if (typeof error !== 'object' || error === null || !('status' in error) || typeof error.status !== 'number') throw error;
          status = error.status;
        }
      }
      if (status === 1) r.passed++;
      else {
        r.failed++;
        r.failures.push(`${name}:${c.line}: expected malformed text, assembler exited ${status}`);
      }
    }
    const failed = r.failed + r.skipped + r.unsupported + r.mismatches;
    console.log(`${name}: ${r.passed} passed, ${r.failed} failed, ${r.skipped} skipped, ${r.unsupported} unsupported, ${r.mismatches} message mismatches`);
    for (const failure of [...r.failures, ...r.notes]) console.error(failure);
    items.record({
      item: name, key: name, outcome: failed ? 'fail' : 'pass', ms: performance.now() - start,
      passed: r.passed, failed, skipped: r.skipped + r.unsupported,
      ...(failed ? { error: [...r.failures, ...r.notes].join('\n') } : {}),
    });
    if (failed) process.exitCode = 1;
  }
}
