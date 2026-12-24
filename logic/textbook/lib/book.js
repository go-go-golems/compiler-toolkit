// book.js: the registry. A sketch is a pure drawing function of its parameters, its model, its state and a step number.
//
// Book.sketch(id, {
//   title, kind, about,
//   params:  { name: { value, min, max, step | options | text, label } },
//   setup(p)            -> m      the computed model; rerun only when a parameter changes
//   init(m, p)          -> s      state the reader changes by clicking
//   steps(m, p, s)      -> n      optional: the number of the last step, which gives the sketch a timeline
//   draw({ p, m, s, k, n }) -> svg text; any element with data-act="…" can be clicked
//   say({ p, m, s, k, n })  -> one or two sentences on what is shown now; `code` in backquotes
//   act(name, { p, m, s, k, set }) handles a click; set({…}) changes parameters
//   actions: [{ act, label }]     buttons under the drawing
// })
(function (root) {
const Book = { sketches: {}, playgrounds: {}, sketch(id, def) { def.id = id; Book.sketches[id] = def; }, playground(id, def) { def.id = id; Book.playgrounds[id] = def; } };
Book.defaults = (def, over = {}) => Object.fromEntries(Object.entries(def.params || {}).map(([k, q]) => [k, over[k] !== undefined ? (typeof q.value === 'number' ? +over[k] : typeof q.value === 'boolean' ? over[k] === true || over[k] === 'true' : over[k]) : q.value]));
Book.frame = (def, over = {}, k) => {                                   // one still, without a page: figures, first paint, PDF, tests
  const p = Book.defaults(def, over), m = def.setup ? def.setup(p) : {}, s = def.init ? def.init(m, p) : {}, last = def.steps ? def.steps(m, p, s) : 0;
  const at = k ?? over.k ?? def.k0 ?? 0, kk = Math.min(last, at === 'last' ? last : +at); const env = { p, m, s, k: kk, n: last };
  return { svg: def.draw(env), say: def.say ? def.say(env) : '', k: kk, n: last, env };
};
if (typeof module !== 'undefined' && module.exports) module.exports = Book; else root.Book = Book;
})(typeof window !== 'undefined' ? window : globalThis);
