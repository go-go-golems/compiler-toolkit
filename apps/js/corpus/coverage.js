// ctk-js: block-coverage
// coverage.js — captured with V8's block coverage on (the capture's driver reads the first line), so every function
// counts the blocks it runs (IncBlockCounter); and a debugger statement, which does nothing when no debugger is attached.
function abs(x) {
  if (x < 0) {
    return -x;
  }
  return x;
}
function pause(x) {
  debugger;
  return x + 1;
}
console.log(abs(-3), abs(4), pause(1));
