// the page: workbench.html holds the bundles, the C library and every project's files; each blob unpacks to what the
// build packed, the inline script is allowed by its hash, and the projects compile from what the page holds
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { unpackText } from '@go-go-golems/ctk-workbench';
import { buildWorkbench } from '../build/build.ts';
import { buildLibcPack } from '../build/libc-pack.ts';
import { gatherProjects } from '../build/projects.ts';
import type { PageIndex } from '../src/page.ts';

test('workbench.html: blobs unpack to the build\'s data; the script runs by its hash', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ctk-wb-build-'));
  try {
    const r = await buildWorkbench({ out: dir, log: () => {} });
    const html = readFileSync(r.html, 'utf8');
    const blobs = Object.fromEntries([...html.matchAll(/<script type="application\/octet-stream" id="blob-([^"]+)">([^<]*)<\/script>/g)].map(m => [m[1], m[2]]));
    assert.deepEqual(Object.keys(blobs).sort(), ['files-doom', 'files-sqlite', 'index', 'libc', 'native', 'runner', 'worker']);
    const index = JSON.parse(await unpackText(blobs.index)) as PageIndex;
    const projects = gatherProjects();
    assert.deepEqual(index.projects.map(p => p.spec.id), projects.map(p => p.spec.id));
    for (const p of projects) {
      const ix = index.projects.find(x => x.spec.id === p.spec.id)!;
      const files = ix.files ?? (JSON.parse(await unpackText(blobs[`files-${ix.blob}`])) as Record<string, string>);
      assert.deepEqual(files, p.files, `${p.spec.id}'s files`);
      for (const s of p.spec.compile.sources) assert.ok(files[s] !== undefined, `${p.spec.id}: ${s}`);
    }
    assert.deepEqual(JSON.parse(await unpackText(blobs.libc)), buildLibcPack());
    const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
    assert.equal(scripts.length, 1);
    const csp = /Content-Security-Policy" content="([^"]+)"/.exec(html)![1];
    assert.ok(csp.includes(`'sha256-${createHash('sha256').update(scripts[0], 'utf8').digest('base64')}'`));
    assert.match(await unpackText(blobs.worker), /__ctkShared/);
    // the licences ship with the sources: doomgeneric's GPL-2.0 text, SQLite's notice
    const doom = JSON.parse(await unpackText(blobs['files-doom'])) as Record<string, string>;
    assert.match(doom['doomgeneric/LICENSE'], /GNU GENERAL PUBLIC LICENSE/);
    assert.ok(Object.keys(JSON.parse(await unpackText(blobs['files-sqlite']))).includes('sqlite/LICENSE.md'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
