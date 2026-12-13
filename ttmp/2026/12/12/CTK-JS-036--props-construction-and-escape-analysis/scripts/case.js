function build(value) {
  const p = {id: value, title: "Tea", color: value};
  const id = p.id;
  return [id, p];
}
const result = build("red");
console.log(result[0], result[1].title, result[1].color, Object.keys(result[1]).join(","));
function mutate(p) { p.id = "changed"; }
function exposed(value) {
  const p = {id: value};
  mutate(p);
  return p.id;
}
console.log(exposed("initial"));
var calls = 0;
Object.defineProperty(Object.prototype, "ticketProp", {
  configurable: true,
  set: function (x) { calls += x; }
});
function literal(x) { return {ticketProp: x}; }
function assign(x) { const p = {}; p.ticketProp = x; return p; }
console.log(literal(3).ticketProp, assign(7).ticketProp, calls);
delete Object.prototype.ticketProp;
function redefine(x) {
  const p = {id: x};
  Object.defineProperty(p, "id", {get: function () { return "getter"; }});
  return p.id;
}
console.log(redefine("original"));
