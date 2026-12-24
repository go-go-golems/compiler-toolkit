// gpu.mjs — GLSL and WGSL, run for real. Every example circuit, at
// sixty settings, goes through a WebGL 2 fragment shader that
// writes H(s) into a 32-bit float texture, one point of the
// complex plane per pixel, and through a WebGPU compute shader,
// one copy of the circuit per invocation. What they write is read
// back and compared with the 64-bit WebAssembly of the same
// circuit. Diodes, transistors and tubes take part with their
// slopes where the circuit rests.
//
// Chrome's software adapters are enough. Playwright comes with the
// repository's textbooks, a browser for it does not:
//
//   npx playwright install chromium
//   npm run test:gpu -w apps/circuit
//
// CHROME names another browser than the one Playwright brings.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { knobsOf, portable, slopesOf } from '../src/engine.ts';
import { circuit } from './reference.ts';
import { EXAMPLES, settings } from './circuits.ts';

/** the middle, the ends, and points between them on a log scale */
function many(example, count) {
  const list = settings(example);
  for (let n = 1; list.length < count; n++)
    list.push(
      Object.fromEntries(
        Object.entries(example.knobs).map(([k, [, lo, hi]], i) => {
          const u = (n * [0.618, 0.755, 0.57, 0.82][i]) % 1;
          return [k, lo > 0 ? lo * (hi / lo) ** u : lo + u * (hi - lo)];
        })
      )
    );
  return list;
}

const jobs = Object.entries(EXAMPLES).map(([name, example]) => {
  const copies = many(example, 60).map((knobs) => {
    const c = circuit();
    c.V('in', '0', () => 0);
    const probe = example.build(c, knobs);
    const net = c.net();
    const { volts } = c.rest();
    const set = {
      ...knobsOf(net.parts),
      ...slopesOf(net.parts, volts),
    };
    return { probe, net, set };
  });
  const [{ net, probe }] = copies;
  const sets = copies.map((q) => q.set);
  return { name, probe, net: portable(net), sets };
});

/**
 * runs in the page; returns how far each target is off. 24 bits do
 * not reach far below the loudest setting, so nothing is compared
 * with less than a thousandth of the largest gain on the axis
 */
