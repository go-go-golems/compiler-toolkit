// plan.js: the book's chapters, what each defines, and the page's description. Titles come from the plan document.
module.exports = {
  title: 'Building Logic Engines',
  search: 'An executable textbook that teaches how Prolog and Datalog engines work by building them. The reader steps through interactive figures, solves small puzzles, and tries programs in playgrounds beside the text. Plain black-on-white textbook layout with red accents. Also: logic programming course, unification, WAM, garbage collection, constraints, semi-naive evaluation, joins, tabling, magic sets, e-graphs.',
  hold: [],                                                 // chapters that exist as files but are not ready for the page yet
  parts: { 1: ['I', 'One meaning, two strategies'], 2: ['II', 'The Prolog machine'], 3: ['III', 'The Datalog engine'], 4: ['IV', 'Where the two meet'], 5: ['V', 'Current frontiers'] },
  chapters: [
    { n: 1, part: 1, title: 'What a logic engine computes', about: 'Facts, rules, the least model, and two directions of evaluation.' },
    { n: 2, part: 1, title: 'Terms and unification', about: 'Terms with unknowns, and making two of them equal.' },
    { n: 3, part: 1, title: 'Search as a machine', about: 'Resolution, choice points, the trail and backtracking.' },
    { n: 4, part: 1, title: 'Control: cut, negation and errors', about: 'Operations on the search itself, and a debugger.' },
    { n: 5, part: 1, title: 'The language surface', about: 'Reading, writing, built-ins and conformance tests.' },
    { n: 6, part: 2, title: 'Terms in memory', about: 'Tagged cells in one flat array.' },
    { n: 7, part: 2, title: 'Compiling unification', about: 'Instructions for a clause head that is known in advance.' },
    { n: 8, part: 2, title: 'Compiling control', about: 'Calls, environments, choice-point frames and last calls.' },
    { n: 9, part: 2, title: 'Finding clauses', about: 'Indexing, and programs that change themselves.' },
    { n: 10, part: 2, title: 'Reclaiming memory', about: 'Garbage collection next to backtracking.' },
    { n: 11, part: 2, title: 'Suspended goals and constraints', about: 'Goals that wait for a binding, and propagation.' },
    { n: 12, part: 3, title: 'Bottom-up evaluation', about: 'Rules as set operations, and semi-naive evaluation.' },
    { n: 13, part: 3, title: 'Joins', about: 'The order and the algorithm for a rule body.' },
    { n: 14, part: 3, title: 'Storing relations and running in parallel', about: 'Data structures that serve the chosen joins.' },
    { n: 15, part: 3, title: 'Negation, aggregation and lattices', about: 'Rules that depend on absence or on a total.' },
    { n: 16, part: 4, title: 'Tabling', about: 'Goal-directed search that remembers and finishes.' },
    { n: 17, part: 4, title: 'Demand', about: 'Bottom-up evaluation limited to the question.' },
    { n: 18, part: 4, title: 'Specialisation', about: 'Other machines, native code, compiled Datalog.' },
    { n: 19, part: 5, title: 'Incremental evaluation', about: 'Keeping answers right as facts come and go.' },
    { n: 20, part: 5, title: 'Equality', about: 'Terms and relations in one store.' },
  ],
};
