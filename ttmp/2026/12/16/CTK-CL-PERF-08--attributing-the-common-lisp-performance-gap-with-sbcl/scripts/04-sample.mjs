import { capture } from './04-probe.mjs';
import assert from 'node:assert/strict';

// Assign each sample to one leaf, with one surrounding machine action.
// The service's four STATS records delimit two blocks, one of them PING.
export function onReport(first) {
  assert(first===0 || first===2);
  let stop, boundary = -1;
  return () => {
    ++boundary;
    if (boundary===first) stop = capture();
    if (boundary!==first+1) return;
    const {nodes,samples,startTime,endTime} = stop();
    const parent = new Map(), counts = new Map(), frames = new Map();
    for (const {id,callFrame,children} of nodes) {
      const {functionName,url,lineNumber} = callFrame;
      const path = url.replace(/^.*\/(apps\/common-lisp|packages\/[^/]+)\//,'$1/');
      frames.set(id,[path,functionName,lineNumber+1]);
      for (const child of children ?? []) parent.set(child,id);
    }
    for (const id of samples) {
      const leaf = frames.get(id);
      assert(leaf);
      let action = '';
      for (let p = id; p !== undefined; p = parent.get(p)) {
        const [path,fn] = frames.get(p);
        if (path.endsWith('/machine.ts')) {action=fn; break;}
      }
      const key = JSON.stringify([...leaf,action]);
      counts.set(key,(counts.get(key) ?? 0)+1);
    }
    return {us:endTime-startTime,n:samples.length,
      rows:[...counts].map(([key,n])=>[...JSON.parse(key),n])};
  };
}
