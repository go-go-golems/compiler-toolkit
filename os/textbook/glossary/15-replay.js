// Chapter 15's terms, in the order the chapter defines them. Some spellings exclude earlier chapters' passing uses
// that name the idea before it is defined: Chapter 1's "without its tracing", Chapter 2's "a tracer's probes" and
// "returns to it for tracing", and Chapter 2's table row "checkpointing a running guest".
module.exports = [
  ['probe', '(?<!tracer.s )probes?(?! effects?)'],
  ['tracing', '(?<!its |for )tracing'],
  ['probe effect', 'probe effects?'],
  ['sampling', 'sampling'],
  ['deterministic execution', 'deterministic execution'],
  ['record and replay', 'record(?: and |-and-|/)replay'],
  ['replay log', 'replay logs?'],
  ['time-travel debugging', 'time-travel debugg(?:ing|ers?)'],
  ['checkpoint', 'checkpoints?|checkpointed'],
];
