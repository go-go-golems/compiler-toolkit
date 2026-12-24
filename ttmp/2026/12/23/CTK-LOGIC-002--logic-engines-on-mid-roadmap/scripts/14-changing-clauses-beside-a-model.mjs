// Programs of apps/prolog that change their own clauses, beside a model in JavaScript, for the review of CTK-PROLOG-003 part B.
// Random goals read, add, remove and forget clauses while other calls still read them: in nested loops, behind cuts, negations and
// exceptions, and from rules that change clauses themselves. In the model a call takes a list of the clauses when it begins.
// node --conditions=ctk-source --stack-size=4000 14-changing-clauses-beside-a-model.mjs WORKTREE SEED SECONDS [ENGINE…]
import { pathToFileURL } from 'node:url';
const [root, seed = '1', seconds = '60', ...named] = process.argv.slice(2);
const { prolog } = await import(pathToFileURL(`${root}/apps/prolog/src/index.ts`).href);
let state = Number(seed) * 7919 + 17;
const random = n => { state = Math.imul(state ^ state >>> 15, 0x2c1b3c6d) + 0x9e3779b9 | 0; return ((state ^ state >>> 13) >>> 0) % n; };
const pick = xs => xs[random(xs.length)];

// ---------------------------------------------------------------------------------------------------------------- the model
class Thrown extends Error {}
class TooLong extends Error {}
let db, steps, notes, made = {};
const say = name => { made[name] = (made[name] ?? 0) + 1; };
const step = () => { if (++steps > 4000) throw new TooLong(); };
const start = () => ({ p: [], q: [], r: [], gone: new Set() });
const value = (x, env) => typeof x === 'number' ? x : env[x];
/** the environments in which the two arguments fit */
const fit = ([a, b], [x, y], env) => {
  let e = env;
  for (const [t, v] of [[a, x], [b, y]]) { const old = value(t, e); if (old === undefined) e = { ...e, [t]: v }; else if (old !== v) return undefined; }
  return e;
};
const erase = (name, c) => { const i = db[name].indexOf(c); if (i >= 0) db[name].splice(i, 1); };
const insert = (name, c, front) => { db.gone.delete(name); if (front) db[name].unshift(c); else db[name].push(c); if (db[name].length > 60) throw new TooLong(); };
function* call(name, xs, env) {
  step();
  if (db.gone.has(name)) throw new Thrown();
  for (const c of [...db[name]]) {
    step();
    if (name !== 'r') { const e = fit(xs, c, env); if (e) yield e; continue; }
    // the rules of r: some change clauses, and some cut
    let cut = false;
    const [kind, n] = c;
    if (kind === 'wipe') { for (const d of [...db.p]) if (d[0] === n) erase('p', d); db.gone.delete('p'); continue; }
    for (const e of call(kind === 'swap' ? 'q' : 'p', xs, env)) {
      const [x, y] = xs.map(t => value(t, e));
      if (kind === 'filter' && !(y > n)) continue;
      if (kind === 'grow') insert('q', [x, y], n % 2);
      if (kind === 'cut') cut = true;
      yield e;
      if (cut) break;
    }
    if (cut) return;
  }
}
const RULES = {
  filter: n => `(r(X, Y) :- p(X, Y), Y > ${n})`, swap: () => '(r(X, Y) :- q(X, Y))', cut: () => '(r(X, Y) :- p(X, Y), !)',
  grow: n => `(r(X, Y) :- p(X, Y), ${n % 2 ? 'asserta' : 'assertz'}(q(X, Y)))`, wipe: n => `(r(_, _) :- retractall(p(${n}, _)), fail)`,
};

