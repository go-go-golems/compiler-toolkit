// Native differential against Node. The read happens after a possible effect.
var hits = 0;
function collect(o, change) {
  var out = '';
  for (var k in o) {
    change(o, k);
    out += k + '=' + o[k] + ';';
  }
  return out;
}
function keep() {}
console.log(collect({a:1,b:2.5,c:'x'}, keep));
console.log(collect({a:1}, function(o, k) { o[k] = 7; }));
var parent = {a:8};
var child = Object.create(parent);
child.a = 1;
console.log(collect(child, function(o, k) { delete o[k]; }));
console.log(collect({a:1}, function(o, k) {
  Object.defineProperty(o, k, {get:function() { hits++; return 3; }});
}), hits);
var mixed = {7:4};
Object.defineProperty(mixed, 'hidden', {value:9});
mixed.z = 5;
console.log(collect(mixed, keep));
console.log(collect('xy', keep));
