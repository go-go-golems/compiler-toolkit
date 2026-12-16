import { sqlite } from '@go-go-golems/ctk-common-lisp/node-sqlite';
import { verifyQueries, verifyImages } from '../../../../../../apps/common-lisp/test/sqlite.ts';

const graph = sqlite(process.argv[2]);
console.log('SQLite 3.54.1',process.arch,graph.stages().describe().map(s=>s.name));
const addon = graph.get('module');
console.log('Registered interface',addon.describe());
for (const native of [false,true]) {
  verifyQueries(addon,native);
  console.log(native ? 'native' : 'vm',
    'OK: rollback, NULL/empty/Unicode, nested rows under GC, stop, errors, THROW, RETURN-FROM, exact cleanup');
}
verifyImages(addon);
console.log('Images OK: refuse open handle, require registration, inert old handle, fresh query and close');
