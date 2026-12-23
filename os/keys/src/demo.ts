import { exchange } from './index.ts';
for (const when of ['after', 'before'] as const) {
  const { events, ...result } = await exchange(when);
  console.log(JSON.stringify(result));
  console.log(events.map(e => e.method + '/' + e.phase).join(' '));
}
