import { cases } from '../../../../../../apps/scheme/test/chibi/cases.ts';
import { survey } from '../../../../../../apps/scheme/test/chibi/survey.ts';

const counts = () => ({ pass: 0, fail: 0, unsupported: 0, untested: 0 });
const total = counts();
const groups = new Map<string, typeof total>();
console.log('CASE id\tsection\tstatus\tdetail');
for (const item of cases()) {
  const { status, detail } = survey(item);
  const group = groups.get(item.section) ?? counts();
  group[status]++;
  total[status]++;
  groups.set(item.section, group);
  console.log('CASE ' + [item.id, item.section.split(' ')[0], status, detail || '-'].join('\t'));
}
console.log('TABLE | R7RS section | Pass | Fail | Unsupported | Untested | Total |');
console.log('TABLE |---|---:|---:|---:|---:|---:|');
groups.set('**Total**', total);
for (const [section, counts] of groups) {
  const values = Object.values(counts);
  console.log('TABLE | ' + [section, ...values, values.reduce((a, b) => a + b)].join(' | ') + ' |');
}
