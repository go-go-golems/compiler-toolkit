# Reading a graph-valued Scheme result from a native host

## The contract

A compiled Scheme module returning a list supplies a single i64. This value contains an address relative to its own linear memory. Reading that memory after a subsequent call can return unrelated data, since `resetHeap` in `apps/scheme/src/heap.ts` resets the allocator on each call to `main`. Acquire the result and an owned snapshot while they still describe the same execution.

The relevant input domain is trusted compiler output running synchronously in the existing Linux x86-64 or AArch64 host. A module exporting its wasm32 linear memory at index zero is eligible. Any export name works. The caller supplies a nonnegative integer byte offset and length that fit the current allocation. An empty range may end at its exclusive upper bound. The caller must choose an affordable size. A request for a large valid range allocates an equally large JavaScript buffer.

```ts
const vm = nativeInstance(program)
try {
  const [tagged] = vm.invoke('main', [], { params: [], results: ['i64'] })
  const prefix = vm.snapshot(0, prefixBytes)
  return decode(tagged, prefix)
} finally {
  vm.close()
}
```

The returned `DataView` owns exactly `length` bytes. Its byte zero represents the requested offset. The direct Scheme decoder interprets words as absolute guest offsets and therefore needs the prefix form shown above. A caller reading a known contiguous record can ask for that record alone. It can also inspect a separate export for the record size before copying.

## The implementation path

```text
JavaScript caller              Run client                    native spec process
invoke('main') -------------> invoke 0 x6d61696e ---------> execute compiled main
       i64  <---------------- parse signed bits <---------- reply with tagged word
snapshot(offset, length) ---> snapshot 0 offset length ---> resolve memory zero
                                                            check whole range
       owned DataView <------ decode ASCII hex <----------- first page or tail
                              repeat with offset advanced
                              and remaining length reduced
```

`packages/run/src/native/instance.ts` owns the blocking request and response pipes, lifetime and signature checks for scalar calls. `src/native/snapshot.ts` checks byte counts and the wasm32 address space. `src/native/host.c` validates the live module and its actual memory export, so a function merely named `memory` does not expose storage. The current size comes from `ctkw_memory` in `src/native/runtime.h`. Its size field changes when `memory_grow` succeeds in `src/native/runtime.c`. Reacquiring this field also handles growth between successive snapshots. The caller retains the copied bytes across later calls, growth or close.

Each request carries the entire remaining length. The first successful response establishes that the host has enough bytes for the whole copy before the client allocates the result. The protocol keeps one command and one line per reply. Reading one WebAssembly page at a time gives a bound independent of the guest's capacity. A reply encodes at most 65,536 bytes as two ASCII hex characters per byte. Its longest possible line is 131,076 bytes, including `ok ` and a newline. This tests the existing read loop across multiple reads without requiring a single string of up to twice the wasm32 address space.

```text
host(request):
    resolve current exported memory
    require offset <= size
    require length <= size - offset
    n = min(length, PAGE)
    return hex(memory[offset:offset+n])

client(offset, length):
    copied = 0
    do:
        reply = ask(offset + copied, length - copied)
        n = min(length - copied, PAGE)
        require exactly two lowercase ASCII hex digits per byte
        on first valid reply allocate an unpooled buffer of length bytes
        decode into the destination at copied
        copied += n
    while copied < length
    return DataView(destination)
```

The subtraction in the host avoids overflowing on a malformed offset plus length. An empty snapshot still sends a request, which tests the memory export and offset. The Node probe in [20-probe.txt](20-probe.txt) shows why typed decoding alone is insufficient. `Buffer.write("ŦŦ", "hex")` accepted one byte. A separate ASCII check excludes this case. A dedicated `ArrayBuffer` also prevents a reader from reaching unrelated pooled bytes through the backing buffer.

## Design tradeoffs

The simplest diagnostic would compare an immediate integer computed by the guest. This would exercise the arithmetic without exercising the graph representation a caller must inspect. Extending the existing persistent host supports both cases. Reusing `nativeWindow` would require another mechanism for guest globals, heap initialization and growth. Those mechanisms already belong to the persistent host. The Common Lisp scratch loader accepts only synchronous scalar leaves with a borrowed prefix. A borrowed Lisp activation must publish before a callback. The snapshot gives Scheme a stable copy after an invocation. There is no second implementation of either state model.

