// Same request protocol as 02-ctk.mjs. Each process owns exactly one link.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { begin, compile, count, end, layout, pack, total } from './60-region.mjs';

const [mode, trial] = process.argv.slice(2);
assert(['whole','query'].includes(mode));
const checking = trial === 'check', setup_ns = {};
const write = text => process.stdout.write(text + '\n');
const emit = (op, msg) => write(op + ' ' + JSON.stringify(msg));
function phase(name, build) {
  if (checking) return build();
  const start = process.hrtime.bigint();
  const result = build();
  setup_ns[name] = Number(process.hrtime.bigint() - start);
  return result;
}

const input = phase('read', () => readFileSync('impact.json'));
const digest = phase('hash', () => createHash('sha256').update(input).digest('hex'));
const graph = phase('parse', () => JSON.parse(input));
const [l, data] = phase('convert', () => {
  const shape = layout(graph.names.length, graph.edges.length);
  const frame = new BigInt64Array(shape.words);
  pack(shape, frame, graph);
  return [shape, frame];
});
const immutable = () => data.subarray(l.imports.starts.base, l.pending.base);
// Compare the actual row order against Lisp's prepend semantics once per load.
function inspect(graph) {
  for (const [rows, direction] of [[l.imports, 0], [l.consumers, 1]]) {
    const expected = graph.names.map(() => []);
    for (const edge of graph.edges) expected[edge[direction]].unshift(BigInt(edge[1 - direction]));
    assert.equal(data[rows.starts.base], 0n);
    for (const [i, values] of expected.entries()) {
      const from = rows.targets.base + Number(data[rows.starts.base + i]);
      const to = rows.targets.base + Number(data[rows.starts.base + i + 1]);
      assert.deepEqual(Array.from(data.subarray(from, to)), values);
    }
  }
  return immutable().slice();
}
let snapshot = checking && inspect(graph);
const code = compile(l, phase);
let invocations = 0;
function invoke(limit) {
  data[end] = BigInt(limit);
  code.invoke(0, data);
  invocations++;
}

function run(first, limit, byQuery) {
  const n = Number(data[count]);
  assert(Number.isInteger(first) && first >= 0 && first < limit && limit <= n);
  data[begin] = BigInt(first);
  data[total] = 0n;
  if (byQuery) {
    for (let until = first + 1; until <= limit; until++) invoke(until);
  } else {
    invoke(limit);
  }
  assert.equal(data[begin], BigInt(limit));
  if (checking) {
    assert.equal(data[count], BigInt(n));
    assert.deepEqual(immutable(), snapshot);
  }
  return data[total].toString();
}
function members(mask) {
  const ids = [];
  for (let i = 0; i < Number(data[count]); i++) {
    const bit = data[mask.base + i];
    assert(bit === 0n || bit === 1n);
    if (bit) ids.push(i);
  }
  return ids;
}

try {
  emit('READY', { version: process.version, arch: process.arch, input: digest, words: l.words,
    code_bytes: code.bytes, linked: 1, ...(!checking && { setup_ns }) });
  let cached;
  for await (const line of createInterface({ input: process.stdin })) {
    if (line === 'END') break;
    if (line === 'STATS') {
      // No Lisp interpreter participates. The existing client tests the
      // instruction counter OR physical invocations for a service request.
      emit('STATS', { instructions: 0, native: { linked: 1, invocations, liveBytes: code.bytes },
        ...(!checking && { cpu: process.cpuUsage(), memory: process.memoryUsage() }) });
      continue;
    }
    if (checking && line === 'RELOAD') {
      const replacement = JSON.parse(readFileSync('impact.json'));
      pack(l, data, replacement);
      snapshot = inspect(replacement);
      cached = undefined;
      write('LOADED ' + data[count]);
      continue;
    }
    if (checking && line === 'QUEUE') {
      const size = members(l.backward).length;
      write('QUEUE ' + data.subarray(l.pending.base, l.pending.base + size).join(' '));
      continue;
    }
    const [op, raw] = line.split(' ');
    if (op === 'PING') {
      assert.equal(typeof cached, 'string');
      write(cached);
    } else if (op === 'SWEEP') {
      cached = run(0, Number(data[count]), mode === 'query');
      write(cached);
    } else {
      assert(op === 'FULL' || op === 'REPORT');
      const id = Number(raw);
      const value = run(id, id + 1, false);
      if (op === 'FULL') write('(('+members(l.backward).join(' ')+') ('+members(l.forward).join(' ')+'))');
      else write(value);
    }
  }
} finally {
  code.close();
}
if (checking) assert.throws(() => code.invoke(0, data), /closed/);
emit('END', { linked: 1, released: 1, liveBytes: 0, invocations });
