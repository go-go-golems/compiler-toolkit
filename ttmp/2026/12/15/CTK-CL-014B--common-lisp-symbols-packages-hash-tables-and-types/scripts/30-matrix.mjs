import assert from 'node:assert/strict';
import { Session, World, Heap } from '@go-go-golems/ctk-common-lisp';

// The mandatory matrix uses only type expressions for which SUBTYPEP has
// to decide. A finite witness set can refute a positive answer, never prove it.
const mandatory = [
  'nil', 't', 'atom', 'symbol', 'boolean', 'keyword', 'null', 'list', 'cons', 'sequence',
  'number', 'real', 'rational', 'ratio', 'integer', 'fixnum', 'bignum', 'bit',
  'float', 'short-float', 'single-float', 'double-float', 'long-float',
  'complex', '(complex integer)', '(complex bit)', '(complex single-float)', '(complex float)',
  '(complex (integer 0 0))', '(real 1/10 1/10)', '(real 1 1)', '(rational 1 1)', '(real (1/10) *)',
  '(mod 2)', '(signed-byte 1)', '(signed-byte 63)', '(signed-byte 64)', '(unsigned-byte 8)',
  'signed-byte', 'unsigned-byte', '(integer -1 1)', '(integer (0) (1))',
  '(integer * -4611686018427387905)', '(integer 4611686018427387904 *)',
  '(float (0f0) *)', '(single-float * (1f0))', '(double-float 0d0 0d0)',
  'character', 'base-char', 'extended-char', 'standard-char', 'string', 'simple-string',
  'base-string', 'simple-base-string', '(string 2)', 'array', 'simple-array',
  'vector', 'simple-vector', 'bit-vector', 'simple-bit-vector', '(vector bit 2)',
  '(vector t 2)', '(array * 0)', '(array * ())', '(array t 1)', '(array * 1)',
  '(array * 2)', '(array * (2 *))', '(simple-array * (* *))', '(simple-array bit (*))',
  '(array nil (0))', '(array (mod 2) (2))', '(cons symbol *)', '(cons * list)', '(cons nil *)',
  'function', 'compiled-function', 'package', 'readtable', 'hash-table', 'restart',
  'condition', 'simple-condition', 'warning', 'style-warning', 'type-error', 'error', 'simple-error',
  'simple-type-error', 'serious-condition', 'arithmetic-error', 'division-by-zero', 'storage-condition',
  'stream', 'string-stream', 'stream-error', 'reader-error', 'parse-error', 'cell-error', 'unbound-variable',
];
const restricted = ['(member 0 1)', '(eql 1)', '(not integer)', '(or fixnum bignum)', '(and symbol cons)',
  '(and bit character)', '(and atom (not string))', '(or symbol number)', '(cons (member 1) *)',
  '(complex (or (eql 0) single-float))', '(complex (member 0))'];
const opaque = ['(satisfies trap)', '(and (satisfies trap) integer)', '(cons (satisfies trap) *)',
  '(or (satisfies trap) integer)', '(function (fixnum) character)', '(values fixnum)'];
const values = [
  'nil', 't', ':k', "'symbol", "'(1 . 2)", "'(x)", "'(1 2)", '0', '1', '-1', '2', '255', '256',
  '4611686018427387903', '-4611686018427387904', '4611686018427387904', '-4611686018427387905',
  '1/10', '1/3', '-1/2', '0d0', '-0d0', '1f0', '-1f0', '0.1d0', '1d0',
  '#c(1 1)', '#c(2 3)', '#c(1/2 3)', '#c(0f0 0f0)', '#c(0d0 1d0)',
  '#\\a', '#\\🦉', '"ab"', '#*01', '#(1 2)', '#0A1', '#2A((1 2)(3 4))',
  "(make-array 2 :element-type 'bit :fill-pointer 0)", "(make-array 0 :element-type nil)",
  "(make-array 2 :adjustable t)", "(make-array 4 :displaced-to #(1 2 3 4))",
  "(make-condition 'reader-error)", "(make-condition 'simple-type-error)", "(make-condition 'style-warning)",
  "(make-condition 'division-by-zero)", "(make-condition 'unbound-variable)", "(make-string-output-stream)",
  "#'car", "(lambda (x) x)", "(find-restart 'again)",
  '*package*', '(copy-readtable)', '(make-hash-table)',
];
const session = new Session(new World(new Heap({ verify: true })));
try {
  const { world: w } = session;
  session.evaluate('(defun trap (x) (error "SATISFIES executed on ~S" x))');
  w.heap.scope(keep => {
    const specs = [...mandatory, ...restricted, ...opaque];
    const words = specs.map(x => keep(session.evaluate("'" + x)[0]));
    const objects = session.evaluate("(restart-bind ((again #'list)) (values " + values.join(' ') + '))').map(keep);
    assert.equal(objects.length, values.length);
    for (const [i, v] of objects.entries()) assert(w.types.matches(v, w.types.of(v)), values[i]);
    const witnesses = words.slice(0, mandatory.length + restricted.length).map(s => objects.map(x => w.types.matches(x, s)));
    const stats = { yes: 0, no: 0, unknown: 0 };
    const table = words.map((a, i) => words.map((b, j) => {
      const result = w.types.subtype(a, b), label = specs[i] + ' <= ' + specs[j];
      if (i < mandatory.length && j < mandatory.length) {
        assert.notEqual(result, 'unknown', label);
        if (i === j) assert.equal(result, 'yes', label);
      }
      if (result === 'yes' && i < witnesses.length && j < witnesses.length) {
        for (let k = 0; k < values.length; k++)
          if (witnesses[i][k]) assert(witnesses[j][k], label + ' contradicted by ' + values[k]);
      }
      stats[result]++;
      return result;
    }));
    let chains = 0;
    for (const [i, row] of table.entries()) for (const [j, r] of row.entries()) if (r === 'yes') {
      for (const [k, result] of table[j].entries()) if (result === 'yes') {
        assert.notEqual(row[k], 'no', [specs[i], specs[j], specs[k]].join(' <= '));
        chains++;
      }
    }
    console.log(JSON.stringify({ mandatory: mandatory.length ** 2, pairs: words.length ** 2,
      witnesses: values.length, chains, ...stats }));
  });
} finally { session.close(); }