// ---------------------------------------------------------------------------------------------- goals: a text, and what it does
let names = 0;
const number = () => random(5), fresh = () => `V${names++}`;
/** an argument that is known, or a new variable */
const argument = known => known.length && random(3) === 0 ? pick(known) : random(3) ? fresh() : number();
const given = known => known.length && random(4) ? pick(known) : number();
const after = (known, xs) => [...new Set([...known, ...xs.filter(x => typeof x === 'string')])];
/** `forced`: only this kind; `name`: of this predicate; `free`: with these arguments */
function goal(depth, known, forced, name = pick(['p', 'p', 'q']), free) {
  const kinds = ['add', 'add', 'read', 'read', 'take', 'wipe', 'note', 'rule', 'reads', 'first'];
  if (depth) kinds.push('storm', 'storm', 'storm', 'storm', 'all', 'all', 'once', 'not', 'thrown', 'found', 'either');
  if (!random(12)) kinds.push('forget', 'unrule');
  const kind = forced ?? pick(kinds), two = () => free ?? [argument(known), argument(known)];
  const out = (text, run, more = known) => ({ kind, text, run: function* (env) { step(); say(kind); yield* run(env); }, known: more });
  switch (kind) {
    case 'add': { const xs = [given(known), given(known)], front = random(2); return out(`${front ? 'asserta' : 'assertz'}(${name}(${xs}))`, function* (env) { insert(name, xs.map(x => value(x, env)), front); yield env; }); }
    case 'read': { const xs = two(); return out(`${name}(${xs})`, env => call(name, xs, env), after(known, xs)); }
    case 'reads': { const xs = [argument(known), argument(known)]; return out(`r(${xs})`, env => call('r', xs, env), after(known, xs)); }
    case 'first': { const xs = two(); return out(`clause(${name}(${xs}), true)`, function* (env) { for (const c of [...db[name]]) { step(); const e = fit(xs, c, env); if (e) yield e; } }, after(known, xs)); }
    case 'take': { const xs = two(); return out(`retract(${name}(${xs}))`, function* (env) { for (const c of [...db[name]]) { step(); const e = fit(xs, c, env); if (e) { erase(name, c); yield e; } } }, after(known, xs)); }
    case 'wipe': { const x = given(known); return out(`retractall(${name}(${x}, _))`, function* (env) { const v = value(x, env); for (const c of [...db[name]]) if (c[0] === v) erase(name, c); db.gone.delete(name); yield env; }); }
    case 'forget': return out(`abolish(${name} / 2)`, function* (env) { db[name] = []; db.gone.add(name); yield env; });
    case 'rule': { const rule = pick(Object.keys(RULES)), n = number(), front = random(2); return out(`${front ? 'asserta' : 'assertz'}(${RULES[rule](n).replaceAll('X', fresh()).replaceAll('Y', fresh())})`, function* (env) { insert('r', [rule, n], front); yield env; }); }
    case 'unrule': return out('retract((r(_, _) :- _))', function* (env) { for (const c of [...db.r]) { step(); erase('r', c); yield env; } });
    case 'note': { const n = 100 + random(800), xs = [given(known), given(known)]; return out(`assertz(note(${n}, ${xs}))`, function* (env) { notes.push([n, ...xs.map(x => value(x, env))]); yield env; }); }
    // A call reads all clauses of a predicate, and behind each one the same predicate changes. It ends at the last clause, or at a value.
    case 'storm': {
      const xs = [fresh(), fresh()], outer = goal(0, [], pick(['read', 'read', 'first', 'take']), name, xs), n = 100 + random(800), stop = random(2) ? 9 : random(5), all = [];
      for (let k = 1 + random(3); k > 0; k--) all.push(goal(0, xs, pick(['take', 'take', 'wipe', 'add', 'add', random(8) ? 'take' : 'forget']), name));
      const changes = all.map(g => `( ${g.text}${random(2) ? ', fail' : ''} ; true )`);
      const every = changes.map(t => t.includes(', fail ; true )'));
      return out(`( ${outer.text}, assertz(note(${n}, ${xs})), ${changes.map(t => `\\+ \\+ ${t}`).join(', ')}, ${xs[1]} >= ${stop} -> true ; true )`, function* (env) {
        for (const e of outer.run(env)) {
          notes.push([n, ...xs.map(x => value(x, e))]);
          all.forEach((g, i) => { for (const _ of g.run(e)) if (!every[i]) break; });
          if (value(xs[1], e) >= stop) break;
        }
        yield env;
      });
    }
    case 'all': { const g = goals(depth - 1, known, 2 + random(3)); return out(`( ${g.text}, fail ; true )`, function* (env) { for (const _ of g.run(env)); yield env; }); }
    case 'not': { const g = goals(depth - 1, known, 1 + random(2)); return out(`\\+ ( ${g.text} )`, function* (env) { for (const _ of g.run(env)) return; yield env; }); }
    case 'once': { const g = goals(depth - 1, known, 1 + random(3)); return out(`( ${g.text} -> true ; true )`, function* (env) { for (const _ of g.run(env)) break; yield env; }); }
    case 'thrown': { const g = goals(depth - 1, known, 1 + random(3)); return out(`catch(( ${g.text}, throw(ball) ), _, true)`, function* (env) { try { for (const _ of g.run(env)) throw new Thrown(); } catch (e) { if (!(e instanceof Thrown)) throw e; yield env; } }); }
    case 'found': { const g = goals(depth - 1, known, 1 + random(3)), n = 100 + random(800), x = pick(g.known.length ? g.known : [0]), l = fresh();
      return out(`findall(${x}, ( ${g.text} ), ${l}), assertz(note(${n}, 0, ${l}))`, function* (env) { const all = []; for (const e of g.run(env)) all.push(value(x, e)); notes.push([n, 0, all]); yield env; }); }
    case 'either': { const [g, h] = [goals(depth - 1, known, 1 + random(2)), goals(depth - 1, known, 1 + random(2))]; return out(`( ${g.text} ; ${h.text} )`, function* (env) { for (const _ of g.run(env)) yield env; for (const _ of h.run(env)) yield env; }); }
  }
}
function goals(depth, known, n) {
  const list = [];
  for (; n > 0; n--) { const g = goal(depth, known); list.push(g); known = g.known; }
  function* run(env, i = 0) { if (i === list.length) yield env; else for (const e of list[i].run(env)) yield* run(e, i + 1); }
  return { text: list.map(g => g.text).join(', '), run, known };
}

