// eight texts on three seats, for Figure 19.5: [read, write]
const V = require('book:lib/steps');
const TEXTS = [[2, 3], [2, 12], [2, 5], [2, 4], [2, 7], [2, 2], [2, 6], [2, 3]], run = (refill) => V.steps(TEXTS.map(([read, write]) => ({ at: 0, read, write })), { seats: 3, cost: () => 1, refill });
module.exports = { TEXTS, run };
