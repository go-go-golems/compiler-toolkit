// Every monomorphic instance of f duplicates the use of id in its body.
const requests = ['Int','Bool','Int'];
const cache = new Set();
const hits = [];
function demand(name,t) {
  const key = name+'@'+t;
  if(cache.has(key)) { hits.push(key); return; }
  cache.add(key);
  if(name==='f') { demand('id',t); demand('id',t); }
}
for (const t of requests) demand('f',t);
console.log('naive',requests.length*3,'shared',[...cache],'hits',hits.length);
