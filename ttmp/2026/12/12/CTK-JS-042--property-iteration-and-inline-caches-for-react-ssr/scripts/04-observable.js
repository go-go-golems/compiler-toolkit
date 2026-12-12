// Run as a standalone program in Node 22. The temporary own method is
// removed before printing, so even the host's console sees normal builtins.
const owns = Object.prototype.hasOwnProperty;
function attributes(props) {
  let text = '';
  for (const key in props) {
    if (owns.call(props, key))
      text += key + '=' + props[key] + ' ';
  }
  return text.trim();
}
const a = { id: 7, title: 'ok' };
console.log(attributes(a));
const b = Object.create({ title: 'inherited' });
b.id = 7;
console.log(attributes(b));
let reads = 0;
Object.defineProperty(owns, 'call', {
  configurable: true,
  get() {
    reads++;
    a.title = 'changed';
    return function (o, k) { return k !== 'id'; };
  }
});
let answer;
try { answer = attributes(a); }
finally { delete owns.call; }
console.log(answer, reads);
console.log(attributes(a));
