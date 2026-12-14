// Exhaust the Boolean product for (T,T), (_,T), (_,F).
for (const first of ['x','y']) {
  const costs=[];
  for (const x of [false,true]) for (const y of [false,true]) {
    const row = x && y ? 1 : y ? 2 : 3;
    const tests = first==='x' ? 2 : y ? 2 : 1;
    costs.push([x,y,row,tests]);
  }
  console.log(first,costs,'total',costs.reduce((n,r)=>n+r[3],0));
}
