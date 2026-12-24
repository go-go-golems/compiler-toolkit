export const KERNELS: Record<string, string> = {
  onepole: `let cutoff = 800;   // @knob 20 .. 20000
let v = 0;
function tick(x) { 'use kernel';
  const a = 1 - Math.exp(-2 * Math.PI * cutoff / FS);
  v += a * (x - v);
  return v;
}`,
  ladder: `let cutoff = 900;   // @knob 30 .. 12000
let peak = 2.5;     // @knob 0 .. 4
let drive = 1;      // @knob 0.1 .. 8
const z = [0, 0, 0, 0];
function soft(x) { 'use kernel'; return Math.tanh(x); }
function tick(x) { 'use kernel';
  const g = 1 - Math.exp(-2 * Math.PI * cutoff / FS);
  let u = soft(drive * x - peak * z[3]);
  for (let i = 0; i < 4; i++) {
    z[i] += g * (u - soft(z[i]));
    u = z[i];
  }
  return z[3];
}`,
  voice: `let attack = 0.003;   // @knob 0.0004 .. 1
let release = 0.07;  // @knob 0.005 .. 2
let glide = 0.004;   // @knob 0.0005 .. 0.5
let shape = 0;       // @knob 0 .. 2
let e = 0, v = 0, ph = 0, tri = 0, hp = 0, last = 0;
function blep(t, d) { 'use kernel';
  if (t < d) { const u = t / d; return u + u - u * u - 1; }
  if (t > 1 - d) { const u = (t - 1) / d; return u * u + u + u + 1; }
  return 0;
}
function tick(pitch, gate) { 'use kernel';
  v += (pitch - v) * (1 - Math.exp(-1 / (glide * FS)));
  if (gate > 0.5) e += (1 - e) * (1 - Math.exp(-1 / (attack * FS)));
  else e -= e * (1 - Math.exp(-1 / (release * FS)));
  const d = 110 * 2 ** v / FS;
  ph += d;
  if (ph >= 1) ph -= 1;
  const half = ph + 0.5 >= 1 ? ph - 0.5 : ph + 0.5;
  const sq = (ph < 0.5 ? 1 : -1) + blep(ph, d) - blep(half, d);
  tri += 4 * d * sq - tri * 0.0005;
  const o = shape < 0.5 ? 2 * ph - 1 - blep(ph, d)
    : shape < 1.5 ? 0.7 * sq : tri;
  const x = (o + 0.5) * e;
  hp = Math.exp(-1 / (0.02 * FS)) * (hp + x - last);
  last = x;
  return [hp, v, e];
}`,
  functions: `let k = 0.7;   // @knob -3 .. 3
const TABLE = [0.5, -0.25, 0.125];
let n = 0;
function tick(x) { 'use kernel';
  n = (n + 1) % 5;
  let s = 0;
  for (let i = 0; i < TABLE.length; i++)
    s += TABLE[i] * Math.cos(i * x);
  const y = Math.sqrt(Math.abs(x)) + Math.log(1 + x * x)
    + Math.min(x, k, 0.2) - Math.max(-x, k)
    + Math.floor(3 * x) - Math.sign(x) + 2 ** (k * x);
  return n > 2 && !(x < 0) || k === 0
    ? s + y
    : s - Math.sin(40 * x) + Math.atanh(0.9 * Math.sin(x))
      + Math.round(2 * x);
}`,
};

const kernel = (body: string, before = '') =>
  `${before}function tick(x) { 'use kernel'; ${body} }`;

const COUNT = `let n = 0;
function next() { 'use kernel'; n += 1; return n; }
function twice() { 'use kernel'; if (n > 2) return next();
  return next() + next(); }
`;

/**
 * places where arithmetic on straight lines could leave JavaScript:
 * a name, a kernel of one input, and inputs to run it on
 */
