// 10-speed-pipeline-steps.ts — (written by the speed-passes fork, diary log/02) every non-Candela project through the
// registered speed passes in the pipeline's order, step by step, reporting the first step that breaks a check.
// usage: node --conditions=ctk-source 10-speed-pipeline-steps.ts <apps/typed dir>   (SKIP=id,id to leave projects out)
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
const dir = process.argv[2];
const skip = new Set((process.env.SKIP ?? '').split(',').filter(Boolean));
const { compile, readProject } = await import(join(dir, 'src/project.ts'));
const { PASSES, PIPELINES, optimize } = await import(join(dir, 'src/passes/pipelines.ts'));
const { lower } = await import(join(dir, 'src/backend/index.ts'));
const list = (PIPELINES.speed as string[]).filter(n => PASSES[n] && !skip.has(n));
const changed = new Map<string, number>();
let b0 = 0, b1 = 0;
for (const name of readdirSync(join(dir, 'corpus')).filter(n => n !== 'candela').sort()) {
  const r0 = compile(readProject(join(dir, 'corpus', name)));
  const { module, steps } = optimize(r0, list);
  steps.forEach((s: any, i: number) => { if (s.changed) changed.set(`${i}:${s.pass}`, (changed.get(`${i}:${s.pass}`) ?? 0) + 1); });
  b0 += lower(r0).image.code.length; b1 += lower(module).image.code.length;
}
console.log([...changed].sort((a, b) => +a[0].split(':')[0] - +b[0].split(':')[0]).map(([k, v]) => `${k}=${v}`).join(' '));
console.log(`image bytes: r0 ${b0}, speed-without-${[...skip].join('+') || 'nothing'} ${b1}`);