// ---------------------------------------------------------------------------------------------------------------- the rounds
const list = xs => `[${xs.map(x => Array.isArray(x) ? list(x) : String(x)).join()}]`;
const read = t => t.type === 'con' ? t.value === '[]' ? '[]' : String(t.value) : t.type === 'cmp' && t.name === '.' ? `[${elements(t).map(read).join()}]` : t.type === 'cmp' ? `${t.name}(${t.args.map(read).join()})` : '_';
const elements = t => { const out = []; for (; t.type === 'cmp' && t.name === '.'; t = t.args[1]) out.push(t.args[0]); return out; };
const small = { heapBytes: 1 << 20, envBytes: 1 << 18, choiceBytes: 1 << 18, sideBytes: 1 << 18, storeBytes: 1 << 18 };
const HOW = { wasm: { engine: 'wasm', compile: small }, stress: { engine: 'mid', plan: false, compile: { ...small, collect: 'stress' } }, 'wasm-stress': { engine: 'wasm', compile: { ...small, collect: 'stress' } }, native: { engine: 'native' } };
const hows = named.length ? named : ['wasm', 'wasm-stress', 'stress'];
const end = Date.now() + 1000 * Number(seconds);
let bad = 0, rounds = 0, tests = 0, tooLong = 0, most = 0;
for (; Date.now() < end && bad < 3; rounds++) {
  const how = hows[rounds % hows.length], texts = [], wanted = [];
  db = start();
  names = 0;
  const facts = () => Array.from({ length: 3 + random(5) }, () => [number(), number()]), first = { p: facts(), q: facts() };
  db.p = [...first.p]; db.q = [...first.q];
  while (texts.length < 8) {
    const before = { p: [...db.p], q: [...db.q], r: [...db.r], gone: new Set(db.gone) }, clean = random(2), counts = { ...made };
    const more = facts();
    if (clean) { db.p = [...more]; db.q = []; db.r = []; db.gone.clear(); }
    const g = goals(3, [], 5 + random(5));
    notes = []; steps = 0;
    try {
      let last = [902, 0, 0];
      try { for (const _ of g.run({})) { last = undefined; break; } } catch (e) { if (!(e instanceof Thrown)) throw e; last = [901, 0, 0]; }
      if (last) notes.push(last);
    } catch (e) { if (!(e instanceof TooLong)) throw e; db = before; made = counts; tooLong++; continue; }
    most = Math.max(most, steps);
    texts.push(`${clean ? "retractall(p(_, _)), retractall(q(_, _)), retractall(r(_, _)), " + more.map(xs => `assertz(p(${xs})), `).join('') : ''}( catch(( ${g.text} ), _, assertz(note(901, 0, 0))) -> true ; assertz(note(902, 0, 0)) )`);
    wanted.push(list([notes, db.p, db.q, db.r.length].map(x => Array.isArray(x) ? x : [x])));
  }
  const program = `:- dynamic(p / 2). :- dynamic(q / 2). :- dynamic(r / 2). :- dynamic(note / 3).
${['p', 'q'].flatMap(name => first[name].map(xs => `${name}(${xs}).`)).join(' ')}
state([N, P, Q, [R]]) :- findall([A, B, C], retract(note(A, B, C)), N), findall([A, B], clause(p(A, B), true), P), findall([A, B], clause(q(A, B), true), Q), findall(x, clause(r(_, _), _), L), long(L, 0, R).
long([], N, N). long([_|T], N, R) :- M is N + 1, long(T, M, R).
${texts.map((t, i) => `go(${i}) :- ${t}.`).join('\n')}
all([${texts.map((_, i) => 'S' + i).join(', ')}]) :- ${texts.map((_, i) => `go(${i}), state(S${i})`).join(', ')}.`;
  let got;
  try {
    const query = prolog.open(program, HOW[how]).query('all(L)'), all = query.all();
    got = all.length === 1 ? elements(all[0].bindings.get('L')).map(read) : [`${all.length} answers`];
  } catch (e) { got = ['ERROR ' + e.message]; }
  tests += texts.length;
  const at = wanted.findIndex((w, i) => w !== got[i]);
  if (at >= 0 || got.length !== wanted.length) { bad++; console.log(`round ${rounds} on ${how}, go(${at}): ${texts[at]}\n  got    ${got[at]}\n  wanted ${wanted[at]}`); }
}
console.log(`seed ${seed}: ${rounds} rounds on ${hows.join(', ')}, ${tests} goals, up to ${most} steps, ${tooLong} left out as too long: ${bad} differences\n  what ran: ${JSON.stringify(made)}`);
process.exitCode = bad ? 1 : 0;
