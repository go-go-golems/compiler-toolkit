// Programs of apps/prolog with tables, beside sets in JavaScript that grow until nothing changes, for the review of CTK-PROLOG-004.
// Random rules for predicates that all may call each other, first goal included, so most programs would run forever without tables.
// The rows are asked in several ways: all at once, one after another with other questions before, with an error in between, and
// with tables that are forgotten while they are read.
// With WAITS=1 the same rules have goals that wait (CTK-PROLOG-006): a test stands somewhere in front as dif/2, when/2 or freeze/2, a
// goal can wait for a variable that another one binds, and so asks its tables while it is woken, and a question can have a condition.
// The rows stay the same, except for those that the condition of the question takes away.
// [WAITS=1] node --conditions=ctk-source --stack-size=4000 17-tables-beside-a-fixpoint.mjs WORKTREE SEED SECONDS [ENGINE…]
import { pathToFileURL } from 'node:url';
const [root, seed = '1', seconds = '60', ...named] = process.argv.slice(2);
const { prolog } = await import(pathToFileURL(`${root}/apps/prolog/src/index.ts`).href);
let state = Number(seed) * 7919 + 17;
const random = n => { state = Math.imul(state ^ state >>> 15, 0x2c1b3c6d) + 0x9e3779b9 | 0; return ((state ^ state >>> 13) >>> 0) % n; };
const pick = xs => xs[random(xs.length)];
const WORLDS = 6, VARS = ['X', 'Y', 'Z', 'W'];

/** A rule: a head and goals. A goal is [name, x, y] or a test. Numbers are 0 to N - 1. */
function program(w) {
  const n = 2 + random(4), edge = `e${w}`, edges = [], rules = [], tabled = ['p', 'q', 'r', 's'].slice(0, 1 + random(4)).map(p => p + w);
  for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) if (random(3) === 0) edges.push([a, b]);
  for (const p of tabled) if (random(3)) { const rule = { p, head: ['X', 'Y'], goals: [['edge', ...pick([['X', 'Y'], ['Y', 'X'], ['X', 'X'], ['X', 'Z']])]] }; if (rule.goals[0].includes('Y')) rules.push(rule); else rules.push({ ...rule, head: ['X', 'X'] }); }
  for (const p of tabled) for (let k = 1 + random(3); k--;) {
    const goals = [], known = new Set();
    for (let g = 1 + random(3); g--;) {
      const from = known.size && random(5) ? pick([...known]) : pick(VARS), to = random(8) ? pick(VARS) : random(n);
      goals.push([random(5) < 2 ? 'edge' : pick(tabled), ...random(2) ? [from, to] : [to, from]]);
      for (const x of [from, to]) if (typeof x === 'string') known.add(x);
    }
    const bound = [...known], head = [0, 0].map(() => random(8) ? pick(bound) : random(n));
    const [a, b] = [pick(bound), pick(bound)], kind = random(14);
    if (kind === 0) goals.push(['<', a, b]); else if (kind === 1) goals.push(['\\==', a, b]); else if (kind === 2) goals.push(['or', a, b, random(n)]);
    else if (kind === 3) goals.push(['next', a, b]); else if (kind === 4) goals.push(['none', a, b]);
    rules.push({ p, head, goals });
  }
  return { n, edge, edges, rules, tabled };
}
const TEXT = { '<': (a, b) => `${a} < ${b}`, '\\==': (a, b) => `${a} \\== ${b}`, or: (a, b, k) => `( ${a} = ${k} ; ${b} = ${k} )`, next: (a, b) => `${b} =:= (${a} + 1) mod 2`, none: (a, b, edge) => `\\+ ${edge}(${a}, ${b})` };
const goal = edge => ([name, ...xs]) => TEXT[name] ? TEXT[name](...xs, ...name === 'none' ? [edge] : []) : `${name === 'edge' ? edge : name}(${xs.join(', ')})`;

const waits = !!process.env.WAITS, count = { tests: 0, goals: 0, questions: 0 };
/** the goals of a rule as text */
function body(goals, edge) {
  const say = goal(edge);
  if (!waits) return goals.map(say);
  const asks = goals.filter(g => !TEXT[g[0]]), later = new Set(), names = g => g.slice(1).filter(x => typeof x === 'string');
  for (const g of asks) if (random(3) === 0 && names(g).length) {
    const v = pick(names(g));
    if (asks.some(h => h !== g && !later.has(h) && names(h).includes(v)) && ![...later].some(h => h.on && names(g).includes(h.on) && !asks.some(o => o !== g && !later.has(o) && names(o).includes(h.on)))) { g.on = v; later.add(g); count.goals++; }
  }
  const out = asks.map(g => g.on ? `freeze(${g.on}, ${say(g)})` : say(g));
  for (const g of goals.filter(g => TEXT[g[0]])) {
    const [, a, b] = g, test = say(g);
    count.tests++;
    out.splice(random(out.length + 1), 0, g[0] === 'or' ? test : pick([g[0] === '\\==' ? `dif(${a}, ${b})` : `when(ground(${a}-${b}), ${test})`, `when(( nonvar(${a}), nonvar(${b}) ), ${test})`, `freeze(${a}, freeze(${b}, ${test}))`]));
  }
  return out;
}
/** the rows: rounds over all rules until no set has grown */
function solve({ edges, rules, tabled }) {
  const sets = new Map([['edge', new Map(edges.map(e => [e.join(), e]))], ...tabled.map(p => [p, new Map()])]);
  const holds = (g, e) => { const [a, b] = [g[1], g[2]].map(x => typeof x === 'string' ? e[x] : x); return { '<': a < b, '\\==': a !== b, or: a === g[3] || b === g[3], next: b === (a + 1) % 2, none: !sets.get('edge').has([a, b].join()) }[g[0]]; };
  for (let grown = true; grown;) {
    grown = false;
    for (const { p, head, goals } of rules) {
      let envs = [{}];
      for (const g of goals) {
        if (TEXT[g[0]]) { envs = envs.filter(e => holds(g, e)); continue; }
        const next = [];
        for (const e of envs) for (const row of sets.get(g[0]).values()) {
          let f = e;
          for (const i of [0, 1]) { const x = g[i + 1], old = typeof x === 'string' ? f?.[x] : x; if (f && old === undefined) f = { ...f, [x]: row[i] }; else if (old !== row[i]) f = undefined; }
          if (f) next.push(f);
        }
        envs = next;
      }
      for (const e of envs) { const row = head.map(x => typeof x === 'string' ? e[x] : x), key = row.join(); if (!sets.get(p).has(key)) { sets.get(p).set(key, row); grown = true; } }
    }
  }
  return sets;
}

