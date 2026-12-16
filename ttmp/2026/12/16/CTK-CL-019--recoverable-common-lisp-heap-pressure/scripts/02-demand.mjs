import { backends, emit, withSession } from './session.mjs';
import { exercise } from './exercise.mjs';

// The stand-in for the emergency record is prepared before dispatch. The
// preflight error follows the normal constructor and supplies its own report.
const paths = [
  ['exact', 'ordinary'],
  ...['exact', 'parent', 'restart', 'callback', 'debug'].flatMap(mode =>
    ['prepared', 'preflight'].map(source => [mode, source])),
  ['decline', 'preflight'],
];

for (const backend of backends) for (const stress of [false, true]) {
  const { rows, summary } = withSession(backend, { stress }, ctx => exercise(ctx, backend, paths));
  for (const row of rows) emit('DEMAND', { backend, stress, ...row });
  emit('BOUND', { backend, stress, ...summary });
}
