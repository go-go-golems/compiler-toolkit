// The terms Chapter 3 defines, in the order it defines them. Some spellings exclude uses in the Preface and
// Chapter 1 that name the term before it is defined without a pointer: the Preface's table names OS-1 "Loader" and
// counts "bytes copied (Chapter 3)"; Chapter 1 says "the bytes copied across the boundary", "builds capabilities on
// it" and "the kernel can handle and resume".
module.exports = [
  ['loader', 'loaders?', { preface: true }],
  ['linking', 'linking|linkers?'],
  ['application binary interface', 'application binary interfaces?|ABIs?', { cs: true }],
  ['copy-in', 'copy-in'],
  ['copy-out', 'copy-out'],
  ['byte copied', 'bytes? copied(?! across the boundary)', { preface: true }],
  ['file descriptor', 'file descriptors?'],
  ['ambient authority', 'ambient authority'],
  ['capability', 'capabilit(?:y|ies)(?! on it\\b)'],
  ['handle', 'handles?(?! (?:and|it|them|the|a|an|this|that|each|every)\\b)'],
  ['preopen', 'preopens?|preopened'],
  ['component model', 'component models?'],
  ['WIT', 'WIT', { cs: true }],
];
