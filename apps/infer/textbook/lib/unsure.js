// lib/unsure.js: an operation whose result has a length that depends on the numbers. For §17.11.
//#region unsure
// the places at which even the best next character has a share below
// `limit`. out has room for the most there can be, and the number of
// places comes back beside it
function unsure(scores, width, T, limit, out) {
  let count = 0;
  for (let i = 0; i < T; i++) {
    let sum = 0, top = 0;
    for (let j = 0; j < width; j++) {
      const e = Math.exp(scores[i * width + j]);
      sum += e;
      top = Math.max(top, e);
    }
    if (top / sum < limit) out[count++] = i;
  }
  return count;
}
//#endregion
module.exports = { unsure };
