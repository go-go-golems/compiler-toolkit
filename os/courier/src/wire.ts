// wire.ts — messages and journal lines as JSON. JSON has no bigint, no bytes, and no NaN, infinity or negative zero.
// Typed arrays reach this codec both in the worker and in a browser replay.
export function base64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}
export function unbase64(text: string): Uint8Array {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

const ODD = ['NaN', 'Infinity', '-Infinity', '-0'];
const odd = (x: number) => Object.is(x, -0) ? '-0' : Number.isFinite(x) ? null : String(x);

export const pack = (x: unknown): string => JSON.stringify(x, function (this: Record<string, unknown>, key, v) {
  if (typeof v === 'bigint') return { $i64: String(v) };
  if (typeof v === 'number' && odd(v)) return { $f64: odd(v) };
  return this[key] instanceof Uint8Array ? { $bytes: base64(this[key]) } : v;
});
export const unpack = (text: string): any => JSON.parse(text, (_, v) => {
  if (v === null || typeof v !== 'object') return v;
  if (typeof v.$i64 === 'string') return BigInt(v.$i64);
  if (ODD.includes(v.$f64)) return Number(v.$f64);
  return typeof v.$bytes === 'string' ? unbase64(v.$bytes) : v;
});
