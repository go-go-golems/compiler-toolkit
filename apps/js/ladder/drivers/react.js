const React = require('react');
const Server = require('react-dom-server-legacy');
function Item(props) { return React.createElement('li', { className: 'item' }, props.name, ': ', props.count); }
function List(props) { return React.createElement('ul', null, props.items.map(i => React.createElement(Item, { key: i.name, name: i.name, count: i.count }))); }
console.log(Server.renderToString(React.createElement(List, { items: [{ name: 'a', count: 1 }, { name: 'b<c', count: 2 }] })));
