// wire.ts — messages and journal lines as JSON. JSON has no bigint, no bytes, and no NaN, infinity or negative zero.
const ODD = ['NaN', 'Infinity', '-Infinity', '-0'];
const odd = (x: number) => Object.is(x, -0) ? '-0' : Number.isFinite(x) ? null : String(x);

export const pack = (x: unknown): string => JSON.stringify(x, function (this: Record<string, unknown>, key, v) {
  if (typeof v === 'bigint') return { $i64: String(v) };
  if (typeof v === 'number' && odd(v)) return { $f64: odd(v) };
  return this[key] instanceof Uint8Array ? { $bytes: Buffer.from(this[key]).toString('base64') } : v;
});
export const unpack = (text: string): any => JSON.parse(text, (_, v) => {
  if (v === null || typeof v !== 'object') return v;
  if (typeof v.$i64 === 'string') return BigInt(v.$i64);
  if (ODD.includes(v.$f64)) return Number(v.$f64);
  return typeof v.$bytes === 'string' ? new Uint8Array(Buffer.from(v.$bytes, 'base64')) : v;
});
