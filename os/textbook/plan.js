// plan.js — the book's parts and chapters, and the prerequisite graph: what each chapter needs and defines.
// Running this file asserts that every term is defined once, before any chapter needs it.
const assert = require('assert');

const plan = {
  title: 'Programmable Operating Systems',
  subtitle: 'modern OS design, built in WebAssembly',
  search: 'An executable textbook on modern operating systems. Each chapter builds a small operating system that runs in WebAssembly in the page, with computed figures and runnable sketches on a bench beside the text. Part I covers what an operating system is on a virtual machine, the compiler toolkit used as a lab bench, and loading programs behind a system-call boundary.',
  parts: [
    { id: 'I', title: 'The machine underneath' },
    { id: 'II', title: 'Single-machine mechanisms' },
    { id: 'III', title: 'Code as the OS’s raw material' },
    { id: 'IV', title: 'Beyond one machine' },
    { id: 'V', title: 'Frontiers' },
  ],
  chapters: [
    { n: 0, slug: '00-preface', part: 'I', title: 'How to read this book',
      about: 'What the book builds, the reader and its bench, and the conventions every chapter shares.',
      needs: [],
      defines: ['bench', 'sketch', 'example operating system'] },
    { n: 1, slug: '01-virtual', part: 'I', title: 'What is an operating system when the machine is virtual?',
      about: 'The three jobs of an OS, the machine they normally run on, and the same jobs on a WebAssembly host. OS-0.',
      needs: ['bench', 'sketch', 'example operating system'],
      defines: ['operating system', 'kernel', 'process', 'instruction', 'privilege mode', 'trap', 'system call', 'interrupt', 'address space',
        'virtual machine', 'WebAssembly', 'module', 'instance', 'engine', 'host', 'guest', 'linear memory', 'import', 'export', 'stack machine',
        'validation', 'step', 'crossing', 'monitor'] },
    { n: 2, slug: '02-bench', part: 'I', title: 'The compiler toolkit: IRs, passes, interpreters and provenance',
      about: 'Why OS enforcement is code transformation, SSA with block parameters, passes checked by execution, provenance.',
      needs: ['instruction', 'module', 'WebAssembly', 'stack machine', 'validation', 'step', 'host', 'guest', 'linear memory'],
      defines: ['intermediate representation', 'register machine', 'static single assignment', 'basic block', 'control-flow graph',
        'block parameter', 'pass', 'interpreter', 'differential testing', 'instrumentation', 'provenance'] },
    { n: 3, slug: '03-loading', part: 'I', title: 'Loading, linking and the system-call boundary',
      about: 'Loaders, imports as the whole syscall table, ABIs across the boundary, thin and capability interfaces. OS-1.',
      needs: ['system call', 'import', 'export', 'instance', 'linear memory', 'crossing', 'step', 'trap', 'process', 'kernel', 'monitor'],
      defines: ['loader', 'linking', 'application binary interface', 'file descriptor', 'copy-in', 'copy-out', 'ambient authority',
        'capability', 'handle', 'preopen', 'component model', 'WIT'] },
    // Parts II–V: each writer records its terms in glossary/NN-slug.js; needs and defines here stay empty
    { n: 4, slug: '04-processes', part: 'II', title: 'Processes and isolation without an MMU', about: 'A process as an isolation domain plus a thread of control; software fault isolation; instances and Workers as processes.', needs: [], defines: [] },
    { n: 5, slug: '05-continuations', part: 'II', title: 'Control as data: threads, coroutines and continuations', about: 'Stacks as data, one-shot continuations, Asyncify and stack switching; a kernel where programs wait. OS-2.', needs: [], defines: [] },
    { n: 6, slug: '06-scheduling', part: 'II', title: 'Preemption and scheduling', about: 'Taking the processor back with fuel; scheduling policies as loadable, checked code; a watchdog. OS-3.', needs: [], defines: [] },
    { n: 7, slug: '07-memory', part: 'II', title: 'Memory management', about: 'Allocators, fragmentation, a software MMU over linear memory, copy-on-write, and garbage collection as OS memory management.', needs: [], defines: [] },
    { n: 8, slug: '08-ipc', part: 'II', title: 'IPC and microkernels', about: 'Synchronous and asynchronous messages, typed channels and the microkernel argument. OS-4.', needs: [], defines: [] },
    { n: 9, slug: '09-files', part: 'II', title: 'Files, namespaces and asynchronous I/O', about: 'A virtual file system, per-process namespaces in the style of Plan 9, and readiness versus completion I/O.', needs: [], defines: [] },
    { n: 10, slug: '10-capabilities', part: 'II', title: 'Protection and capabilities', about: 'ACLs and capabilities, the confused deputy, attenuation, membranes and revocation. OS-5.', needs: [], defines: [] },
    { n: 11, slug: '11-extensible', part: 'III', title: 'Extensible kernels', about: 'Why kernels accept foreign code, and four ways to make it safe: Synthesis, packet filters, SPIN, the exokernel and proof-carrying code.', needs: [], defines: [] },
    { n: 12, slug: '12-verifiers', part: 'III', title: 'Verified in-kernel virtual machines', about: 'eBPF and its verifier: abstract interpretation, bounded loops, helpers and maps; a verifier as a compiler pass. OS-6.', needs: [], defines: [] },
    { n: 13, slug: '13-language', part: 'III', title: 'Language-based operating systems', about: 'Software-isolated processes, single address spaces, state spill and framekernels: types as the protection boundary. OS-7.', needs: [], defines: [] },
    { n: 14, slug: '14-liveupdate', part: 'III', title: 'Components, live update and hot code loading', about: 'Replacing running code without stopping its clients: quiescence, state transfer and typed interfaces. OS-8.', needs: [], defines: [] },
    { n: 15, slug: '15-replay', part: 'III', title: 'Observability, record/replay and determinism', about: 'Probes, tracing without perturbing, and deterministic replay of a process from a log of its imports.', needs: [], defines: [] },
    { n: 16, slug: '16-distributed', part: 'IV', title: 'Distributed operating systems and process migration', about: 'Transparency, naming, RPC; Amoeba, V, Sprite and Mach; why migration stalled on residual dependencies.', needs: [], defines: [] },
    { n: 17, slug: '17-mobile', part: 'IV', title: 'Mobile processes and mobile code', about: 'CSP and the π-calculus, occam-π’s send-and-lose mobility, Emerald, Erlang: processes and channels as values that move. OS-9.', needs: [], defines: [] },
    { n: 18, slug: '18-migration', part: 'IV', title: 'Migrating continuations and closures', about: 'Serializing a running computation: code identity, captured state, rebinding resources; moving a process between engines.', needs: [], defines: [] },
    { n: 19, slug: '19-ocap', part: 'IV', title: 'Distributed object capabilities', about: 'Capabilities across the network: references, promise pipelining, third-party handoff and distributed garbage. OS-10.', needs: [], defines: [] },
    { n: 20, slug: '20-persistence', part: 'IV', title: 'Persistence and the single-level store', about: 'Orthogonal persistence: checkpoint consistency, persistent references, and why persistence and migration are one mechanism. OS-11.', needs: [], defines: [] },
    { n: 21, slug: '21-edge', part: 'V', title: 'Multi-tenant edge and serverless runtimes', about: 'Thousands of short-lived programs from many owners: cold starts, snapshots, admission control and unikernels. OS-12.', needs: [], defines: [] },
    { n: 22, slug: '22-verification', part: 'V', title: 'Verification-driven OS design', about: 'Proving kernels correct: seL4, push-button verification, mechanized Wasm and verified sandboxes.', needs: [], defines: [] },
    { n: 23, slug: '23-frontiers', part: 'V', title: 'Open problems', about: 'Typed continuation serialization, capability-safe migration, verified policies and other questions the book leaves open.', needs: [], defines: [] },
  ],
};

if (require.main === module) {
  const definedIn = new Map(), at = (n) => plan.chapters.findIndex((c) => c.n === n);
  for (const c of plan.chapters) for (const t of c.defines) { assert(!definedIn.has(t), `${t} is defined in two chapters`); definedIn.set(t, c.n); }
  for (const c of plan.chapters) for (const t of c.needs) {
    assert(definedIn.has(t), `${c.slug} needs ${t}, which no chapter defines`);
    assert(at(definedIn.get(t)) < at(c.n), `${c.slug} needs ${t} from a later chapter`);
  }
  console.log(`plan ok: ${plan.chapters.length} chapters, ${definedIn.size} terms, every need defined earlier`);
}
module.exports = plan;
