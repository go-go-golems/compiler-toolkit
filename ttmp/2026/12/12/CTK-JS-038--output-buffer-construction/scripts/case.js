var a = ["start"];
console.log(a.push(), a.push(" ", "name", "=", 3, true), a.length, a.join("|"));
for (var i = 0; i < 40; i++) a.push(i, "x");
console.log(a.length, a[6], a[85]);
var h = [];
h[3] = "z";
console.log(h.push("more"), 0 in h, h[4]);
var o = {length: 1};
console.log(Array.prototype.push.call(o, "v", 2), o[1], o[2]);
var seen = "";
var p = Object.create(Array.prototype);
Object.defineProperty(p, "1", {set: function (value) {
  seen = value + this.length;
  this.length = 2;
}});
var array = ["initial"];
Object.setPrototypeOf(array, p);
console.log(array.push("hit", "last"), seen, array[2]);
