// 12-v8-query.js — trace-repl cell (12-v8-trace-repl.sh): Allocate nodes per function in TurboFan's last graph, and the
// memory ops of project and advance with their bytecode sites and feedback
const v8 = a.variant("inplace");
const tfOps = n => q.run(v8.function(n).stages("turbofan").last().nodes({}).select("id", "op", "site", "attrs"), { maxRows: 1000 }).rows;
const short = n => tfOps(n).filter(r => /Store|Allocate|LoadElement|LoadField|CheckMaps|Float64Constant|TransitionElements/.test(r.op)).map(r => `${r.id} ${r.op} @${r.site ? r.site.offset + " " + r.site.text + " (" + r.site.feedback + ")" : "-"}`);
({ allocateNodes: Object.fromEntries(["advance", "addFields", "project", "run"].map(n => [n, tfOps(n).filter(r => /Allocate/.test(r.op)).length])), project: short("project"), advance: short("advance") })
