// closures.js — closures nested three deep. Each level keeps the variables its inner functions use in a context; the
// innermost function reads and writes the outermost one's (context slots at depth 2), reads a constant of it (an
// immutable slot), and a loop whose `let` is captured gets a fresh block context per iteration.
function account(start) {
  let balance = start;
  const limit = start * 10;
  function deposit(amount) {
    let deposits = 0;
    return function times(n) {
      for (let i = 0; i < n; i++) {
        if (balance + amount > limit) return -deposits;
        balance += amount;
        deposits++;
      }
      return balance * 1000 + deposits;
    };
  }
  return deposit;
}
const byThree = account(5)(3);
console.log(byThree(2), byThree(4), byThree(100));
const squares = [];
for (let i = 0; i < 4; i++) squares.push(function () { return i * i; });
console.log(squares[0](), squares[1](), squares[2](), squares[3]());
