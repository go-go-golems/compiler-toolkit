var reads = 0;
function read(props, other) {
  var text = '';
  for (var k in props) {
    var before = other.x;
    var value = props[k];
    text += before + ':' + value + ':' + other.x + ',';
  }
  return text;
}
var other = {x:1};
var alias = other;
var props = { get a() { reads++; alias.x++; return 42; } };
console.log(read(props, other), reads);
console.log(read(props, {x:8}), reads);
console.log(read({a:9}, other), reads);
function append(a, o) {
  var before = o.x;
  var n = a.push(o);
  console.log(before, o.x, n, a.length);
}
append([], other);
var dest = {length:0};
dest.push = Array.prototype.push;
Object.defineProperty(dest, '0', { set: function (value) { value.x++; } });
append(dest, other);
