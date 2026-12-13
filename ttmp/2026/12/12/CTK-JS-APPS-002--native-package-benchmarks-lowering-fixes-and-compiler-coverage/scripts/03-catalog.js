// Same number of rows and renders as the React driver. Vary the title on every page.
const items = [];
for (let id = 0; id < 200; id++) {
  const name = 'Pen & paper ' + id, price = id + 1;
  items.push(id % 2 ? { id, name, price } : { id, name, price, sale: true });
}
let html = '', total = 0;
for (let i = 0; i < N; i++) {
  html = page('Ink & Paper ' + i, items);
  total += html.length;
}
let hash = 0x811c9dc5;
for (let i = 0; i < html.length; i++) hash = Math.imul(hash ^ html.charCodeAt(i), 0x01000193) >>> 0;
console.log(total, hash);
