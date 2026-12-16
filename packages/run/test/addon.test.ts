import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { buildNodeAddon } from '@go-go-golems/ctk-run/native';

test('Node-API builds a caller-owned module from C sources and supplied options', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ctk-addon-'));
  try {
    const c = join(dir, 'entry.c'), companion = join(dir, 'value.c'), out = join(dir, 'entry.node');
    writeFileSync(c, `#include <node_api.h>
      int value(void);
      NAPI_MODULE_INIT() {
        napi_value n;
        return napi_create_int32(env, value(), &n) == napi_ok ? n : NULL;
      }`);
    writeFileSync(companion, 'int value(void) { return ANSWER; }\n');
    const args = ['-DANSWER=42', c, companion] as const;
    assert.equal(buildNodeAddon(out, args), out);
    assert.equal(createRequire(import.meta.url)(out), 42);
    if (false) {
      // @ts-expect-error build arguments are an argv vector
      buildNodeAddon(out, c);
    }
  } finally { rmSync(dir, { recursive: true }); }
});
