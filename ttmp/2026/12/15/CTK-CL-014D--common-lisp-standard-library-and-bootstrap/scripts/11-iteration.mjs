import assert from 'node:assert/strict';

// Pinning, source correspondence, previous observations and the SBCL
// verdict belong to 40-ansi-standard. These files supply the data used by
// selected programs, not a substitute invocation of the chapter loader.
export const extraSources = ['iteration/loop6.lsp', 'iteration/loop7.lsp', 'iteration/loop10.lsp'];

export function select({ chapter, file, origin, id, tags, raw }) {
  if (chapter !== 'iteration' || origin !== 'original' ||
      !/^iteration\/(?:do|dostar|dolist|dotimes|loop(?:[1-9]|1[0-7])?)\.lsp$/.test(file)) return 'unreviewed-source';
  // The two EVAL programs exercise the arity of the local LOOP-FINISH
  // macro and a bounded VALUES packet. Package changes target three test
  // names in the disposable image. No case needs external resources.
  const operations = new Set(tags.split(' '));
  if (operations.has('EVAL') && !['LOOP-FINISH.ERROR.1', 'LOOP.13.8'].includes(id)) return 'unreviewed-eval';
  if (operations.has('DELETE-PACKAGE') &&
      !/\(delete-package "LOOP\.(?:MISSING|15|16)\.PACKAGE"\)/i.test(raw)) return 'unreviewed-package';
  return 'execute';
}

export function setup({ printed, sources, helpers, add }) {
  // The pinned prefixes contain only initializations, in dependency order.
  // Evaluate definitions, including real LOOP/SETF calls building the hash
  // tables, before the individual expression in its fresh CL-TEST package.
  function prefix(file, expected, name) {
    const init = sources.get(file).split(/^\(deftest /m)[0];
    assert.equal(init.match(/^\(def(?:parameter|package) /gm)?.length, expected, file);
    helpers.set(name, init);
    add(name);
  }
  if (printed.includes('(FUNCTION SYMBOL<)')) add('symbol<');
  if (printed.includes('*LOOP.6.HASH.')) prefix(extraSources[0], 12, 'loop-hash-fixtures');
  if (printed.includes('LOOP.CL-TEST.')) prefix(extraSources[1], 2, 'loop-package-fixtures');
  if (/\*LOOP-(COUNT|MAX|MIN)-VAR\*/.test(printed)) {
    const declarations = sources.get(extraSources[2]).match(/^\(declaim \(special .*\)\)$/gm);
    assert.equal(declarations?.length, 3);
    helpers.set('loop-specials', declarations.join('\n'));
    add('loop-specials');
  }
  for (const helper of ['eqlt', 'equalt', 'expand-in-current-env', 'signals-error'])
    if (printed.includes('(' + helper.toUpperCase() + ' ')) add(helper);
}
