// One outer iteration at timed K. Count internal exec calls separately from the driver.
const fs = require('node:fs')
for (const [name,K,SEED] of [['picomatch',2000,11],['semver',200,7]]) {
  const driver = fs.readFileSync('tools/bench-js/programs/'+name+'-many.driver.js','utf8')
  const counts = new Map(), exec = RegExp.prototype.exec
  const pkg = require(name)
  RegExp.prototype.exec = function(subject) {
    const key = String(this)
    counts.set(key, (counts.get(key)||0)+1)
    return exec.call(this,subject)
  }
  new Function('require','K','SEED','N',driver)(()=>pkg,K,SEED,1)
  RegExp.prototype.exec = exec
  console.log(name,[...counts.values()].reduce((a,b)=>a+b,0))
  for(const [pattern,n] of [...counts].sort((a,b)=>b[1]-a[1])) console.log(n,pattern)
}
