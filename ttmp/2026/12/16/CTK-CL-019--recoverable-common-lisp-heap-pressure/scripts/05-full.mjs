import assert from 'node:assert/strict';
import { backends, emit, withSession } from './session.mjs';
import { exercise } from './exercise.mjs';

const paths = ['arena', 'rest', 'secondary'].flatMap(source =>
  ['exact', 'parent', 'restart', 'callback', 'debug', 'decline'].map(mode => [mode, source]));

for (const backend of backends) {
  const maxWords = withSession(backend, {}, ctx =>
    exercise(ctx, backend, [['restart', 'preflight']]).summary.heap.capacityWords);
  for (const stress of [false, true]) {
    // Without stress, do not collect at the handler markers. The driver
    // still collects to verify exact starting occupancy and at final release.
    const { rows, summary } = withSession(backend, { maxWords, stress }, ctx =>
      exercise(ctx, backend, paths, stress));
    assert.ok(summary.recoveryWords > 0);
    const recovered = rows.map(row => row.total - row.marks[1][1]);
    const high = Math.max(...rows.flatMap(row => row.marks.map(point => point[2])));
    assert.ok(high <= maxWords);
    for (const row of rows) emit('FULL', { backend, stress, ...row });
    emit('LIVE', { backend, stress, high, recoveryPeak: Math.max(...recovered), ...summary });
  }
}
