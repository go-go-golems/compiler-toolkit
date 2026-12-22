module.exports = [
  ['ONNX', 'ONNX(?! Runtime)', { cs: true, preface: true, chapter: 2 }],
  ['initializer', 'initializers?'],
  ['node', 'nodes?', { cs: true }],
  ['operator set', 'operator sets?'],
  ['buffer', '(?<!protocol )buffers?'],
  ['execution plan', 'execution plans?'],
  ['topological order', 'topological order|topologically|topological(?=\\s)'],
  ['alignment', 'alignment|aligned'],
  ['serialization', 'serializ(?:ation|es?|ed|ing)'],
  ['varint', 'varints?'],
  ['tolerance', 'tolerances?'],
];
