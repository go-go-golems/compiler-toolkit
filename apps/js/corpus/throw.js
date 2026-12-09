// throw.js — an exception nobody catches ends the program. The capture's driver prints it as `uncaught <value>`, and
// so does the interpreter's harness (HostRuntime.runMain), so the output after the throw is compared too: there is none.
function check(n) {
  if (n > 2) throw 'too big: ' + n;
  return n;
}
let total = 0;
for (let i = 0; i < 5; i++) {
  total += check(i);
  console.log('total', total);
}
console.log('not reached');
