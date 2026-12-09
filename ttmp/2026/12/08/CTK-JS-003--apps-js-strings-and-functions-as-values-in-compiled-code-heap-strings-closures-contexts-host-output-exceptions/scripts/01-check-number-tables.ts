// 01-check-number-tables.ts — compares apps/js/src/numtables.ts's generated tables with their published sources:
// Ryu's d2s_full_table.h (github.com/ulfjack/ryu, master) and Go's strconv (eisel_lemire.go detailedPowersOfTen,
// decimal.go leftcheats) of the local Go installation. Usage:
//   node scripts/01-check-number-tables.ts <dir with d2s_full_table.h> <GOROOT/src/strconv>
import { readFileSync } from 'node:fs';
import { decimalLeftCheats, eiselLemirePow10, ryuPow5InvSplit, ryuPow5Split } from '../../../../../../apps/js/src/numtables.ts';

const [ryuDir, goDir] = process.argv.slice(2);
const ryu = readFileSync(`${ryuDir}/d2s_full_table.h`, 'utf8');
const pairs = (text: string): bigint[] => [...text.matchAll(/\{\s*(\w+)u?,\s*(\w+)u?\s*\}/g)].map(m => (BigInt(m[2].replace(/u$/, '')) << 64n) | BigInt(m[1].replace(/u$/, '')));
const section = (name: string) => ryu.slice(ryu.indexOf(name), ryu.indexOf('};', ryu.indexOf(name)));
let bad = 0;
const compare = (what: string, got: bigint[], want: bigint[]) => {
  if (got.length !== want.length) { console.log(`${what}: ${got.length} entries, the source has ${want.length}`); bad++; return; }
  const diff = got.findIndex((g, i) => g !== want[i]);
  console.log(`${what}: ${got.length} entries, ${diff < 0 ? 'all equal' : `first difference at ${diff}`}`);
  if (diff >= 0) bad++;
};
compare('Ryu DOUBLE_POW5_INV_SPLIT', ryuPow5InvSplit(), pairs(section('DOUBLE_POW5_INV_SPLIT[')));
compare('Ryu DOUBLE_POW5_SPLIT', ryuPow5Split(), pairs(section('DOUBLE_POW5_SPLIT[')));
const go = readFileSync(`${goDir}/eisel_lemire.go`, 'utf8');
const goTable = go.slice(go.indexOf('var detailedPowersOfTen'));
compare('Go detailedPowersOfTen', eiselLemirePow10(), [...goTable.matchAll(/\{(0x[0-9A-Fa-f]+), (0x[0-9A-Fa-f]+)\}/g)].map(m => (BigInt(m[2]) << 64n) | BigInt(m[1])));
const dec = readFileSync(`${goDir}/decimal.go`, 'utf8');
const cheats = [...dec.slice(dec.indexOf("var leftcheats")).matchAll(/\{(\d+), "(\d*)"\}/g)].map(m => [Number(m[1]), m[2]] as const);
const mine = decimalLeftCheats();
const mineList = Array.from({ length: 61 }, (_, k) => {
  const off = mine[4 * k + 2] | (mine[4 * k + 3] << 8);
  return [mine[4 * k], String.fromCharCode(...mine.slice(off, off + mine[4 * k + 1]))] as const;
});
const cdiff = cheats.findIndex((c, k) => c[0] !== mineList[k][0] || c[1] !== mineList[k][1]);
console.log(`Go leftcheats: ${cheats.length} entries, ${cheats.length === 61 && cdiff < 0 ? 'all equal' : `difference at ${cdiff}`}`);
if (cheats.length !== 61 || cdiff >= 0) bad++;
process.exit(bad ? 1 : 0);
