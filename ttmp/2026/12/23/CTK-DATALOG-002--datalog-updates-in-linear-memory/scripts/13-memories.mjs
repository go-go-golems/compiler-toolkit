// What do many linear memories cost of which one page is used? Address space only.
// From the repository root: node <this file>
const keep = [];
for (let i = 0; i < 3000; i++) { const m = new WebAssembly.Memory({ initial: 768, maximum: 768 }); new Uint32Array(m.buffer)[i] = 1; keep.push(m); }
console.log(`${keep.length} memories of 48 MB, resident ${(process.memoryUsage().rss / 2 ** 20).toFixed(0)} MB`);
