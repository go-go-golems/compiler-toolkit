import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { Session, printer } from '@go-go-golems/ctk-common-lisp';
import { nodeFiles } from '@go-go-golems/ctk-common-lisp/node-files';
import { systems } from '@go-go-golems/ctk-common-lisp/systems';

export function fixture(inputs, run) {
  const dir = mkdtempSync('/tmp/asdf-ctk-');
  const files = nodeFiles(dir);
  function world(test, revision = 'ctk-cl-017') {
    const session = new Session().readEval();
    let stop;
    session.debug(e => { stop = e.describe(); });
    session.output(chunk => process.stdout.write(chunk));
    const p = printer(session.world);
    const show = code => session.evaluate(code).map(w => p.print(w));
    try {
      const app = systems(session, files)
        .sources(...inputs.map(name => '/' + name)).artifacts('/cache/', revision);
      test({ app, session, show, dir });
    } catch (err) {
      if (stop) {
        console.log(stop.type, stop.frames.map(f => f.name).join(' <- ').slice(0, 500));
        console.log(JSON.stringify(stop.frames.slice(0, 2), (_, x) => typeof x === 'bigint' ? String(x) : x).slice(0, 750));
      }
      throw err;
    } finally { session.close(); }
  }
  try {
    for (const name of ['cl-asdf', ...inputs]) {
      const source = name === 'sample' ? new URL('sample', import.meta.url) : join(process.argv[2], name);
      cpSync(source, join(dir, name), { recursive: true });
    }
    run(world, dir, files);
  } finally {
    files.close();
    rmSync(dir, {recursive:true});
  }
}