A separate binary framing protocol could reduce wire expansion. The existing host already reads one line per request, so this design first tests how much of the payload can be eliminated at the application boundary. A faster data format would still require determining the correct byte range. The current protocol exposes no host pointer and needs no shared buffer.

## A falsifiable comparison

The [driver](../scripts/21-results.mjs) compiles `(list (/ 2 6) (expt 2 -70) (+ 1 3/2))` through the direct and checked Scheme routes. It compares native text against the WebAssembly decoder and the exact expected result `(1/3 1/1180591620717411303424 5/2)`. The decoder visits 28 distinct eight-byte fields. The native graph in the probe occupied a span of 2,088 bytes. The same arithmetic can instead produce a compact bytevector if Scheme formats the three values with `number->string`, joins them with `string-append` and calls `string->utf8`.

| Case | Bytes copied | Requests | Combined request and response bytes |
|---|---:|---:|---:|
| Complete initial memory | 131,072 | 2 | 262,195 |
| Smallest prefix reaching all observed fields | 68,208 | 2 | 136,465 |
| One observed span, placed at its original offset in a fresh buffer | 2,088 | 1 | 4,202 |
| UTF-8 result, four-byte length followed by text | 38 | 2 | 123 |

The wire counts use the actual decimal request fields, command names, spaces, newlines and two hexadecimal characters per reply byte. They exclude the preceding scalar `invoke`. These values are observations for the exact expression and source revision. The observed span and prefix are diagnostic controls. Changing an input, a pass or the heap layout can move references. The UTF-8 version reads the returned vector's length and then the payload. It handles this particular output format and loses object sharing. Do not substitute it for a graph-valued API.

The tests in `packages/run/test/instance.test.ts` exercise positive and negative ranges, checks after growth and close, private memory and uninstantiated IDs, a nonzero starting offset, malformed replies and an unaligned word spanning two transport requests. In the [negative experiment](21-fault-diagnostics.txt), sending the original offset again on the second page changed the printed list to `(0 . 0)`. Both Run modes failed their boundary assertion. This demonstrates why checking only the returned scalar would miss the error.

## Qualification and timing

The [focused Gate verdict](23-remote.txt) for `r7965` passed all 19 items. Each Run checks mode passed 23 tests on each native architecture. Scheme produced the same exact text through both routes on Node 24.18.0 on uu and Node 26.8.1 on bling. See the [comparison output](23-representation.txt).

The [timing run](23-timing.txt) for `r7988` used tree `1498db6ed0c7249c`, revision `5955998+`, on uu. CPU 11 read 3,794 MHz at the start and end. The [machine record](23-ret5-snapshot.state.txt) shows other CPUs of that group between 0.1% and 1.9% busy. Each variant had one warm batch and four measured batches of 608 calls. For each route and phase, each variant occupied each position once and each ordered pair was adjacent once. Every decoded answer was checked. The [raw rows](23-ret5-snapshot.jsonl) and [summary](23-summary.txt) separate transfer and decoding of an existing result from a new invocation followed by transfer and decoding. Numbers are median microseconds per operation.

| Representation | Read direct | Read checked | Invoke and read direct | Invoke and read checked |
|---|---:|---:|---:|---:|
| Full | 1,295.2 | 1,280.4 | 1,319.8 | 1,303.3 |
| Prefix | 674.1 | 684.0 | 702.8 | 665.3 |
| Observed span | 40.6 | 54.1 | 68.2 | 63.3 |
| Generated UTF-8 | 29.2 | 27.2 | 64.1 | 65.1 |

One result is clear on this fixture. Reading the entire allocation dominates the small arithmetic computation. Both compact choices take about one twentieth of the full end-to-end time. The UTF-8 form reads faster in both routes even though it issues two requests. Its guest formatting takes work as well. On the checked route the span completes slightly sooner when the invocation is included. On the direct route the UTF-8 form finishes first. The spread and reversed order make the relative end-to-end advantage inconclusive. Timings for lowering and opening are single observations and depend on the order that first built the host and initialized the compiler. These samples cannot establish a cold-start ranking.

The common operation to keep is the checked range copy. Choose a guest-defined length and payload for a known textual ABI when practical. A generic Scheme consumer still needs the graph representation and valid bounds. Inferring a reusable graph extent from one trace would be unsound. This experiment supplied no evidence for a new generic serializer or a combined loader.

To regenerate the summary after obtaining the raw rows, run `python3 scripts/23-summary.py` from the ticket directory. See [the diary](../log/03-native-memory-snapshot-diary.md) for the original Gate and timing commands.
