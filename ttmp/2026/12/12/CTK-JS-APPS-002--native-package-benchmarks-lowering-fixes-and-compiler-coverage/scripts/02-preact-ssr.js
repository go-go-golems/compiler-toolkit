import { h } from 'preact';
import { render } from 'preact-render-to-string';
function Product(item) {
  return h('li', { 'data-id': item.id }, item.name, ' USD ', item.price, item.sale && ' on sale');
}
function Catalog({ title, items }) {
  return h('section', null, h('h1', null, title), h('ul', null, items.map(item => h(Product, item))));
}
function page(title, items) {
  return render(h(Catalog, { title, items }));
}
