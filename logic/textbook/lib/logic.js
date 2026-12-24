// logic.js: the one implementation of every engine in the book.
// Chapters quote regions of this file, sketches and playgrounds run it, and the check scripts assert against it.
// Lines ending in //# are instrumentation or built-ins; the build leaves them out of the listings and says so.
(function (root) {
'use strict';

/* ------------------------------------------------------------------ terms */
//@region terms
let serial = 0;
const con = (value) => ({ type: 'con', value });                 // an atom or a number
const cmp = (name, ...args) => ({ type: 'cmp', name, args });    // a compound term
const mkvar = (name) =>                                          // ref is empty until bound
  ({ type: 'var', name, id: ++serial, ref: null });
//@end

const NIL = con('[]');
const list = (items, tail = NIL) => items.reduceRight((t, h) => cmp('.', h, t), tail);
const keyOf = (t) => t.type === 'cmp' ? `${t.name}/${t.args.length}` : `${t.value}/0`;

/* ------------------------------------------------------------------ reader */
const INFIX = { ':-': [1200, 1199, 1199], ';': [1100, 1099, 1100], '->': [1050, 1049, 1050], ',': [1000, 999, 1000] };
for (const o of ['=', '\\=', '==', '\\==', 'is', '<', '>', '=<', '>=', '=:=', '=\\=']) INFIX[o] = [700, 699, 699];
for (const o of ['+', '-']) INFIX[o] = [500, 500, 499];
for (const o of ['*', '/', '//', 'mod']) INFIX[o] = [400, 400, 399];
const PREFIX = { ':-': [1200, 1199], '?-': [1200, 1199], '\\+': [900, 900], '-': [200, 200] };

class SyntaxProblem extends Error { constructor(msg, pos, src) { super(msg); this.pos = pos; this.line = src.slice(0, pos).split('\n').length; } }

function tokenize(src) {
  const RE = /(\s+|%[^\n]*)|(\d+)|([A-Z_][A-Za-z0-9_]*)|([a-z][A-Za-z0-9_]*)|'((?:[^'\\]|\\.)*)'|([()[\]{}|,])|([:\-+*/\\^<>=~?@#&$.;!]+)|([^])/gy;
  const out = []; let m;
  while (RE.lastIndex < src.length && (m = RE.exec(src))) {
    const pos = m.index;
    if (m[1]) continue;
    if (m[2]) out.push({ k: 'num', v: +m[2], pos });
    else if (m[3]) out.push({ k: 'var', v: m[3], pos });
    else if (m[4]) out.push({ k: 'atom', v: m[4], pos, open: src[RE.lastIndex] === '(' });
    else if (m[5] !== undefined) out.push({ k: 'atom', v: m[5], quoted: true, pos, open: src[RE.lastIndex] === '(' });
    else if (m[6]) out.push({ k: 'punct', v: m[6], pos });
    else if (m[7]) {
      let s = m[7];                                   // a full stop ends a clause: "." before white space or the end
      if (s.endsWith('.') && (RE.lastIndex >= src.length || /[\s%]/.test(src[RE.lastIndex]))) {
        if (s.length > 1) out.push({ k: 'atom', v: s.slice(0, -1), pos });
        out.push({ k: 'end', v: '.', pos: RE.lastIndex - 1 });
      } else out.push({ k: 'atom', v: s, pos, open: src[RE.lastIndex] === '(' });
    } else throw new SyntaxProblem(`unexpected character ${m[8]}`, pos, src);
  }
  return out;
}

