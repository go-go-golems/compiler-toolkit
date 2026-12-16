// glossary/06-scheduling.js — the terms Chapter 6 defines, in the order it defines them. Chapter 1 names preemption
// in passing ("which is called *preemption*"); the spelling skips that one use. The Preface's table names "loadable
// scheduling policies".
module.exports = [
  ['preemption', '(?<!called \\*)preempt(?:ion|ions|ive|ively|ed|s|ing)?'],
  ['time slice', 'time slices?'],
  ['scheduling policy', 'scheduling polic(?:y|ies)', { preface: true }],
  ['turnaround time', 'turnaround times?'],
  ['response time', 'response times?'],
  ['fairness', 'fairness'],
  ['round-robin', '[Rr]ound-robin', { cs: true }],
  ['quantum', 'quantum|quanta'],
  ['priority scheduling', 'priority scheduling'],
  ['multilevel feedback queue', 'multilevel feedback queues?|MLFQ'],
  ['lottery scheduling', 'lottery scheduling'],
  ['stride scheduling', 'stride scheduling'],
  ['watchdog', 'watchdogs?'],
];
