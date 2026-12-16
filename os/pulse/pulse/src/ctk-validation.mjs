// Reusable CTK structural validation for any edges-based IR, independent of
// Pulse's op names, region policy, arithmetic and abstract interpreter.
export function acyclicTypedSSA(tk, {name='acyclic-typed-ssa', typeOf=v=>v.type}={}) {
    const cfg = tk.pass(`${name}-cfg`).run(fn => {
        const {rpo, retreating} = tk.std.depthFirst(fn);
        if (rpo.length !== fn.blocks.length || retreating.length) {
            throw new Error(`${name}: CFG must be a reachable DAG`);
        }
        for (const b of fn.blocks) {
            for (const e of b.terminator.edges) {
                if (e.args.length !== e.block.params.length || e.args.some((a,i)=>typeOf(a)!==typeOf(e.block.params[i]))) {
                    throw new Error(`${name}: invalid block signature`);
                }
            }
        }
    });
    return tk.seq(tk.std.verifySSA, cfg);
}
