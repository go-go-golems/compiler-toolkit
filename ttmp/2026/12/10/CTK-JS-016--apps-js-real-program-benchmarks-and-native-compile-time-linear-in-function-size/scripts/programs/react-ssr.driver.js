// react-ssr: renderToString of a page of R rows (a product table with a header, rows of components with props,
// conditional parts, lists, attributes, style objects and text that needs escaping), N times; the checksum is the
// output's length and an FNV-1a hash of it.
const React = require('react');
const Server = require('react-dom-server-legacy');
const h = React.createElement;
function Price(props) { return h('span', { className: props.sale ? 'price sale' : 'price', style: { color: props.sale ? 'red' : 'black', fontWeight: 600 } }, '$', (props.cents / 100).toFixed(2)); }
function Tags(props) { return props.tags.length ? h('ul', { className: 'tags' }, props.tags.map(t => h('li', { key: t }, t))) : null; }
function Row(props) {
  const p = props.item;
  return h('tr', { 'data-id': p.id, className: p.id % 2 ? 'odd' : 'even' },
    h('td', null, p.id),
    h('td', null, h('a', { href: '/p/' + p.id, title: p.name }, p.name)),
    h('td', null, h(Price, { cents: p.cents, sale: p.sale })),
    h('td', null, h(Tags, { tags: p.tags })),
    h('td', null, p.stock > 0 ? p.stock + ' in stock' : h('em', null, 'sold out <soon>')));
}
function Page(props) {
  return h('html', null, h('body', null,
    h('h1', null, props.title),
    h('table', { className: 'products' }, h('thead', null, h('tr', null, ['#', 'name', 'price', 'tags', 'stock'].map(c => h('th', { key: c }, c)))),
      h('tbody', null, props.items.map(p => h(Row, { key: p.id, item: p }))))));
}
let seed = 12345;
const rnd = k => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) % k);
const WORDS = ['red', 'blue', 'oak', 'steel', 'soft', 'tall', 'mini', 'pro', 'eco', 'café & co'];
const items = [];
for (let i = 0; i < R; i++) items.push({ id: i, name: WORDS[rnd(10)] + ' ' + WORDS[rnd(10)] + ' "' + i + '"', cents: 100 + rnd(100000), sale: rnd(4) === 0, stock: rnd(5) ? rnd(50) : 0, tags: Array.from({ length: rnd(4) }, (_, j) => WORDS[(i + j) % 10]) });
let html = '';
for (let i = 0; i < N; i++) html = Server.renderToString(h(Page, { title: 'Products <' + R + '>', items }));
let x = 0x811c9dc5;
for (let i = 0; i < html.length; i++) x = Math.imul(x ^ html.charCodeAt(i), 0x01000193) >>> 0;
console.log(html.length, x);
