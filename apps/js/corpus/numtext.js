// numtext.js — numbers to strings and strings to numbers (CTK-JS-003), without arrays: Number::toString at its format
// boundaries (1e21, 1e-7, 2^53, 0.1 + 0.2, -0, subnormals), and StringToNumber, parseFloat and parseInt with radixes,
// hex, whitespace and Infinity.
function show(x) {
  console.log(String(x), '' + x, x + 1, -x, x * 3);
}
show(0);
show(-0);
show(0.1);
show(0.1 + 0.2);
show(1 / 3);
show(2 / 3);
show(123.456);
show(-987.654321);
show(1e21);
show(1e20);
show(123456789012345680000);
show(1e-7);
show(1.5e-7);
show(1e-6);
show(123e-20);
show(5e-324);
show(2.2250738585072014e-308);
show(1.7976931348623157e308);
show(2 ** 53);
show(2 ** 53 + 1);
show(2 ** 31);
show(-(2 ** 31));
show(4294967295);
show(1 / 0);
show(-1 / 0);
show(0 / 0);
let x = 1;
for (let i = 0; i < 30; i++) x = x * 7.3 + 0.1;
show(x);
let y = 1;
for (let i = 0; i < 30; i++) y = y / 9.7;
show(y);
// parseInt in radix 36 of more than 10 digits (past 2^53) is left out: V8 accumulates it in doubles, and node 22 on
// AArch64 rounds differently from x86-64 there (1.436287679432363e+45 against 1.4362876794323633e+45)
function parse(s) {
  console.log(JSONish(s), +s, Number(s), parseFloat(s), parseInt(s), parseInt(s, 16), parseInt(s, 2), s.length > 10 ? '-' : parseInt(s, 36));
}
function JSONish(s) {
  return '"' + s + '"';
}
parse('');
parse('   ');
parse('42');
parse('  42  ');
parse('\t\n 42 ﻿');
parse('-42.5');
parse('+.5');
parse('5.');
parse('.e1');
parse('1e3');
parse('1E+3');
parse('1e-3x');
parse('0x1F');
parse('0X1f');
parse('-0x1F');
parse('0b101');
parse('0o17');
parse('0b2');
parse('Infinity');
parse('-Infinity');
parse('+Infinity');
parse('infinity');
parse('12abc');
parse('abc');
parse('0.1e400');
parse('1e-400');
parse('123456789012345678901234567890');
parse('9007199254740993');
parse('0.30000000000000004');
parse('2.2250738585072011e-308');
parse('4.9406564584124654e-324');
parse('zz');
parse('1_000');
console.log(parseInt('ff', 16), parseInt('FF', 16), parseInt('0x10'), parseInt('0x10', 16), parseInt('0x10', 10), parseInt('10', 0), parseInt('10', 1), parseInt('10', 37), parseInt('z', 36));
console.log(parseInt('  -17  '), parseInt('3.99'), parseInt('-0'), parseFloat('-0'), parseFloat('3.14abc'), parseFloat('.5.5'), parseFloat('e5'));
console.log(Number(''), Number(' 12 '), Number('12px'), Number(true), Number(null), Number(undefined), Number(false));
console.log(isNaN('abc'), isNaN('12'), isFinite('12'), isFinite('Infinity'), Number.isNaN('abc'), Number.isInteger(5.0), Number.isSafeInteger(2 ** 53));
console.log((255).toString(), (0.5).toString(), (-1e-7).toString(), String(1e100), String(-1.5e-10));
console.log('3' * '4', '10' / '4', '7' - 2, '7' + 2, 2 + '7', '5' % 3, -'3', +'', +' ', +'\n');
console.log('2' > '10', 2 > '10', '2' > 10, 'a' < 'b', 'B' < 'a', '' < 'a', 'abc' < 'abd', 'ab' < 'abc');
console.log(1 == '1', 0 == '', 0 == ' ', null == 0, undefined == null, '1e3' == 1000, 'NaN' == NaN, true == '1');
