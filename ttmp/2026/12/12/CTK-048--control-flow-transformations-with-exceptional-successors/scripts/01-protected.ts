import { compileSource, translate, speculateWhole } from '@go-go-golems/ctk-js';
const input = compileSource(`
function tag(o) {
  try {
    var x = o.tag;
    switch (x) {
      case 'a': return o.a;
      case 'b': return o.b;
      default: return o.c;
    }
  } catch(e) { return e; } finally { o.done++; }
}
console.log(tag({tag:"a",a:1,done:0}));`);
const { tjs } = speculateWhole(translate(input.program).module);
console.log(String(tjs.fn('tag')));
