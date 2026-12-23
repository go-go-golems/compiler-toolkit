import { garden } from './index.ts';
const service = garden(5);
for (const source of ['cost remaining <=', 'cost remaining <', '0 0 ==']) {
  console.log(await service.install(source));
  const method = source === '0 0 ==' ? 'spend' : 'check';
  for (const cost of method === 'spend' ? [6, 4] : [4, 5, 6]) {
    const { version, allowed, remaining, accepted } = await service.request(method, cost);
    console.log({ version, cost, accepted, allowed, remaining });
  }
}
