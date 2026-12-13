function P() {}
Object.defineProperty(P.prototype, "x", {get: function() {}});
P.prototype.m = function m() { return 1; };
P.prototype.read = function read() { return this.m; };
var p = new P();
for (var i = 0; i < 10; i++) console.log(p.read()());
