import assert from 'node:assert/strict';
import test from 'node:test';
import {elapsed} from './elapsed.ts';

test('concurrent sessions, notifications and receipts count each calendar instant once',()=>{
  const data = [
    {span:[0,10] as [number,number],calls:[{interval:{start:0,end:6,basis:'background notification'}}],
     summaries:[{receipt:{start:1,end:5}}]},
    {span:[3,12] as [number,number],calls:[{interval:{start:5,end:9,basis:'foreground command'}}]}
  ];
  assert.deepEqual(elapsed(data),{wall:12,test:9,writing:3});
  assert.deepEqual(elapsed(data,false),{wall:12,test:8,writing:4});
});

test('historical receipts outside session spans add no testing time',()=>{
  assert.deepEqual(elapsed([{span:[5,9],calls:[],summaries:[{receipt:{start:0,end:3}}]}]),
    {wall:4,test:0,writing:4});
});
