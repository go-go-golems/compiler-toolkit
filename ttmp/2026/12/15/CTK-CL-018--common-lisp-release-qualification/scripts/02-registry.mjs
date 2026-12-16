// Registration is independent of execution. Compare names, not just counts.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { Session } from '@go-go-golems/ctk-common-lisp';
import { registry } from '../../../14/CTK-CL-011--common-lisp-execution-and-interactive-evaluation/scripts/04-differential.mjs';
import { filesystem } from './01-archive.mjs';

// SET-SYNTAX-FROM-CHAR-TRAIT adds the implementation-defined character
// name (or an actual character) to its identifier. Compute both spellings
// from the generator inputs, retaining the original symbols for execution.
function readerKeys(s) {
  const prefix='SET-SYNTAX-FROM-CHAR-TRAIT-X-';
  const path=new URL('../sources/02-char-names.tsv',import.meta.url);
  const keys=new Map(), {world:w}=s;
  for (const line of readFileSync(path,'utf8').trimEnd().split('\n')) {
    const [n,suffix]=line.split('\t'), c=String.fromCodePoint(Number(n));
    const [word]=s.call(w.cl('CHAR-NAME'),w.heap.character(c));
    const name=prefix+(word===w.nil?c:w.heap.text(word));
    assert(!keys.has(name),name);
    keys.set(name,prefix+suffix);
  }
  return keys;
}

export function withRegistry(args, inspect, report=console.log) {
  const {previous} = registry(args);
  const files = filesystem(args[0],report);
  const s = new Session().files(files).readEval();
  try {
    const {world:w} = s, h=w.heap;
    s.onCompile(e=>console.log('COMPILE',e.input,e.output));
    s.debug(stop=>console.log('STOP',stop.describe().type,
      JSON.stringify(stop.frames().describe().slice(0,6).map(({name,file,start,end})=>[name,file,start,end]))));
    s.evaluate('(setf *default-pathname-defaults* #p"/")');
    // Start every profile at the counter used in the SplitMix64 known-answer
    // test. Explicit requests for a fresh state still call the normal seed source.
    s.evaluate('(setf *random-state* #S(random-state :counter 0))');
    report('RNG','SplitMix64',0);
    s.evaluate('(load "gclload1.lsp")');
    console.log('BOOT',s.describe().programs,h.describe().usedWords);
    s.evaluate('(in-package :cl-test)');
    assert.equal(s.evaluate('(cdr rt::*entries*)')[0],w.nil);
    s.evaluate('(load "gclload2.lsp")');
    // Each entry is retained by RT. Names with reader syntax, such as
    // SYMBOL-&, need no extra read or package-dependent printing.
    const entries = new Map(), raw=[], extra=[], reader=readerKeys(s);
    const [names] = s.evaluate("(mapcar #'rt::name (cdr rt::*entries*))");
    for (let p=names;p!==w.nil;p=h.get(p,1)) {
      const sym = h.get(p,0);
      const name = w.symbol(sym).name;
      const key=reader.get(name)??name;
      raw.push(name);
      if (!previous.has(key)) extra.push(name);
      assert(!entries.has(key),key);
      entries.set(key,sym);
    }
    assert.deepEqual(extra,['DISASSEMBLE.ERROR.3']);
    const common=[...entries.keys()].filter(key=>previous.has(key));
    assert.deepEqual(common,[...previous.keys()]);
    for (const id of reader.values()) assert(previous.has(id),id);
    const digest=ids=>createHash('sha256').update(ids.join('\n')).digest('hex');
    report('REGISTERED',entries.size,'SHARED',common.length,'BY-CHARACTER',reader.size,'EXTRA',JSON.stringify(extra));
    report('DIGEST-RAW',digest(raw),'DIGEST-COMMON',digest(common));
    s.debug(undefined);
    return inspect({s,previous,entries,extra});

  } finally { s.close(); files.close(); }
}