class Reader {
  constructor(src) { this.src = src; this.toks = tokenize(src); this.i = 0; this.vars = new Map(); }
  get tok() { return this.toks[this.i] || { k: 'eof', v: 'the end of the text', pos: this.src.length }; }
  fail(msg, t = this.tok) { throw new SyntaxProblem(msg, t.pos, this.src); }
  take(v) { if (this.tok.v !== v || this.tok.k === 'num') this.fail(`expected ${v} but found ${this.tok.v}`); return this.toks[this.i++]; }
  variable(name) {
    if (name === '_') return mkvar('_');
    if (!this.vars.has(name)) this.vars.set(name, mkvar(name));
    return this.vars.get(name);
  }
  primary(max) {
    const t = this.tok; this.i++;
    if (t.k === 'num') return con(t.v);
    if (t.k === 'var') return this.variable(t.v);
    if (t.v === '(' && t.k === 'punct') { const x = this.expr(1200); this.take(')'); return x; }
    if (t.v === '[' && t.k === 'punct') {
      if (this.tok.v === ']') { this.i++; return NIL; }
      const items = [this.expr(999)]; let tail = NIL;
      while (this.tok.v === ',') { this.i++; items.push(this.expr(999)); }
      if (this.tok.v === '|') { this.i++; tail = this.expr(999); }
      this.take(']'); return list(items, tail);
    }
    if (t.k === 'atom') {
      if (t.open) { this.take('('); const args = [this.expr(999)]; while (this.tok.v === ',') { this.i++; args.push(this.expr(999)); } this.take(')'); return cmp(t.v, ...args); }
      if (t.v === '-' && this.tok.k === 'num' && !t.quoted) { const n = this.tok.v; this.i++; return con(-n); }
      const p = !t.quoted && PREFIX[t.v];
      if (p && p[0] <= max && !['end', 'eof'].includes(this.tok.k) && !(this.tok.k === 'punct' && ')]|,'.includes(this.tok.v))) return cmp(t.v, this.expr(p[1]));
      return con(t.v);
    }
    this.i--; this.fail(t.k === 'eof' ? 'the text ends in the middle of a term' : `a term cannot start with ${t.v}`);
  }
  expr(max) {
    let left = this.primary(max);
    for (;;) {
      const t = this.tok, op = (t.k === 'atom' || t.v === ',') && !t.quoted && INFIX[t.v];
      if (!op || op[0] > max) return left;
      this.i++; left = cmp(t.v, left, this.expr(op[2]));
    }
  }
}

const conj = (t) => t.type === 'cmp' && t.name === ',' && t.args.length === 2 ? [...conj(t.args[0]), ...conj(t.args[1])] : [t];

function parseTerm(src) { const r = new Reader(src.replace(/\.\s*$/, '')); const t = r.expr(1200); if (r.tok.k !== 'eof') r.fail(`expected the end of the term but found ${r.tok.v}`); return { term: t, vars: r.vars }; }
function parseQuery(src) {
  const { term, vars } = parseTerm(src.replace(/^\s*\?-/, ''));
  return { goals: conj(term), vars: [...vars.values()].filter((v) => !v.name.startsWith('_')) };
}
function parseProgram(src) {
  const r = new Reader(src), clauses = [];
  while (r.tok.k !== 'eof') {
    r.vars = new Map();
    const start = r.tok.pos, t = r.expr(1200);
    if (r.tok.k !== 'end') r.fail(`expected a full stop but found ${r.tok.v}`);
    const text = src.slice(start, r.tok.pos + 1).replace(/\s+/g, ' '); r.i++;
    const rule = t.type === 'cmp' && t.name === ':-';
    const head = rule ? t.args[0] : t, body = rule && t.args.length === 2 ? conj(t.args[1]) : [];
    if (head.type === 'var' || typeof head.value === 'number') r.fail('the head of a clause must be an atom or a compound term', { pos: start });
    clauses.push({ head, body, text, n: clauses.length + 1, pos: start });
  }
  return clauses;
}

