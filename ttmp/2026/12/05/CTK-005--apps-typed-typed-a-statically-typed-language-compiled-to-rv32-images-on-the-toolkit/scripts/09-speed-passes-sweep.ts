// 09-speed-passes-sweep.ts (written by the speed-passes fork, diary log/02); was sweep.ts — every non-Candela corpus project through each speed pass alone, and through the speed pipeline's
// registered passes in order: tree invariants, programAgrees(r0, after), imageAgrees(after, image).
// usage: node --conditions=ctk-source sweep.ts <apps/typed dir> [alone|order|both] [count]
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
const dir = process.argv[2];
const mode = process.argv[3] ?? 'both';
const count = +(process.argv[4] ?? 20);
const { compile, readProject } = await import(join(dir, 'src/project.ts'));
const { programAgrees, imageAgrees } = await import(join(dir, 'src/check.ts'));
const { lower } = await import(join(dir, 'src/backend/index.ts'));
const { SPEED_PASSES } = await import(join(dir, 'src/passes/speed.ts'));
const { checkTrees } = await import(join(dir, 'src/passes/pass.ts'));
const projects = readdirSync(join(dir, 'corpus')).filter(n => n !== 'candela').sort();
const check = (label: string, r0: any, after: any) => {
  const probs: string[] = [];
  const t = checkTrees(after);
  if (t.length) probs.push(`trees: ${t.slice(0, 3).join('; ')}`);
  const p = programAgrees(r0, after, { count });
  if (p.failures.length) probs.push(`program: ${p.failures.slice(0, 2).join(' | ')}`);
  let img: any = null;
  try {
    img = lower(after).image;
  } catch (e) {
    probs.push(`lower: ${(e as Error).message.split('\n')[0]}`);
  }
  if (img) {
    const q = imageAgrees(after, img, { count });
    if (q.failures.length) probs.push(`image: ${q.failures.slice(0, 2).join(' | ')}`);
  }
  if (probs.length) console.log(`FAIL ${label}: ${probs.join(' || ')}`);
  return probs.length === 0;
};
let fails = 0;
const changedBy = new Map<string, number>();
if (mode === 'alone' || mode === 'both')
  for (const name of projects) {
    const r0 = compile(readProject(join(dir, 'corpus', name)));
    for (const p of SPEED_PASSES) {
      const m = r0.clone();
      let changed = false;
      try {
        changed = p.apply(m);
      } catch (e) {
        console.log(`THROW ${name} ${p.name}: ${(e as Error).stack?.split('\n').slice(0, 4).join(' / ')}`);
        fails++;
        continue;
      }
      if (changed) changedBy.set(p.name, (changedBy.get(p.name) ?? 0) + 1);
      if (!check(`${name} ${p.name}`, r0, m)) fails++;
    }
  }
if (mode === 'alone' || mode === 'both')
  console.log(`alone: ${projects.length} projects x ${SPEED_PASSES.length} passes, ${fails} failures; changed: ${[...changedBy].map(([k, v]) => `${k} ${v}`).join(', ')}`);
if (mode === 'order' || mode === 'both') {
  const { PASSES, PIPELINES, optimize } = await import(join(dir, 'src/passes/pipelines.ts'));
  const have = new Set(Object.keys(PASSES).length ? Object.keys(PASSES) : []);
  const reg = Array.isArray(PASSES) ? new Set(PASSES.map((p: any) => p.name)) : have;
  const mine = new Set(SPEED_PASSES.map((p: any) => p.name));
  const skip = new Set((process.env.SKIP ?? '').split(',').filter(Boolean));
  const full = (PIPELINES.speed as string[]).filter(n => reg.has(n) && !skip.has(n));
  const only = (PIPELINES.speed as string[]).filter(n => mine.has(n));
  for (const [label, list] of [['speed (registered)', full], ['speed (mine only)', only]] as const) {
    let f2 = 0;
    for (const name of projects) {
      const r0 = compile(readProject(join(dir, 'corpus', name)));
      try {
        const { module } = optimize(r0, list);
        if (!check(`${name} ${label}`, r0, module)) f2++;
      } catch (e) {
        console.log(`THROW ${name} ${label}: ${(e as Error).stack?.split('\n').slice(0, 4).join(' / ')}`);
        f2++;
      }
    }
    console.log(`${label}: [${list.join(' ')}] over ${projects.length} projects, ${f2} failures`);
  }
}
