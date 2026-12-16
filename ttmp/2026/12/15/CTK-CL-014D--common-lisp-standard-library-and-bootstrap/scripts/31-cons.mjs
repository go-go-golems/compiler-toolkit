// The driver binds this policy to the pinned ANSI archive and only asks
// about original cons and strings cases. No chapter load file is evaluated.
export const extraSources = [
  'auxiliary/cons-aux.lsp', 'auxiliary/ansi-aux-macros.lsp',
  ...['cons-test-01', 'cxr', 'mapcan', 'nsubst', 'pairlis', 'subsetp', 'subst']
    .map(name => 'cons/' + name + '.lsp'),
]

// Both intersection helpers create random lists. Other randomized checks
// either call RANDOM directly or do so inside a named generator. SHUFFLE
// here is deterministic, recursively splitting alternating elements.
const random = new Set([
  'INTERSECTION.12', 'NINTERSECTION.12', 'UNION.24', 'NUNION.24',
  'SET-DIFFERENCE.13', 'NSET-DIFFERENCE.13', 'RANDOM-SET-EXCLUSIVE-OR',
  'RANDOM-NSET-EXCLUSIVE-OR', 'STRING.15', 'RANDOM-STRING-COMPARISON-TESTS',
])

export function select({ id, printed }) {
  // CHECK-TYPE-ERROR uses the complete *MINI-UNIVERSE*, including
  // FIND-METHOD on the host fixture's user-defined generic function.
  if (/\*UNIVERSE\*|\((CHECK-TYPE-PREDICATE|CHECK-PREDICATE|CHECK-TYPE-ERROR) /.test(printed))
    return 'harness-universe'
  if (random.has(id)) return 'random-workload'
  return 'execute'
}

const scaffold = ['make-scaffold-copy', 'check-scaffold-copy']
const dependencies = {
  'make-scaffold-copy': ['scaffold'],
  'check-scaffold-copy': ['scaffold'],
  'nth-1-body': ['eqt'],
  'check-cons-copy': ['eqt'],
  'check-copy-list-copy': ['eqt'],
  'check-copy-list': [...scaffold, 'check-copy-list-copy'],
  'shuffle': ['split-list'],
  'mapc.6-fun': ['*mapc.6-var*'],
  'mapcan.6-fun': ['*mapcan.6-var*'],
  'string-invertcase': ['char-invertcase'],
  'catch-type-error': ['normally'],
  'normally': ['*should-always-be-true*', 'should-never-be-called'],
  'union-with-check': scaffold,
  'union-with-check-and-key': scaffold,
  'nintersection-with-check': scaffold,
  'subsetp-with-check': [...scaffold, 'eqt'],
}
for (const name of ['sublis', 'subst', 'subst-if', 'subst-if-not']) {
  dependencies['check-' + name] = [...scaffold, 'eqt']
  dependencies['check-n' + name] = ['eqt']
}
for (const name of ['set-difference', 'set-exclusive-or']) {
  dependencies['check-' + name] = ['eqt']
  dependencies[name + '-with-check'] = [...scaffold, 'eqt']
  dependencies['n' + name + '-with-check'] = ['eqt']
}
const roots = [
  ...Object.keys(dependencies), '*cons-fns*', '*cons-test-4*', '*nsubst-tree-1*',
  '*subst-tree-1*', 'cons-test-24-var', 'rev-assoc-list', 'my-pairlis',
  'append-6-body', 'check-union', 'nunion-with-copy', 'nunion-with-copy-and-key',
  'check-nset-difference',
]

// A blank line separates the documentation and body of CHECK-SCAFFOLD-COPY.
// Keep the entire definition up to the following top-level form. Include
// the private DEFSTRUCT used by both recursive scaffold helpers.
export function setup({ printed, sources, helpers, add }) {
  const words = new Set(printed.toLowerCase().split(/[() #'\s]+/))
  const seen = new Set()
  function require(name) {
    if (seen.has(name)) return
    seen.add(name)
    for (const dep of dependencies[name] ?? []) require(dep)
    if (name === 'scaffold' || name === 'check-scaffold-copy') {
      const source = sources.get('auxiliary/cons-aux.lsp')
      const start = source.indexOf(name === 'scaffold' ? '(defstruct scaffold' : '(defun check-scaffold-copy ')
      const end = source.indexOf('\n(', start + 1)
      if (start < 0 || end < 0) throw Error('missing cons fixture ' + name)
      helpers.set(name, source.slice(start, end))
    }
    add(name)
  }
  for (const name of roots) if (words.has(name)) require(name)
}
