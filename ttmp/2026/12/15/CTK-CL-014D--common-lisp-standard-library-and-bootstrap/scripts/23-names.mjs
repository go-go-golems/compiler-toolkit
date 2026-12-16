import assert from 'node:assert/strict';

const cl = 'cl-symbol-names.lsp';
const dcf = 'data-and-control-flow/data-and-control-flow.lsp';
const evaluation = 'eval-and-compile/eval-and-compile.lsp';
export const extraSources = [cl, dcf, evaluation];

// These three bodies require every standard macro to be installed. Their
// inputs include WITH-SLOTS and WITH-ACCESSORS from the CLOS milestone.
// Inspecting known names, testing namespace separation or calling a local
// function needs the full name list, but not every global definition.
export function select({ id }) {
  if (/^MACRO-FUNCTION\.[123]$/.test(id)) return 'full-implementation';
}

// Only declarations, never their neighboring DEFTESTs. Use the pinned Lisp
// computations of the complements so partial images cannot narrow them.
const declarations = [
  [cl, 13, 993], [cl, 995, 1000], [cl, 1014, 1562], [cl, 1564, 1620],
  [cl, 1622, 1686], [cl, 1688, 1777], [cl, 1779, 1848],
  [cl, 1900, 1901], [cl, 1903, 1910], [cl, 1912, 1939], [cl, 1941, 1967],
  [cl, 2151, 2162], [cl, 2167, 2171],
  [dcf, 9, 13], [dcf, 16, 21], [evaluation, 8, 10], [evaluation, 16, 17],
];
const fixture = /\*(?:CL|DCF|EVAL-AND-COMPILE)-[A-Z-]+\*/gi;

export function setup({ printed, sources, helpers, add }) {
  const required = new Set(printed.match(fixture)?.map(name => name.toLowerCase()));
  if (!required.size) return;
  const definitions = new Map();
  for (const [file, a, b] of declarations) {
    const body = sources.get(file).split('\n').slice(a - 1, b).join('\n');
    const name = body.match(/^\(defparameter (\*[^\s]+\*)/)?.[1];
    assert(name && !definitions.has(name), file + ':' + a);
    definitions.set(name, body);
  }
  const visited = new Set();
  function include(name) {
    if (visited.has(name) || !definitions.has(name)) return;
    visited.add(name);
    const body = definitions.get(name);
    for (const key of body.match(fixture) ?? []) include(key.toLowerCase());
    helpers.set(name, body);
    add(name);
  }
  for (const name of required) include(name);
}