const engines = named.length ? named : ['mid', 'wasm', 'native'], options = [{}, { collect: 'stress' }, { first: 8 }, { heapTop: 'global' }, { index: false }];
const made = { programs: 0, questions: 0, rows: 0, empty: 0, errors: 0 }, until = performance.now() + Number(seconds) * 1000;
while (performance.now() < until) {
  const worlds = Array.from({ length: WORLDS }, (_, w) => program(w)), questions = [], texts = [];
  for (const [w, t] of worlds.entries()) {
    const { n, edge, edges, rules, tabled } = t, sets = solve(t), some = () => pick(tabled);
    texts.push(`:- table ${tabled.map(p => p + '/2').join(', ')}, broken${w}/1.\n:- dynamic(${edge}/2).\n${edges.map(e => `${edge}(${e.join(', ')}).`).join(' ')}
${tabled.map(p => rules.filter(r => r.p === p).map(({ head, goals }) => `${p}(${head.join(', ')}) :- ${body(goals, edge).join(', ')}.`).join('\n')).join('\n')}
broken${w}(X) :- ${some()}(X, _), burn.
broken${w}(X) :- broken${w}(Y), burn, ${some()}(Y, X), burn.
after_error${w}(N, G, X, Y, L) :- fill(N), ( catch(broken${w}(_), empty, true) -> true ; true ), fill(0), findall(X-Y, G, L).
while_read${w}(G, X, Y, L) :- findall(X-Y, ( G, abolish_all_tables, ( ${some()}(_, _) -> true ; true ) ), L).`);
    for (let k = 0; k < 5; k++) {
      const p = some(), [a, b] = [0, 1].map(() => random(4) ? undefined : random(n)), [x, y] = [a ?? 'X', b ?? 'Y'], same = a === undefined && b === undefined && random(6) === 0;
      const g = `${p}(${x}, ${same ? 'X' : y})`, way = pick(['pairs(', 'pairs(', `after_error${w}(${1 + random(9)}, `, `while_read${w}(`]);
      const not = waits && x === 'X' && random(3) === 0 ? random(n) : undefined;
      if (not !== undefined) count.questions++;
      questions.push([`${way}${not === undefined ? g : `( ${pick([`dif(X, ${not})`, `freeze(X, X \\== ${not})`])}, ${g} )`}, ${x}, ${same ? 'X' : y}, L${questions.length + 100})`, [...sets.get(p).values()].filter(r => (a === undefined || r[0] === a) && (b === undefined || r[1] === b) && (!same || r[0] === r[1]) && r[0] !== not).map(r => r.join('-')).sort()]);
    }
  }
  const text = `:- dynamic(fuel/1).\nfuel(0).
burn :- retract(fuel(N)), M is N - 1, assertz(fuel(M)), ( M =:= 0 -> throw(empty) ; true ).
fill(N) :- retract(fuel(_)), assertz(fuel(N)).
pairs(G, X, Y, L) :- findall(X-Y, G, L).\n${texts.join('\n')}\n`, engine = pick(engines), option = pick(options), compile = waits && engine === 'mid' && option.collect ? {} : option;       // too slow together
  const shown = `${engine} ${JSON.stringify(compile)}\n${text}?- ${questions.map(q => q[0]).join(', ')}.`;
  let answer;
  try {
    const opened = prolog.open(text, { engine, compile: { heapBytes: 1 << 20, storeBytes: 1 << 18, ...compile } });
    const all = opened.query(questions.map(q => q[0].replace(/\bX\b/g, `X${q[0].match(/L(\d+)\)$/)[1]}`).replace(/\bY\b/g, `Y${q[0].match(/L(\d+)\)$/)[1]}`)).join(', '));
    for (const a of all) { answer = a; break; }
  } catch (e) { console.log(`FAIL ${e.message}\n${shown}`); process.exit(1); }
  if (!answer) { console.log(`FAIL no answer\n${shown}`); process.exit(1); }
  questions.forEach(([q, want], k) => {
    const found = String(answer.text ?? answer).match(new RegExp(`L${k + 100} = (\\[[^\\]]*\\])`))?.[1].slice(1, -1).split(',').filter(Boolean).map(s => s.replace(/\s/g, '')).sort();
    if (JSON.stringify(found) !== JSON.stringify(want)) { console.log(`DIFFERENT ${q}\nfound ${JSON.stringify(found)}\nwant  ${JSON.stringify(want)}\n${shown}`); process.exit(1); }
    made.questions++; made.rows += want.length; if (!want.length) made.empty++; if (q.startsWith('after')) made.errors++;
  });
  made.programs++;
}
console.log(`seed ${seed}: no difference`, JSON.stringify(made), waits ? `waiting: ${JSON.stringify(count)}` : '');
