function sum(xs) {
  let total = 0;
  for (const x of xs) total += x;
  return total;
}
const adders = [];
for (let i = 0; i < 3; i++) adders.push(y => y + i);
console.log(sum([1, 2, 3]), adders.map(f => f(10)).join());
