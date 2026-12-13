import Mustache from 'mustache';
const partials = { item: '<li data-id="{{id}}">{{name}} {{currency}} {{price}}{{#sale}} on sale{{/sale}}</li>' };
const template = '<section><h1>{{title}}</h1><ul>{{#items}}{{>item}}{{/items}}</ul></section>';
function page(title, items) {
  return Mustache.render(template, { title, items, currency: 'USD' }, partials);
}
