---
Title: Integration and qualification diary
Ticket: CTK-EVM-001
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Reference tooling, design, review and independent qualification for Yul and EVM."
LastUpdated: 2026-12-14T15:03:40.003323141-05:00
WhatFor: "Implement and verify an independent compiler for Ethereum contracts."
WhenToUse: "When changing Yul semantics, optimization or EVM code generation."
---

# Integration and qualification diary

## Step 1 — Install two independent reference tools

The toolkit branch is ctk-arch/integration. Current HEAD ac318f2 contains the occurrence editor and the direct plan API. The earlier native checkpoint r6549 is still running.

### Prompt Context

> ok, install, create a docmgr ticket + design doc for adding yul + evm support, and the necessary work / additional IRs / compiler stuff. Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
>
>
> Then, implement in a new agent at an appropriate time (if you need to refactor thiings or so). when done,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>  Commit and push the bsidian vault when done (go-go-parc vault).

The previous discussion asked how to support Ethereum in this compiler. I am implementing strict Yul input and a direct EVM backend, with two external tools for reference evidence.

### What I did

Created CTK-EVM-001 and its design and log documents. Verified the SHA-256 of solc-static-linux from Solidity v0.9.0 and installed it under /home/manuel/.local/bin. Launched `GOBIN=/home/manuel/.local/bin go install github.com/ethereum/go-ethereum/cmd/evm@v1.17.11` in tmux. Both are available by name.

### Why

solc provides an independent compilation of the same Yul text. Geth executes bytecode with real EVM semantics. Keeping both in an external test suite avoids runtime dependencies on either tool.

### What worked

`CTK_THIRD_PARTY=/tmp/ctk-evm-001-tools npm run -s gate -- test --here --base ac318f2 --suites task/evm-tools` passed. The standalone Yul object compiled to 11 bytes and returned the word 42 for calldata 40, with the result saved in sources/probe-output.txt.

### What didn't work

The pre-install probes `solc --version` and `evm --version` returned `zsh:1: command not found: solc` and `zsh:1: command not found: evm` respectively. The second probe still failed while Go was compiling. The installed binaries now report solc 0.9.0+commit.e1c1dafd and evm 1.17.11-stable.

### What I learned

solc --help lists Osaka as its default. The example explicitly requests Cancun for reproducible opcode selection. The Geth invocation exercises that opcode set on its available VM.

### What was tricky to build

The distinction between code executed during deployment and runtime code changes what output to compare. The initial smoke test executes a standalone code body directly.

### What warrants a second pair of eyes

Review target semantics, function and loop boundaries, memory ownership, observable effects and reference isolation.

### What should be done in the future

Complete and upload the design, then hand the implementation to a new agent. Qualify against the reference toolchain independently.

### Code review instructions

Read scripts/01-tools.mjs, gate/84-evm-tools.ts and the recorded results. The smaller 256-bit folding probe lives in CTK-ARCH-004/scripts/09-word256.mjs.

### Technical details

Verified solc SHA-256 6e88607e4b42b2bf5094d2e4722c2b0f00da68221887f2a65ceaec6e68e1e08c. The local Go build produced 12b9be376e6f05d11a477fec7a5dd4f1ee2976870fcf3978d48d3259de030e91. Only the Solidity digest is an upstream release checksum.

## Step 2 — Check the delivery and generate an independent compiler input

Commit `2c26fe0` contains the guide. The PDF upload succeeded and `remarquee cloud ls /ai/2026/12/14/CTK-EVM-001 --long --non-interactive` listed the file. The implementation agent received the guide and owns the app. I own the external checks.

### Prompt Context

See Step 1 for the request.

The follow-up request was “12make sure to do solid coverage.”

### What I did

Used `CTK_THIRD_PARTY=/tmp/ctk-evm-001-tools npm run -s gate -- test --here --base ac318f2 --suites task/evm-reference` to compile Counter.sol and recompile its generated IR as strict Yul. Saved both listings, trimming only whitespace on the boundaries and line ends.

### Why

Generated functions, ABI dispatch and object offsets exercise cases a hand-written input could miss. A separate Geth probe established what a successful result, revert, invalid instruction and storage update look like.

### What worked

Gate passed. The Solidity method identifier was `b20eb4c4`. A creation run returned executable bytes. Geth reported 20,681 gas used on that creation.

### What didn't work

The reference job succeeded. A misleading observation in `evm run --gas 1000000 --input '' --statdump --dump fe` was process status 0 with `error: invalid opcode: INVALID` on stdout. The comparison must parse the execution outcome.

### What I learned

Storage maps omit absent slots. The account also contains the code and code hash, so the account root cannot be a correctness comparison across compilers.

### What was tricky to build

An empty return can accompany success or revert. Testing hex data alone would miss a real difference.

### What warrants a second pair of eyes

Check that each call runs with fresh state. Deployment code is executed in a separate invocation in the chosen fixtures, which have no constructor state.

### What should be done in the future

Add independent expected answers and a boundary matrix, then run both plans through the same execution checks.

### Code review instructions

Inspect `scripts/02-reference.mjs`, `scripts/03-generated.mjs`, `scripts/Counter.sol` and the two Yul listings in `sources/`. Compare `gate/85-evm-reference.ts` with the initial tool probe.

### Technical details

The reference compiler is configured for Cancun, with viaIR and metadata CBOR disabled for the Solidity input. The first gas limit was a provisional probe. The qualification script will bind its limit to a documented execution budget.
