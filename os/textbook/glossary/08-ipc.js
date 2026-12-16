// Chapter 8's terms. "message" and "server" are ordinary words that earlier chapters use in their ordinary sense
// (an error message, a server machine), so only their IPC uses count: the bare word as a bold definition, and
// phrases that can only mean the IPC sense.
module.exports = [
  ['inter-process communication', '[Ii]nter-process communication|IPC', { cs: true }],
  ['message', '^messages?$|messages? (?:passing|queues?)|(?:send|sends|sent|sending|receive|receives|received|post|posts|posted|typed|copies|copied|lifts|lowers) (?:an? |the |one |its |each |every )?messages?', { preface: true }],
  ['endpoint', 'endpoints?'],
  ['synchronous IPC', '[Ss]ynchronous IPC', { cs: true }],
  ['asynchronous IPC', '[Aa]synchronous IPC', { cs: true }],
  ['microkernel', 'microkernels?|µ-kernels?', { preface: true }],
  ['monolithic kernel', 'monolithic kernels?'],
  ['server', '^servers?$|(?:file|console|log|name|user-level) servers?|server process(?:es)?'],
  ['channel contract', 'channel contracts?'],
  ['ring buffer', 'ring buffers?'],
  ['zero-copy', 'zero-copy'],
];
