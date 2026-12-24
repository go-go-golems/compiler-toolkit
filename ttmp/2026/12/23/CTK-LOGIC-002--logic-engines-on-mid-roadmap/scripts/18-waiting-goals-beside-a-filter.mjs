// Programs of apps/prolog with freeze/2, dif/2 and when/2, beside a filter in JavaScript, for the review of CTK-PROLOG-005.
// Conditions are stated before, between and behind the goals that choose the values, so they have to run at the right moment or
// wait. A condition can only take answers away, and its goals write nothing. So the answers are all combinations of values, in the
// order of the choices, for which all conditions hold, wherever the conditions stand. Around parts of the program there are cuts,
// findall/3, negation, catch/3, a clause that is added and removed, and variables that are made equal.
// node --conditions=ctk-source --stack-size=4000 18-waiting-goals-beside-a-filter.mjs WORKTREE SEED SECONDS [ENGINE…]
import { pathToFileURL } from 'node:url';
const [root, seed = '1', seconds = '60', ...named] = process.argv.slice(2);
const { prolog } = await import(pathToFileURL(`${root}/apps/prolog/src/index.ts`).href);
let state = Number(seed) * 7919 + 17;
const random = n => { state = Math.imul(state ^ state >>> 15, 0x2c1b3c6d) + 0x9e3779b9 | 0; return ((state ^ state >>> 13) >>> 0) % n; };
const pick = xs => xs[random(xs.length)];
const shuffle = xs => { for (let i = xs.length; i > 1;) { const j = random(i--); [xs[i], xs[j]] = [xs[j], xs[i]]; } return xs; };

const VALUES = ['1', '2', '3', 'a', 'f(1)', 'f(2)', 'f(a)'], VARS = ['A', 'B', 'C', 'D'];
const made = {}, say = k => { made[k] = (made[k] ?? 0) + 1; };
/** a term with variables, and its text for given values */
const term = d => { const x = random(10); if (x < 5) { const v = pick(VARS); return { text: v, of: e => e[v] }; } if (x < 8 || !d) { const c = pick(VALUES.slice(0, 4)); return { text: c, of: () => c }; }
  if (x === 8) { const t = term(0); return { text: `f(${t.text})`, of: e => `f(${t.of(e)})` }; } const s = term(d - 1), t = term(d - 1); return { text: `g(${s.text}, ${t.text})`, of: e => `g(${s.of(e)}, ${t.of(e)})` }; };
/** a goal that is true or not for given values, and may run as soon as its variables have them */
const test = vs => { const v = pick(vs), w = pick(vs), c = pick(VALUES); return pick([
  { text: `${v} \\== ${c}`, holds: e => e[v] !== c }, { text: `integer(${v})`, holds: e => /^\d$/.test(e[v]) }, { text: `\\+ ${v} = f(_)`, holds: e => !e[v].startsWith('f') },
  { text: `( atomic(${v}) -> true ; ${v} = f(X_), integer(X_) )`, holds: e => e[v] !== 'f(a)' }, { text: `( ${v} == ${w} -> ${v} \\== ${c} ; true )`, holds: e => e[v] !== e[w] || e[v] !== c },
]); };
/** `needs`: only when all of these have a value the inner goal looks at them */
const conditions = [
  () => { const s = term(2), t = term(2); say('dif'); return { text: `dif(${s.text}, ${t.text})`, holds: e => s.of(e) !== t.of(e) }; },
  () => { const s = term(2), t = term(2); say('dif'); return { text: `dif(${s.text}, ${t.text})`, holds: e => s.of(e) !== t.of(e) }; },
  () => { const v = pick(VARS), t = test([v]); say('freeze'); return { text: `freeze(${v}, ( ${t.text} ))`, holds: t.holds }; },
  () => { const v = pick(VARS), w = pick(VARS), t = test([v, w]); say('nested freeze'); return { text: `freeze(${v}, freeze(${w}, ( ${t.text} )))`, holds: t.holds }; },
  () => { const v = pick(VARS), w = pick(VARS), t = test([v, w]); say('when both'); return { text: `when(( nonvar(${v}), nonvar(${w}) ), ( ${t.text} ))`, holds: t.holds }; },
  () => { const s = term(2), t = term(2), vs = VARS.filter(v => s.text.includes(v)), c = test(vs.length ? vs : VARS); if (!vs.length) return conditions[0](); say('when ground'); return { text: `when(ground(${s.text}), ( ${c.text} ))`, holds: c.holds, t }; },
  () => { const v = pick(VARS), w = pick(VARS); say('when either'); return { text: `when(( nonvar(${v}) ; nonvar(${w}) ), ( nonvar(${v}) -> ${v} \\== a ; ${w} \\== b ))`, holds: () => true, weak: true }; },
  () => { const s = term(1), t = term(1); say('when decided'); return { text: `when(?=(${s.text}, ${t.text}), ${s.text} \\== ${t.text})`, holds: e => s.of(e) !== t.of(e) }; },
];
const engines = named.length ? named : ['mid', 'wasm', 'native'], options = [{}, { collect: 'stress' }, { first: 8 }, { heapTop: 'global' }, { index: false }, { shallow: false }];
const total = { programs: 0, answers: 0, empty: 0 }, until = performance.now() + Number(seconds) * 1000;

