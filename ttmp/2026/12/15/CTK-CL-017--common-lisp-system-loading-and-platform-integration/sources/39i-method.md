# Measuring synchronous Common Lisp callbacks through SQLite

## What question this run answers

How long does the same Lisp program take to open an in-memory database, execute statements with synchronous callbacks, validate copied rows and return after cleanup? The comparison includes the CTK execution engine, argument and result conversion, SQLite, Lisp callback work, transaction handling, and normal runtime allocation and collection. Each batch starts and ends in an existing Lisp session. The raw observations separately identify fresh-process setup, guest loading and the first two executions.

The three implementations are the CTK bytecode machine, CTK native compilation and SBCL. All three receive the same [Lisp workload](../scripts/39h-workload.lisp) and [Lisp database interface](../../../../../../apps/common-lisp/src/foreign/sqlite.lisp). The C code is the same [SQLite adapter](../../../../../../apps/common-lisp/src/foreign/sqlite.c) compiled against SQLite 3.54.1. Each process builds a shared object with `-O2`, `SQLITE_TEMP_STORE=3` and `SQLITE_OMIT_LOAD_EXTENSION`. The checked Gate inputs establish the archive digest.

CTK loads a generated Node-API module. SBCL uses this ticket's [small C entry points](../scripts/39g-alien.c) and [alien declarations](../scripts/39g-alien.lisp) to import the same connection code. The installed SBCL callback stub read the wrong row length when I passed both two-field structures by value. The [failed probe](39g-pointer-value-error.txt) and [successful scalar-argument probe](39g-results.txt) show the difference. The C entry point now passes the count and item pointer of each vector separately. Both bindings copy the row and its column labels into fresh Lisp vectors before calling the Lisp function. Neither runtime retains SQLite text pointers after that callback.

## Findings from the balanced run

[Gate r8593](39h-timed.txt) passed on uu. The measured tree was `de0eaf6fdce53c24`. Gate labels its compiler revision `26a098d+` because the timing client was already writing the ticket's untracked log when it submitted the tree. The benchmark worker and compiler were committed in `26a098d`. Changes to the postprocessor, the independent collector experiments and the method notes were made later in the local worktree. The [report job](39i-report.txt) validated all 228 packets, including every calibration count and the audit state of all nine workers.

**The VM completed both workloads faster than CTK native execution.** Elapsed time per short operation was 225.39 µs in the VM, 324.24 µs in native mode and 30.85 µs in SBCL 2.1.11.debian. The transaction program took 41.97 ms, 65.53 ms and 6.03 ms respectively. CTK native took 1.44 times as long as the VM for the short operation and 1.56 times as long for the transaction. The full observed ranges do not overlap between modes on either task. The [table](39i-results.md) includes the raw range of the three fresh-process samples in each group.

**Compilation contributed most of the readiness time.** Each startup rebuilt SQLite. The three median process-to-bound times ranged from 27.53 to 28.61 seconds. Loading the Lisp definitions after binding took another 102.52 ms in the VM, 1,559.36 ms in the native mode and 10.15 ms in SBCL. For deployment, a host can already materialize a native module once and install that module in more than one session. This benchmark deliberately repeats the build per process. It cannot predict the start time of a process loading an existing shared object.

**Physical native entries merit investigation.** The native steady transaction executed approximately 8,237 native entries per operation and zero VM instructions. The median was 2,319.5 Lisp allocations per operation in native mode and 2,317.75 on the VM. These observations point to a useful follow-up. Keep the SQL, conversions, output checks and callback API fixed, then profile the distribution of runtime requests and the number of frame words copied at those entries. The current counts do not establish how much of the difference comes from native transitions, callback conversion, runtime service work or collection.

**Spread matters.** The slowest native transaction batch took 347.84 ms wall and 284.93 ms worker CPU across four repetitions. The other two native batches each used two repetitions and about 131 ms wall. The CPU record reports a stable 3,795 to 3,794 MHz clock and 0.6% to 1.8% activity on the other CPUs in its L3 group. This is insufficient to identify the source of the 62.91 ms gap in that batch. The fastest separate steady batch for the short native workload finished in 76.96 ms after its calibration passed the 100 ms mark. A 1 ms disturbance in that particular batch would add about 1.3%. The independent repeated batches are all retained.

## The two workloads

The unit of repetition is a complete open-to-close operation. The short query exercises one callback with two text fields. It checks the SQLite version and converts the answer `"42"` into an integer. Three native operations make up the short path, including the open and close operations.

The transaction program uses all possible octet values as row IDs. The number of rows follows from the chosen domain. The final committed set has 256 entries. ID 0 has a SQL NULL label, ID 1 an empty label. Each of the remaining labels contains two hexadecimal ASCII digits, `水` and `🙂`. That encoding contains four Unicode scalar values in nine UTF-8 octets. The scan verifies each label and obtains the byte length by asking SQLite to measure its blob representation. The 1,016 characters and 2,286 bytes are totals for these labels alone. Column names, other fields and transport structures contribute additional traffic.

```text
Lisp                         SQLite                           Lisp callback
open ──────────────────────► create private memory connection
exec ──────────────────────► BEGIN, create, insert 0…255, COMMIT
exec ──────────────────────► BEGIN, insert 256, SELECT 256 ─► outer row
                             ◄─────────────────────────────── exec on same handle
                             SELECT count(*), sum(id) ─────► inner row, verify 257 and 32896
                             ◄─────────────────────────────── return NIL
                             ◄─────────────────────────────── return T
                             cancel batch before COMMIT
exec ──────────────────────► ROLLBACK
exec ──────────────────────► SELECT … ORDER BY id ──────────► 256 verified row callbacks
close ─────────────────────► release connection
```

