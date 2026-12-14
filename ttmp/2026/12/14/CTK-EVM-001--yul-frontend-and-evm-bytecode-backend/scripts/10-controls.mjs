// Two tiny listing walks and four deliberate one-byte errors in copied images.
import assert from 'node:assert/strict';
import { evm } from '../../../../../../apps/evm/src/index.ts';
import { hex, observe, word } from './02-reference.mjs';
const [runner] = process.argv.slice(2);
for (const source of [
  '{ mstore(0, add(calldataload(0), 2)) return(0, 32) }',
  '{ mstore(0, not(3)) return(0,32) }'
]) {
  const g = evm.compiler(source,evm.baseline);
  for (const plan of [evm.baseline,evm.standard]) {
    g.set('plan',plan);
    const code = hex(g.get('bytecode'));
    console.log(source, plan.name, code);
    console.log(g.get('listing'));
    g.get('optimized').code.print();
    const got = observe(runner,code,word(40));
    console.log('run',JSON.stringify(got));
    assert.equal(got.observation.data,word(source.includes('not') ? ~3n : 42n));
  }
  console.log('runs',Object.fromEntries(['source','syntax','checked','ir','optimized','stack','layout','bytecode','listing'].map(k=>[k,g.runs(k)])));
}
const controls = [
  ['mstore(0,sub(calldataload(0),2)) return(0,32)','SUB',0x01,'data'],
  ['revert(0,0)','REVERT',0xf3,'outcome'],
  ['sstore(0,42) stop()','SSTORE',0x5d,'storage'],
  ['mstore(0,1) log1(0,32,7)','LOG1',0xa0,'topics'],
];
for (const [body,opcode,replacement,field] of controls) {
  const image = evm.compiler('{ '+body+' }').get('layout');
  const pc = image.lines.find(l=>l.ins?.name===opcode).offset;
  const copy = image.bytes.slice();
  copy[pc] = replacement;
  const sample = code => {
    const { observation,steps } = observe(runner,hex(code),word(40),false,field==='topics');
    return field==='topics' ? steps.find(s=>s.opName.startsWith('LOG')).opName : observation[field];
  };
  const good = sample(image.bytes);
  const bad = sample(copy);
  assert.notDeepEqual(bad,good);
  console.log('detected',opcode,field,JSON.stringify({good,bad}));
}
