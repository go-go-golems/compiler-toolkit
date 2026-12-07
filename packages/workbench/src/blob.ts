// blob.ts — the page's compressed data: bytes gzipped and base64-encoded at build time (build/html.ts's packBlob), held in
// the HTML as the text of a <script type="application/octet-stream"> element, and unpacked in the browser with its own
// DecompressionStream('gzip'), in the worker or the page. Node 18+ has the same globals, so the tests run it too.

/** base64 to bytes */
export function fromBase64(b64: string): Uint8Array {
  const s = atob(b64.replace(/\s+/g, ''));
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/** gunzip */
export async function gunzip(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** a packed blob back to its bytes */
export async function unpack(b64: string): Promise<Uint8Array> {
  return gunzip(fromBase64(b64));
}

/** a packed blob back to text (UTF-8) */
export async function unpackText(b64: string): Promise<string> {
  return new TextDecoder().decode(await unpack(b64));
}
