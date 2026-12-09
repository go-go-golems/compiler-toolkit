const React = require('/home/manuel/code/wesen/2026-06-15--learn-grids/site/node_modules/react/cjs/react.production.js');
const Server = require('/home/manuel/code/wesen/2026-06-15--learn-grids/site/node_modules/react-dom/cjs/react-dom-server-legacy.node.production.js');
function Item(props) { return React.createElement('li', { className: 'item' }, props.name, ': ', props.count); }
function List(props) { return React.createElement('ul', null, props.items.map(i => React.createElement(Item, { key: i.name, name: i.name, count: i.count }))); }
console.log(Server.renderToString(React.createElement(List, { items: [{ name: 'a', count: 1 }, { name: 'b<c', count: 2 }] })));
