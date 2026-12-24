// lib/05.js: Chapter 5. The reader, the writer, the built-in predicates, modules and the conformance table.
// Prolog.System is the complete small system of Part I; Prolog.TABLE is the specification for later engines. Notes for authors: lib/05.md.
// Lines ending in //# are instrumentation or messages; the build leaves them out of the listings and the text says so.
const Prolog = (() => {
const { con, cmp, mkvar, NIL, list, keyOf, deref, unify, undo, copy } = L;
const { Ball, goalList, extend, isoError, typeError, instantiationError } = Control;

/* ------------------------------------------------------------------ constants that are neither names nor whole numbers */
// con(value): a string is an atom, a JavaScript number is an integer. Floats and strings are objects, one object per value, so === decides.
class Float { constructor(x) { this.x = x; } toString() { const s = String(this.x); return /[.]/.test(s) ? s : /e/.test(s) ? s.replace('e', '.0e') : s + '.0'; } }
class Str { constructor(s) { this.s = s; } toString() { return `"${escape(this.s, '"')}"`; } }
const once = (Kind, seen = new Map()) => (v) => { const k = Object.is(v, -0) ? '-0' : v; if (!seen.has(k)) seen.set(k, new Kind(v)); return seen.get(k); };
const float = once(Float), string = once(Str);

/* ------------------------------------------------------------------ operators */
const STANDARD = [                                  // priority, type, names
  [1200, 'xfx', ':- -->'], [1200, 'fx', ':- ?-'],
  [1100, 'xfy', ';'], [1050, 'xfy', '->'], [1000, 'xfy', ','], [900, 'fy', '\\+'],
  [700, 'xfx', '= \\= == \\== @< @=< @> @>= =.. is =:= =\\= < =< > >='],
  [600, 'xfy', ':'], [500, 'yfx', '+ - /\\ \\/'], [400, 'yfx', '* / // rem mod div << >>'],
  [200, 'xfx', '**'], [200, 'xfy', '^'], [200, 'fy', '- + \\'],
];                                                  // the colon is not in the core standard; see §5.10

class Operators {
  constructor() {
    this.prefix = new Map(); this.others = new Map();                          // others: infix and postfix
    for (const [p, type, names] of STANDARD)
      for (const name of names.split(' ')) this.add(p, type, name);
  }

  //@region lang-op
  add(priority, type, name) {
    const most = { x: priority - 1, y: priority };     // the highest one for an argument
    const f = type.indexOf('f'), table = f === 0 ? this.prefix : this.others;
    const left = most[type[f - 1]], right = most[type[f + 1]];
    if (priority === 0) table.delete(name);
    else table.set(name, { name, type, priority, left, right });
  }
  //@end
}

/* ------------------------------------------------------------------ syntax errors */
class SyntaxProblem extends Ball {                  // error(syntax_error(Message), _), with the line for an editor
  constructor(message, pos, text) { super(cmp('error', cmp('syntax_error', con(message)), mkvar('_'))); this.message = message; this.pos = pos; this.line = text.slice(0, pos).split('\n').length; }
}

/* ------------------------------------------------------------------ tokens */
//@region lang-kinds
const KINDS = [
  ['layout', /(\s|%[^\n]*|\/\*[^]*?\*\/)+/y],  // white space and comments: no token
  ['end',    /\.(?=\s|%|$)/y],                 // a full stop, then white space
  ['number', /0'(''|\\[^]|[^'\\])|0x[\da-fA-F]+|0o[0-7]+|0b[01]+/y],  // 0'a is 97
  ['number', /\d+(\.\d+([eE][-+]?\d+)?)?/y],
  ['var',    /[A-Z_]\w*/y],
  ['name',   /[a-z]\w*|[-+*/\\^<>=~:.?@#&$]+|[!;]/y],
  ['name',   /'(''|\\[^]|[^'\\\n])*'/y],       // anything between single quotes
  ['string', /"(""|\\[^]|[^"\\\n])*"/y],
  ['mark',   /[()[\]{}|,]/y],
];
//@end

function tokenize(text) {
  const tokens = [];
  for (let pos = 0; pos < text.length;) {
    const kind = KINDS.find((k) => { k[1].lastIndex = pos; return k[1].test(text); });
    if (!kind) throw new SyntaxProblem(problemAt(text, pos), pos, text);
    const s = text.slice(pos, kind[1].lastIndex);
    if (kind[0] !== 'layout')
      tokens.push({ kind: kind[0] === 'mark' ? s : kind[0], text: s, pos,
        open: text[pos + s.length] === '(' });      // is a bracket the very next character?
    pos += s.length;
  }
  return [...tokens, { kind: 'eof', text: 'the end of the text', pos: text.length }];
}
const problemAt = (text, pos) => text[pos] === "'" ? 'a quoted name is not closed on its line' : text[pos] === '"' ? 'a quoted text is not closed on its line' : `unexpected character ${text[pos]}`;

const ESCAPES = { n: '\n', t: '\t', a: '\x07', b: '\b', f: '\f', v: '\v', '\\': '\\', "'": "'", '"': '"', '`': '`', '\n': '' };
function unquote(s, fail) {                         // the characters between the quotes. Only the mark around them stands twice
  return s.slice(1, -1).replace(/''|""|\\(?:x([\da-fA-F]+)\\|([0-7]+)\\|([^]))/g, (m, hex, oct, c) => hex ? String.fromCodePoint(parseInt(hex, 16)) : oct ? String.fromCodePoint(parseInt(oct, 8)) : c === undefined ? (m[0] === s[0] ? m[0] : m) : ESCAPES[c] ?? fail(`\\${c} is not an escape`));
}
const escape = (s, q) => s.replace(/[\\\n\t\x07\b\f\v]/g, (c) => '\\' + { '\\': '\\', '\n': 'n', '\t': 't', '\x07': 'a', '\b': 'b', '\f': 'f', '\v': 'v' }[c]).replace(new RegExp(q, 'g'), `\\${q}`);
function numberOf(s) {
  if (s.startsWith("0'")) return s[2] === '\\' ? unquote(`'${s.slice(2)}'`, () => { throw instantiationError(); }).codePointAt(0) : s.codePointAt(2);
  return /[.]/.test(s) ? float(+s) : Number.isSafeInteger(+s) ? +s : null;
}

/* ------------------------------------------------------------------ the parser */
class Reader {
  constructor(text, { ops = new Operators(), flags = FLAGS, log } = {}) { this.src = text; this.tokens = tokenize(text); this.at = 0; this.ops = ops; this.flags = flags; this.log = log; this.vars = new Map(); this.depth = 0; }
  get token() { return this.tokens[this.at]; }
  take() { return this.tokens[this.at++]; }
  value(t) { return t.text[0] === "'" ? unquote(t.text, (m) => this.fail(m, t)) : t.text; }      // the name that a token stands for
  after() { const t = this.token; return t.kind === 'name' || t.kind === ',' || t.kind === '|' ? this.ops.others.get(this.value(t)) : undefined; }
  variable(name) { if (name === '_') return mkvar('_'); if (!this.vars.has(name)) this.vars.set(name, mkvar(name)); return this.vars.get(name); }
  fail(message, t = this.token) { throw new SyntaxProblem(message, t.pos, this.src); }
  expect(kind, what = kind) { if (this.token.kind === kind) return this.take(); if (this.stuck && this.stuck.at === this.at) this.fail(this.stuck.why); this.fail(`expected ${what} but found ${this.token.kind === 'end' ? 'a full stop' : this.token.text}`); }

  //@region lang-expr
  expr(max) {                                  // the longest term of priority ≤ max
    this.log?.('call', { max }); this.depth++; this.stuck = null;                                            //#
    let { term, priority } = this.primary(max);
    for (;;) {
      this.log?.('left', { max, term, priority });                                                           //#
      const op = this.after();                 // infix or postfix, or undefined
      if (!op || op.priority > max || priority > op.left) {                                                  //#
        this.depth--; this.log?.('done', { max, term, priority, op });                                       //#
        if (op) this.stuck = { at: this.at, why: whyNot(op, term, priority, max, this) };                    //#
      }                                                                                                      //#
      if (!op || op.priority > max || priority > op.left) return term;
      this.log?.('operator', { max, term, priority, op });                                                   //#
      this.take();
      const args = op.right === undefined ? [term] : [term, this.expr(op.right)];
      term = cmp(op.name, ...args);
      priority = op.priority;
    }
  }
  //@end

