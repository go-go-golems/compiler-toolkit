// test_std_wasi.js — QuickJS's tests/test_std.js without the three tests a WASI command cannot run (ours): test_popen
// (popen), test_os (it starts with os.exec and makes a symbolic link) and test_os_exec (processes and pipes). The
// file is read, the calls of those three are removed, the rest is written next to it and imported, unchanged.
import * as std from "std";

const skipped = ["test_popen", "test_os", "test_os_exec"];
const src = std.loadFile("tests/test_std.js");
if (src === null) throw Error("cannot read tests/test_std.js");
let run = 0;
const out = src.split("\n").map(line => {
    const m = /^(test_\w+)\(\);\s*$/.exec(line);
    if (!m) return line;
    if (skipped.includes(m[1])) return "// skipped (WASI): " + line;
    run++;
    return line;
}).join("\n");
const f = std.open("tests/test_std_gen.js", "w");
f.puts(out);
f.close();
await import("./test_std_gen.js");
print("test_std_wasi: " + run + " tests run, " + skipped.length + " skipped");
