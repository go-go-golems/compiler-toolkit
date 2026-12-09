// machine.js — a small interpreter of its own: a register machine whose program is an array of numbers, run by a loop
// around a switch over eight consecutive opcodes, which V8 compiles to a jump table (SwitchOnSmiNoFeedback) behind its
// own tests that the opcode is an integer in the table's range. Programs: factorial, Fibonacci, and a bad opcode.
//
//   0 SET r k     r = k                 4 JNZ r t     jump to t if r is not 0
//   1 ADD r a b   r = a + b             5 MOV r a     r = a
//   2 MUL r a b   r = a * b             6 HALT r      stop with r
//   3 DEC r       r = r - 1             7 SUB r a b   r = a - b
function run(code) {
  const r = [];
  r.push(0, 0, 0, 0);
  let pc = 0;
  let steps = 0;
  for (;;) {
    steps++;
    switch (code[pc]) {
      case 0:
        r[code[pc + 1]] = code[pc + 2];
        pc += 3;
        break;
      case 1:
        r[code[pc + 1]] = r[code[pc + 2]] + r[code[pc + 3]];
        pc += 4;
        break;
      case 2:
        r[code[pc + 1]] = r[code[pc + 2]] * r[code[pc + 3]];
        pc += 4;
        break;
      case 3:
        r[code[pc + 1]] = r[code[pc + 1]] - 1;
        pc += 2;
        break;
      case 4:
        pc = r[code[pc + 1]] !== 0 ? code[pc + 2] : pc + 3;
        break;
      case 5:
        r[code[pc + 1]] = r[code[pc + 2]];
        pc += 3;
        break;
      case 6:
        return r[code[pc + 1]] + ' after ' + steps + ' steps';
      case 7:
        r[code[pc + 1]] = r[code[pc + 2]] - r[code[pc + 3]];
        pc += 4;
        break;
      default:
        return 'bad opcode ' + code[pc] + ' at ' + pc;
    }
  }
}
function factorial(n) {
  const code = [];
  code.push(0, 0, 1, 0, 1, n); // r0 = 1, r1 = n
  code.push(2, 0, 0, 1, 3, 1, 4, 1, 6); // 6: r0 = r0 * r1, r1 = r1 - 1, if r1 goto 6
  code.push(6, 0);
  return code;
}
function fibonacci(n) {
  const code = [];
  code.push(0, 0, 0, 0, 1, 1, 0, 2, n); // r0 = 0, r1 = 1, r2 = n
  code.push(1, 3, 0, 1, 5, 0, 1, 5, 1, 3, 3, 2, 4, 2, 9); // 9: r3 = r0 + r1, r0 = r1, r1 = r3, r2 = r2 - 1, if r2 goto 9
  code.push(6, 0);
  return code;
}
function difference(a, b) {
  const code = [];
  code.push(0, 0, a, 0, 1, b, 7, 2, 0, 1, 6, 2);
  return code;
}
function bad() {
  const code = [];
  code.push(0, 0, 1, 9);
  return code;
}
console.log(run(factorial(10)), run(fibonacci(30)), run(difference(5, 8)), run(bad()));