function program() {
  const rules = [], all = [];
  const condition = () => { let c; do c = pick(conditions)(); while (c.weak); all.push(c); return c.text; };
  /** goals that give each of the variables a value, with conditions between them */
  const body = vs => {
    const out = [];
    for (const v of vs) {
      for (let k = random(3); k--;) out.push(condition());
      const some = shuffle([...VALUES]).slice(0, 2 + random(4)), from = `value${rules.length}`;
      domains[v] = some;
      const shape = random(5);
      if (shape === 0) { rules.push(...some.map(x => `${from}(${x}).`)); out.push(`${from}(${v})`); }
      else if (shape === 1) out.push(`member(${v}, [${some.join(', ')}])`);
      else if (shape === 2) { rules.push(`${from}(X) :- ( ${some.map(x => `X = ${x}`).join(' ; ')} ), true.`); out.push(`${from}(${v})`); }
      else if (shape === 3) { rules.push(`${from}(X, Y) :- X = Y, member(Y, [${some.join(', ')}]).`); out.push(`${from}(${v}, _)`); }
      else { rules.push(`:- dynamic(${from}/1).`, ...some.map(x => `${from}(${x}).`)); out.push(`clause(${from}(${v}), true)`); }
    }
    for (let k = random(2); k--;) out.push(condition());
    return out;
  };
  const domains = {}, order = shuffle([...VARS]), goals = body(order);
  // what stands around it changes nothing, or is known
  const extra = [
    () => `\\+ \\+ ( ${pick(VARS)} = _, true )`, () => `findall(Z_, ( member(Z_, [1, 2]), dif(Z_, 1) ), [2])`, () => `catch(( ( ${pick(VARS)} = q ; true ), throw(back) ), back, true)`,
    () => `( ${pick(VARS)} = zz(_), fail ; true )`, () => `( member(Y_, [2, 1, 3]), dif(Y_, 2), ! ; true )`.replace(', !', '').replace(' ; true', ''), () => 'copy_term(A-B-C-D, _)', () => `assertz(note(A, B)), retract(note(_, _))`,
  ];
  const quiet = [0, 1, 2, 3, 5].map(i => extra[i]);
  for (let k = random(3); k--;) goals.splice(random(goals.length + 1), 0, pick(quiet)());
  return { rules, goals, all, domains, order };
}
while (performance.now() < until) {
  const { rules, goals, all, domains, order } = program(), engine = pick(engines), compile = pick(options);
  const text = `${rules.join('\n')}\nall(A, B, C, D) :- ${goals.join(', ')}.\n`, want = [];
  (function choose(i, e) { if (i === order.length) { if (all.every(c => c.holds(e))) want.push(VARS.map(v => e[v]).join(' ')); return; } for (const x of domains[order[i]]) choose(i + 1, { ...e, [order[i]]: x }); })(0, {});
  let found = [];
  try {
    for (const a of prolog.open(text, { engine, compile: { heapBytes: 1 << 20, storeBytes: 1 << 18, ...compile } }).query('all(A, B, C, D)')) { found.push(String(a.text ?? a)); if (found.length > 3000) throw Error('too many answers'); }
  } catch (e) { found = `ERROR ${e.message}`; }
  const seen = Array.isArray(found) ? found.map(t => VARS.map(v => t.match(new RegExp(`\\b${v} = (f\\(\\w\\)|\\w)`))?.[1] ?? '?').join(' ') + (/freeze|dif|when/.test(t) ? ' and goals that wait' : '')) : found;
  if (JSON.stringify(seen) !== JSON.stringify(want)) { console.log(`DIFFERENT ${engine} ${JSON.stringify(compile)}\nfound ${JSON.stringify(seen).slice(0, 1500)}\nwant  ${JSON.stringify(want).slice(0, 1500)}\n${text}`); process.exit(1); }
  total.programs++; total.answers += want.length; if (!want.length) total.empty++;
}
console.log(`seed ${seed}: no difference`, JSON.stringify(total), JSON.stringify(made));
