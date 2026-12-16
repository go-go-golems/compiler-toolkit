import { Session,World,Heap } from '@go-go-golems/ctk-common-lisp';
import { KernelSession } from '../../../../../../apps/common-lisp/src/world/session.ts';
import { hashCode } from '../../../../../../apps/common-lisp/src/world/hashing.ts';
import { frame,unframe } from '../../../../../../apps/common-lisp/src/world/artifact.ts';
import assert from 'node:assert/strict';

const input = '(defpackage :sample (:use :cl)) (in-package :sample) (defclass c () ((x :accessor x :initform 1))) (defparameter *it* (make-instance (quote c))) (defun show () (incf (x *it*))) (show)';
const formats = [12,-17,'☃',Object.create(null),[true,null]];
assert.deepEqual(unframe('CTK-IMAGE/1',frame('CTK-IMAGE/1',formats)),[12,-17,'☃',{},[true,null]]);
let hash;
for (const Kind of [KernelSession,Session]) {
  let base;
  for (const stress of [false,true]) {
    const h = new Heap({ stress, verify:true });
    const w = new World(h), s = new Kind(w);
    const m = s.machine;
    const show = label => {
      const types = new Map();
      const attached = new Map();
      h.collect();
      const active = m.describe();
      for (const [id,{kind}] of h.table) types.set(kind,(types.get(kind) || 0)+1);
      for (const id of h.metadata.keys()) {
        const name = (w.packageObject(id) ? 'package' : w.readtables.tables.has(id) ? 'readtable' :
          m.programs.has(id) ? 'program' : s.streams.states.has(id) ? 'stream' :
          s.generics.functions.has(id) ? 'generic' : s.generics.methods.has(id) ? 'method' :
          s.classes.layouts.classes.has(id) ? 'class' : s.classes.layouts.versions.has(id) ? 'layout' :
          h.kind(id) === 'symbol' ? 'symbol' : h.kind(id) === 'record' && h.length(id) ? 'record:'+w.symbol(h.get(id,0)).name : h.kind(id));
        attached.set(name,(attached.get(name)||0)+1);
      }
      console.log(JSON.stringify({kind:Kind.name,label,stress,objects:h.describe().objects,...w.describe(),
        primitives:active.primitives,programs:active.programs,types:Object.fromEntries(types),attached:Object.fromEntries(attached),
        hostUninstalled:[...h.table].filter(([id,e]) => e.kind === 'closure' && h.get(id,0) < 0n && ![...m.installed.values()].includes(id)).length }));
    };
    show('initial');
    const labels = [...w.symbols.records.values()].map(x=>[x.home?.name,x.name]);
    const layout = [...h.table.values()].map(x=>[x.kind,x.length]);
    if (!base) base = [labels,layout];
    else console.log('same bootstrap order?',JSON.stringify(base)===JSON.stringify([labels,layout]));
    const key = w.intern('SAME-NAME');
    const next = hashCode(w,'EQ',key);
    if (hash !== undefined) console.log('same name, same EQ bucket hash?',hash===next);
    hash = next;
    if (Kind === Session) {
      s.evaluate(input);
      show('after user data');
    }
    s.close();
  }
}
