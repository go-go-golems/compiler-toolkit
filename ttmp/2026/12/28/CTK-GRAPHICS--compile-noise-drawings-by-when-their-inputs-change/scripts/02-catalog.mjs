// From CTK root, pass the trusted F12-OS checkout. Never use untrusted JS.
import assert from "node:assert/strict";
import {readFileSync, writeFileSync} from "node:fs";
import {resolve} from "node:path";
import {drawing,changes} from "../../../../../../apps/js/src/drawing.ts";

const kit = resolve(process.argv[2], "book/kern/devloop");
const source = readFileSync(kit + "/host/noise-figures.js", "utf8");
const compiler = drawing(source);
const output = (name, data) => writeFileSync(
  new URL("../sources/" + name, import.meta.url), data);
console.log(compiler.stages().describe().map(x => x.name));
assert.equal(compiler.runs("plan"), 0);
const sites = compiler.get("sites");
assert.equal(compiler.runs("javascript"), 0);
assert.equal(new Set(sites.map(s => s.id)).size, sites.length);
output("sites.jsonl", sites.map(s => JSON.stringify({...s,inputs:changes(s)}) + "\n").join(""));
console.log("sites", sites.length);
for (const mode of ["static", "level", "none"])
  console.log(mode, sites.filter(s => s.reuse === mode).length);
const line = sites.find(s => s.args[0] === "D(ln(247, 34, 247, 86))");
assert.deepEqual(line.geometry, ["level"]);
assert.equal(line.reuse, "level");
assert(sites.some(s => s.id.startsWith("HEADS/clunk/") &&
    s.guards.includes("e > 0.03") && s.control.includes("level")));
for (const part of ["BODIES/glass/", "LEGS/dust/"])
  assert(sites.some(s => s.id.startsWith(part) &&
    s.geometry.includes("now") && s.geometry.includes("level")));
assert(sites.some(s => s.geometry.includes("delayedLevel")));

const js = compiler.get("javascript");
const load = s => Function("self", s + ";return self.Figures")({});
const [ref, compiled] = [source, js].map(load);
console.log("source bytes", Buffer.byteLength(source),
  "emitted bytes", Buffer.byteLength(js));
const groups = lib => [...lib.parts, lib.joints, {radioScale:lib.radioScale}];
const next = new Float64Array([0.03]);
new BigUint64Array(next.buffer)[0]++;
const poses = [
  [0,99,0,true], [0,99,1.125,false], [0.02,0,2.02,false],
  [0.03,0.28,2.3,false], [next[0],0.28,2.3,false],
  [1,0.14,2.16,false], [0.42,0.48,2.5,false],
  [0.5,0.55,2.57,false], [0.5,0.55,2.57,false], [0,99,0,true],
];
function record(part, [e,t,now,still]) {
  const effects = [];
  part({now, vib:still ? 0 : Math.cos(now * 137),
    lv(dt) { effects.push(["lv",dt]); return e * Math.abs(Math.cos((t-dt)*7)); },
    l(...a) { effects.push(["l",...a]); },
    s(...a) { effects.push(["s",...a]); },
    d(...a) { effects.push(["d",...a]); }},e,t,.28);
  return effects;
}
const context = (log = []) => new Proxy({log}, {
  get({log}, key) {
    if (key === "log") return log;
    if (key === "Path2D") return class { constructor() {return context();} };
    return (...a) => log.push([key, ...a.map(x => x?.log ?? x)]);
  },
  set({log},key,v) {log.push([key,v]);return true;},
});
const palette = {ink:"black",paper:"white",hot:"orange"};
const bands = [
  {k:1,lw:1,sy:1,x:0,y:800,col:palette},
  {k:.47,lw:1.17,sy:.83,x:-180,y:111,tolerance:.25,
    col:{ink:"navy",paper:"pink",hot:"lime"}},
];
function paint(lib, part, [e,t,now,still], band) {
  const log = [];
  const lv = dt => still ? 0 : e * Math.abs(Math.cos((t-dt)*7));
  part(lib.pen(context(log), {...band,e,now,still,lv}),e,t,.28);
  return log;
}
let count = 0, effects = 0, canvas = 0;
const tally = [];
for (const [g,parts] of groups(ref).entries()) {
  const alt = groups(compiled)[g];
  assert.deepEqual(Object.keys(alt),Object.keys(parts));
  for (const [name,part] of Object.entries(parts)) {
    count++;
    for (const pose of poses) {
      const got = record(alt[name],pose);
      assert.deepEqual(got,record(part,pose),name);
      if (name === "clunk") tally.push([pose[0],got.length]);
      effects += got.length;
      for (const band of bands) {
        const log = paint(compiled,alt[name],pose,band);
        assert.deepEqual(log,paint(ref,part,pose,band),name);
        canvas += log.length;
      }
    }
  }
}
console.log({count,poses:poses.length,effects,canvas});
assert.equal(tally[4][1]-tally[3][1],6);
console.log("threshold",tally.slice(3,5));