async function measure({ net, probe, sets }) {
  const CK = window.CircuitCompiler;
  const TAU = 2 * Math.PI;
  const [W, H, M] = [48, 40, 96];
  const opts = { probe: [probe] };

  // the gain at every setting along the frequency axis, in 64 bits
  const axis = CK.compiler({
    net, opts: { ...opts, axis: true }, plane: true,
  });
  const { shape } = axis.get('opt').kernel;
  const omega = Float32Array.from(
    { length: M },
    (_, i) => TAU * 20 * 1000 ** (i / (M - 1))
  );
  const along = new CK.Engine({ shape }, axis.get('points'));
  const gains = sets.map((q) => {
    const [[a, b]] = CK.respond(along, [q], {
      re: new Float64Array(M), im: Float64Array.from(omega),
    });
    return Array.from(a, (x, i) => Math.hypot(x, b[i]));
  });
  const loud = Math.max(...gains.flat());

  // the plane, by a fragment shader into a float texture
  const plane = CK.compiler({ net, opts, plane: true });
  const { kernel } = plane.get('opt');
  const glsl = plane.get('glsl');
  const exact = new CK.Engine(kernel, plane.get('points'));
  const gl = document.createElement('canvas').getContext('webgl2');
  gl.getExtension('EXT_color_buffer_float');
  const program = gl.createProgram();
  const add = (type, text) => {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, `#version 300 es\n${text}`);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
      throw new Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program, shader);
  };
  add(
    gl.VERTEX_SHADER,
    `void main() {
      float x = gl_VertexID == 1 ? 3.0 : -1.0;
      float y = gl_VertexID == 2 ? 3.0 : -1.0;
      gl_Position = vec4(x, y, 0, 1);
    }`
  );
  add(
    gl.FRAGMENT_SHADER,
    `precision highp float;
    precision highp sampler2D;
    uniform sampler2D points;
    out vec4 value;
    ${glsl.source}
    void main() {
      vec2 s = texelFetch(points, ivec2(gl_FragCoord.xy), 0).xy;
      value = vec4(H(s), 0, 1);
    }`
  );
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS))
    throw new Error(gl.getProgramInfoLog(program));
  const texture = (unit, data) => {
    const t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(
      gl.TEXTURE_2D, 0, gl.RGBA32F, W, H, 0, gl.RGBA, gl.FLOAT, data
    );
    for (const q of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
      gl.texParameteri(gl.TEXTURE_2D, q, gl.NEAREST);
    return t;
  };
  const re = new Float64Array(W * H);
  const im = new Float64Array(W * H);
  const points = new Float32Array(4 * W * H);
  for (let i = 0; i < W * H; i++) {
    const w = TAU * 20 * 1000 ** (Math.floor(i / W) / (H - 1));
    points[4 * i] = w * (((i % W) / (W - 1)) * 1.6 - 1.2);
    points[4 * i + 1] = w;
    re[i] = points[4 * i];
    im[i] = points[4 * i + 1];
  }
  texture(0, points);
  const target = texture(1, null);
  gl.bindFramebuffer(gl.FRAMEBUFFER, gl.createFramebuffer());
  gl.framebufferTexture2D(
    gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target, 0
  );
  gl.viewport(0, 0, W, H);
  gl.useProgram(program);
  gl.uniform1i(gl.getUniformLocation(program, 'points'), 0);
  const back = new Float32Array(4 * W * H);
  const off = [];
  for (const knobs of sets) {
    const K = CK.frontierValues(
      kernel, glsl.uniforms, knobs, plane.get('plan')
    );
    gl.uniform1fv(
      gl.getUniformLocation(program, 'K'),
      Float32Array.from(K.length ? K : [0])
    );
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.readPixels(0, 0, W, H, gl.RGBA, gl.FLOAT, back);
    const [[a, b]] = CK.respond(exact, [knobs], { re, im });
    a.forEach((x, i) => {
      const d = Math.hypot(back[4 * i] - x, back[4 * i + 1] - b[i]);
      off.push(d / Math.max(loud / 1000, Math.hypot(x, b[i])));
    });
  }
  off.sort((x, y) => x - y);

  // all settings at once along the frequency axis, by a compute
  // shader
  const wgsl = axis.get('wgsl');
  const knobs = Float32Array.from(
    sets.flatMap((q) =>
      wgsl.knobs.map((key, j) => q[key] ?? shape.knobs[j].value)
    )
  );
  const adapter = await navigator.gpu.requestAdapter();
  const d = await adapter.requestDevice();
  const pipeline = await d.createComputePipelineAsync({
    layout: 'auto',
    compute: {
      module: d.createShaderModule({ code: wgsl.source }),
      entryPoint: 'main',
    },
  });
  const U = GPUBufferUsage;
  const size = 4 * sets.length * M;
  const upload = (data) => {
    const usage = U.STORAGE | U.COPY_DST;
    const b = d.createBuffer({ size: data.byteLength, usage });
    d.queue.writeBuffer(b, 0, data);
    return b;
  };
  const power = d.createBuffer({
    size, usage: U.STORAGE | U.COPY_SRC,
  });
  const read = d.createBuffer({
    size, usage: U.MAP_READ | U.COPY_DST,
  });
  const e = d.createCommandEncoder();
  const pass = e.beginComputePass();
  pass.setPipeline(pipeline);
  pass.setBindGroup(
    0,
    d.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [upload(knobs), upload(omega), power].map(
        (buffer, binding) => ({ binding, resource: { buffer } })
      ),
    })
  );
  pass.dispatchWorkgroups(Math.ceil(sets.length / 64));
  pass.end();
  e.copyBufferToBuffer(power, 0, read, 0, size);
  d.queue.submit([e.finish()]);
  await read.mapAsync(GPUMapMode.READ);
  const pw = new Float32Array(read.getMappedRange());
  let far = 0;
  gains.forEach((want, n) => {
    const top = Math.max(loud / 1000, ...want);
    want.forEach((m, i) => {
      far = Math.max(
        far,
        Math.abs(Math.sqrt(pw[n * M + i]) - m) / top
      );
    });
  });
  return {
    glsl: off[Math.floor(off.length * 0.999)],
    glslMost: off.at(-1),
    points: off.length,
    wgsl: far,
    adapter: `${adapter.info.vendor} ${adapter.info.architecture}`,
  };
}

const bundle = readFileSync(
  new URL('../dist/circuit.cjs', import.meta.url),
  'utf8'
).replace(/<\/script/gi, '<\\/script');
// WebGPU needs a page from a host, and localhost is one
const server = createServer((_q, r) => {
  r.setHeader('content-type', 'text/html');
  r.end(`<!doctype html><script>${bundle}</script>`);
}).listen(0);
const browser = await chromium.launch({
  executablePath: process.env.CHROME,
  args: [
    '--no-sandbox',
    '--enable-unsafe-webgpu',
    '--use-webgpu-adapter=swiftshader',
    '--enable-unsafe-swiftshader',
  ],
});
const page = await browser.newPage();
await page.goto(`http://localhost:${server.address().port}/`);
let bad = 0;

for (const { name, ...job } of jobs) {
  const r = await page
    .evaluate(measure, job)
    .catch((e) => ({ error: e.message.slice(0, 400) }));
  const ok = r.glsl < 1e-3 && r.wgsl < 2e-4;
  const e = (x) => x.toExponential(1);
  if (!ok) bad++;
  console.log(
    ok ? 'ok  ' : 'FAIL',
    name.padEnd(46),
    r.error
      ?? `GLSL ${r.points} points: 99.9% within ${e(r.glsl)}, all `
        + `within ${e(r.glslMost)}; WGSL (${r.adapter}) within `
        + e(r.wgsl)
  );
}

await browser.close();
server.close();
console.log(bad ? `${bad} failed` : `all ${jobs.length} passed`);
process.exitCode = bad ? 1 : 0;
