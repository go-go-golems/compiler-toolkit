import { readFileSync } from 'node:fs';
import { hm } from './index.ts';

try {
  const [file,stage = 'run'] = process.argv.slice(2);
  if (!file) throw Error('usage: hm FILE|- [run|type|syntax|resolved|inferred|schemes|core|instances|closures]');
  const g = hm.compiler(readFileSync(file === '-' ? 0 : file, 'utf8'));
  if (stage === 'type') console.log(hm.display(g.get('schemes').result));
  else if (stage === 'run') console.log(JSON.stringify(hm.run(g.get('closures'))));
  else {
    const output = g.stages().filter(s => !!s.label && s.name === stage).map(s => s.get());
    if (!output.length) throw Error('unknown output ' + stage);
    console.log(JSON.stringify(output[0],null,2));
  }
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
}
