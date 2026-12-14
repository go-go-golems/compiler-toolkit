// A definite fact must survive every incoming path at the join.
import {tk} from '@go-go-golems/compiler-toolkit';
const succ = [[1,2],[3],[3],[]];
for (const bindsRight of [false,true]) {
  const s = tk.std.dataflow({nodes:[0,1,2,3],entry:0,succ:i=>succ[i]},{
    bottom:()=>true, boundary:false, join:(a,b)=>a&&b, equal:(a,b)=>a===b,
    transfer:(i,wasGround)=>wasGround || i===1 || (i===2 && bindsRight)
  });
  console.log({bindsRight,left:s.out(1),right:s.out(2),atJoin:s.in(3)});
}