/* ------------------------------------------------------------------ writer */
const plain = (s) => /^[a-z][A-Za-z0-9_]*$/.test(s) || s === '[]' || /^[:\-+*/\\^<>=~?@#&$.;!]+$/.test(s) ? s : `'${s}'`;
function show(t, o = {}, max = 1200) {
  if (o.left === undefined && o.deref !== false) o = { ...o, left: hasCycle(t) ? 4 : 1e9 };                // a cyclic term is cut off with dots
  if (o.left < 0) return '…';
  if (o.left < 1e8) o = { ...o, left: o.left - 1 };
  if (o.deref !== false) t = deref(t);
  if (t.type === 'var') return o.name ? o.name(t) : t.name === '_' ? `_${t.id}` : t.name;
  if (t.type === 'con') return typeof t.value === 'number' ? String(t.value) : plain(t.value);
  if (t.name === '.' && t.args.length === 2 && !o.pairs) {
    const items = []; let r = t, n = 0;
    while (r.type === 'cmp' && r.name === '.' && r.args.length === 2 && n++ < 60) { items.push(show(r.args[0], o, 999)); r = o.deref === false ? r.args[1] : deref(r.args[1]); }
    return `[${items.join(', ')}${r.type === 'con' && r.value === '[]' ? '' : n >= 60 ? ', …' : '|' + show(r, o, 999)}]`;
  }
  const op = t.args.length === 2 && INFIX[t.name];
  if (op) {
    const s = `${show(t.args[0], o, op[1])}${t.name === ',' ? ', ' : ['/', '-', '+', '*'].includes(t.name) ? t.name : ` ${t.name} `}${show(t.args[1], o, op[2])}`;
    return op[0] > max ? `(${s})` : s;
  }
  return `${t.name === '.' ? "'.'" : plain(t.name)}(${t.args.map((a) => show(a, o, 999)).join(', ')})`;
}
const showClause = (c, o) => show(c.head, o) + (c.body.length ? ' :- ' + c.body.map((g) => show(g, o, 999)).join(', ') : '') + '.';

/* ------------------------------------------------------------------ chapter 1: facts, rules, two directions */
// A variable-free rule is { head: 'path(a,b)', body: ['path(a,c)', 'edge(c,b)'] }; a fact is a rule with an empty body.
const atomText = (t) => show(t).replace(/, /g, ',');
function constantsOf(clauses) {
  const out = new Set(), walk = (t) => { if (t.type === 'con') out.add(t.value); else if (t.type === 'cmp') t.args.forEach(walk); };
  for (const c of clauses) for (const a of [c.head, ...c.body]) if (a.type === 'cmp') a.args.forEach(walk);
  return [...out];
}
const varsOf = (t, out = []) => { t = deref(t); if (t.type === 'var') { if (!out.includes(t)) out.push(t); } else if (t.type === 'cmp') t.args.forEach((a) => varsOf(a, out)); return out; };

function instances(clauses, constants = constantsOf(clauses)) {
  const out = [];
  for (const { head, body, n } of clauses) {
    const vars = [...new Set([head, ...body].flatMap((t) => varsOf(t)))];
    const choose = (i) => {                                    // give variable i each constant in turn
      if (i === vars.length) out.push({ head: atomText(head), body: body.map(atomText), rule: n });
      else for (const c of constants) { vars[i].ref = con(c); choose(i + 1); vars[i].ref = null; }
    };
    choose(0);
  }
  return out;
}

let tally = null;                                                    // counts and records for the figures; never part of the algorithm
//@region bottomup
function round(instances, known) {                // apply every instance once to the facts known so far
  const next = new Set(known);
  for (const r of instances) {
    if (tally) tally.checks++;                                                                              //#
    if (r.body.every((b) => known.has(b))) {
      if (tally && !next.has(r.head)) tally.why.set(r.head, r);                                             //#
      next.add(r.head);
    }
  }
  return next;
}

function bottomUp(instances) {
  let known = new Set();
  for (;;) {
    const next = round(instances, known);
    if (tally) tally.rounds.push(next);                                                                     //#
    if (next.size === known.size) return known;   // nothing new: this is the fixpoint
    known = next;
  }
}
//@end
const runBottomUp = (rules) => { const t = tally = { checks: 0, why: new Map(), rounds: [] }, known = bottomUp(rules); tally = null; return { known, ...t }; };

//@region topdown
function prove(instances, goal, open = []) {
  if (open.includes(goal)) return null;           // this goal is already being proved further up
  for (const r of instances) {
    if (r.head !== goal) continue;
    const parts = [];
    for (const b of r.body) {
      const p = prove(instances, b, [...open, goal]);
      if (!p) break;
      parts.push(p);
    }
    if (parts.length === r.body.length) return { goal, rule: r, parts };
  }
  return null;
}
//@end

//@region harness
function check(instances, claims) {    // claims(f): the engine's answer for the fact f
  const least = bottomUp(instances);
  const possible = new Set(instances.map((r) => r.head));
  return {
    missing: [...least].filter((f) => !claims(f)),
    wrong: [...possible].filter((f) => claims(f) && !least.has(f)),
  };
}
//@end
const runTopDown = (rules, goal, budget = Infinity) => {     // the same search over an index by head, with a budget
  const byHead = new Map(), log = { checks: 0 }; for (const r of rules) { if (!byHead.has(r.head)) byHead.set(r.head, []); byHead.get(r.head).push(r); }
  const go = (g, open) => {
    if (open.includes(g)) return null;
    for (const r of byHead.get(g) || []) {
      if (++log.checks > budget) throw log;
      const parts = []; for (const b of r.body) { const p = go(b, [...open, g]); if (!p) break; parts.push(p); }
      if (parts.length === r.body.length) return { goal: g, rule: r, parts };
    }
    return null;
  };
  try { return { proof: go(goal, []), checks: log.checks }; } catch (e) { if (e !== log) throw e; return { proof: undefined, checks: budget, gaveUp: true }; }
};
const isClosed = (rules, set) => rules.filter((r) => !set.has(r.head) && r.body.every((b) => set.has(b)));   // the violated rules

/* ------------------------------------------------------------------ chapter 2: unification */
//@region deref
function deref(t) {
  while (t.type === 'var' && t.ref) t = t.ref;   // go to the end of the chain
  return t;
}
//@end

//@region unify
function bind(v, t, trail) {
  v.ref = t;                                        // one assignment, visible through every use of v
  trail.push(v);                                    // remember what was bound
}

function unify(a, b, trail = [], opts = {}) {
  const work = [[a, b]];                            // pairs of terms that must become equal
  let fuel = opts.fuel || 50000;                                                                            //#
  while (work.length) {
    if (--fuel < 0) throw new Error('unification was stopped after 50,000 pairs: it is going round a cyclic term');  //#
    const pair = work.pop();
    const x = deref(pair[0]), y = deref(pair[1]);
    if (opts.log) opts.log(pair, x, y, work, trail);                                                        //#
    if (x === y) continue;                                               // already the same object
    if (x.type === 'var' || y.type === 'var') {
      const swap = x.type !== 'var' || (y.type === 'var' && x.id < y.id);
      const [v, t] = swap ? [y, x] : [x, y];         // of two variables, bind the younger (§2.5)
      if (opts.occursCheck && occurs(v, t)) return false;
      bind(v, t, trail);
    } else if (x.type === 'con' || y.type === 'con') {
      if (x.type !== y.type || x.value !== y.value) return false;
    } else {
      if (x.name !== y.name || x.args.length !== y.args.length) return false;
      for (let i = x.args.length - 1; i >= 0; i--) work.push([x.args[i], y.args[i]]);
    }
  }
  return true;
}
//@end

//@region occurs
function occurs(v, t) {                             // does the variable v occur anywhere inside t?
  t = deref(t);
  if (occurs.visit) occurs.visit();                                                                         //#
  if (t === v) return true;
  return t.type === 'cmp' && t.args.some((a) => occurs(v, a));
}
//@end

//@region undo
function undo(trail, mark) {                        // unbind everything bound since the trail had length mark
  while (trail.length > mark) trail.pop().ref = null;
}
//@end

function copy(t, map = new Map(), rename) {
  t = deref(t);
  if (t.type === 'var') { if (!map.has(t)) map.set(t, mkvar(rename ? rename(t.name) : t.name)); return map.get(t); }
  return t.type === 'cmp' ? cmp(t.name, ...t.args.map((a) => copy(a, map, rename))) : t;
}
function hasCycle(t, path = new Set(), done = new Set()) { t = deref(t); if (t.type !== 'cmp' || done.has(t)) return false; if (path.has(t)) return true; path.add(t); const r = t.args.some((a) => hasCycle(a, path, done)); path.delete(t); done.add(t); return r; }
function variant(a, b, m = new Map(), w = new Map()) { a = deref(a); b = deref(b); if (a.type !== b.type) return false; if (a.type === 'var') { if (m.has(a) || w.has(b)) return m.get(a) === b && w.get(b) === a; m.set(a, b); w.set(b, a); return true; } return a.type === 'con' ? a.value === b.value : a.name === b.name && a.args.length === b.args.length && a.args.every((x, i) => variant(x, b.args[i], m, w)); }
function instanceOf(a, b, m = new Map()) { a = deref(a); b = deref(b); if (b.type === 'var') { if (m.has(b)) return same(m.get(b), a); m.set(b, a); return true; } return a.type === b.type && (a.type === 'con' ? a.value === b.value : a.name === b.name && a.args.length === b.args.length && a.args.every((x, i) => instanceOf(x, b.args[i], m))); }
function same(a, b) { a = deref(a); b = deref(b); return a === b || (a.type === b.type && a.type !== 'var' && (a.type === 'con' ? a.value === b.value : a.name === b.name && a.args.length === b.args.length && a.args.every((x, i) => same(x, b.args[i])))); }

/* ------------------------------------------------------------------ chapter 3: the search machine */
//@region rename
let uses = 0;
function rename(clause) {                           // a copy of the clause with variables of its own
  if (rename.off) return clause;                                                                            //#
  const n = ++uses, map = new Map(), fresh = (t) => copy(t, map, (name) => `${name}_${n}`);
  return { head: fresh(clause.head), body: clause.body.map(fresh) };
}
//@end

const evalNum = (t) => {
  t = deref(t);
  if (t.type === 'con' && typeof t.value === 'number') return t.value;
  if (t.type === 'var') throw new Error(`arithmetic needs a number, but ${show(t)} is unbound`);
  if (t.type === 'cmp') {
    const v = t.args.map(evalNum), f = { '+/2': (a, b) => a + b, '-/2': (a, b) => a - b, '*/2': (a, b) => a * b, '//2': (a, b) => a / b, '///2': (a, b) => Math.trunc(a / b), 'mod/2': (a, b) => ((a % b) + b) % b, '-/1': (a) => -a }[keyOf(t)];
    if (f) return f(...v);
  }
  throw new Error(`${show(t)} is not an arithmetic expression`);
};
const cmpNum = (f) => ([a, b]) => f(evalNum(a), evalNum(b));
const BUILTINS = {
  'true/0': () => true, 'fail/0': () => false,
  '=/2': ([a, b], m) => unify(a, b, m.trail, m.opts),
  '\\=/2': ([a, b]) => { const tr = [], ok = unify(a, b, tr); undo(tr, 0); return !ok; },
  '==/2': ([a, b]) => same(a, b), '\\==/2': ([a, b]) => !same(a, b),
  'is/2': ([a, b], m) => unify(a, con(evalNum(b)), m.trail, m.opts),
  '</2': cmpNum((a, b) => a < b), '>/2': cmpNum((a, b) => a > b), '=</2': cmpNum((a, b) => a <= b), '>=/2': cmpNum((a, b) => a >= b),
  '=:=/2': cmpNum((a, b) => a === b), '=\\=/2': cmpNum((a, b) => a !== b),
};
const LATER = { '\\+/1': 'negation arrives in Chapter 4', '!/0': 'cut arrives in Chapter 4', ';/2': 'or-goals arrive in Chapter 4; write two clauses instead', '->/2': 'if-then-else arrives in Chapter 4' };

//@region machine
class Machine {
  constructor(clauses, goals, opts = {}) {
    this.clauses = clauses;
    this.goals = goalList(goals, null);             // what is still to be proved, first goal first
    this.from = 0;                                  // the first clause to consider for the first goal
    this.trail = [];                                // variables bound so far, oldest first
    this.choices = [];                              // states to return to, newest last
    this.opts = opts;                               // handed on to unify, for example { occursCheck: true }
    this.attempts = 0; this.undone = 0;                                                                      //#
  }

  next() {                                          // run until the next answer; false if there is none
    if (this.goals === null && !this.backtrack()) return false;   // go on after an answer
    while (this.goals) if (!this.step()) return false;
    return true;
  }

  step() {                                          // try one clause for the first goal
    const goal = deref(this.goals.term), rest = this.goals.next;
    const b = this.builtin(goal); if (b !== undefined) { if (!b) return this.backtrack(); this.goals = rest; this.from = 0; return true; } //#
    const i = this.candidate(goal, this.from);
    if (i < 0) return this.backtrack();
    const j = this.candidate(goal, i + 1);          // is there another clause to come back for?
    if (j >= 0) this.choices.push({ goals: this.goals, from: j, mark: this.trail.length });
    const { head, body } = rename(this.clauses[i]);
    this.attempts++; this.last = { clause: this.clauses[i], head, body };                                   //#
    if (!unify(goal, head, this.trail, this.opts)) return this.backtrack();
    this.goals = goalList(body, rest);
    this.from = 0;
    return true;
  }

  backtrack() {                                     // return to the newest choice point; false if none is left
    const c = this.choices.pop();
    if (!c) return false;
    this.undone += this.trail.length - c.mark;                                                              //#
    undo(this.trail, c.mark);
    this.goals = c.goals;
    this.from = c.from;
    return true;
  }

  candidate(goal, from) {                           // the next clause whose head has the goal's name and arity
    for (let i = from; i < this.clauses.length; i++)
      if (keyOf(this.clauses[i].head) === keyOf(goal)) return i;
    return -1;
  }
  //@cut
  builtin(goal) {
    if (goal.type === 'var') throw new Error('a goal is an unbound variable');
    const k = keyOf(goal), f = BUILTINS[k];
    if (f) { this.attempts++; this.last = { builtin: k }; return f(goal.args || [], this); }
    if (LATER[k]) throw new Error(LATER[k]);
    if (this.opts.strict && this.candidate(goal, 0) < 0) throw new Error(`no clause defines ${k}`);
    return undefined;
  }
}

const goalList = (goals, rest) =>                   // the goals in front of rest, as linked cells
  goals.reduceRight((next, term) => ({ term, next }), rest);
//@end

const goalArray = (g) => { const out = []; for (; g; g = g.next) out.push(g.term); return out; };

// Run the machine and keep a printable snapshot after every step: what the steppers and the figures draw.
function traceMachine(src, query, { max = 200, answers = 50, opts = {} } = {}) {
  uses = 0;
  const clauses = typeof src === 'string' ? parseProgram(src) : src, q = parseQuery(query);
  rename.off = !!opts.noRename;
  const m = new Machine(clauses, q.goals, opts), frames = [], found = [];
  const seen = () => { const vs = []; const add = (t) => varsOf(t, vs); q.vars.forEach((v) => { if (!vs.includes(v)) vs.push(v); }); m.trail.forEach((v) => { if (!vs.includes(v)) vs.push(v); }); return vs; };
  const snap = (event, extra = {}) => frames.push({ event, goals: goalArray(m.goals).map((g) => show(g)), from: m.from, trail: m.trail.map((v) => v.name), bindings: seen().filter((v) => v.ref).map((v) => [v.name, show(v.ref, { deref: false }), show(v)]), query: q.vars.map((v) => [v.name, show(v)]), choices: m.choices.map((c) => ({ goal: c.label || show(c.goals.term), rest: goalArray(c.goals).length - 1, from: c.from + 1, mark: c.mark })), attempts: m.attempts, found: found.length, ...extra });
  snap('start', { text: 'The goal list holds the query. The trail and the choice-point stack are empty.' });
  const done = (why) => (rename.off = false, { frames, answers: found, why, clauses, attempts: m.attempts, machine: m });
  for (let i = 0; i < max; i++) {
    if (!m.goals) {
      if (found.length >= answers) return done('limit');
      if (!m.backtrack()) { snap('end', { text: 'No choice point is left. There are no more answers.' }); return done('finished'); }
      snap('resume', { text: 'Asked for another answer, the machine returns to the newest choice point.' }); continue;
    }
    const goal = show(m.goals.term), nch = m.choices.length, mark = m.trail.length, before = m.trail.slice();
    m.last = null; const ok = m.step(), L = m.last; if (m.choices.length > nch) m.choices[nch].label = goal;
    if (!ok) { snap('end', { text: L && L.clause ? `Clause ${L.clause.n} does not match ${goal}, and no choice point is left.` : `Nothing matches ${goal}, and no choice point is left.`, clause: L && L.clause && L.clause.n, goal }); return done('finished'); }
    const failed = m.choices.length < nch || (L && L.clause && m.goals && m.from > 0) || !L;
    const pushed = !failed && m.choices.length > nch;
    if (failed) snap('fail', { clause: L && L.clause && L.clause.n, goal, text: `${L ? (L.builtin ? `${goal} fails` : `Clause ${L.clause.n} does not match ${goal}`) : `No clause is left for ${goal}`}. The newest choice point is popped, the trail is cut back to ${m.trail.length}, and clause ${m.from + 1} is next.` });
    else snap(m.goals ? 'match' : 'answer', { clause: L.clause && L.clause.n, goal, pushed, bound: m.trail.slice(before.length).map((v) => v.name), text: `${L.builtin ? `The built-in ${goal} succeeds` : `Clause ${L.clause.n} matches ${goal}`}${m.trail.length > mark ? `, binding ${m.trail.slice(mark).map((v) => v.name).join(', ')}` : ''}.${pushed ? ' Another clause could match, so a choice point is pushed first.' : ''}${m.goals ? '' : ' No goals are left: this is an answer.'}` });
    if (!m.goals) found.push(q.vars.map((v) => [v.name, show(v)]));
  }
  return done('limit');
}

/* ---- the same search as a tree of independent states, for strategies other than depth-first ---- */
//@region expand
function expand(clauses, node) {                    // every state one resolution step away, in clause order
  const [goal, ...rest] = node.goals, out = [];
  for (const c of clauses) {
    if (keyOf(c.head) !== keyOf(goal)) continue;
    const { head, body } = rename(c), trail = [];
    if (unify(goal, head, trail)) {
      const map = new Map();                        // copy the state, so that no two share a variable
      const goals = [...body, ...rest].map((g) => copy(g, map));
      out.push({ goals, answer: copy(node.answer, map) });
      Object.assign(out[out.length - 1], { clause: c.n, depth: node.depth + 1 });                           //#
    }
    undo(trail, 0);
  }
  return out;
}
//@end
function expandAll(clauses, node) {                                          // expand, plus built-ins
  const g = node.goals[0], f = BUILTINS[keyOf(g)];
  if (node.goals.some((x) => hasCycle(x))) throw new Error('the search built a cyclic term');
  if (!f) { if (LATER[keyOf(g)]) throw new Error(LATER[keyOf(g)]); return expand(clauses, node); }
  const m = { trail: [], opts: {} }, out = [];
  if (f(g.args || [], m)) { const map = new Map(); out.push({ goals: node.goals.slice(1).map((x) => copy(x, map)), answer: copy(node.answer, map), clause: 0, depth: node.depth + 1 }); }
  undo(m.trail, 0); return out;
}
const rootNode = (query) => { const q = typeof query === 'string' ? parseQuery(query) : query; return { goals: q.goals, answer: cmp('answer', ...q.vars), depth: 0, clause: 0, names: q.vars.map((v) => v.name) }; };

// Run a strategy over the tree. Returns the order in which nodes were visited, the answers and the largest frontier.
function search(clauses, query, strategy, { max = 400, answers = 1 } = {}) {
  uses = 0;
  const start = rootNode(query), res = { order: [], found: [], peak: 1, visits: 0, done: false };
  let ids = 0; const kids = new Map(), idOf = (n) => n.id ?? (n.id = ids++);
  const children = (n) => { if (!kids.has(n)) kids.set(n, n.goals.length ? expandAll(clauses, n).map((c) => Object.assign(c, { parent: n })) : []); return kids.get(n); };
  const visit = (n, report = true) => { res.visits++; idOf(n); res.order.push(n); if (!n.goals.length && report && !res.found.includes(n)) { res.found.push(n); if (res.firstAt === undefined) res.firstAt = res.visits; } return res.found.length >= answers || res.visits >= max; };
  if (strategy === 'depth-first' || strategy === 'breadth-first') {
    const open = [start];
    while (open.length) { const n = strategy === 'depth-first' ? open.pop() : open.shift(); if (visit(n)) return res; const c = children(n); open.push(...(strategy === 'depth-first' ? c.slice().reverse() : c)); res.peak = Math.max(res.peak, open.length); }
    res.done = true;
  } else if (strategy === 'iterative deepening') {
    for (let limit = 0; ; limit++) {
      const open = [start]; let cut = false; res.limit = limit;
      while (open.length) { const n = open.pop(); if (visit(n, n.depth === limit)) return res; const c = children(n); if (n.depth < limit) open.push(...c.slice().reverse()); else if (c.length) cut = true; res.peak = Math.max(res.peak, open.length); }
      if (!cut) { res.done = true; return res; }
    }
  } else {                                                                    // interleaving: streams that take turns
    let s = { node: start };
    const size = (x) => !x ? 0 : x.node ? 1 : size(x.a) + size(x.b);
    const merge = (list) => list.length === 0 ? null : list.length === 1 ? { node: list[0] } : { a: { node: list[0] }, b: merge(list.slice(1)) };
    let stop = false;
    const pull = (x) => { if (x.node) { stop = visit(x.node); return merge(children(x.node)); } const a = pull(x.a); return a ? { a: x.b, b: a } : x.b; };
    while (s) { s = pull(s); res.peak = Math.max(res.peak, size(s)); if (stop) return res; }
    res.done = true;
  }
  return res;
}

// The search tree itself, to a bounded size, with every node's goals as text: what the tree figures draw.
function searchTree(clauses, query, { nodes = 60, depth = 12 } = {}) {
  uses = 0; let count = 0;
  const names = rootNode(query).names;
  const text = (n) => n.goals.length ? n.goals.map((g) => show(g)).join(', ') : names.length ? names.map((v, i) => `${v} = ${show(n.answer.args[i])}`).join(', ') : 'true';
  const build = (n) => {
    const me = { id: count++, label: text(n), clause: n.clause, goals: n.goals.length, kids: [] };
    if (!n.goals.length) { me.status = 'answer'; return me; }
    if (n.depth >= depth || count >= nodes) { me.status = 'more'; return me; }
    const c = expandAll(clauses, n); if (!c.length) me.status = 'fail';
    for (const k of c) { if (count >= nodes) { me.kids.push({ id: count, label: '…', clause: k.clause, kids: [], status: 'more' }); break; } me.kids.push(build(k)); }
    return me;
  };
  return build(rootNode(query));
}

/* ------------------------------------------------------------------ Datalog for the fact workshop */
function evaluate(clauses, { maxFacts = 4000 } = {}) {      // rounds of matching rule bodies against known facts
  const constants = constantsOf(clauses).map(con), known = new Map(), rounds = []; let matches = 0;
  for (const c of clauses) for (const a of [c.head, ...c.body]) { if (LATER[keyOf(a)] || BUILTINS[keyOf(a)]) throw new Error(`${show(a)}: this workshop runs facts and rules only`); if (a.type === 'cmp' && a.args.some((x) => x.type === 'cmp')) throw new Error(`${show(a)} has a term inside a term. Nested terms arrive in Chapter 2; here every argument is a constant or a variable.`); }
  for (;;) {
    const fresh = new Map(), byKey = new Map();
    for (const f of known.values()) { const k = keyOf(f.term); if (!byKey.has(k)) byKey.set(k, []); byKey.get(k).push(f); }
    for (const c of clauses) {
      const trail = [], used = [], head = varsOf(c.head);
      const go = (i) => {
        if (i === c.body.length) {
          const free = head.filter((v) => deref(v).type === 'var');            // a head variable the body never mentions
          const fill = (k) => { if (k === free.length) { matches++; const s = atomText(c.head); if (!known.has(s) && !fresh.has(s)) fresh.set(s, { text: s, term: copy(c.head), rule: c.n, from: used.map((u) => u.text), round: rounds.length + 1 }); return; } for (const x of constants) { free[k].ref = x; fill(k + 1); free[k].ref = null; } };
          fill(0); return;
        }
        for (const f of byKey.get(keyOf(c.body[i])) || []) { const mark = trail.length; if (unify(c.body[i], f.term, trail)) { used.push(f); go(i + 1); used.pop(); } undo(trail, mark); }
      };
      go(0);
    }
    for (const [k, v] of fresh) known.set(k, v);
    rounds.push([...fresh.values()]);
    if (!fresh.size) return { known, rounds, matches, constants: constants.length };
    if (known.size > maxFacts) return { known, rounds, matches, constants: constants.length, stopped: true };
  }
}

/* ------------------------------------------------------------------ inputs shared by sketches, figures and checks */
function rng(seed) { return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const RULES = 'path(X,Y) :- edge(X,Y).\npath(X,Y) :- path(X,Z), edge(Z,Y).\n';
const NAMES = 'abcdefghijklmnopqrstuvwxyz';
const GRAPHS = {
  cycle: ['abcd', ['ab', 'bc', 'ca', 'cd']], chain: ['abcd', ['ab', 'bc', 'cd']], diamond: ['abcd', ['ab', 'ac', 'bd', 'cd']], 'two parts': ['abcd', ['ab', 'cd']], loop: ['abcd', ['aa', 'ab', 'cd']],
};
const graphProgram = (nodes, edges, rules = RULES) => parseProgram([...edges].map((e) => `edge(${e[0]},${e[1]}).`).join('\n') + '\n' + rules);
const graphRules = (nodes, edges) => instances(graphProgram(nodes, edges), [...nodes]);
function makeGraph(kind, n, seed = 1) {
  const v = [...NAMES.slice(0, n)], e = [];
  if (kind === 'chain' || kind === 'cycle') { for (let i = 0; i + 1 < n; i++) e.push(v[i] + v[i + 1]); if (kind === 'cycle') e.push(v[n - 1] + v[0]); }
  else if (kind === 'two parts') { const h = Math.ceil(n / 2); for (let i = 0; i + 1 < n; i++) if (i + 1 !== h) e.push(v[i] + v[i + 1]); }
  else { const r = rng(seed); for (const a of v) for (const b of v) if (a !== b && r() < 1.3 / n) e.push(a + b); if (!e.length) e.push(v[0] + v[1]); }
  return [v.join(''), e];
}

const api = { con, cmp, mkvar, NIL, list, keyOf, parseTerm, parseQuery, parseProgram, show, showClause, atomText, constantsOf, varsOf, instances, round, bottomUp, runBottomUp, prove, check, runTopDown, isClosed, deref, bind, unify, occurs, undo, copy, hasCycle, variant, instanceOf, same, rename, Machine, goalArray, traceMachine, expand, expandAll, rootNode, search, searchTree, evaluate, evalNum, BUILTINS, rng, RULES, NAMES, GRAPHS, graphProgram, graphRules, makeGraph, resetUses: () => { uses = 0; } };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Logic = api;
})(typeof window !== 'undefined' ? window : globalThis);
