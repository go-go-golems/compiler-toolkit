export function littleEndian(words: number[]): Uint8Array {
  const data = new DataView(new ArrayBuffer(4 * words.length));
  words.forEach((w, j) => data.setUint32(4 * j, w, true));
  return new Uint8Array(data.buffer);
}
