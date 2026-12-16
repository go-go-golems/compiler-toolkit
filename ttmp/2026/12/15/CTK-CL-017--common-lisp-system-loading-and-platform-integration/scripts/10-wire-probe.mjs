import assert from 'node:assert/strict';
import { Session } from '@go-go-golems/ctk-common-lisp';

const bytes = new TextEncoder().encode('123456789');
const crc32 = data => {
  let crc = -1;
  for (const b of data) {
    crc ^= b;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return ~crc >>> 0;
};
assert.equal(crc32(bytes), 0xcbf43926);
const view = new DataView(bytes.buffer, 1);
assert.equal(2 * Uint32Array.BYTES_PER_ELEMENT, view.byteLength);
console.log('Two unsigned 32-bit header fields occupy', view.byteLength, 'bytes');
view.setFloat64(0,-0,false);
assert(Object.is(view.getFloat64(0,false),-0));
assert.equal(view.getBigUint64(0,false),1n<<63n);
assert.throws(() => new TextDecoder('utf8',{fatal:true}).decode(Uint8Array.of(0xff)));
console.log('CRC-32 123456789 = cbf43926, float64 -0 = 8000000000000000, invalid UTF-8 rejected');

const s = new Session();
try {
  for (const q of ['COMPILE-FILE','COMPILE-FILE-PATHNAME','LOAD']) {
    const [v] = s.evaluate("(fboundp '"+q+")");
    console.log(q, v === s.world.nil ? 'not callable' : 'present');
  }
  for (const name of ['*COMPILE-FILE-TRUENAME*','*COMPILE-FILE-PATHNAME*','*LOAD-PATHNAME*','*LOAD-TRUENAME*','*COMPILE-PRINT*','*COMPILE-VERBOSE*','*LOAD-PRINT*','*LOAD-VERBOSE*']) {
    console.log(name,s.world.symbol(s.world.cl(name)).value.bound);
  }
} finally { s.close(); }