  //@region lang-primary
  primary(max) {                          // a term, from its first token on
    const t = this.take(), found = (term, priority = 0) => ({ term, priority });
    if (t.kind === 'number') return found(this.number(t));
    if (t.kind === 'var') return found(this.variable(t.text));
    if (t.kind === 'string') return found(this.quoted(this.unquoted(t)));
    if (t.kind === '(') return found(this.inside(1200, ')'));
    if (t.kind === '[' && this.token.kind !== ']') return found(this.items());
    if (t.kind === '{' && this.token.kind !== '}') return found(cmp('{}', this.inside(1200, '}')));         //#
    const name = this.name(t);
    if (this.before.open) return found(cmp(name, ...this.args()));        // rule 2
    if (name === '-' && this.signsNumber(t))                              // rule 3
      return found(this.number(this.take(), -1));
    const op = this.ops.prefix.get(name);
    if (!op || !this.startsTerm()) return found(con(name));               // an atom
    if (op.priority > max) this.fail(tooHigh(op, max), t);
    return found(cmp(name, this.expr(op.right)), op.priority);            // rule 4
  }
  //@end
  get before() { return this.tokens[this.at - 1]; }
  signsNumber(t) { return this.token.kind === 'number' && (this.flags.spaced_minus !== 'compound' || t.pos + t.text.length === this.token.pos); }      // is the next token a number that the sign t belongs to?
  number(t, sign = 1) { const v = numberOf(t.text); if (v === null) this.fail(`${t.text} is larger than max_integer`, t); return con(v instanceof Float ? float(sign * v.x) : sign * v || 0); }
  unquoted(t) { return unquote(t.text, (m) => this.fail(m, t)); }
  name(t) {                                         // [] and {} are names of two marks
    if (t.kind === 'name') return this.value(t);
    if (t.kind === '[' || t.kind === '{') { const c = this.take(); return t.kind + c.kind; }
    this.at--; this.fail(t.kind === 'eof' || t.kind === 'end' ? 'the text ends in the middle of a term' : `a term cannot start with ${t.text}`);
  }
  inside(max, close) { const x = this.expr(max); this.expect(close); return x; }
  args() { this.take(); const out = [this.expr(999)]; while (this.token.kind === ',') { this.take(); out.push(this.expr(999)); } this.expect(')', ', or )'); return out; }
  items() { const out = [this.expr(999)]; while (this.token.kind === ',') { this.take(); out.push(this.expr(999)); } let tail = NIL; if (this.token.kind === '|') { this.take(); tail = this.expr(999); } this.expect(']', ', or | or ]'); return list(out, tail); }
  // Can the next token begin the operand of a prefix operator? If not, the operator's name stands for itself, as in [-] or (- = x).
  startsTerm() {
    const t = this.token; if (['end', 'eof', ')', ']', '}', ',', '|'].includes(t.kind)) return false; if (t.kind !== 'name' || t.open) return true;
    const name = this.value(t), next = this.tokens[this.at + 1]; return this.ops.prefix.has(name) || !this.ops.others.has(name) || (name === '-' && next.kind === 'number' && (this.flags.spaced_minus !== 'compound' || t.pos + t.text.length === next.pos));
  }
  //@region lang-quoted
  quoted(s) {                             // what "abc" stands for: the flag decides
    switch (this.flags.double_quotes) {
      case 'codes': return list([...s].map((c) => con(c.codePointAt(0))));
      case 'chars': return list([...s].map((c) => con(c)));
      case 'atom': return con(s);
      default: return con(string(s));     // a constant of a kind of its own
    }
  }
  //@end

  clause() {                                        // the next term with its full stop; null at the end of the text
    if (this.token.kind === 'eof') return null;
    this.vars = new Map(); this.stuck = null; const { pos } = this.token, term = this.expr(1200); this.expect('end', 'a full stop');
    return { term, vars: [...this.vars.values()], line: this.src.slice(0, pos).split('\n').length, text: this.src.slice(pos, this.before.pos + 1).replace(/\s+/g, ' ') };
  }
  query() {                                         // one term, with or without a full stop
    const term = this.expr(1200); if (this.token.kind === 'end') this.take(); this.expect('eof', 'the end of the term'); return { term, vars: [...this.vars.values()].filter((v) => v.name[0] !== '_') };
  }
}
const tooHigh = (op, max) => `the operator ${op.name} has priority ${op.priority}, and at most ${max} is allowed here`;
const whyNot = (op, term, p, max, r) => op.priority > max ? tooHigh(op, max) : `${writeq(term, { ops: r.ops, name: (v) => v.name })} has priority ${p}, but the operator ${op.name} allows at most ${op.left} on its left`;
const parse = (text, o) => new Reader(text, o).query().term;

