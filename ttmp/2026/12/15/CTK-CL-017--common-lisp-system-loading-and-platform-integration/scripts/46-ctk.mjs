import { createInterface } from 'node:readline';
import { readFileSync, writeFileSync } from 'node:fs';
import { Session, restore, native, onEntry } from '@go-go-golems/ctk-common-lisp';
import { systems } from '@go-go-golems/ctk-common-lisp/systems';
import { nodeFiles } from '@go-go-golems/ctk-common-lisp/node-files';
import { nativeWindow } from '@go-go-golems/ctk-run/window';

const [mode, role, measurement, root] = process.argv.slice(2);
const timed = measurement === 'measure';
const cpu = () => {
  if (!timed) return 0;
  const {user,system} = process.cpuUsage();
  return user+system;
};
const files = nodeFiles(root);
const system = s => systems(s.readEval(), files).sources('/sample').artifacts('/cache/', 'ctk-cl-017');
let app;
const application = file => file === '46-protocol.lisp' || file.startsWith('/sample/');
function install(s) {
  if (mode === 'native') s.use(native(nativeWindow));
  if (mode === 'entry') s.use(onEntry(native(nativeWindow)));
  if (mode === 'functions') s.use(onEntry(native(nativeWindow)).when(e => e.id !== 0));
  if (mode === 'application') s.use(onEntry(native(nativeWindow)).when(e => e.id !== 0 && application(e.file)));
  if (mode === 'selected') {
    const target = native(nativeWindow);
    // Frontend spans survive both FASL and image relocation. Select the
    // application and driver only. Run ASDF and its dependencies on the VM.
    s.use({
      compile(graph, ...rest) {
        const file = graph.get('core').lambdas[0].body.span.file;
        if (application(file))
          return target.compile(graph, ...rest);
      },
    });
  }
  app = system(s);
  if (role === 'restore') app.resume();
}
const s = role === 'restore' ? restore(readFileSync('sample.core'), install) : new Session();
if (role !== 'restore') install(s);
const h = s.world.heap;
const batch = () => s.world.package('COMMON-LISP-USER').find('CTK-BATCH');
const step = () => s.world.package('SAMPLE').find('NEXT');
const text = src => h.text(s.evaluate(src)[0]);
const packet = str => console.log('PACKET '+str);
packet('READY '+process.version);
try {
  for await (const op of createInterface({input:process.stdin})) {
    const before = s.describe(), start = cpu();
    if (op === 'BOOT') {
      app.boot();
      s.evaluate(readFileSync('46-protocol.lisp','utf8'),'46-protocol.lisp');
      if (timed) s.evaluate('(setf *ctk-clock* t)');
      packet('BOOT '+(cpu()-start)+' '+text('(asdf:asdf-version)'));
      continue;
    }
    if (op === 'END') break;
    if (op === 'SAVE') {
      const bytes = s.image().entry('SAMPLE','NEXT').save();
      writeFileSync('sample.core',bytes);
      break;
    }
    let result = 0n;
    if (op === 'LOAD') app.load('sample');
    else if (op === 'STEP' && role === 'restore') result = h.integerValue(s.start()[0]);
    else result = h.integerValue((op === 'STEP' ? s.call(step()) : s.call(batch(), h.integer(BigInt(op))))[0]);
    const elapsed = cpu()-start;
    const after = s.describe();
    const actions = op === 'LOAD' ? text('(ctk-actions)') : '';
    const stats = {
      allocations:after.heap.allocations-before.heap.allocations,
      collections:after.heap.collections-before.heap.collections,
      used_words:after.heap.usedWords,
      native_entries:after.native.entries-before.native.entries,
      native_invocations:after.native.invocations-before.native.invocations,
      linked_before:before.native.linked,
      released:after.native.released,
      live_native_bytes:after.native.liveBytes,
      linked:after.native.linked,
      linked_bytes:after.native.bytes,
      instructions:after.instructions-before.instructions,
      programs:after.programs,
    };
    packet(op+' '+elapsed+' - '+result+actions+' '+JSON.stringify(stats));
  }
} finally {
  s.close();
  files.close();
  const { linked, released, liveBytes } = s.describe().native;
  if (linked !== released || liveBytes) throw Error('native mappings retained after close');
}
