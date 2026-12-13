# Offline language and platform references

The local copies were downloaded on 2026-12-13. Select a ticket guide for reading suggestions and publisher links. Each downloaded original is stored once under the corresponding ticket’s `sources/specs/` directory.

| Project | Ticket guide | Local reading copy |
|---|---|---|
| Common Lisp | [CTK-CL-001](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/SPECS.md) | [Common Lisp HyperSpec 7.0](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Front/index.htm) |
| Scheme | [CTK-SCHEME-001](../../CTK-SCHEME-001--research-a-scheme-frontend-for-compiler-toolkit/sources/SPECS.md) | [R7RS-small as issued](../../CTK-SCHEME-001--research-a-scheme-frontend-for-compiler-toolkit/sources/specs/r7rs.pdf) · [R7RS-small incorporating errata](../../CTK-SCHEME-001--research-a-scheme-frontend-for-compiler-toolkit/sources/specs/errata-corrected-r7rs.pdf) |
| JVM | [CTK-JVM-001](../../CTK-JVM-001--research-jvm-bytecode-as-a-compiler-toolkit-frontend-and-backend/sources/SPECS.md) | [Java Virtual Machine Specification, Java SE 21](../../CTK-JVM-001--research-jvm-bytecode-as-a-compiler-toolkit-frontend-and-backend/sources/specs/jvms21.pdf) |
| JavaScript | [CTK-JS-RESTRUCTURE-001](../../CTK-JS-RESTRUCTURE-001--javascript-frontend-and-host-execution/sources/SPECS.md) | [ECMA-262, 17th edition, June 2026](../../CTK-JS-RESTRUCTURE-001--javascript-frontend-and-host-execution/sources/specs/ECMA-262_17th_edition_june_2026.pdf) |
| Elixir | [CTK-ELIXIR-001](../../CTK-ELIXIR-001--executable-elixir-frontend/sources/SPECS.md) | [Elixir 1.15.1 release documentation](../../CTK-ELIXIR-001--executable-elixir-frontend/sources/specs/elixir-1.15.1/doc/elixir/index.html) |
| eBPF and sched_ext | [CTK-EBPF-001](../../CTK-EBPF-001--compile-javascript-scheduling-policies-to-ebpf-for-sched-ext/sources/SPECS.md) | [RFC 9669, BPF instruction set architecture](../../CTK-EBPF-001--compile-javascript-scheduling-policies-to-ebpf-for-sched-ext/sources/specs/rfc9669.txt) · [Linux 6.17 extensible scheduler class](../../CTK-EBPF-001--compile-javascript-scheduling-policies-to-ebpf-for-sched-ext/sources/specs/sched-ext-6.17.rst) · [Linux 6.17 eBPF verifier documentation](../../CTK-EBPF-001--compile-javascript-scheduling-policies-to-ebpf-for-sched-ext/sources/specs/verifier-6.17.rst) |

## Restore or verify

From the repository root with Python 3.12 or newer and curl, run

```sh
python3 ttmp/2026/12/13/CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites/scripts/fetch-specs.py
```

The [script](../scripts/fetch-specs.py) checks each original against the [SHA-256 manifest](specs.json), downloads any missing files and unpacks both HTML distributions for browsing. It leaves files with unexpected digests untouched and reports the mismatch. The Elixir checksum also matches the [publisher’s digest](https://github.com/elixir-lang/elixir/releases/download/v1.15.1/Docs.zip.sha256sum). The remaining hashes identify the observed publisher downloads.

Git tracks the links, restore script and hashes. Local copies remain outside Git because the publishers have different terms and the HTML archives expand into thousands of files. Follow the publisher links when reading this page on GitHub. See [coverage](../design-doc/01-from-upstream-inventories-to-compiler-conformance.md) for the separate test pins and scope.
