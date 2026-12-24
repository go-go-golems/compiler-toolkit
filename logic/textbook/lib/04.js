// lib/04.js: Chapter 4. The search machine of Chapter 3 with cut, metacalls, if-then-else, negation, errors and a tracer.
// Control.Machine is the reference interpreter for the chapters that follow. Notes for authors: lib/04.md.
// Lines ending in //# are instrumentation; the build leaves them out of the listings.
const Control = (() => {
const { con, cmp, mkvar, keyOf, deref, unify, undo, copy, rename, same, varsOf } = L, { Machine } = L;

/* ------------------------------------------------------------------ the machine with cut barriers */
//@region ctl-machine
const goalList = (goals, next, cut) =>              // every cell carries a barrier, cut
  goals.reduceRight((rest, term) => ({ term, next: rest, cut }), next);

class ControlMachine extends Machine {              // next and backtrack are inherited
  constructor(clauses, goals, opts) {
    super([], [], opts);
    this.program = byFunctor(clauses);              // functor -> the list of its clauses
    this.goals = goalList(goals.map(asGoal), null, 0);          // the barrier of the query is 0
    this.control = CONTROL;                         // what acts on the machine itself
    this.builtins = BUILTINS;                       // goals with a function of their own
    this.steps = 0;                                                                                         //#
  }

  step() {                                          // one step for the first goal
    const cell = this.goals, key = keyOf(cell.term), args = cell.term.args;
    this.steps++; this.last = { key };                                                                      //#
    if (this.control[key]) return this.control[key](this, cell, args);
    if (this.builtins[key])
      return this.builtins[key](args, this) ? this.proceed(cell.next) : this.backtrack();
    return this.call(cell);
  }

  call(cell) {                                      // a goal that is proved with clauses
    const goal = cell.term, clauses = this.program.get(keyOf(goal));
    if (!clauses) throw unknown(goal);              // no such predicate: see §4.9
    const height = this.choices.length;             // the barrier for the clause's body
    const i = this.from;
    if (i + 1 < clauses.length)                     // there is another clause to come back for
      this.choices.push({ goals: cell, from: i + 1, mark: this.trail.length });
    const { head, body } = rename(clauses[i]);
    this.attempts++; this.last.clause = clauses[i];                                                         //#
    if (!unify(goal, head, this.trail, this.opts)) return this.backtrack();
    this.last.fits = true;                                                                                  //#
    return this.proceed(goalList(body, cell.next, height));
  }

  proceed(goals) {                                  // go on with these goals
    this.goals = goals;
    this.from = 0;
    return true;
  }

  save(goals) {                                     // a choice point that goes on with these goals
    this.choices.push({ goals, from: 0, mark: this.trail.length });
  }
}
//@end

const CONTROL = {}, BUILTINS = {}, CUT = con('!'), TRUE = con('true'), FAIL = con('fail');
CONTROL['true/0'] = (m, cell) => m.proceed(cell.next);
CONTROL['fail/0'] = CONTROL['false/0'] = (m) => m.backtrack();

//@region ctl-cut
CONTROL['!/0'] = (m, cell) => {
  m.choices.length = cell.cut;                      // drop every choice point above the barrier
  return m.proceed(cell.next);
};
//@end

//@region ctl-builtin
BUILTINS['=/2'] = ([a, b], machine) => unify(a, b, machine.trail, machine.opts);
//@end

/* ------------------------------------------------------------------ goals as data */
//@region ctl-asgoal
const CONNECTIVES = [',/2', ';/2', '->/2'];

function asGoal(t) {                                // read a term as a goal
  t = deref(t);
  if (t.type === 'var') return cmp('call', t);      // its value will be known when it is reached
  if (typeof t.value === 'number') throw typeError('callable', t);
  return CONNECTIVES.includes(keyOf(t)) ? cmp(t.name, ...t.args.map((a) => asGoal(a))) : t;
}
//@end

//@region ctl-call
function extend(goal, extra) {                      // extend(size(7), [S]) is size(7, S)
  goal = deref(goal);
  if (goal.type === 'var') throw instantiationError();
  if (!extra.length) return goal;
  if (typeof goal.value === 'number') throw typeError('callable', goal);
  return cmp(goal.name ?? goal.value, ...(goal.args || []), ...extra);
}

const metacall = (m, cell, [goal, ...extra]) =>
  m.proceed(goalList([asGoal(extend(goal, extra))], cell.next, m.choices.length));

for (let n = 1; n <= 8; n++) CONTROL[`call/${n}`] = metacall;
//@end

/* ------------------------------------------------------------------ alternatives inside a body */
//@region ctl-conj
CONTROL[',/2'] = (m, cell, [a, b]) =>
  m.proceed(goalList([a, b], cell.next, cell.cut));

CONTROL[';/2'] = (m, cell, [a, b]) => {
  if (keyOf(a) === '->/2') return ifThenElse(m, cell, ...a.args, b);
  m.save(goalList([b], cell.next, cell.cut));       // come back for b
  return m.proceed(goalList([a], cell.next, cell.cut));
};
//@end

//@region ctl-ite
function ifThenElse(m, cell, c, t, e) {
  const height = m.choices.length;
  m.save(goalList([e], cell.next, cell.cut));       // where to go if c has no proof
  const then = goalList([t], cell.next, cell.cut);
  const commit = goalList([CUT], then, height);     // c is proved: e and c's choices go
  return m.proceed(goalList([c], commit, height + 1));
}

CONTROL['->/2'] = (m, cell, [c, t]) => ifThenElse(m, cell, c, t, FAIL);
CONTROL['once/1'] = (m, cell, [g]) => ifThenElse(m, cell, asGoal(g), TRUE, FAIL);
//@end

//@region ctl-not
CONTROL['\\+/1'] = (m, cell, [g]) => ifThenElse(m, cell, asGoal(g), FAIL, TRUE);
//@end

/* ------------------------------------------------------------------ errors */
//@region ctl-catch
CONTROL['catch/3'] = (m, cell, [goal, catcher, recovery]) => {
  const height = m.choices.length, mark = m.trail.length;
  const frame = { term: END_OF_CATCH, next: cell.next, cut: height, catcher, recovery, mark };
  return m.proceed(goalList([asGoal(goal)], frame, height));
};

CONTROL['end of catch/0'] = (m, cell) => m.proceed(cell.next);    // the goal has succeeded
//@end
const END_OF_CATCH = con('end of catch');

//@region ctl-ball
class Ball extends Error {                          // a JavaScript exception that carries a term
  constructor(term) { super(write(term)); this.term = term; }
}

CONTROL['throw/1'] = (m, cell, [t]) => {            // Prolog's throw
  if (deref(t).type === 'var') throw instantiationError();
  throw new Ball(copy(t));                          // JavaScript's throw, with a copy of the term
};
//@end
const indicator = (goal) => cmp('/', con(goal.name ?? goal.value), con((goal.args || []).length));
const isoError = (formal) => new Ball(cmp('error', formal, mkvar('_')));
const instantiationError = () => isoError(con('instantiation_error'));
const typeError = (type, t) => isoError(cmp('type_error', con(type), t));
const unknown = (goal) => isoError(cmp('existence_error', con('procedure'), indicator(goal)));

//@region ctl-raise
class Interpreter extends ControlMachine {
  step() {
    try { return super.step(); }
    catch (e) {
      if (!(e instanceof Ball)) throw e;            // a mistake in the engine, not in the program
      return this.raise(e);
    }
  }

  raise(ball) {                                     // go to the nearest catch that fits
    for (let f = this.goals; f; f = f.next) {
      if (!f.catcher) continue;                     // an ordinary goal: it will not be run
      this.choices.length = f.cut;                  // the state in which catch/3 was called
      undo(this.trail, f.mark);
      if (unify(ball.term, f.catcher, this.trail, this.opts))
        return this.proceed(goalList([asGoal(f.recovery)], f.next, f.cut));
      undo(this.trail, f.mark);                     // the catcher does not fit: look further out
    }
    this.goals = null; this.choices.length = 0;     // no catch is left: the run is over,
    throw ball;                                     // and whoever called next is told why
  }
}
//@end

/* ------------------------------------------------------------------ the tracer */
const END_OF_BOX = con('end of box');
CONTROL['end of box/0'] = (m, cell) => m.proceed(cell.next);
const SILENT = new Set([',/2', ';/2', '->/2', '!/0', 'true/0', 'fail/0', 'false/0', 'end of catch/0', 'end of box/0']);

//@region ctl-tracer
class Tracer extends Interpreter {                  // opts.port(name, box) is told every passage
  step() {
    const cell = this.goals;
    if (cell.exit) this.opts.port('exit', cell.exit, this);     // everything in the box is proved
    else if (!cell.box && !SILENT.has(keyOf(cell.term))) {      // a goal that is met for the first time
      const parent = openBoxes(cell)[0], depth = parent ? parent.depth + 1 : 0;
      const box = { goal: cell.term, parent, depth, n: this.boxes = (this.boxes || 0) + 1 };
      const end = { term: END_OF_BOX, next: cell.next, cut: cell.cut, exit: box };
      this.goals = { ...cell, next: end, box };     // the same goal, with a mark behind it
      this.opts.port('call', box, this);
    }
    return super.step();
  }

  backtrack() {
    const left = openBoxes(this.goals), c = this.choices[this.choices.length - 1];
    const back = c ? openBoxes(c.goals) : [];       // the boxes around the place we return to
    this.pass('fail', left, back);                  // innermost first
    const more = super.backtrack();
    this.pass('redo', back.reverse(), left);        // outermost first
    return more;
  }

  raise(ball) {
    const left = openBoxes(this.goals);
    try { return super.raise(ball); }
    finally { this.pass('exception', left, openBoxes(this.goals)); }
  }

  pass(port, boxes, others) {                       // the boxes that are in one list only
    for (const b of boxes) if (!others.includes(b)) this.opts.port(port, b, this);
  }
}

function openBoxes(goals) {                         // the boxes we are in, innermost first
  const boxes = [];
  for (let c = goals; c; c = c.next) if (c.exit) boxes.push(c.exit);
  return boxes;
}
//@end

/* ------------------------------------------------------------------ built-ins with proper errors */
const OPS = { '+/2': (a, b) => a + b, '-/2': (a, b) => a - b, '*/2': (a, b) => a * b, '//2': (a, b) => a / b, '///2': (a, b) => Math.trunc(a / b), 'mod/2': (a, b) => ((a % b) + b) % b, '-/1': (a) => -a };
function evaluate(t) {                              // the value of an arithmetic expression, or an ISO error
  t = deref(t);
  if (t.type === 'var') throw instantiationError();
  if (typeof t.value === 'number') return t.value;
  const key = keyOf(t), f = OPS[key];
  if (!f) throw typeError('evaluable', indicator(t));
  const v = t.args.map(evaluate);
  if (['//2', '///2', 'mod/2'].includes(key) && v[1] === 0) throw isoError(cmp('evaluation_error', con('zero_divisor')));
  return f(...v);
}
const compare = (f) => ([a, b]) => f(evaluate(a), evaluate(b));
Object.assign(BUILTINS, {
  '\\=/2': L.BUILTINS['\\=/2'], '==/2': L.BUILTINS['==/2'], '\\==/2': L.BUILTINS['\\==/2'],
  'is/2': ([a, b], m) => unify(a, con(evaluate(b)), m.trail, m.opts),
  '</2': compare((a, b) => a < b), '>/2': compare((a, b) => a > b), '=</2': compare((a, b) => a <= b), '>=/2': compare((a, b) => a >= b),
  '=:=/2': compare((a, b) => a === b), '=\\=/2': compare((a, b) => a !== b),
  'var/1': ([a]) => deref(a).type === 'var', 'nonvar/1': ([a]) => deref(a).type !== 'var',
});

/* ------------------------------------------------------------------ reading and writing */
function byFunctor(clauses) {                       // a Map from functor to clauses, their bodies read as goals
  const map = new Map();
  for (const c of clauses) {
    const k = keyOf(c.head); if (!map.has(k)) map.set(k, []);
    let body; try { body = c.body.map((g) => asGoal(g)); } catch (e) { if (e instanceof Ball) throw new Error(`clause ${c.n}: ${write(e.term.args[0].args[1])} cannot be a goal`); throw e; }
    map.get(k).push({ ...c, body });
  }
  return map;
}
// The tokenizer of lib/logic.js reads a run of signs as one name. In Prolog ! and ; always stand alone.
const solo = (src) => String(src).replace(/'(?:[^'\\]|\\.)*'|%[^\n]*|[!;]/g, (m) => m === '!' || m === ';' ? ` ${m} ` : m);
function parseProgram(src) {
  const clauses = L.parseProgram(solo(src));
  for (const c of clauses) {
    const k = keyOf(c.head); c.text = showClause(c); c.line = String(solo(src)).slice(0, c.pos).split('\n').length;
    if (CONTROL[k] || BUILTINS[k] || k === ':-/1') throw Object.assign(new Error(k === ':-/1' ? 'a directive cannot be used here' : `${k} is built in and cannot be defined again`), { line: c.line });
  }
  return clauses;
}
const parseQuery = (src) => L.parseQuery(solo(src));

const plainOp = { ',': [1000, 999, 1000, ', '], ';': [1100, 1099, 1100, ' ; '], '->': [1050, 1049, 1050, ' -> '], ':-': [1200, 1199, 1199, ' :- '] };
const names = { name: (v) => /^_(_\d+)?$/.test(v.name) ? '_' : v.name };
function write(t, max = 1200) {                     // L.show, with \+ G written as an operator and _ without a number
  t = deref(t);
  if (t.type !== 'cmp' || t.name === '.' || L.hasCycle(t)) return L.show(t, names, max);
  const op = t.args.length === 2 && plainOp[t.name];
  if (op) { const s = write(t.args[0], op[1]) + op[3] + write(t.args[1], op[2]); return op[0] > max ? `(${s})` : s; }
  if (t.name === '\\+' && t.args.length === 1) { const s = '\\+ ' + write(t.args[0], 900); return max < 900 ? `(${s})` : s; }
  if (t.args.length === 2 && L.show(cmp(t.name, con('a'), con('b'))).startsWith('a')) return L.show(t, names, max);       // another infix operator
  return `${L.show(con(t.name))}(${t.args.map((a) => write(a, 999)).join(', ')})`;
}
const showClause = (c) => write(c.head) + (c.body.length ? ' :- ' + c.body.map((g) => write(g, 999)).join(', ') : '') + '.';

// What went wrong, in words. For messages in the playground.
function describe(term) {
  term = deref(term); const f = term.type === 'cmp' && term.name === 'error' && term.args.length === 2 ? deref(term.args[0]) : null, a = f && f.args ? f.args.map((x) => write(x)) : [];
  if (!f) return `nothing caught the ball ${write(term)}`;
  const k = keyOf(f);
  return k === 'instantiation_error/0' ? 'a goal needs the value of a variable that is still unbound (instantiation_error)' : k === 'type_error/2' ? (a[0] === 'callable' ? `${a[1]} is a number and cannot be a goal (type_error)` : a[0] === 'evaluable' ? `${a[1]} is not an arithmetic operation (type_error)` : `${a[1]} is not of type ${a[0]} (type_error)`) : k === 'existence_error/2' ? `no clause defines ${a[1]} (existence_error)` : k === 'evaluation_error/1' ? 'division by zero (evaluation_error)' : write(f);
}

/* ------------------------------------------------------------------ running a query */
const answerText = (vars) => vars.filter((v) => deref(v) !== v).map((v) => `${v.name} = ${write(v, 699)}`).join(', ') || 'yes';   // variables that are still open are left out
const load = (src) => typeof src === 'string' ? parseProgram(src) : src;
// All answers up to a limit. end: 'finished' | 'more' (as many answers as asked for) | 'gave up' (step limit) | 'error'
function solve(src, query, { answers = 50, max = 20000, Machine: M = Interpreter, ...opts } = {}) {
  L.resetUses();
  const q = parseQuery(query), m = new M(load(src), q.goals, opts), out = { answers: [], left: [], query: q, machine: m };
  const done = (end) => Object.assign(out, { end, steps: m.steps, attempts: m.attempts });
  try {
    while (out.answers.length < answers) {
      if (m.goals === null && !m.backtrack()) return done('finished');
      while (m.goals) { if (m.steps >= max) return done('gave up'); if (!m.step()) return done('finished'); }
      out.answers.push(answerText(q.vars)); out.left.push(m.choices.length);
    }
  } catch (e) { if (!(e instanceof Ball)) throw e; out.ball = e.term; return done('error'); }
  return done('more');
}

// The cuts of a program, and the program with some of them taken out (replaced by true).
const isCut = (t) => t.type === 'con' && t.value === '!';
function mapCuts(clauses, f) {                      // f(k, clause) for the k-th cut; its result takes the cut's place
  let k = 0;
  const walk = (t, c) => { t = t.type === 'var' ? t : deref(t); if (isCut(t)) return f(k++, c); return t.type === 'cmp' ? cmp(t.name, ...t.args.map((a) => walk(a, c))) : t; };
  return clauses.map((c) => { const d = { ...c, body: c.body.map((g) => walk(g, c)) }; d.text = showClause(d); return d; });
}
const countCuts = (clauses) => { let n = 0; mapCuts(clauses, () => { n++; return CUT; }); return n; };
const withoutCuts = (clauses, which) => mapCuts(clauses, (k) => which === undefined || which === k ? TRUE : CUT);

// Which goal does each cut of a clause go back to? The barrier is set by the clause, or by a construct around the cut.
const LOCAL = { '\\+/1': [0], 'once/1': [0], 'call/1': [0], 'catch/3': [0, 2] };
function scopes(body) {                             // [{ path, by }]: the position of each cut and what sets its barrier
  const out = [];
  const walk = (t, path, by) => {
    t = deref(t); if (isCut(t)) { out.push({ path, by }); return; }
    if (t.type !== 'cmp') return; const k = keyOf(t);
    if (k === '->/2') { walk(t.args[0], [...path, 0], { path: [...path, 0], what: 'condition' }); walk(t.args[1], [...path, 1], by); }
    else if (k === ',/2' || k === ';/2') t.args.forEach((a, i) => walk(a, [...path, i], by));
    else if (LOCAL[k]) for (const i of LOCAL[k]) walk(t.args[i], [...path, i], { path: [...path, i], what: t.name });
  };
  walk(body, [], { path: [], what: 'clause' });
  return out;
}

/* ------------------------------------------------------------------ recordings for figures, steppers and the playground */
const cells = (g) => { const out = []; for (; g; g = g.next) out.push(g); return out; };
class Recorder extends Interpreter {
  backtrack() { const c = this.choices[this.choices.length - 1]; this.went = { back: c || null }; return super.backtrack(); }
  raise(b) { const list = cells(this.goals); this.went = { ball: b.term }; const ok = super.raise(b); this.went.landed = list.findIndex((c) => c.catcher && c.next === this.goals.next); return ok; }
}
function record(src, query, { max = 200, answers = 20, opts = {}, Machine: M = Recorder } = {}) {
  L.resetUses();
  const clauses = load(src), q = parseQuery(query), m = new M(clauses, q.goals, opts), frames = [], found = [], name = new Map();
  const seen = () => { const vs = [...q.vars]; for (const v of m.trail) if (!vs.includes(v)) vs.push(v); return vs; };
  const label = (c, text) => { if (!name.has(c)) { const p = c.from ? m.program.get(keyOf(c.goals.term)) : null; name.set(c, { goal: text ?? write(c.goals.term, 999), next: p ? p[c.from].n : 0, mark: c.mark }); } return name.get(c); };
  const snap = (event, text, extra = {}) => frames.push({ event, text, goals: cells(m.goals).map((c) => ({ text: write(c.term, 999), cut: c.cut, frame: c.catcher ? { catcher: write(c.catcher), recovery: write(c.recovery), cut: c.cut, mark: c.mark } : null })), trail: m.trail.map((v) => ({ name: v.name, value: L.show(v.ref, { deref: false }) })), choices: m.choices.map(label), query: q.vars.map((v) => [v.name, write(v, 699)]), found: found.length, steps: m.steps, attempts: m.attempts, ...extra });
  const pl = (n, s) => `${n === 0 ? 'no' : n} ${s}${n === 1 ? '' : 's'}`;
  snap('start', 'The goal list holds the query. Its barrier is 0.');
  const done = (why) => ({ frames, answers: found, why, clauses, query: q, machine: m });
  while (frames.length <= max) {
    if (!m.goals) {
      if (found.length >= answers) return done('limit');
      const c = m.choices[m.choices.length - 1]; if (!m.backtrack()) { snap('end', 'Asked for another answer, the machine finds no choice point. There are no more answers.'); return done('finished'); }
      snap('resume', `Asked for another answer, the machine returns to the newest choice point, \`${label(c).goal}\`.`); continue;
    }
    const cell = m.goals, key = keyOf(cell.term), goal = write(cell.term, 999), before = m.choices.slice(), t0 = m.trail.length; m.went = null; let ok;
    try { ok = m.step(); } catch (e) { if (!(e instanceof Ball)) throw e; snap('uncaught', `\`${goal}\` raises \`${write(e.term)}\`. No catch is left in the goal list, so the run ends with this error.`, { goal, ball: write(e.term) }); return done('error'); }
    m.choices.forEach((c) => label(c, c.goals === cell ? goal : undefined));
    const back = m.went && 'back' in m.went, cl = m.last && m.last.clause, info = { key, goal, clause: cl && cl.n, fits: !!(m.last && m.last.fits) };
    const gone = before.filter((c) => !m.choices.includes(c)), nu = m.choices.filter((c) => !before.includes(c)), bound = back ? [] : m.trail.slice(t0).map((v) => v.name);
    const why = cl ? (info.fits ? '' : `Clause ${cl.n} does not match \`${goal}\`.`) : `\`${goal}\` fails.`;
    if (m.went && m.went.ball) { snap('caught', `\`${goal}\` raises \`${write(m.went.ball)}\`. The nearest catch that fits takes over: the stack and the trail are cut back to where that catch was called, and its recovery goal is next.`, { ...info, landed: m.went.landed }); continue; }
    if (!ok) { snap('end', `${why} No choice point is left, so the search is over.`, info); return done('finished'); }
    if (back) { const c = m.went.back, l = label(c); snap('fail', `${why} The machine returns to the newest choice point: \`${l.goal}\`${l.next ? `, clause ${l.next}` : ', an alternative'}.`, info); continue; }
    if (!m.goals) found.push(q.vars.map((v) => [v.name, write(v, 699)]));
    const tail = m.goals ? '' : ' No goals are left: this is an answer.', b = bound.length ? `, binding ${bound.join(', ')}` : '';
    if (key === '!/0') snap(m.goals ? 'cut' : 'answer', `The cut's barrier is ${cell.cut}. ${gone.length ? `${pl(gone.length, 'choice point')} above it ${gone.length === 1 ? 'is' : 'are'} removed.` : 'There is no choice point above it, so nothing is removed.'}${tail}`, { ...info, gone: gone.map(label) });
    else if (cl) snap(m.goals ? 'match' : 'answer', `Clause ${cl.n} matches \`${goal}\`${b}.${nu.length ? ' Another clause is left, so a choice point was saved first.' : ''}${cl.body.length && m.goals ? ` The body gets the barrier ${m.goals.cut}, the height before this call.` : ''}${tail}`, { ...info, pushed: nu.length });
    else if (key === ';/2' && keyOf(cell.term.args[0]) !== '->/2') snap('or', 'The left goal is next. A choice point keeps the right one.', { ...info, pushed: nu.length });
    else if (['->/2', ';/2', '\\+/1', 'once/1'].includes(key)) snap('ite', key === '\\+/1' ? `The goal under \`\\+\` is next, with the barrier ${m.goals.cut}. If it is proved, the cut behind it goes back to ${m.goals.next.cut} and \`fail\` follows. The new choice point holds \`true\` for the other case.` : `The condition is next, with the barrier ${m.goals.cut}. Behind it stands a cut with the barrier ${m.goals.next.cut}. The new choice point holds the goal for the other case.`, { ...info, pushed: nu.length });
    else if (key.startsWith('call/')) snap('call', `The term is read as a goal. Its barrier is the present height, ${m.goals.cut}.`, info);
    else if (key === 'catch/3') snap('catch', `The first argument is next. Behind it stands the frame of this catch, which records the height ${m.goals.next.cut} and the trail length ${t0}.`, info);
    else if (key === 'end of catch/0') snap(m.goals ? 'step' : 'answer', `The goal of this catch has succeeded, so its frame leaves the goal list.${tail}`, info);
    else snap(m.goals ? 'step' : 'answer', key === ',/2' ? 'The two goals of the conjunction get the same barrier.' : `\`${goal}\` succeeds${b}.${tail}`, info);
  }
  return done('limit');
}

// The passages through the ports, with the goal as it read at that moment and the state in which the machine was.
function trace(src, query, { max = 120, answers = 20, steps = 6000 } = {}) {
  L.resetUses();
  const clauses = load(src), q = parseQuery(query), events = [], found = [], called = new Map(), saved = new Map();
  const state = (m) => ({ goals: cells(m.goals).filter((c) => !c.exit && !c.catcher).map((c) => write(c.term, 999)), choices: m.choices.map((c) => { const p = c.from ? m.program.get(keyOf(c.goals.term)) : null; if (!saved.has(c)) saved.set(c, called.get(c.goals.box) ?? write(c.goals.term, 999)); return { goal: saved.get(c), next: p ? p[c.from].n : 0, box: c.goals.box ? c.goals.box.n : 0 }; }) });
  const port = (p, box, m) => {                     // a goal that fails is shown as it was when it was called
    if (p === 'call') called.set(box, write(box.goal, 999));
    events.push({ port: p, box: box.n, depth: box.depth, parent: box.parent ? box.parent.n : 0, goal: p === 'fail' || p === 'exception' ? called.get(box) : write(box.goal, 999), ...state(m), found: found.length });
  };
  const m = new Tracer(clauses, q.goals, { port }), done = (why) => ({ events, answers: found, why, clauses });
  try {
    while (events.length < max && m.steps < steps) {
      if (!m.goals) { if (m.steps) { found.push(answerText(q.vars)); events[events.length - 1].answer = found[found.length - 1]; } if (found.length >= answers) return done('limit'); if (!m.backtrack()) return done('finished'); continue; }
      if (!m.step()) return done('finished');
    }
  } catch (e) { if (!(e instanceof Ball)) throw e; return Object.assign(done('error'), { ball: write(e.term) }); }
  return done('limit');
}

return { Machine: Interpreter, ControlMachine, Interpreter, Tracer, Recorder, CONTROL, BUILTINS, Ball, goalList, asGoal, extend, ifThenElse, instantiationError, typeError, isoError, unknown, evaluate, byFunctor, openBoxes, parseProgram, parseQuery, write, showClause, describe, answerText, solve, countCuts, withoutCuts, mapCuts, scopes, record, trace, cells };
})();
globalThis.Control = Control;
