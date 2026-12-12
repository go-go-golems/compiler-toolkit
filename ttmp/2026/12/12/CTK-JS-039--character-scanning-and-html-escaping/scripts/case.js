function escape(s) {
  var m = /["'&<>]/.exec(s);
  console.log(m ? m.index : -1, m ? m[0] : '');
}
escape('');
escape('plain');
escape('😀a&<');
escape('x"');
escape("x'");
escape('表<');
escape('>');
var globalRe = /["'&<>]/g;
globalRe.lastIndex = 2;
console.log(globalRe.exec('<a>b').index, globalRe.lastIndex, /[xy]/.exec('abx').index);
var custom = /["'&<>]/;
custom.exec = function() { return 17; };
console.log(custom.exec('>'));
