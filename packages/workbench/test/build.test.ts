// the single-file page: blobs pack and unpack, every inline script is allowed by its hash and nothing else
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { unpack, unpackText } from '@go-go-golems/ctk-workbench';
import { contentSecurityPolicy, packBlob, scriptText, singleHtml } from '@go-go-golems/ctk-workbench/build';

test('a blob unpacks to what was packed (DecompressionStream, as in the browser)', async () => {
  const text = 'int main(void) { return 0; }\n'.repeat(1000) + 'é ✓\n';
  assert.equal(await unpackText(packBlob(text)), text);
  const bytes = new Uint8Array(70000).map((_, i) => (i * 7) & 255);
  assert.deepEqual(await unpack(packBlob(bytes)), bytes);
});

test('the page: one hash per inline script in the policy, no network but its origin, blobs as inert scripts', () => {
  const scripts = ['console.log("a </script> b")', 'let x = 1;'];
  const html = singleHtml({ title: 'T <x>', css: 'body{}', body: '<p>hi</p>', blobs: { data: packBlob('x') }, scripts });
  const csp = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html)![1];
  const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
  assert.equal(inline.length, 2);
  assert.ok(!inline[0].includes('</script'), 'an inline </script is escaped');
  for (const s of inline) assert.ok(csp.includes(`'sha256-${createHash('sha256').update(s, 'utf8').digest('base64')}'`), 'its hash is in the policy');
  assert.equal(csp, contentSecurityPolicy(scripts.map(scriptText)));
  assert.match(csp, /default-src 'none'/);
  assert.match(csp, /connect-src 'self'/);
  assert.doesNotMatch(csp, /script-src[^;]*'unsafe-(inline|eval)'/);
  assert.match(html, /<script type="application\/octet-stream" id="blob-data">[A-Za-z0-9+/=]+<\/script>/);
  assert.match(html, /<title>T &lt;x><\/title>/);
  assert.throws(() => singleHtml({ title: '', css: '', body: '', blobs: { bad: 'not base64!' }, scripts: [] }), /not base64/);
});
