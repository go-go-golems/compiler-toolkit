import assert from 'node:assert/strict';

const parts = [1, 2, 3, 4].map(i => 'structures/structures-0' + i + '.lsp');
export const extraSources = [...parts, 'rt.lsp'];

export function select({ chapter, file, origin, id, printed }) {
  if (chapter !== 'structures' || origin !== 'original' || !parts.includes(file)) return 'unreviewed-source';
  // Same two negative membership programs as generated cases /3 and /4.
  if (printed.includes('*UNIVERSE*')) return 'harness-universe';
  if (printed.includes('(EVAL ') && !['DEFSTRUCT.ERROR.3', 'DEFSTRUCT.ERROR.4'].includes(id)) return 'unreviewed-eval';
  return 'execute';
}

const lines = (source, first, last) => source.split('\n').slice(first - 1, last).join('\n');

// The 66 reviewed producer inputs also supply some of the literal tests'
// fixtures. The producer emits exactly DEFSTRUCT with these arguments,
// plus PUSHNEW of the nominal base names. Its separately registered tests
// belong to the generated suite. Do not execute any test during setup.
function generated(id, source) {
  const definitions = source.match(/^\(defstruct-with-tests [^\n]*(?:\n[ \t]+[^\n]*)*/gm);
  assert.equal(definitions.length, 66);
  const declarations = definitions.map(form => form.replace(/^\(defstruct-with-tests /, '(defstruct '));
  if (id === 'STRUCTS-ARE-DISJOINT') {
    // Inspect the options of the head only. A slot's :TYPE is independent.
    const names = declarations.filter(form => {
      const header = form.match(/^\(defstruct \((struct-test-\d+)[\s\S]*/i);
      if (!header) return true;
      return !/:(?:type|include)\b/i.test(form);
    });
    assert.equal(names.length, 41);
    return [lines(source, 181, 181), lines(source, 347, 347),
      '(defvar *defstruct-with-tests-names* nil)',
      ...names.map(form => '(pushnew ' + form.replace('#.(ash 1 32)', '4294967296') + ' *defstruct-with-tests-names*)')].join('\n');
  }
  const n = Number(id.split('-')[1]);
  const needed = [n];
  if (n >= 46 && n <= 48) needed.unshift(45);
  if (n === 54 || n === 56) needed.unshift(n - 1);
  const result = needed.map(i => declarations.find(form => new RegExp('struct-test-' + i + '\\b').test(form)));
  assert(result.every(Boolean), id);
  if (n === 60) result.unshift(lines(source, 347, 347));
  return result.join('\n');
}

export function setup({ id, file, printed, sources, aux, helpers, add }) {
  const program = sources.get(file);
  function register(key, form) {
    helpers.set(key, form);
    add(key);
  }
  if (file === parts[0]) register('s-1', lines(program, 18, 19));
  else if (file === parts[1]) {
    if (id.startsWith('STRUCTURE-2-') || id === 'COPY-STRUCTURE.ERROR.2')
      register('s-2', lines(program, 11, 19));
    else if (id === 'STRUCTURE-61-1') register('struct-61', lines(program, 366, 368));
    else if (id.startsWith('STRUCTURE-62-')) register('struct-62', lines(program, 379, 386));
    else if (!id.includes('.ERROR.')) register('struct-fixture', generated(id, program));
    if (printed.includes('MY-AREF')) register('my-aref', lines(sources.get('rt.lsp'), 191, 192));
  } else if (file === parts[2]) {
    const number = id.match(/-(\d\d)\//)[1];
    const definitions = program.match(/^\(defstruct\* [^\n]*(?:\n[ \t]+[^\n]*)*/gm);
    assert.equal(definitions.length, 16);
    const definition = definitions[Number(number) - 1];
    assert(definition.startsWith('(defstruct* (sbt-' + number));
    add('notnot');
    register('sbt-slots', lines(program, 8, 13));
    register('defstruct*', lines(aux, 749, 752));
    register('sbt-' + number, definition);
  } else {
    const definitions = program.match(/^\(defstruct [^\n]*(?:\n[ \t]+[^\n]*)*/gm);
    assert.equal(definitions.length, 8);
    register('struct-include', definitions.join('\n'));
  }
}