The callback stop cancels the pending statement batch. The explicit rollback removes the insertion. A missing rollback would leave 257 IDs and the sum 32,896. The scan requires 256 IDs with a sum of 32,640. The two extra callbacks come from the sentinel and nested aggregate. One repetition issues seven native operations, counting open, five SQL invocations including the nested query, and close.

## What the counters mean

An independent audit runs once per scenario in each process. It observes the state after opening the database, inside the deepest callback, after executing the remaining SQL and after closing the handle. The observer itself is a registered CTK operation, so the recorded active count subtracts that one call. SBCL tracks the dynamic extent of each SQL invocation and binds one visitor per invocation. It checks that the variable becomes unbound on return. CTK's [host call service](../../../../../../apps/common-lisp/src/world/host-call.ts) tracks live handles and callbacks, borrows the connection and releases the callback roots on every exit. The [CTK worker](../scripts/39h-ctk.mjs) checks idleness and zero retained visitors after every batch.

The audit, first executions and steady batches use ordinary runtime allocation. The [independent GC test](../../../../../../apps/common-lisp/test/sqlite.ts) forces collection within nested callbacks, including a nonlocal exit carrying multiple values. A performance run alone cannot establish whether the Lisp roots protect those values.

A [separate reachability probe](../scripts/39j-release.mjs) keeps only the numeric identities of the Lisp database handle, the two callback closures, two row vectors and two label vectors. JavaScript references to these numbers do not register roots in the Lisp heap. The probe calls `Heap.collect()` during each callback, checks that the objects remain present, then calls `Heap.collect()` again after the nested SQL operation returns or transfers control. Its positive control explicitly retains all seven objects in a special variable. The [observations](39j-objects.txt) show all seven survive while that variable refers to them and all seven disappear after it is cleared. Normal return, stop, THROW, RETURN-FROM and ERROR leave none alive.

A [deliberate omission](../scripts/39j-no-detach.diff) skipped the final root provider removal on calls with callbacks. The normal bookkeeping still reached zero. After clearing the positive-control variable, the [same heap check failed](39j-leaked-objects.txt) with five live objects. This separates object reachability from active-call bookkeeping. The source was restored before rerunning the check in both toolkit modes.

## Reading the measurements

The [driver](../scripts/39h-runs.py) runs each implementation once in each position. The three orders are VM/native/SBCL, native/SBCL/VM and SBCL/VM/native. Every position uses a fresh process. A single process executes the short scenario first, then the transaction scenario. The first transaction therefore executes after short-query warmup. Each phase reports its own boundaries.

- **Build, start and bind** includes a fresh SQLite compilation in all modes, process launch and binding installation. CTK invokes the C compiler from Node. In the SBCL path the driver starts the compiler before starting SBCL.
- **Load** covers Lisp source loading after the binding is ready. Native compilation and linking triggered by that load contribute to this phase.
- **First and second** each execute one complete operation. Wall time includes the exchange with the driving process. First-use initialization can therefore appear here as well as in the preceding phases.
- **Calibration** doubles the repetition count until a batch spans at least 100 ms. A 1 ms scheduling disturbance would contribute at most 1% of such a calibration batch. Calibration rows stay in the raw data. Each reported steady batch is a separate run at the selected count.
- **Steady** runs repetitions inside Lisp, using one pipe exchange per batch. Wall time per operation equals batch wall time divided by repetitions. Throughput equals verified callback count divided by batch wall seconds. It includes the rest of each operation.
- **Finish** records the worker's peak resident size and page faults across both scenarios. That peak depends on the runtime, the different calibration counts and garbage collection. It cannot measure the size of a live SQLite connection.

The “native invocations” column counts physical entries into CTK-compiled regions. In [Machine.drive](../../../../../../apps/common-lisp/src/world/machine.ts) each executable resumes a Lisp frame, publishes the result and returns a request for a runtime service. Only `request.invoked` increments this count. For example, a transaction may cross the execution-engine boundary thousands of times while issuing only seven database operations. A count of zero VM instructions in the native row is consistent with substantial runtime work in the language services.

CTK allocations count Lisp heap allocations. SBCL bytes consed count bytes. They have different units. The CPU observations use the worker's CPU clock for the Lisp invocation. They exclude most command framing and reporting. The worker lifetime CPU field has a different scope as well, because CTK spawns the C compiler and the SBCL driver invokes it outside the worker.

These data measure end-to-end execution of the two specified tasks. Subtracting short-query time from transaction time would mix SQL execution, parsing, verification, allocations and callback traffic. A separate controlled workload would be necessary to estimate one individual boundary-crossing cost. The three orders establish the range observed on this machine during one balanced cycle. They do not estimate tail latency or provide a statistical model for different workloads.

## Reproduction

The [worker check](39h-verdict.txt) verifies the two cases without reading benchmark clocks. Link [67-measure.ts](../gate/67-measure.ts) and request `cl/ffi-vm,cl/ffi-native,cl/ffi-sbcl` in a Gate test event. The [timing wrapper](../scripts/39h-timing.sh) runs only through `tools/bench/uu.sh`. Gate returns a JSONL file and a CPU state record under this ticket's `sources/`. The [report script](../scripts/39i-report.py) checks the rotation, phase counts, row and transaction totals, audit states and calibrated batch sizes before printing the [table](39i-results.md). Exact commands and request identifiers are in the [diary](../log/05-environment-and-synchronous-native-calls-diary.md).
