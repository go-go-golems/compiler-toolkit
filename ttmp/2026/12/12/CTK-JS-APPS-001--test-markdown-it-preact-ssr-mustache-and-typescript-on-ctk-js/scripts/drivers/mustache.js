import Mustache from 'mustache';

const view = { shop: { name: 'Ink & Paper' }, currency: 'USD', items: [
  { name: 'Pen <blue>', price: 4 },
  { name: 'Journal', price: 12, soldOut: true },
] };
const partials = { item: '{{name}} {{currency}} {{price}}{{#soldOut}} sold{{/soldOut}}' };
const template = '{{shop.name}}\n{{#items}}{{>item}}.\n{{/items}}{{^items}}Empty cart{{/items}}';
console.log(Mustache.render(template, view, partials));
console.log(Mustache.render(template, { shop: view.shop, items: [] }, partials));
