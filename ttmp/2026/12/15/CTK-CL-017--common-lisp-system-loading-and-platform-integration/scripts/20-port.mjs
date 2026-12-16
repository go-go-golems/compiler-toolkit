import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { Session, printer } from '@go-go-golems/ctk-common-lisp';
import { nodeFiles } from '@go-go-golems/ctk-common-lisp/node-files';
import { asdfSource } from '../../../../../../apps/common-lisp/src/asdf.ts';

const dir = mkdtempSync('/tmp/asdf-ctk-');
const base = join(dir,'cl-asdf');
const fs = nodeFiles(dir);
const session = new Session().files(fs).readEval();
try {
  cpSync(join(process.argv[2],'cl-asdf'),base,{recursive:true});
  const read = file => readFileSync(join(base,file),'utf8');
  const script = read('make-asdf.sh');
  const parts = ['header_lisp','driver_lisp','defsystem_lisp'].flatMap(key =>
    script.match(new RegExp('^'+key+'="([^"]+)"','m'))[1].split(' '));
  const source = asdfSource(parts.map(read).join(''));
  let stop;
  session.debug(e => { stop=e.describe(); });
  session.output(chunk=>process.stdout.write(chunk));
  const p = printer(session.world);
  const show = code => session.evaluate(code).map(w=>p.print(w));
  cpSync(new URL('sample',import.meta.url),join(dir,'sample'),{recursive:true});
  try {
    session.evaluate(`(defvar ctk::*asdf-settings* '(("XDG_CACHE_HOME" . "/cache/") ("XDG_DATA_HOME" . "/data/") ("XDG_CONFIG_HOME" . "/config/")))
                      (pushnew :linux *features*) (pushnew :unix *features*)
                      (pushnew :asdf-unicode *features*) (pushnew (intern (machine-type) :keyword) *features*)
                      (setf *default-pathname-defaults* #P"/")`);
    session.evaluate(source,'asdf.lisp');
    session.evaluate('(in-package :cl-user)');
    console.log('ASDF',show('(values (asdf:asdf-version) (uiop:implementation-identifier) (namestring (uiop:getcwd)) *modules*)'));
    assert.deepEqual(show('(asdf:asdf-version)'),['"3.3.7.3"']);
    session.evaluate(`(asdf:initialize-source-registry
                         '(:source-registry (:directory #P"/sample/") :ignore-inherited-configuration))
                      (asdf:initialize-output-translations
                         '(:output-translations (t #P"/cache/") :ignore-inherited-configuration))`);
    console.log('Registry',show('(values (uiop:implementation-type) (namestring (uiop:xdg-cache-home)) )'));
    assert.deepEqual(show('(uiop:implementation-type)'),[':CTK',':CTK']);
    assert.deepEqual(show('(namestring (uiop:xdg-cache-home))'),['"/cache/"']);
    for (const n of ['asdf','uiop']) assert.deepEqual(show(`(asdf:system-version (asdf:registered-system "${n}"))`),['"3.3.7.3"']);
  } catch (err) {
    if (stop) {
      console.log(stop.type, stop.frames.map(f=>f.name).join(' <- ').slice(0,500));
      console.log(JSON.stringify(stop.frames.slice(0,2),(_,x)=>typeof x==='bigint' ? String(x) : x).slice(0,750));
    }
    for (const m of String(err).matchAll(/asdf\.lisp:(\d+)/g)) {
      const pos = Number(m[1]);
      console.log('line',source.slice(0,pos).split('\n').length,source.slice(Math.max(pos-75,0),pos+190));
    }
    throw err;
  }
} finally {
  session.close();
  fs.close();
  rmSync(dir,{recursive:true});
}
