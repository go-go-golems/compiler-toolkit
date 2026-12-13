// An enumerable key on the last holder is hidden by a non-enumerable
// property on the middle holder. The last holder also has an index.
const tail = Object.create(null);
tail.x = 1;
tail[3] = 'index';
Object.defineProperty(tail, 'secret', {value: 2});
tail.visible = 3;
const middle = Object.create(tail);
Object.defineProperty(middle, 'x', {value: 4});
const leaf = Object.create(middle);
leaf.own = 5;
let result = '';
for (const name in leaf) result += name + ' ';
console.log(result);
