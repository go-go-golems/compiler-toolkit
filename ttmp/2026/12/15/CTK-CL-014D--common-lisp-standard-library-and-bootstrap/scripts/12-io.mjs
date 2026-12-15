import assert from 'node:assert/strict';

export const extraSources = [
  'printer/format/roman-numerals.lsp', 'printer/format/format-r.lsp', 'printer/print-floats.lsp',
  'printer/print-structure.lsp', 'printer/print-level.lsp', 'printer/print-length.lsp',
];

// The parent verifies original source correspondence and the approved
// prior packets. Keep file access in the isolated SBCL sandbox or memFS.
export function select({ id, printed, prev }) {
  if (prev === 'prior') return 'execute';
  if (/UNIVERSE|CHECK-TYPE-ERROR|CHECK-TYPE-PREDICATE|CHECK-PREDICATE|CHECK-EQUIVALENCE/.test(printed))
    return 'harness-universe';
  if (printed.includes('RANDOM') || printed.includes('(COIN ')) return 'random-workload';
  if (/\((?:FIND-CLASS|DEFCLASS|DEFGENERIC|DEFMETHOD) /.test(printed)) return 'CL-015-classes';
  if (/\bGET-UNIVERSAL-TIME\b/.test(printed)) return 'CL-017-host-time';
  if (id.startsWith('MAKE-PATHNAME-ERROR-ABSOLUTE-')) return 'absolute-directory-error';
  if (id.startsWith('MAKE-PATHNAME-ERROR-RELATIVE-')) return 'directory-traversal-error';
  return 'execute';
}

export function setup({ s, id, printed, aux, sources, helpers, add }) {
  // In this pinned case the read-time expression is the literal integer 1.
  // Only its disposable session exercises the copied sharpsign dispatch.
  if (id === 'SET-SYNTAX-FROM-CHAR.SHARP.2') {
    assert(printed.includes('(LIST C) ".1"'));
    s.readEval(true);
  }
  const tokens = new Set(printed.toLowerCase().split(/[() #'\s]+/));
  const fixtures = ['+standard-chars+', '+code-chars+', '*english-number-names*',
    '*english-ordinal-names*', '*roman-numerals*', 'old-roman-numeral'];
  for (const kind of ['short', 'single', 'double', 'long'])
    fixtures.push('*possible-' + kind + '-float-exponent-markers*');
  for (const name of fixtures) if (tokens.has(name)) add(name);

  // Only the named initializers are needed. Loading the whole universe
  // would also evaluate CLOS and host-dependent forms in each image.
  function install(name, source, start) {
    const blocks = source.split(/\n\n/).filter(x => x.trimStart().startsWith(start));
    assert.equal(blocks.length, 1, name);
    helpers.set(name, blocks[0]);
    add(name);
  }
  for (const name of ['*logical-pathnames*', '*streams*']) if (tokens.has(name))
    install(name, sources.get('universe.lsp'), '(defparameter ' + name + '\n');

  if (tokens.has('+base-chars+')) {
    // The reviewed fixture has a single #. over constant strings. Evaluate
    // that initializer in the VM without granting arbitrary read-time eval.
    const block = aux.match(/^\(defparameter\n  \+base-chars\+ #\.\(coerce[\s\S]*?(?=\n\n)/m)?.[0];
    assert(block && block.match(/#\./g)?.length === 1);
    helpers.set('+base-chars+', block.replace('#.', ''));
    add('+base-chars+');
  }
  for (const [name, file] of [['print-struct-1', 'print-structure'],
                              ['print-level-struct', 'print-level'], ['print-length-struct', 'print-length']]) {
    if (tokens.has('make-' + name))
      install(name, sources.get('printer/' + file + '.lsp'), '(defstruct ' + name + (name === 'print-level-struct' ? ')' : ''));
  }
}
