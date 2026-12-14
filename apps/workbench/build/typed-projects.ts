import { readFileSync } from 'node:fs';
import { blankTypedProject } from '../src/typed/projects.ts';

const catalog = [
  {
    id: 'constants', fn: 'poly',
    about: 'Follow chained constants through the two occurrences of fold.',
    guide: 'In Lab, select the second fold. Propagation has exposed constant operands, including 3 × 3. Look for 9 in Decisions. Pin this step and disable the second fold. Four earlier passes can be reused. Run evaluates the source program, whose polynomial reduces to 14 times x plus 9.',
  },
  {
    id: 'strength', fn: 'meter',
    about: 'How a range proof changes division and remainder.',
    guide: 'Select strength. In meter the dividend is nonnegative. A shift and mask can replace the division and remainder. Switch to signed to see why both operations remain. For x = −5, signed division by 4 yields −1 while an arithmetic shift by two yields −2.',
  },
  {
    id: 'regalloc-lab', fn: 'mixer',
    about: 'Compare simultaneous live values with locals that survive calls.',
    guide: 'In Allocations, select mixer and inspect overlapping intervals. Switch to accum. Which intervals cross the call to step? Check the saved registers, frame and stack slots. Pin a step and try speed to see the effect of inlining.',
  },
];

export function gatherTyped() {
  return catalog.map(({ id, fn, about, guide }) => {
    const read = (name: string) => readFileSync(new URL(`../../typed/corpus/${id}/${name}`, import.meta.url), 'utf8');
    const manifest = read('project.json');
    const { title, group } = JSON.parse(manifest);
    const files = {
      'main.typed': read('main.typed'), 'project.json': manifest,
      'README.md': `# ${title}\n\n${guide}\n\nRun uses the Typed evaluator on one deterministic input per function. The RV32 listing is available in Output.\n`,
    };
    const spec = blankTypedProject(id);
    Object.assign(spec, { title, about, group, licence: 'MIT', focus: { file: 'main.typed', fn } });
    const size = { files: Object.keys(files).length, bytes: Object.values(files).reduce((n, t) => n + Buffer.byteLength(t), 0) };
    return { spec, size, files };
  });
}
