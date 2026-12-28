// Direct front ends for the two map templates. Full language validation stays with the reference tools.
import { kernel } from './ir.ts';
import type { Shader, Word } from './ir.ts';

const tokens = /\/\/[^\n]*|\s+|0[xX][\da-fA-F]+u?|\d+u?|[a-zA-Z_]\w*|<<|>>|./g;
const header = {
  glsl: `#version 450
    layout(local_size_x=8) in;
    layout(set=0,binding=0,std430) readonly buffer Src { uint data[]; } src;
    layout(set=0,binding=1,std430) writeonly buffer Dst { uint data[]; } dst;
    void main(){ uint i=gl_GlobalInvocationID.x;`,
  wgsl: `@group(0) @binding(0) var<storage,read> src:array<u32>;
    @group(0) @binding(1) var<storage,read_write> dst:array<u32>;
    @compute @workgroup_size(8,1,1)
    fn main(@builtin(global_invocation_id) gid:vec3<u32>){ let i=gid.x;`,
};
function scan(source: string) {
  return [...source.matchAll(tokens)].filter((m) => !/^\s|^\/\//.test(m[0]));
}
const op = new Map([
  ['|', ['or', 1]],
  ['^', ['xor', 2]],
  ['&', ['and', 3]],
  ['<<', ['shl', 4]],
  ['>>', ['shr', 4]],
  ['+', ['add', 5]],
  ['*', ['mul', 6]],
] as const);

/** Parse the fixed header, sequential u32 definitions, and one indexed assignment. */
export function readSource(source: string, language: 'glsl' | 'wgsl'): Shader {
  const ts = scan(source);
  let j = 0;
  const peek = () => ts[j]?.[0] ?? '';
  const pos = () => language + '@' + (ts[j]?.index ?? source.length);
  function fail(message: string): never {
    throw new Error(pos() + ': ' + message + ', got ' + (peek() || 'EOF'));
  }
  function eat(pattern: string) {
    for (const t of scan(pattern)) {
      if (peek() !== t[0]) fail('expected ' + t[0]);
      j++;
    }
  }
  eat(header[language]);
  return kernel((b, i, x) => {
    const vars = new Map<string, Word>([['i', i]]);
    function atom(): Word {
      const token = peek();
      if (token === '(') {
        j++;
        const v = expression(1);
        eat(')');
        return v;
      }
      if (token === 'src') {
        eat(language === 'glsl' ? 'src.data[i]' : 'src[i]');
        return x;
      }
      if (/^(?:0|[1-9]\d*|0[xX][\da-fA-F]+)u$/.test(token)) {
        const n = Number(token.slice(0, -1));
        if (n > 0xffffffff) fail('u32 literal out of range');
        b.loc(pos(), token);
        j++;
        return b.const(n);
      }
      const v = vars.get(token);
      if (!v) fail('expected local name, input[i] or unsigned literal');
      j++;
      return v;
    }
    function expression(min: number): Word {
      let lhs = atom();
      for (;;) {
        const token = peek();
        const kind = op.get(token as Parameters<typeof op.get>[0]);
        if (!kind || kind[1] < min) return lhs;
        const location = pos();
        j++;
        const rhs = expression(kind[1] + 1);
        b.loc(location, token);
        lhs = b[kind[0]](lhs, rhs);
      }
    }
    const decl = language === 'glsl' ? 'uint' : 'let';
    while (peek() === decl) {
      j++;
      const name = peek();
      if (!/^[a-zA-Z_]\w*$/.test(name) || vars.has(name) || ['gid', 'src', 'dst', decl].includes(name))
        fail('expected a fresh identifier');
      j++;
      eat('=');
      vars.set(name, expression(1));
      eat(';');
    }
    eat(language === 'glsl' ? 'dst.data[i]=' : 'dst[i]=');
    const value = expression(1);
    eat(';}');
    if (peek()) fail('unexpected trailing tokens');
    return value;
  });
}