export const CORNERS: Record<string, [string, number[]]> = {
  'a call that writes state, under an if': [
    kernel('if (x > 0) return next(); return n;', COUNT),
    [-1, 1, 1, -1, 1],
  ],
  'a call that writes state, after a return': [
    kernel('if (x < 0) return -1; return next();', COUNT),
    [1, -1, -1, 1],
  ],
  'a call that writes state, in one arm of ?:': [
    kernel('return x > 0 ? next() : n - 0.5;', COUNT),
    [-1, 1, -1, 1],
  ],
  'a call that writes state, right of && and ||': [
    kernel(
      'if (x > 0 && next() > 1 || x < -1 && next() > 0) return n;'
        + ' return -n;',
      COUNT
    ),
    [-1, 1, 1, -2, 0, -2],
  ],
  'calls in calls': [
    kernel('if (x > 0) return twice(); return n;', COUNT),
    [-1, 1, -1, 1, 1, -1, 1],
  ],
  'a helper returning its own local array shadowing state': [
    kernel(
      'z[0] += x; const a = local(); a[0] += x; return a[0] + z[0];',
      'const z = [0];\n'
        + "function local() { 'use kernel'; const z = [1]; return z; }\n"
    ),
    [2, -1],
  ],
  'the remainder of a tenth': [
    kernel('return x % 0.1;'),
    [1, 0.35, -0.7, 5.3, -1, 1e9 + 0.05, 0.1, 0.09],
  ],
  'the remainder of 3': [
    kernel('return x % 3;'),
    [14.999999999999998, 15, -14.999999999999998, 7.5, -8, 2, 1e15],
  ],
  'the remainder of an input': [
    kernel('return 100 % x + 7.7 % x;'),
    [0.3, -0.7, 1 / 3, 11, 1e-6],
  ],
  'a negative number to whole powers': [
    kernel('return x ** -1 + x ** 7 + x ** 0 + x ** -12;'),
    [-2, -0.5, 1.5, 3],
  ],
  'powers with a fraction': [
    kernel('return x ** 0.5 + Math.pow(x, 1.5) + x ** (2 / 3);'),
    [4, 0, 2.5, -1],
  ],
  'powers of an input to an input': [
    kernel('return x ** x + 0 ** x + 2 ** x;'),
    [0.5, 3, 2],
  ],
  'negative numbers to an input': [
    kernel('return (-2) ** x + (-3) ** (x + 1);'),
    [2, 3, -3, 0, 0.5],
  ],
};

export const REFUSED: Record<string, [string, string]> = {
  'a second name for an array': [
    kernel('const a = [0]; const b = a; b[0] = x; return a[0];'),
    'second name for `a`',
  ],
  'a second name for state': [
    kernel('const b = z; b[0] += x; return z[0];', 'const z = [0];\n'),
    'second name for `z`',
  ],
  'a global array written only through a helper result': [
    kernel(
      'const b = all(); b[0] = x; return z[0];',
      'const z = [0];\n'
        + "function all() { 'use kernel'; return z; }\n"
    ),
    'return its elements',
  ],
  'state handed out by a helper': [
    kernel(
      'z[1] = x; const b = all(); z[0] = x; return b[0];',
      'const z = [0, 0];\n'
        + "function all() { 'use kernel'; return z; }\n"
    ),
    'return its elements',
  ],
  while: [
    'let v = 0;\n'
      + "function tick(x) { 'use kernel'; while (v < x) v += 1; "
      + 'return v; }',
    'deadline',
  ],
  host: [
    'function f(x) { return x; }\n'
      + "function tick(x) { 'use kernel'; return f(x); }",
    "no 'use kernel'",
  ],
  random: [
    `function tick(x) { 'use kernel'; return x * Math.random(); }`,
    'noise in as an input',
  ],
  knob: [
    'let gain = 2;\n'
      + "function tick(x) { 'use kernel'; return gain * x; }",
    '@knob lo .. hi',
  ],
  index: [
    'const z = [0, 0];\n'
      + "function tick(x) { 'use kernel'; return "
      + 'z[Math.floor(x)]; }',
    'known when compiling',
  ],
  recursion: [
    `function tick(x) { 'use kernel'; return tick(x); }`,
    'cannot call themselves',
  ],
};
