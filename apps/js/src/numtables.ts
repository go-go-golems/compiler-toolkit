import { registerImageObject } from './image.ts';
import { decimalTables } from './decimal-tables.ts';

for (const [name, bytes] of Object.entries(decimalTables())) registerImageObject(name, image => image.byteArray(bytes));
// DecimalToFloat64 needs 800 digits and a flag in each fresh image.
registerImageObject('DecimalScratch', image => image.byteArray(new Uint8Array(801)));
// not a table either: runtime/builtins.rtq's WriteRaw's buffer, an iovec and 244 bytes of text (the abort path)
registerImageObject('AbortScratch', image => image.byteArray(new Uint8Array(256)));
