function P() {}
Object.defineProperty(P.prototype, "x", {get: function() {}});
P.prototype.m = function m() { return 1; };
function read(p) { return p.m(); }
var p = new P();
console.log(read(p), read(p));
