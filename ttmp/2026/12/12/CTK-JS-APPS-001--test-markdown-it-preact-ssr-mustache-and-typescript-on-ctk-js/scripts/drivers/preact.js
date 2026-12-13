import { h } from 'preact';
import { render } from 'preact-render-to-string';

function Product(props) {
  return h('li', { className: props.sale ? 'sale' : 'regular', 'data-id': props.id },
    h('span', null, props.name), props.sale && h('strong', null, 'On sale'));
}
function Catalog({ items }) {
  return h('section', null, h('h1', null, 'Ink & Paper'),
    h('ul', null, items.map(item => h(Product, item))));
}
console.log(render(h(Catalog, { items: [
  { id: 1, name: 'Pen <blue>', sale: true },
  { id: 2, name: 'Journal' },
] })));
