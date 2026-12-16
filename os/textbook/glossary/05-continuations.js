// glossary/05-continuations.js — the terms Chapter 5 defines, in the order it defines them. "thread" does not count in
// "thread of control" (Chapter 4's term) or in the earlier chapters' "another thread", "the whole thread" and "guest
// thread", which mean a host's thread in passing.
module.exports = [
  ['thread', '(?<!another |whole |guest )threads?(?! of control)'],
  ['context switch', 'context switch(?:es|ing)?'],
  ['green thread', 'green threads?'],
  ['stack ripping', 'stack ripping|stack-ripped'],
  ['continuation', 'continuations?', { preface: true }],
  ['continuation-passing style', '[Cc]ontinuation-passing style|CPS', { cs: true }],
  ['one-shot continuation', 'one-shot continuations?'],
  ['coroutine', 'coroutines?'],
  ['run queue', 'run queues?'],
  ['cooperative scheduling', 'cooperative scheduling|cooperatively scheduled'],
  ['Asyncify', 'Asyncify', { cs: true }],
  ['effect handler', 'effect handlers?'],
];
