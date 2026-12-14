// Reviewed, source-specific invariants for the twelve libyul inputs that expose
// compiler-dependent object layout in storage or as their return payload.
import assert from 'node:assert/strict';
import { hex, word } from './02-reference.mjs';

export function checkLayout(path, image, actual) {
  const { bytes, symbols } = image;
  const span = name => symbols.get(name);
  const storage = {};
  let data = '';
  function slot(key,x) { if (BigInt(x)!==0n) storage[word(key)] = word(x); }
  function section(name) {
    const { offset, size } = span(name);
    assert.ok(offset >= 0 && offset+size <= bytes.length);
    return bytes.slice(offset, offset+size);
  }
  switch (path) {
    case 'evmCodeTransform/literal_loop.yul': data=hex(section('deployed')); break;
    case 'objectCompiler/datacopy.yul':
    case 'objectCompiler/sourceLocations.yul': data=hex(section('sub')); break;
    case 'objectCompiler/datasize_code.yul': slot(0,section('sub').length); break;
    case 'objectCompiler/datasize_self.yul': slot(0,bytes.length); break;
    case 'objectCompiler/manySubObjects.yul':
      slot(0,bytes.length);
      for (let i=0;i<=0x10;i++) slot(i+1,section(i.toString(16)).length);
      break;
    case 'objectCompiler/subObjectAccess.yul':
      for (const [i,key] of ['A','B','B.C','B.E','B.C.D'].entries()) {
        slot(i*64,span(key).offset);
        slot(i*64+32,section(key).length);
      }
      data=word(0).repeat(10);
      break;
    case 'yulInterpreterTests/datacopy.yul':
      for (const [i,key] of ['main','sub'].entries()) {
        const {offset,size}=span(key), start=offset&15;
        slot(i,'0x'+hex(bytes.slice(start,start+(size&15))).padEnd(64,'0'));
      }
      break;
    case 'yulInterpreterTests/dataoffset.yul': slot(1,span('sub').offset); break;
    case 'yulInterpreterTests/datasize.yul': slot(0,bytes.length); slot(1,section('sub').length); break;
    case 'yulSyntaxTests/sizeLimits/combined_too_large_post_shanghai_pre_amsterdam.yul':
      slot(0,span('A_deployed').offset);
      slot(1,span('str').offset);
      break;
    case 'yulSyntaxTests/sizeLimits/runtime_code_size_too_large_pre_shanghai.yul':
      slot(0,span('A_deployed').offset);
      break;
    default: return false;
  }
  assert.deepEqual(actual, {outcome:'return',data,storage},path);
  return true;
}
