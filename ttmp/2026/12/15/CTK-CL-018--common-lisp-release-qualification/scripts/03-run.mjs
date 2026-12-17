// One ordered RT invocation per eligible registered name, with no replacement
// for RT's evaluation or comparison predicates. This is an observation job.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { native } from '@go-go-golems/ctk-common-lisp';
import { nativeWindow } from '@go-go-golems/ctk-run/window';
import { withRegistry } from './02-registry.mjs';

// An optional study can install its own native backend and capture per-test
// counter deltas. Samples travel in the hashed CHAPTER record. The default
// invocation keeps the original RT evaluation and packed transcript format.
export function run([mode,selection,...args], {backend, sample}={}) {
  assert(['vm','native'].includes(mode));
  // hostd.tail returns at most 5000 lines or 1 MiB. Stream progress on
  // each call and return the same markers in one compressed line on success.
  const transcript=[], samples=[];
  function report(...fields) {
    const line=fields.join(' ');
    transcript.push(line+'\n');
    console.log(line);
  }
  withRegistry(args,({s,previous,entries})=>{
    const {world:w}=s, h=w.heap;
    const rt=w.package('REGRESSION-TEST');
    const run=rt.find('DO-TEST');
    const allowed=new Map();
    // Match the active LOAD context of doit.lsp. Use the live RT predicate
    // in this implementation, and preserve SBCL's separate disposition.
    s.evaluate("(mapc #'rt:rem-test '(load-pathname.1 load-truename.1))");
    s.evaluate('(setf *default-pathname-defaults* (truename #P"sandbox/"))');
    const [pending]=s.evaluate('(rt:pending-tests)');
    const active=new Set();
    for (let p=pending;p!==w.nil;p=h.get(p,1)) active.add(h.get(p,0));
    for (const [id,symbol] of entries) {
      const {state,chapter}=previous.get(id)??{state:'ctk-only',chapter:'environment'};
      if (state==='omitted-by-doit') {
        assert(!active.has(symbol),id);
        continue;
      }
      assert(active.has(symbol),id);
      if (selection==='all'||selection.split(',').includes(chapter)) {
        allowed.set(id,{symbol,chapter,state});
      }
    }
    assert.equal(active.size,entries.size-2);
    assert(allowed.size);
    report('PROFILE',mode,process.arch,process.version,selection,allowed.size);
    if (mode==='native') s.use(backend ?? native(nativeWindow));
    let out='',chapter,number=0,start,passed=0,entered=0;
    const digest=createHash('sha256'),failedHere=new Set();
    s.output(text=>{out+=text});
    function finish() {
      if (!chapter) return;
      const live=h.collect();
      h.verify();
      const end=s.describe();
      report('CHAPTER',JSON.stringify({chapter,number,passed,entered,
        samples:sample?samples.splice(0):undefined,
        programs:end.programs,linked:end.native.linked,released:end.native.released,liveBytes:end.native.liveBytes,
        peakKiB:process.resourceUsage().maxRSS,entries:end.native.entries-start.native.entries,
        instructions:end.instructions-start.instructions,calls:end.calls-start.calls,
        invocations:end.native.invocations-start.native.invocations,
        objects:live.objects,words:live.usedWords,allocations:live.allocations-start.heap.allocations}));
    }
    for (const [id,record] of allowed) {
      if (chapter!==record.chapter) {
        finish();
        ({chapter}=record);
        number=passed=entered=0;
        start=s.describe();
      }
      // START without a completed row identifies an interrupted evaluation.
      report('START',id);
      const before=s.describe().native;
      out='';
      let answer;
      try { answer=s.call(run,record.symbol); }
      catch (e) {
        report('ESCAPE',JSON.stringify({id,message:e.message,stack:e.stack}));
        throw e;
      }
      const after=s.describe().native;
      if (sample) samples.push([id,...sample(before,after)]);
      const calls=after.invocations-before.invocations;
      const selected=after.entries-before.entries;
      if (selected) report('NATIVE',selected);
      assert(answer.length===1 && (answer[0]===record.symbol||answer[0]===w.nil),id);
      const ok=answer[0]===record.symbol;
      if (calls) entered++;
      if (ok) passed++;
      else failedHere.add(record.symbol);
      number++;
      const row=[id,ok?'pass':'fail',calls,record.state];
      // A diagnostic includes the original form, expected packet and actual
      // packet. Retain all of it, without letting newlines imitate ledger rows.
      const line=JSON.stringify(ok?row:[...row,out]);
      digest.update(line+'\n');
      report('RESULT',line);
    }
    finish();
    const [remaining]=s.evaluate('(rt:pending-tests)');
    const failed=new Set();
    for (let p=remaining;p!==w.nil;p=h.get(p,1)) failed.add(h.get(p,0));
    for (const {symbol} of allowed.values()) assert.equal(failedHere.has(symbol),failed.has(symbol));
    report('END',active.size-failed.size,allowed.size,digest.digest('hex'));
  },report);
  const raw=Buffer.from(transcript.join(''));
  const packed=gzipSync(raw).toString('base64');
  assert(packed.length < (1<<20),'receipt larger than the remote log tail');
  console.log('LEDGER-GZIP',createHash('sha256').update(raw).digest('hex'),packed);
}

if (import.meta.main) run(process.argv.slice(2));