/* ------------------------------------------------------------------ the writer */
const WORD = /[\p{L}\p{N}_'"]/u, SIGN = /[-+*/\\^<>=~:.?@#&$]/;
const PLAIN = /^(?:[a-z]\w*|(?!\/\*|\.$)[-+*/\\^<>=~:.?@#&$]+|\[\]|\{\}|[!;])$/;
//@region lang-join
function join(a, b) {                            // a and then b, as separate tokens
  const x = a[a.length - 1], y = b[0];
  const merge = (WORD.test(x) && WORD.test(y)) || (SIGN.test(x) && SIGN.test(y));
  return merge || (WORD.test(x) && y === '(') ? `${a} ${b}` : a + b;
}
//@end

class Writer {
  constructor({ ops = new Operators(), quoted = true, ignoreOps = false, name } = {}) { Object.assign(this, { ops, quoted, ignoreOps }); if (name) this.variable = name; }
  variable(v) { return v.name === '_' ? `_${v.id}` : `_${v.name.replace(/^_+/, '')}${v.id}`; }
  join(a, b) { return join(a, b); }
  brackets(s) { return `(${s})`; }
  name(s) { return !this.quoted || PLAIN.test(s) ? s : `'${escape(s, "'")}'`; }
  constant(v) { return typeof v === 'string' ? this.name(v) : v instanceof Str && !this.quoted ? v.s : String(v); }
  isName(t) { return t.type === 'con' && (this.ops.prefix.has(t.value) || this.ops.others.has(t.value)); }     // the bare name of an operator
  operatorOf(t) {                                   // how this term is written as an operator, if it is
    if (this.ignoreOps || t.type !== 'cmp' || t.args.length > 2) return undefined;
    if (t.args.length === 1 && this.ops.prefix.has(t.name)) return this.ops.prefix.get(t.name);
    const op = this.ops.others.get(t.name); return op && (op.right === undefined ? 1 : 2) === t.args.length ? op : undefined;
  }
  term(t, max = 1200) {                             // text of a term where priority ≤ max is allowed
    t = deref(t);
    if (t.type === 'var') return this.variable(t);
    if (t.type === 'con') return this.constant(t.value);
    if (t.name === '.' && t.args.length === 2) return this.list(t);
    if (t.name === '{}' && t.args.length === 1) return `{${this.term(t.args[0])}}`;
    const op = this.operatorOf(t);
    if (!op) return `${this.name(t.name)}(${t.args.map((x) => this.term(x, 999)).join(',')})`;
    const s = this.operator(op, ...t.args);
    return op.priority > max ? this.brackets(s) : s;
  }

  // With & as xfy 500 beside + as yfx 500, `a & b + c` is read as a & (b + c). So (a & b) + c needs its brackets.
  leftOf(op, a) { const inner = this.operatorOf(deref(a)); return inner && inner.right === op.priority ? op.priority - 1 : op.left; }
  //@region lang-write
  operator(op, a, b) {                       // a term written with op
    const name = op.name === ',' ? ',' : this.name(op.name);
    if (op.left === undefined) return this.prefixed(name, this.operand(a, op.right));
    const left = this.join(this.operand(a, this.leftOf(op, a)), name);
    if (op.right === undefined) return left;
    return this.join(left, this.operand(b, op.right));
  }

  operand(t, max) {                          // one side of an operator
    t = deref(t);
    if (this.isName(t)) return this.brackets(this.name(t.value));  // (-) = X
    return this.term(t, max);                // in brackets if its priority is > max
  }

  prefixed(name, s) {                        // a prefix operator and its operand
    if (name === '-' && /^\d/.test(s)) s = this.brackets(s);  // not a negative number
    return s[0] === '(' ? `${name} ${s}` : this.join(name, s);  // not -(a, b)
  }
  //@end
  list(t) { const out = []; let n = 0; for (t = deref(t); t.type === 'cmp' && t.name === '.' && t.args.length === 2 && n < 100000; t = deref(t.args[1]), n++) out.push(this.term(t.args[0], 999)); return `[${out.join(',')}${t.type === 'con' && t.value === '[]' ? '' : '|' + this.term(t, 999)}]`; }
}
// A cyclic term (§2.8) has no finite text. It is written down to a few levels, with … where it goes on.
const DOTS = con({ toString: () => '…' });
const finite = (t) => { if (!L.hasCycle(t)) return t; const cut = (x, d) => { x = deref(x); return x.type !== 'cmp' ? x : d === 0 ? DOTS : cmp(x.name, ...x.args.map((a) => cut(a, d - 1))); }; return cut(t, 3); };
const toText = (t, o) => new Writer(o).term(finite(t));
const writeq = (t, o = {}) => toText(t, { ops: o.ops, name: o.name });
const canonical = (t, o = {}) => toText(t, { ignoreOps: true, name: o.name });
const display = (t, o = {}) => toText(t, { ops: o.ops, name: o.name, quoted: false });
const clauseText = (t, o) => join(writeq(t, o), '.');
// A loaded clause as the machine has it: with the variables of the source and the full names of §5.10 without quotes.
class Listing extends Writer { name(s) { return /^[a-z]\w*:[a-z]\w*$/.test(s) ? s : super.name(s); } variable(v) { return v.name; } }
const listing = (c, ops) => { const w = new Listing({ ops }); return w.term(c.head) + (c.body.length ? ' :- ' + c.body.map((g) => w.term(g, 999)).join(', ') : '') + '.'; };

/* ------------------------------------------------------------------ the kinds of terms, and their order */
const kindOf = (t) => t.type === 'var' ? 'var' : t.type === 'cmp' ? 'compound' : typeof t.value === 'number' ? 'integer' : typeof t.value === 'string' ? 'atom' : t.value instanceof Float ? 'float' : 'string';
const realOf = (v) => v instanceof Float ? v.x : v;
const less = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
let byValue = false;                                // the flag number_order, for the comparison that is running
const compareBy = (a, b, value) => { byValue = value; try { return compare(a, b); } finally { byValue = false; } };
//@region lang-order
const RANK = { var: 0, float: 1, integer: 2, atom: 3, string: 4, compound: 5 };

function compare(a, b) {                            // negative, 0 or positive
  a = deref(a); b = deref(b);
  const kind = kindOf(a), rank = RANK[kind] - RANK[kindOf(b)];
  if (byValue && isNumber(a) && isNumber(b)) return less(realOf(a.value), realOf(b.value)) || rank;          //#
  if (rank !== 0) return rank;
  if (kind === 'var') return a.id - b.id;           // the older variable first
  if (kind !== 'compound') return less(plain(a.value), plain(b.value));
  let c = a.args.length - b.args.length || less(a.name, b.name);
  for (let i = 0; !c && i < a.args.length; i++) c = compare(a.args[i], b.args[i]);
  return c;
}
//@end
const plain = (v) => v instanceof Str ? v.s : realOf(v);
const isNumber = (t) => t.type === 'con' && (typeof t.value === 'number' || t.value instanceof Float);

/* ------------------------------------------------------------------ errors and the checks that raise them */
const domainError = (domain, t) => isoError(cmp('domain_error', con(domain), t));
const permissionError = (action, type, t) => isoError(cmp('permission_error', con(action), con(type), t));
const evaluationError = (what) => isoError(cmp('evaluation_error', con(what)));
const representationError = (what) => isoError(cmp('representation_error', con(what)));
const indicator = (name, arity) => { const m = typeof name === 'string' && name.match(/^([a-z]\w*):([^]+)$/); const i = (n) => cmp('/', con(n), con(arity)); return m ? cmp(':', con(m[1]), i(m[2])) : i(name); };      // lists:f/2 for a name inside a module
//@region lang-types
const TYPES = {                                    // the kinds of term in each type
  atom: ['atom'], integer: ['integer'], float: ['float'], number: ['integer', 'float'],
  atomic: ['atom', 'integer', 'float', 'string'], compound: ['compound'],
  callable: ['atom', 'compound'], string: ['string'],
};
const isOf = (type, t) => TYPES[type].includes(kindOf(deref(t)));
//@end
//@region lang-need
const known = (...terms) => {                   // all of these, before any type
  if (terms.some((t) => deref(t).type === 'var')) throw instantiationError();
};
function need(type, t) {                        // it must be known and of this type
  t = deref(t);
  if (t.type === 'var') throw instantiationError();
  if (!isOf(type, t)) throw typeError(type, t);
  return t;
}
//@end
const allow = (type, t) =>                      // it may also be unbound
  deref(t).type === 'var' ? null : need(type, t);

const eq = (m, a, b) => unify(a, b, m.trail, m.opts);
const walk = (t) => { const out = [], seen = new Set(); let r = deref(t); for (; r.type === 'cmp' && r.name === '.' && r.args.length === 2 && !seen.has(r); r = deref(r.args[1])) { seen.add(r); out.push(r.args[0]); } return [out, r]; };      // the elements and the end. A list that contains itself ends where it begins again
const itemsOf = (t, type = 'list') => { const [out, r] = walk(t); if (r.type === 'var') throw instantiationError(); if (!(r.type === 'con' && r.value === '[]')) throw typeError(type, t); return out; };
const BUILTINS = {};
for (const type of Object.keys(TYPES)) BUILTINS[`${type}/1`] = ([t]) => isOf(type, t);
Object.assign(BUILTINS, {
  'var/1': ([t]) => deref(t).type === 'var', 'nonvar/1': ([t]) => deref(t).type !== 'var', 'ground/1': ([t]) => !L.varsOf(t).length,
  '=/2': ([a, b], m) => eq(m, a, b), '\\=/2': Control.BUILTINS['\\=/2'], 'unify_with_occurs_check/2': ([a, b], m) => unify(a, b, m.trail, { ...m.opts, occursCheck: true }),
});

const valueFirst = (m) => flagsOf(m).number_order === 'value', flagsOf = (m) => m.opts.system ? m.opts.system.flags : FLAGS;
for (const [name, test] of Object.entries({ '==': (c) => c === 0, '\\==': (c) => c !== 0, '@<': (c) => c < 0, '@=<': (c) => c <= 0, '@>': (c) => c > 0, '@>=': (c) => c >= 0 })) BUILTINS[`${name}/2`] = ([a, b], m) => test(compareBy(a, b, valueFirst(m)));

Object.assign(BUILTINS, {
  'compare/3': ([o, a, b], m) => {
    const known = allow('atom', o);
    if (known && !['<', '=', '>'].includes(known.value)) throw domainError('order', known);
    const c = compareBy(a, b, valueFirst(m));
    return eq(m, o, con(c < 0 ? '<' : c > 0 ? '>' : '='));
  },
  'sort/2': ([l, s], m) => {                        // in standard order, without repetitions
    const sorted = itemsOf(l).sort((a, b) => compareBy(a, b, valueFirst(m)));
    return eq(m, s, list(sorted.filter((t, i) => i === 0 || compareBy(sorted[i - 1], t, valueFirst(m)) !== 0)));
  },
  'copy_term/2': ([a, b], m) => eq(m, b, copy(a)),
  'functor/3': ([t, n, a], m) => {
    const x = deref(t);
    if (x.type === 'cmp') return eq(m, n, con(x.name)) && eq(m, a, con(x.args.length));
    if (x.type === 'con') return eq(m, n, x) && eq(m, a, con(0));
    known(n, a);
    const name = need('atomic', n), arity = need('integer', a).value;
    if (arity > 0 && !isOf('atom', name)) throw typeError('atom', name);
    if (arity < 0) throw domainError('not_less_than_zero', deref(a));
    if (arity > FLAGS.max_arity) throw representationError('max_arity');
    return eq(m, t, arity === 0 ? name : cmp(name.value, ...Array.from({ length: arity }, () => mkvar('_'))));
  },
  '=../2': ([t, l], m) => {
    const x = deref(t);
    if (x.type !== 'var') return eq(m, l, list(x.type === 'cmp' ? [con(x.name), ...x.args] : [x]));
    const items = itemsOf(l); if (!items.length) throw domainError('non_empty_list', NIL);
    const f = deref(items[0]); if (f.type === 'var') throw instantiationError();
    if (items.length === 1) return eq(m, t, need('atomic', f));
    return eq(m, t, cmp(need('atom', f).value, ...items.slice(1)));
  },
});
BUILTINS['atom_length/2'] = ([a, n], m) => {
  const atom = need('atom', a), length = allow('integer', n);
  if (length && length.value < 0) throw domainError('not_less_than_zero', length);
  return unify(n, con([...atom.value].length), m.trail, m.opts);
};
//@region lang-arg
BUILTINS['arg/3'] = ([i, t, x], m) => {             // x is argument number i of t
  known(i, t);
  const index = need('integer', i).value, term = need('compound', t);
  if (index < 0) throw domainError('not_less_than_zero', con(index));
  const found = index > 0 && index <= term.args.length;
  return found && unify(x, term.args[index - 1], m.trail, m.opts);
};
//@end
const spelled = (convert, back) => ([a, l], m) => {  // atom_chars/2 and its relatives: either side may be the known one
  const atom = deref(a); if (atom.type !== 'var') return eq(m, l, list([...need('atom', a).value].map(convert)));
  return eq(m, a, con(itemsOf(l).map(back).join('')));
};
const charOf = (t) => { t = deref(t); if (t.type === 'var') throw instantiationError(); if (!isOf('atom', t) || [...t.value].length !== 1) throw typeError('character', t); return t.value; };
const fromCode = (t) => { const c = need('integer', t).value; if (c < 0 || c > 0x10ffff) throw representationError('character_code'); return String.fromCodePoint(c); };
Object.assign(BUILTINS, {
  'atom_chars/2': spelled((c) => con(c), charOf), 'atom_codes/2': spelled((c) => con(c.codePointAt(0)), fromCode),
  'char_code/2': ([a, n], m) => { if (deref(a).type !== 'var') return eq(m, n, con(charOf(a).codePointAt(0))); return eq(m, a, con(fromCode(n))); },
  'number_chars/2': ([n, l], m) => {
    if (deref(n).type !== 'var') return eq(m, l, list([...writeq(need('number', n))].map((c) => con(c))));
    const s = itemsOf(l).map(charOf).join(''), t = new Reader(s, {}); const { term } = t.query(); if (!isOf('number', term)) t.fail(`${s} is not a number`, t.tokens[0]); return eq(m, n, term);
  },
});

/* ------------------------------------------------------------------ arithmetic */
const whole = (x) => { if (!Number.isSafeInteger(x)) throw evaluationError(Number.isNaN(x) ? 'undefined' : 'int_overflow'); return x || 0; };
const real = (x) => { if (Number.isNaN(x)) throw evaluationError('undefined'); if (!Number.isFinite(x)) throw evaluationError('float_overflow'); return float(x); };
const ints = (f) => (...v) => { for (const x of v) if (x instanceof Float) throw typeError('integer', con(x)); return whole(f(...v)); };
const nonzero = (f) => (a, b) => { if (b === 0) throw evaluationError('zero_divisor'); return f(a, b); };
const both = (f) => (...v) => { const x = f(...v.map(realOf)); return v.some((y) => y instanceof Float) ? real(x) : whole(x); };      // integer if both are integers
const toInt = (f) => (a) => whole(f(realOf(a)));
const pick = (f) => (a, b) => (f(realOf(a), realOf(b)) ? a : b);
const FUNCTIONS = {
  '+/2': both((a, b) => a + b), '-/2': both((a, b) => a - b), '*/2': both((a, b) => a * b), '-/1': both((a) => -a), '+/1': (a) => a, 'abs/1': both(Math.abs), 'sign/1': both(Math.sign), 'min/2': pick((a, b) => a <= b), 'max/2': pick((a, b) => a >= b),
  '//2': (a, b) => { if (realOf(b) === 0) throw evaluationError('zero_divisor'); return real(realOf(a) / realOf(b)); },
  '///2': ints(nonzero((a, b) => Math.trunc(a / b))), 'rem/2': ints(nonzero((a, b) => a % b)), 'div/2': ints(nonzero((a, b) => Math.floor(a / b))), 'mod/2': ints(nonzero((a, b) => a - b * Math.floor(a / b))),
  'float/1': (a) => real(realOf(a)), 'truncate/1': toInt(Math.trunc), 'round/1': toInt((x) => Math.sign(x) * Math.round(Math.abs(x))), 'floor/1': toInt(Math.floor), 'ceiling/1': toInt(Math.ceil), 'sqrt/1': (a) => real(Math.sqrt(realOf(a))),
  '**/2': both((a, b) => a ** b), '^/2': both((a, b) => a ** b),
};
//@region lang-evaluate
function evaluate(t) {                           // the value of an expression
  t = deref(t);
  if (t.type === 'var') throw instantiationError();
  if (isOf('number', t)) return t.value;
  const f = FUNCTIONS[keyOf(t)];
  if (!f) throw typeError('evaluable', indicator(t.name ?? t.value, (t.args || []).length));
  return f(...t.args.map((a) => evaluate(a)));   // the arguments from left to right
}
//@end
const numeric = (f) => ([a, b]) => { const x = evaluate(a), y = evaluate(b); return f(realOf(x), realOf(y)); };
Object.assign(BUILTINS, {
  'is/2': ([x, e], m) => eq(m, x, con(evaluate(e))),
  '=:=/2': numeric((a, b) => a === b), '=\\=/2': numeric((a, b) => a !== b), '</2': numeric((a, b) => a < b), '=</2': numeric((a, b) => a <= b), '>/2': numeric((a, b) => a > b), '>=/2': numeric((a, b) => a >= b),
});

/* ------------------------------------------------------------------ output, flags and operators */
const FLAGS = Object.freeze({                       // the last two are the book's own: real systems differ here without a flag
  bounded: 'true', max_integer: Number.MAX_SAFE_INTEGER, min_integer: Number.MIN_SAFE_INTEGER, integer_rounding_function: 'toward_zero', max_arity: 255,
  unknown: 'error', double_quotes: 'chars', spaced_minus: 'number', number_order: 'type',
});
const CHOICES = { unknown: ['error', 'fail'], double_quotes: ['codes', 'chars', 'atom', 'string'], spaced_minus: ['number', 'compound'], number_order: ['type', 'value'] };
const say = (m, text) => { const s = m.opts.system; if (s) { s.output += text; if (s.output.length > 20000) throw new Stopped('the output is longer than 20,000 characters'); } return true; };
const looks = (m) => ({ ops: m.opts.system && m.opts.system.ops });
const operatorNames = (t) => { const x = deref(t); if (x.type === 'var') throw instantiationError(); return x.type === 'con' && x.value !== '[]' ? [x] : itemsOf(x).map((y) => { if (deref(y).type === 'var') throw instantiationError(); return deref(y); }); };
Object.assign(BUILTINS, {
  'write/1': ([t], m) => say(m, display(t, looks(m))), 'print/1': ([t], m) => say(m, writeq(t, looks(m))), 'writeq/1': ([t], m) => say(m, writeq(t, looks(m))), 'write_canonical/1': ([t], m) => say(m, canonical(t)), 'nl/0': (_, m) => say(m, '\n'),
  'set_prolog_flag/2': ([f, v], m) => {
    known(f, v);
    const flag = need('atom', f).value, value = deref(v).value;
    if (!(flag in FLAGS)) throw domainError('prolog_flag', deref(f));
    if (!CHOICES[flag]) throw permissionError('modify', 'flag', deref(f));
    if (!CHOICES[flag].includes(value)) throw domainError('flag_value', cmp('+', f, v));
    flagsOf(m)[flag] = value; return true;
  },
  'op/3': ([p, type, names], m) => {                // the checks in the order of the standard
    known(p, type);
    const all = operatorNames(names), priority = need('integer', p).value, kind = need('atom', type).value, { prefix, others } = m.opts.system.ops;
    if (all[0] === deref(names) && !isOf('atom', all[0])) throw typeError('list', all[0]);      // neither a name nor a list of names
    for (const n of all) need('atom', n);
    if (priority < 0 || priority > 1200) throw domainError('operator_priority', deref(p));
    if (!['xfx', 'xfy', 'yfx', 'fx', 'fy', 'xf', 'yf'].includes(kind)) throw domainError('operator_specifier', deref(type));
    const post = kind.endsWith('f');
    for (const { value } of all) {
      if (value === ',') throw permissionError('modify', 'operator', con(','));
      if (value === '[]' || value === '{}' || (value === '|' && (kind.length < 3 || (priority > 0 && priority < 1001)))) throw permissionError('create', 'operator', con(value));
      const old = others.get(value); if (!kind.startsWith('f') && old && (old.right === undefined) !== post) { if (priority === 0) return true; throw permissionError('create', 'operator', con(value)); }
    }
    for (const { value } of all) m.opts.system.ops.add(priority, kind, value);
    return true;
  },
});

/* ------------------------------------------------------------------ the machine: Chapter 4's, with these built-ins */
const CONTROL = { ...Control.CONTROL }, RUN = con('$run');
class Stopped extends Error {}                      // a limit was reached: not an error of the program
//@region lang-machine
class Machine extends Control.Machine {
  constructor(clauses, goals, opts = {}) {
    super(clauses, goals, opts);            // opts.system: flags, operators, output
    this.control = CONTROL;                 // Chapter 4's table and findall/3
    this.builtins = BUILTINS;
  }
}
//@end
const base = Machine.prototype;
base.next = function () {                           // as in Chapter 3, with a limit on the number of steps
  if (this.goals === null && !this.backtrack()) return false;
  while (this.goals) { if (this.steps >= (this.opts.limit ?? Infinity)) throw new Stopped(`stopped after ${this.steps.toLocaleString('en-US')} steps`); if (!this.step()) return false; }
  return true;
};
base.call = function (cell) {                       // a goal without clauses: the flag unknown decides
  if (this.program.has(keyOf(cell.term))) return Control.Machine.prototype.call.call(this, cell);
  if (flagsOf(this).unknown === 'fail') return this.backtrack();
  const { name, value, args = [] } = cell.term; throw isoError(cmp('existence_error', con('procedure'), indicator(name ?? value, args.length)));
};
base.raise = function (ball) {                      // the built-ins put their arguments into an error as they are: copy, because going back takes values away
  for (let f = this.goals; f; f = f.next) if (f.catcher) { ball = new Ball(copy(ball.term)); break; }
  return Control.Machine.prototype.raise.call(this, ball);
};
CONTROL['$run/0'] = (m, cell) => cell.run(m, cell);  // a cell that carries a function
for (let n = 1; n <= 8; n++) CONTROL[`call/${n}`] = (m, cell, [goal, ...extra]) => m.proceed(goalList([asBody(addArgs(goal, extra), m.opts.system && m.opts.system.home)], cell.next, m.choices.length));
const addArgs = (goal, extra) => { goal = deref(goal); return extra.length && keyOf(goal) === ':/2' ? cmp(':', goal.args[0], addArgs(goal.args[1], extra)) : extend(goal, extra); };
// Goals inside other goals are run by call/1, which checks and resolves them at run time.
for (const key of ['\\+/1', 'once/1', 'catch/3']) CONTROL[key] = (m, cell, args) => Control.CONTROL[key](m, cell, args.map((a, i) => i === 1 ? a : cmp('call', a)));
CONTROL['findall/3'] = (m, cell, [t, g, l]) => {    // collect copies; the saved alternative takes over when the goal has failed for good
  { const [, r] = walk(l); if (r.type !== 'var' && r.value !== '[]') throw typeError('list', l); }
  const found = [], height = m.choices.length;
  m.save({ term: RUN, next: cell.next, cut: cell.cut, run: (m, c) => eq(m, l, list(found)) ? m.proceed(c.next) : m.backtrack() });
  // The last cell never goes on. Behind it stands what the call stands in front of, so that an error finds the catch/3 around it.
  return m.proceed(goalList([cmp('call', g)], { term: RUN, next: cell.next, cut: height, run: (m) => { found.push(copy(t)); return m.backtrack(); } }, height));
};
const tryEach = (m, cell, rows, args, i = 0) => {   // a built-in with several answers
  if (i >= rows.length) return m.backtrack();
  if (i + 1 < rows.length) m.save({ term: RUN, next: cell.next, cut: cell.cut, run: (m) => tryEach(m, cell, rows, args, i + 1) });
  return rows[i].every((x, k) => eq(m, args[k], x)) ? m.proceed(cell.next) : m.backtrack();
};
CONTROL['current_op/3'] = (m, cell, args) => { const { prefix, others } = m.opts.system.ops; return tryEach(m, cell, [...prefix.values(), ...others.values()].map((o) => [con(o.priority), con(o.type), con(o.name)]), args); };
CONTROL['current_prolog_flag/2'] = (m, cell, args) => tryEach(m, cell, Object.entries(flagsOf(m)).map(([k, v]) => [con(k), con(v)]), args);

/* ------------------------------------------------------------------ modules: names are resolved when a program is loaded */
const GOALS_IN = { ',/2': [0, 1], ';/2': [0, 1], '->/2': [0, 1], '\\+/1': [0], 'once/1': [0], 'call/1': [0], 'catch/3': [0, 2], 'findall/3': [1] };
//@region lang-resolve
class Module {
  constructor(name) {
    this.name = name;
    this.defines = new Set();                // functors with clauses in this module
    this.imports = new Map();                // functor -> the module it comes from
    this.exports = [];
  }

  homeOf(key) {                              // where such a goal is defined
    return this.defines.has(key) ? this.name : this.imports.get(key) ?? this.name;
  }
}

const fullName = (module, name) => (module === 'user' ? name : `${module}:${name}`);

function resolve(goal, here) {               // the goal with the full name
  const name = goal.name ?? goal.value, args = goal.args || [], key = keyOf(goal);
  if (key === ':/2' && isOf('atom', args[0])) return inModule(deref(args[0]).value, args[1]);              //#
  if (key in GOALS_IN) return cmp(name, ...args.map((a, i) => GOALS_IN[key].includes(i) ? inner(a, here) : a)); //#
  if (key in CONTROL || key in BUILTINS) return goal;
  const full = fullName(here.homeOf(key), name);
  return args.length ? cmp(full, ...args) : con(full);
}
//@end
const inner = (t, here) => { t = deref(t); return isOf('callable', t) ? resolve(t, here) : t; };
const inModule = (name, t) => { t = deref(t); if (t.type === 'var') throw instantiationError(); if (!isOf('callable', t)) throw typeError('callable', t); const key = keyOf(t); if (key in CONTROL || key in BUILTINS) return resolve(t, new Module(name)); const full = fullName(name, t.name ?? t.value); return t.args ? cmp(full, ...t.args) : con(full); };
CONTROL[':/2'] = (m, cell, [name, goal]) => m.proceed(goalList([inModule(need('atom', name).value, goal)], cell.next, m.choices.length));
const CONNECTIVES = [',/2', ';/2', '->/2'];
function asBody(t, here, all = t) {                 // a term read as a goal: Chapter 4's asGoal, with the names resolved and the whole body checked
  t = deref(t); if (t.type === 'var') return cmp('call', t); if (!isOf('callable', t)) throw typeError('callable', all);
  return CONNECTIVES.includes(keyOf(t)) ? cmp(t.name, ...t.args.map((a) => asBody(a, here, all))) : here ? resolve(t, here) : t;
}

const LIBRARY = {
  lists: `:- module(lists, [append/3, member/2, length/2, reverse/2, select/3, maplist/2, maplist/3]).
append([], L, L).
append([H|T], L, [H|R]) :- append(T, L, R).
member(X, [X|_]).
member(X, [_|T]) :- member(X, T).
length(L, N) :- count(L, 0, N).
count([], N, N).
count([_|T], M, N) :- ( integer(N) -> M < N ; true ), K is M + 1, count(T, K, N).
reverse(L, R) :- onto(L, [], R).
onto([], R, R).
onto([H|T], S, R) :- onto(T, [H|S], R).
select(X, [X|T], T).
select(X, [H|T], [H|R]) :- select(X, T, R).
maplist(_, []).
maplist(G, [X|Xs]) :- call(G, X), maplist(G, Xs).
maplist(_, [], []).
maplist(G, [X|Xs], [Y|Ys]) :- call(G, X, Y), maplist(G, Xs, Ys).
`,
};

/* ------------------------------------------------------------------ the system: load a program, ask a query */
class System {
  constructor({ Machine: M = Machine, flags = {}, limit = 200000, prepare } = {}) {
    this.Machine = M; this.limit = limit; this.flags = { ...FLAGS, ...flags }; this.ops = new Operators(); this.output = ''; this.warnings = [];
    this.modules = new Map(); this.home = this.module('user'); this.clauses = []; this.program = []; this.opts = { system: this }; this.trail = [];
    prepare?.(this);
  }
  module(name) { if (!this.modules.has(name)) this.modules.set(name, new Module(name)); return this.modules.get(name); }
  read(text) { return new Reader(text, this).query(); }
  writeq(t, name) { return writeq(t, { ops: this.ops, name }); }

  load(text) {                                      // read clause by clause; a directive op/3 or set_prolog_flag/2 acts on what follows it
    const reader = new Reader(text, this), later = [], uses = [], fresh = []; let here = this.home;
    const at = (line, f) => { try { return f(); } catch (e) { if (e instanceof Ball && !e.line) { e.line = line; e.message = explain(e.term); } throw e; } };
    for (let c; (c = reader.clause());) at(c.line, () => {
      const t = c.term;
      if (keyOf(t) === ':-/1') {
        const d = deref(t.args[0]), key = d.type === 'var' ? '' : keyOf(d);
        if (key === 'module/2') { here = this.module(need('atom', d.args[0]).value); here.exports = itemsOf(d.args[1]).filter((x) => { x = deref(x); if (keyOf(x) !== '//2') throw typeError('predicate_indicator', x); return true; }).map(keyFrom); }
        else if (key === 'use_module/1' || key === 'use_module/2') uses.push({ here, from: this.source(d.args[0]), only: d.args[1] ? itemsOf(d.args[1]).map(keyFrom) : null, line: c.line });
        else if (key === 'op/3' || key === 'set_prolog_flag/2') BUILTINS[key](d.args, this);
        else later.push({ here, goal: key === 'initialization/1' ? d.args[0] : d, line: c.line });
        return;
      }
      if (keyOf(t) === '-->/2') throw isoError(cmp('existence_error', con('translation'), con('-->')));
      const [head, body] = keyOf(t) === ':-/2' ? t.args : [t, null], h = deref(head), key = need('callable', h) && keyOf(h);
      if (key in CONTROL || key in BUILTINS) throw permissionError('modify', 'static_procedure', indicator(h.name ?? h.value, (h.args || []).length));
      here.defines.add(key); fresh.push({ here, head: h, body, line: c.line, text: c.text });
    });
    for (const u of uses) at(u.line, () => this.use(u));
    this.clauses.push(...fresh);
    this.program = this.clauses.map((c, i) => at(c.line, () => ({ head: named(c.here, c.head), body: c.body ? conjuncts(asBody(c.body, c.here)) : [], n: i + 1, text: c.text, line: c.line, module: c.here.name })));
    for (const d of later) { const r = this.run(asBody(d.goal, d.here), [], { answers: 1 }); this.startup = (this.startup || '') + r.output; if (r.end === 'error' || r.end === 'stopped' || !r.answers.length) this.warnings.push(`line ${d.line}: the directive ${r.end === 'error' ? `raised ${this.writeq(r.error, naming())}` : r.end === 'stopped' ? 'was stopped' : 'failed'}`); }
    return this;
  }
  source(t) {                                       // use_module(lists) or use_module(library(lists))
    t = deref(t); const lib = keyOf(t) === 'library/1', name = need('atom', lib ? t.args[0] : t).value;
    if (lib && !this.modules.has(name)) { if (!LIBRARY[name]) throw isoError(cmp('existence_error', con('module'), con(name))); const s = new System(); s.ops = new Operators(); const kept = { ops: this.ops, flags: this.flags }; this.ops = s.ops; this.flags = s.flags; try { this.load(LIBRARY[name]); } finally { Object.assign(this, kept); } }
    return name;
  }
  use({ here, from, only }) {
    const m = this.modules.get(from); if (!m) throw isoError(cmp('existence_error', con('module'), con(from)));
    for (const key of only || m.exports) {
      if (!m.exports.includes(key)) throw isoError(cmp('existence_error', con('export'), indicatorOf(key)));
      const other = here.imports.get(key); if (other && other !== from) throw permissionError('import', `from_${from}`, indicatorOf(key));
      here.imports.set(key, from);
    }
  }

  ask(text, o = {}) {                               // { answers: [[name, term], …], end, error, output, steps }
    let q; try { q = this.read(String(text).replace(/^\s*\?-/, '')); } catch (e) { if (e instanceof Ball) return { answers: [], end: 'error', error: e.term, output: '', message: e.message, steps: 0, vars: [] }; throw e; }
    let goal; try { goal = asBody(q.term, this.home); } catch (e) { if (e instanceof Ball) return { answers: [], end: 'error', error: e.term, output: '', steps: 0, vars: [] }; throw e; }
    return this.run(goal, q.vars, o);
  }
  run(goal, vars, { answers = 10, limit = this.limit } = {}) {
    const out = { answers: [], end: 'more', error: null, output: '', vars: vars.map((v) => v.name) }; let m; this.output = '';
    try {
      m = out.machine = new this.Machine(this.program, conjuncts(goal), { system: this, limit });
      while (out.answers.length < answers) { if (!m.next()) { out.end = 'finished'; break; } out.answers.push(bindings(vars, m.values ? m.values(vars) : vars)); }
    } catch (e) { if (e instanceof Ball) { out.end = 'error'; out.error = copy(finite(e.term)); } else if (e instanceof Stopped || e instanceof RangeError) { out.end = 'stopped'; out.why = e instanceof Stopped ? e.message : 'a term is nested too deeply'; } else throw e; }
    out.output = this.output; out.steps = m ? m.steps : 0; return out;
  }
  text(answer) { return answerText(answer, this.ops); }
}
const conjuncts = (t) => { t = deref(t); return keyOf(t) === ',/2' ? [t.args[0], ...conjuncts(t.args[1])] : [t]; };
const keyFrom = (t) => { t = deref(t); return `${deref(t.args[0]).value}/${deref(t.args[1]).value}`; }, indicatorOf = (key) => { const i = key.lastIndexOf('/'); return indicator(key.slice(0, i), +key.slice(i + 1)); };
const named = (here, h) => { const full = fullName(here.name, h.name ?? h.value); return h.args ? cmp(full, ...h.args) : con(full); };

/* answers as text: the same text for every engine */
// Unbound variables of the query keep their names, and of several that were made equal the first name counts. Others are _A, _B, … in order of appearance.
function bindings(vars, values) {                   // copies, because the machine will undo the values
  const map = new Map(), first = new Map(), terms = values.map((t) => copy(finite(t), map)), out = [];
  terms.forEach((t, i) => { if (t.type !== 'var') out.push([vars[i].name, t]); else if (first.has(t)) out.push([vars[i].name, first.get(t)]); else { first.set(t, t); t.name = vars[i].name; t.kept = true; } });
  return out;
}
const naming = (seen = new Map()) => (v) => v.kept ? v.name : (seen.has(v) || seen.set(v, `_${seen.size < 26 ? String.fromCharCode(65 + seen.size) : 'V' + seen.size}`), seen.get(v));
const answerText = (answer, ops) => { const name = naming(), w = new Writer({ ops, name }); return answer.length ? answer.map(([n, t]) => `${n} = ${w.operand(finite(t), 699)}`).join(', ') : 'yes'; };

const explain = (t) => {                            // an error term in words, for messages in an editor
  t = deref(t); const f = t.type === 'cmp' && t.name === 'error' && t.args.length === 2 ? deref(t.args[0]) : null, a = f && f.args ? f.args.map((x) => writeq(x, { name: naming() })) : [], k = f && keyOf(f);
  if (k === 'type_error/2' && a[0] === 'callable' && !isNumber(deref(f.args[1]))) return `${a[1]} has a part that cannot be a goal (type_error)`;
  return k === 'syntax_error/1' ? deref(f.args[0]).value : k === 'domain_error/2' ? `${a[1]} has the right type but is not allowed here (domain_error, ${a[0]})` : k === 'permission_error/3' ? (a[0] === 'modify' && a[1] === 'static_procedure' ? `${a[2]} is built in and cannot be defined again (permission_error)` : a[0] === 'import' ? `${a[2]} is imported from two modules (permission_error)` : `${a[2]}: not permitted to ${a[0]} this ${a[1]} (permission_error)`) : k === 'representation_error/1' ? `beyond the limit ${a[0]} (representation_error)` : k === 'existence_error/2' && a[0] !== 'procedure' ? (a[0] === 'translation' ? 'grammar rules (-->) are not translated by this system' : `there is no ${a[0]} ${a[1]} (existence_error)`) : k === 'type_error/2' && a[0] !== 'callable' && a[0] !== 'evaluable' ? `${a[1]} is not of type ${a[0]} (type_error)` : f ? Control.describe(t) : `nothing caught the ball ${writeq(t, { name: naming() })}`;
};
// One call for everything. Never throws for a mistake in the program or the query.
function run(program, query, o = {}) {
  try { const s = new System(o).load(program), r = s.ask(query, o); return { ...r, system: s, answers: r.answers.map((a) => s.text(a)), error: r.error && writeq(r.error, { ops: s.ops, name: naming() }), warnings: s.warnings }; } catch (e) { if (!(e instanceof Ball)) throw e; return { answers: [], end: 'error', error: writeq(e.term, { name: naming() }), message: e.message, line: e.line, output: '', warnings: [], steps: 0 }; }
}

/* ------------------------------------------------------------------ a recording of the parser, for the stepper and the printed trace */
// frames: { event: 'call' | 'operator' | 'done' | 'error', at: index of the next token, calls: [{ max, term, priority, op }] outermost first, why }
function traceParse(text, o = {}) {
  const frames = [], calls = [], r = new Reader(text, { ...o, log: (event, d) => {
    const me = calls[calls.length - 1], w = (t) => writeq(t, { ops: r.ops, name: (v) => v.name });
    if (event === 'call') calls.push({ max: d.max });
    else { me.term = w(d.term); me.priority = d.priority; me.op = event === 'operator' ? d.op : undefined; if (event === 'left') return; }
    const next = r.token, why = event === 'call' ? '' : event === 'operator' ? `${d.op.name} (${d.op.type}, ${d.op.priority}) takes it as its left side${d.op.right === undefined ? '' : `; the right side may have at most ${d.op.right}`}` : !d.op ? `${next.kind === 'eof' || next.kind === 'end' ? 'the text ends' : `${next.text} is not an operator that can follow`}` : d.op.priority > d.max ? `${d.op.name} has priority ${d.op.priority}, more than ${d.max}` : `${d.op.name} allows at most ${d.op.left} on its left`;
    frames.push({ event, at: r.at, depth: calls.length - 1, calls: calls.map((c) => ({ ...c })), why, ...(event === 'call' ? { max: d.max } : { max: d.max, term: me.term, priority: d.priority }) });
    if (event === 'done') calls.pop();
  } });
  let term = null, error = null; const tokens = r.tokens.slice(0, -1); try { term = r.query().term; } catch (e) { if (!(e instanceof Ball)) throw e; error = e.message; frames.push({ event: 'error', at: Math.min(r.at, tokens.length), depth: 0, calls: calls.map((c) => ({ ...c })), why: e.message }); }
  return { tokens, frames, term, error };
}

/* ------------------------------------------------------------------ the conformance table */
//@region lang-conform
function outcome(r) {                              // a run as one line of text
  const writes = r.output ? [`writes ${r.output}`] : [];
  const answers = r.answers.length ? [r.answers.join(' ; ')] : [];
  const ends = { error: `error ${r.error}`, more: '...', stopped: 'does not end' };
  const end = ends[r.end];
  if (end) return [...writes, ...answers, end].join(' ; ');
  return [...writes, ...(answers.length ? answers : ['no'])].join(' ; ');
}

function conform(ask, table = TABLE) {             // ask(program, goal): an outcome
  return table.map((row) => {
    const got = ask(row.program || '', row.goal);
    return { ...row, got, ok: got === row.expect };
  });
}
//@end
// error(Kind, Details): the second argument is the system's own business, so only the kind counts, and of a syntax error only that it is one.
const kindText = (t) => { t = deref(t); const k = keyOf(t) === 'error/2' ? deref(t.args[0]) : t; return keyOf(k) === 'syntax_error/1' ? 'syntax_error' : writeq(k, { name: naming() }); };
//@region lang-ask
function askSystem(program, goal, options) {        // the ask of our own system
  const system = new System(options);
  try { system.load(program); }
  catch (ball) { return `error ${kindText(ball.term)}`; }      // it cannot be loaded
  const run = system.ask(goal, { answers: 6 });
  const answers = run.answers.map((a) => system.text(a));
  return outcome({ ...run, answers, error: run.error && kindText(run.error) });
}
//@end
const runner = (o = {}) => (program, goal) => askSystem(program, goal, { limit: 20000, ...o });

const PROGRAMS = {
  rooms: 'day(mon). day(tue).\nfree(mon, r1). free(mon, r2). free(mon, r3). free(tue, r1).\nlarge(r2).\nbook(D, R) :- free(D, R), large(R), !.\nbook(D, R) :- free(D, R).',
  menu: 'menu(X) :- main(X), !.\nmenu(none).\nmain(X) :- dish(X), fresh(X), !.\nmain(soup).\ndish(fish). dish(rice). dish(pie).\nfresh(rice).',
  pick: 'q(1). q(2). q(3).\nr(2).\np(X) :- q(X), ( r(X) -> ! ; true ).\np(0).\nt(X) :- q(X), \\+ r(X).',
  lists: 'append([], L, L).\nappend([H|T], L, [H|R]) :- append(T, L, R).\nmember(X, [X|_]).\nmember(X, [_|T]) :- member(X, T).\nmap(_, [], []).\nmap(G, [X|Xs], [Y|Ys]) :- call(G, X, Y), map(G, Xs, Ys).\nsize(N, S) :- ( N < 10 -> S = small ; N < 100 -> S = medium ; S = large ).\nsum([], 0).\nsum([X|Xs], S) :- sum(Xs, T), S is X + T.\ntotal(L, S) :- catch(sum(L, S), error(type_error(_, _), _), S = unknown).',
  graph: 'edge(a, b). edge(a, c). edge(b, d). edge(c, d).\npath(X, Y) :- edge(X, Y).\npath(X, Y) :- edge(X, Z), path(Z, Y).',
  reaches: ':- op(700, xfx, reaches).\nedge(a, b). edge(b, c).\nX reaches Y :- edge(X, Y).\nX reaches Y :- edge(X, Z), Z reaches Y.',
  modules: ':- use_module(library(lists)).\n:- use_module(routes).\nstart(X) :- member(X, [a, z]).\nhelp(user).\n:- module(routes, [route/2]).\n:- use_module(library(lists), [append/3]).\nedge(a, b). edge(b, c).\nroute(X, [X, Y]) :- edge(X, Y).\nroute(X, R) :- edge(X, Y), route(Y, S), append([X], S, R).\nhelp(routes).\nstart(none).',
};
// Each row: goal, expected outcome, and for goals taken from Neumerkel's table (WG17, "Conformity testing I: Syntax") its number there.
const ROWS = {
  'tokens': [
    ['X = 0\'a, Y = 0x1F', 'X = 97, Y = 31'], ["writeq('\\n')", "writes '\\n' ; yes", 1], ['X = a/* comment */', 'X = a'], ['integer(-/*.*/1)', 'error syntax_error', 60], ["atom(-/*.*/-)", 'yes', 62], ["X = 'don''t'", "X = 'don\\'t'"], ["'\\q' = X", 'error syntax_error'], ['X = 1.5e3', 'X = 1500.0'], ['[] = \'[]\'', 'yes', 302], ['X=\\+a', 'error syntax_error'], ['writeq([a,b|c])', 'writes [a,b|c] ; yes', 298],
  ],
  'operators': [
    ['X is 7 - 2 - 1', 'X = 4'], ['X is 2 ^ 3 ^ 2', 'X = 512'], ['X = (a = b = c)', 'error syntax_error'], ['(a :- b, c ; d -> e) = (H :- B), B = (C ; D)', 'H = a, B = (b,c;d->e), C = (b,c), D = (d->e)'], ['X = f(a :- b)', 'error syntax_error'], ['X = f((a :- b))', 'X = f((a:-b))'], ['X = [a|b|c]', 'error syntax_error', 74], ['X = [a|b, c]', 'error syntax_error', 69], ['writeq(- (1*2))', 'writes - (1*2) ; yes', 218], ['(>)(1,2)', 'error syntax_error', 326], ['X = [-], Y = f(+)', 'X = [-], Y = f(+)'], ['- - c = -(-(c))', 'yes'], ['{- - c} = {-(-(c))}', 'yes', 81], ['write_canonical(a- - -b)', 'writes -(a,-(-(b))) ; yes', 236],
    [':- op(9, fy, p), op(9, yfx, p).', 'write_canonical(1 p p p 2)', 'error syntax_error', 162], [':- op(9, fy, p), op(9, xfy, p).', 'write_canonical(1 p p p 2)', 'writes p(1,p(p(2))) ; yes', 163], [':- op(9, fy, fy), op(9, yf, yf).', 'write_canonical(fy 1 yf)', 'writes fy(yf(1)) ; yes', 147], [':- op(9, fy, fy), op(9, yfx, yfx).', 'write_canonical(fy 1 yfx 2)', 'writes fy(yfx(1,2)) ; yes', 151], [':- op(9, yf, yf), op(9, xfy, xfy).', 'write_canonical(1 xfy 2 yf)', 'writes xfy(1,yf(2)) ; yes', 154], ['reaches', 'a reaches X', 'X = b ; X = c'],
    ["op(1000, xfy, ',')", "error permission_error(modify,operator,',')"], ['op(500, xfy, {})', 'error permission_error(create,operator,{})', 268], ['op(P, xfx, F)', 'error instantiation_error'], ['op(1201, xfx, ++)', 'error domain_error(operator_priority,1201)'], ['op(30, xfx, 3)', 'error type_error(list,3)'], ['op(700, yfy, ++)', 'error domain_error(operator_specifier,yfy)'],
  ],
  'minus': [
    ['integer(-1)', 'yes'], ['integer(- 1)', 'yes', 56], ["integer('-'1)", 'yes', 57], ['integer(-(1))', 'no'], ['X = -(1), integer(X)', 'no'], ['-(1) = - (1)', 'yes'], ['X = 3 -1', 'X = 3-1'], ['X is - 1 + 2', 'X = 1'], ['writeq(-(1))', 'writes - (1) ; yes', 135], ['writeq(-(-1))', 'writes - -1 ; yes', 182], ['writeq(-(-(1)))', 'writes - - (1) ; yes', 216], ['writeq(-(1^2))', 'writes - (1^2) ; yes', 183], ['writeq(1 - (-1))', 'writes 1- -1 ; yes'], ['compound(+1)', 'yes', 65],
  ],
  'writing': [
    ['writeq(-a)', 'writes -a ; yes', 140], ['writeq(-(-))', 'writes - (-) ; yes', 184], ['writeq(-[-])', 'writes -[-] ; yes', 185], ['writeq(-{a})', 'writes -{a} ; yes', 190], ['writeq(-(-(-a)))', 'writes - - -a ; yes', 192], ['writeq(-((a,b)))', 'writes - (a,b) ; yes', 139], ['writeq(-(a,b))', 'writes a-b ; yes'], ['writeq(1 - (2 - 3))', 'writes 1-(2-3) ; yes'], ['writeq(1 - 2 - 3)', 'writes 1-2-3 ; yes'], ['writeq(\\ (a*b))', 'writes \\ (a*b) ; yes', 138], ['writeq(1= \\\\)', 'writes 1= \\\\ ; yes', 292], ['writeq([a|\\+2])', 'writes [a|\\+2] ; yes', 320], ['writeq({a,b})', 'writes {a,b} ; yes', 309], ['writeq([(a,b)])', 'writes [(a,b)] ; yes', 291], ["writeq(['Hello', b, [], '[]', 'a b'])", "writes ['Hello',b,[],[],'a b'] ; yes"], ["write('Hello'), nl", 'writes Hello\n ; yes'], ['write_canonical(1 + 2 * 3)', 'writes +(1,*(2,3)) ; yes'],
    [':- op(9, fy, fy), op(9, yfx, yfx).', 'writeq(yfx(fy(1), 2))', 'writes (fy 1)yfx 2 ; yes', 153], [':- op(9, yf, yf), op(9, xfy, xfy).', 'writeq(yf(xfy(1, 2)))', 'writes (1 xfy 2)yf ; yes', 156], [':- op(20, fx, --).', 'writeq(--(a))', 'writes --a ; yes', 274], [':- op(300, fy, ~).', 'writeq(~ (a = b))', 'writes ~ (a=b) ; yes', 304],
  ],
  'quoted text': [
    [':- set_prolog_flag(double_quotes, codes).', 'X = "ab"', 'X = [97,98]'], [':- set_prolog_flag(double_quotes, chars).', 'X = "ab"', 'X = [a,b]'], [':- set_prolog_flag(double_quotes, atom).', 'X = "ab"', 'X = ab'], [':- set_prolog_flag(double_quotes, chars).', 'X = ""', 'X = []'], ['set_prolog_flag(double_quotes, maybe)', 'error domain_error(flag_value,double_quotes+maybe)'], ['set_prolog_flag(max_arity, 3)', 'error permission_error(modify,flag,max_arity)'], ['atom_length(\'ab c\', N)', 'N = 4'], ['atom_chars(X, [a, \'1\'])', 'X = a1'], ['atom_chars(ab, L), atom_codes(ab, C)', 'L = [a,b], C = [97,98]'], ['char_code(C, 98)', 'C = b'],
  ],
  'order': [
    ['sort([b, 1, f(a), X, 2.0, a, f(a), g(a), f(b, a)], L)', 'L = [X,2.0,1,a,b,f(a),g(a),f(b,a)]'], ['1.0 @< 1', 'yes'], ['2.0 @< 1', 'yes'], ['1 @< 2.0', 'no'], ['z @< a(z)', 'yes'], ['b(1) @< a(1, 1)', 'yes'], ['a == b', 'no'], ['1 == 1.0', 'no'], ['X == X', 'yes'], ['X == Y', 'no'], ['compare(O, 3, 3)', 'O = (=)'], ['compare(O, f(a, c), f(b, a))', 'O = (<)'], ['compare(1, a, b)', 'error type_error(atom,1)'], ['compare(less, a, b)', 'error domain_error(order,less)'], ['sort([c, a|_], L)', 'error instantiation_error'], ['sort([1, 1], L)', 'L = [1]'],
  ],
  'types': [
    ['var(X)', 'yes'], ['X = a, var(X)', 'no'], ['atom(a)', 'yes'], ['atom(1)', 'no'], ['atom([])', 'yes'], ['atom(f(a))', 'no'], ['atom(X)', 'no'], ['atomic(1.5)', 'yes'], ['integer(1.0)', 'no'], ['number(1.0)', 'yes'], ['compound([a])', 'yes'], ['compound([])', 'no'], ['callable((a, 3))', 'yes'], ['callable(3)', 'no'], ['functor(f(a, b), N, A)', 'N = f, A = 2'], ['functor(T, f, 2)', 'T = f(_A,_B)'], ['functor(T, 3, 0)', 'T = 3'], ['functor([a], N, A)', "N = '.', A = 2"], ['arg(2, f(a, b), X)', 'X = b'], ['arg(3, f(a, b), X)', 'no'], ['f(a, B) =.. L', 'L = [f,a,B]'], ['T =.. [f, a]', 'T = f(a)'], ['copy_term(f(X, Y, X), T)', 'T = f(_A,_B,_A)'],
  ],
  'errors': [
    ['atom_length(X, N)', 'error instantiation_error'], ['atom_length(X, foo)', 'error instantiation_error'], ['atom_length(3, N)', 'error type_error(atom,3)'], ['atom_length(ab, foo)', 'error type_error(integer,foo)'], ['atom_length(ab, -1)', 'error domain_error(not_less_than_zero,-1)'], ['atom_length(ab, 3)', 'no'], ['functor(T, N, 3)', 'error instantiation_error'], ['functor(T, f, a)', 'error type_error(integer,a)'], ['functor(T, f(a), 1)', 'error type_error(atomic,f(a))'], ['functor(T, 1.5, 1)', 'error type_error(atom,1.5)'], ['functor(T, f, -1)', 'error domain_error(not_less_than_zero,-1)'], ['arg(N, f(a), X)', 'error instantiation_error'], ['arg(1, a, X)', 'error type_error(compound,a)'], ['arg(a, f(a), X)', 'error type_error(integer,a)'], ['T =.. L', 'error instantiation_error'], ['T =.. [f|a]', 'error type_error(list,[f|a])'], ['T =.. []', 'error domain_error(non_empty_list,[])'], ['atom_chars(X, [a, B])', 'error instantiation_error'], ['atom_chars(X, [a, f(b)])', 'error type_error(character,f(b))'], ["number_chars(N, ['3', x])", 'error syntax_error'], ['no_such(1)', 'error existence_error(procedure,no_such/1)'], ['foo:no_such(1)', 'error existence_error(procedure,foo:no_such/1)'],
  ],
  'arithmetic': [
    ['X is 1 + 2 * 3', 'X = 7'], ['X = 1 + 2', 'X = 1+2'], ['1 =:= 1.0', 'yes'], ['X is 7 / 2', 'X = 3.5'], ['X is 7 // 2', 'X = 3'], ['X is -7 // 2', 'X = -3'], ['X is -7 mod 2', 'X = 1'], ['X is -7 rem 2', 'X = -1'], ['X is 1 + 2.0', 'X = 3.0'], ['X is max(2, 3)', 'X = 3'], ['X is Y + 1', 'error instantiation_error'], ['X is foo + 1', 'error type_error(evaluable,foo/0)'], ['X is foo(1)', 'error type_error(evaluable,foo/1)'], ['X is 1 // 0', 'error evaluation_error(zero_divisor)'], ['X is 7 mod 2.0', 'error type_error(integer,2.0)'], ['1 + 1 < 3', 'yes'], ['1 + 1 = 2', 'no'], ['3 =:= 1 + 2', 'yes'],
  ],
  'control': [
    ['rooms', 'day(D), book(D, R)', 'D = mon, R = r2 ; D = tue, R = r1'], ['menu', 'menu(X)', 'X = rice'], ['pick', 'p(X)', 'X = 1 ; X = 2'], ['pick', 't(X)', 'X = 1 ; X = 3'], ['pick', 'q(X), !', 'X = 1'], ['pick', 'q(X), call(!)', 'X = 1 ; X = 2 ; X = 3'], ['pick', 'call((q(X), !))', 'X = 1'], ['pick', '( q(X), X > 1 -> true ; X = 9 )', 'X = 2'], ['pick', '( fail -> X = 1 ; q(X) )', 'X = 1 ; X = 2 ; X = 3'], ['pick', '( q(X), X > 5 -> true )', 'no'], ['pick', '( q(X), ! ; X = 9 )', 'X = 1'], ['pick', 'once(q(X))', 'X = 1'], ['pick', '\\+ q(X), X = 7', 'no'], ['pick', '\\+ \\+ q(X)', 'yes'], ['pick', 'G = (q(X), X > 1), G', 'G = (q(2),2>1), X = 2 ; G = (q(3),3>1), X = 3'],
    ['pick', 'findall(X-Y, (q(X), X > 1), L)', 'L = [2-_A,3-_B]'], ['pick', 'findall(X, r(5), L)', 'L = []'], ['pick', 'findall(X, q(X), [A|B])', 'A = 1, B = [2,3]'], ['findall(X, G, L)', 'error instantiation_error'], ['findall(X, fail, a)', 'error type_error(list,a)'],
    ['call((fail, 1))', 'error type_error(callable,(fail,1))'], ['call((write(a), 1))', 'error type_error(callable,(write(a),1))'], ['call(1)', 'error type_error(callable,1)'], ['call(X)', 'error instantiation_error'], ['call((fail, call(1)))', 'no'], ['\\+ no_such', 'error existence_error(procedure,no_such/0)'],
    ['lists', 'append(X, [Y], [a, b])', 'X = [a], Y = b'], ['lists', 'append(X, Y, [a])', 'X = [], Y = [a] ; X = [a], Y = []'], ['lists', 'map(size, [7, 50, 300], L)', 'L = [small,medium,large]'], ['lists', 'total([3, 4], S)', 'S = 7'], ['lists', 'total([3, abc, 4], S)', 'S = unknown'], ['lists', 'total([3, N, 4], S)', 'error instantiation_error'], ['graph', 'path(a, X)', 'X = b ; X = c ; X = d ; X = d'],
    ['catch(throw(oops), X, true)', 'X = oops'], ['catch((X = 1, throw(bad(X))), bad(Y), true)', 'Y = 1'], ['catch(throw(a), b, true)', 'error a'], ['throw(X)', 'error instantiation_error'], ['lists', 'catch(member(X, [1, 2]), _, true), X > 1, throw(late)', 'error late'], ['pick', 'catch(( q(X), X > 1, throw(big) ), big, X = 0)', 'X = 0'], ['write(a), fail', 'writes a ; no'], ['pick', 'q(X), write(X), fail', 'writes 123 ; no'],
  ],
  'modules': [
    ['modules', 'route(a, R)', 'R = [a,b] ; R = [a,b,c]'], ['modules', 'start(X)', 'X = a ; X = z'], ['modules', 'help(X)', 'X = user'], ['modules', 'routes:help(X)', 'X = routes'], ['modules', 'edge(X, Y)', 'error existence_error(procedure,edge/2)'], ['modules', 'maplist(help, L)', 'L = [] ; L = [user] ; L = [user,user] ; L = [user,user,user] ; L = [user,user,user,user] ; L = [user,user,user,user,user] ; ...'], ['modules', 'maplist(routes:help, [X])', 'X = routes'], ['modules', 'length(L, 2)', 'L = [_A,_B]'],
  ],
};
const TABLE = Object.entries(ROWS).flatMap(([group, rows]) => rows.map((r) => {
  const wg17 = typeof r[r.length - 1] === 'number' ? r[r.length - 1] : undefined, s = wg17 ? r.slice(0, -1) : r, own = s.length === 3;
  return { group, goal: own ? s[1] : s[0], expect: own ? s[2] : s[1], ...(own ? { program: PROGRAMS[s[0]] || s[0] } : {}), ...(wg17 ? { wg17 } : {}) };
}));

return { Float, Str, float, string, Operators, STANDARD, SyntaxProblem, KINDS, tokenize, Reader, parse, Writer, join, writeq, canonical, display, clauseText, listing, kindOf, compare, compareBy, TYPES, isOf, known, need, allow, domainError, permissionError, evaluationError, representationError, BUILTINS, CONTROL, FLAGS, CHOICES, FUNCTIONS, evaluate, Machine, Stopped, Module, resolve, asBody, LIBRARY, System, answerText, bindings, naming, explain, run, traceParse, outcome, conform, askSystem, runner, TABLE, PROGRAMS };
})();
globalThis.Prolog = Prolog;