const clunk = () => record(compiled.parts[0].clunk,poses[7])
  .find(([m,a]) => m === "l" && a[0][0] === 247)[1];
const local = clunk();
assert.equal(local,clunk());
assert.equal(local.length,9);
const fixture = {site:line.id, level:.5, local,
  instances:[800,801].map(feet => ({
    feet, rows:[[1,0,0],[0,1,feet]],
    screen:local.map(([x,y]) => [x,y+feet]),
  }))};
assert.deepEqual(fixture.instances.map(x => [x.screen[0],x.screen.at(-1)]),
  [[[247,840.5],[247,892.5]],[[247,841.5],[247,893.5]]]);
output("clunk.json",JSON.stringify(fixture,null,2)+"\n");

let actions = 0;
function compare(name,...args) {
  const a = [], b = [];
  ref.scene[name](context(a), ...args);
  compiled.scene[name](context(b), ...args);
  assert(a.length > 0,name);
  assert.deepEqual(b,a,name);
  actions += a.length;
}
const col = palette;
// Scene inputs from F12-NOISE-PORT/scripts/draw-check.mjs.
const q = { al: 0.72, x: 82, y: 200, k: 0.38 };
const G = {
  W: 412,
  H: 284,
  x0: 31,
  x1: 341,
  yt: 36,
  yb: 226,
  y: [32],
  h: [172],
};
const balls = ["eye", "rings", "dots"].map((look, i) => ({
  x: 38 + 30 * i,
  y: 90 + 10 * i,
  R: 25,
  w: i + 0.4,
  look,
  ink: !!i,
  flat: i / 10,
}));
for (const still of [true, false]) {
  const t = 1.27;
  const dpr = still ? 1 : 1.25;
  for (const fluid of [true, false]) {
    compare("walls", G, dpr, 0.74, col, () => t, still, fluid);
    compare("contour", balls, dpr, fluid, col, G.W, G.H, t);
  }
  compare("trails", balls, [{ x: 27, y: 65, t: 1.14, r: 44 }], dpr, t, col);
  compare("pose", q, dpr, still ? 1 : 0.3, q.k, col, !still, 0.6, -1, 0.4);
  const mouth = [compiled.mouths.drip, q, G, still ? 1 : -1, 230];
  assert.deepEqual(compiled.scene.mouth(...mouth), ref.scene.mouth(...mouth));
  for (const mode of ["natural", "held", "loop"]) {
    const c = {
      d: 0.2,
      a: mode === "natural" ? 0 : 0.14,
      job: mode === "loop" ? "hums" : "snaps",
    };
    compare(
      "movement",
      290,
      90,
      dpr,
      col,
      c,
      2,
      mode === "natural",
      mode === "loop",
      35,
      179,
      !still,
      t,
      0.5,
      still,
      24,
      8,
      (s) => 24 + s * 28,
      (x) => (x - 24) / 28,
      (c, s) => Math.sin(s * 2),
    );
  }
}
console.log("Matched all six scene programs,", actions, "Canvas operations.");
