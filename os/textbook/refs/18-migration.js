// refs/18-migration.js — the sources Chapter 18 links (mvvm24 is Chapter 16's; nakata26, wasmfx23 and stackswitching
// are reused from Chapters 5 and 15).
module.exports = {
  termite06: { kind: 'paper', title: 'Concurrency Oriented Programming in Termite Scheme', authors: 'Guillaume Germain, Marc Feeley and Stefan Monnier', year: '2006',
    about: 'Erlang-style processes in Scheme on Gambit, whose closures and continuations serialize to machine-independent bytes; migration is capturing a continuation and invoking it on another node; ports become processes, so a resource travels as a pid.',
    links: [['https://www.cs.tufts.edu/~nr/cs257/archive/marc-feeley/09-germain.pdf', 'Scheme Workshop 2006 (PDF)']] },
  cloudhaskell11: { kind: 'paper', title: 'Towards Haskell in the Cloud', authors: 'Jeff Epstein, Andrew P. Black and Simon Peyton Jones', year: '2011',
    about: 'Cloud Haskell: Erlang-style processes in Haskell, and serializable closures built from static values, code labels that mean the same on every node running the same executable, and environments encoded as bytes.',
    links: [['https://doi.org/10.1145/2034675.2034690', 'Haskell Symposium 2011'], ['https://www.microsoft.com/en-us/research/wp-content/uploads/2016/07/remote.pdf', 'PDF']] },
  unison: { kind: 'docs', title: 'The Big Idea', authors: 'Unison Computing', year: '2026',
    about: 'Each Unison definition is identified by a hash of its syntax tree; names are metadata; code moves between machines by hash, and a recipient requests the definitions it is missing.',
    links: [['https://www.unison-lang.org/docs/the-big-idea/', 'unison-lang.org']] },
  feeley15: { kind: 'paper', title: 'Compiling for Multi-Language Task Migration', authors: 'Marc Feeley', year: '2015',
    about: 'A Scheme compiler for JavaScript, PHP, Python, Ruby and Java, built on a virtual machine design, that serializes continuations so that a running task can move between programs in different host languages.',
    links: [['https://doi.org/10.1145/2816707.2816713', 'DLS 2015'], ['https://2015.splashcon.org/details/dls2015/14/Compiling-for-Multi-Language-Task-Migration', 'abstract']] },
  fujii24: { kind: 'paper', title: 'Stateful VM Migration Among Heterogeneous WebAssembly Runtimes for Efficient Edge-cloud Collaborations', authors: 'Daigo Fujii, Katsuya Matsubara and Yuki Nakata', year: '2024',
    about: 'Migration of running WebAssembly applications between different interpreter runtimes by converting each runtime’s execution state (program counter, value stack, memory, globals) into another’s.',
    links: [['https://doi.org/10.1145/3642968.3654816', 'EdgeSys 2024'], ['https://speakerdeck.com/chikuwait/beyond-portability-live-migration-for-evolving-webassembly-workloads', 'talk, KubeCon Japan 2025']] },
  tinto25: { kind: 'paper', title: 'Live migration of compiled Wasm modules across the Compute Continuum', authors: 'Edoardo Tinto, Luca Marchiori and Tullio Vardanega', year: '2025',
    about: 'Live migration of compiled (not interpreted) WebAssembly modules across heterogeneous edge nodes, by injecting checkpoint and restore procedures into the bytecode of each function; two strategies, one with small run-time overhead.',
    links: [['https://doi.org/10.1016/j.sysarc.2025.103532', 'Journal of Systems Architecture 168'], ['https://research.unipd.it/handle/11577/3558761', 'record']] },
};
