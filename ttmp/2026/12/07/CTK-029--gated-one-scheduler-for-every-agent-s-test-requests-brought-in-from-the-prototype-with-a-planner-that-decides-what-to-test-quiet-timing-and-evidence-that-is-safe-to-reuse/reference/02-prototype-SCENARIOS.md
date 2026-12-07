---
Title: "The gated prototype's scenario report (as received)"
Ticket: CTK-029
Status: active
Topics:
    - tooling
    - testing
    - ci
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "A copy of the prototype's own document, unchanged below this header (from ~/Downloads, 2026-12-07)"
LastUpdated: 2026-12-07T17:30:00-05:00
WhatFor: ""
WhenToUse: ""
---

# gated: the scenarios

Written by `node sim/run.ts --md`. Times are minutes:seconds on the simulated clock. In a timeline, `.` is a request waiting and `#` a request with at least one job running; the host rows show how many of a host's cores were busy.
102 of 102 expectations hold across 23 scenarios.


## Work that need not run

Evidence from earlier, jobs another request already asked for, and requests nobody waits for any more.

### evidence-reuse: An agent iterates: only what its edit can change runs again

ada works on load forwarding in mid. She asks for `test`; asks again without an edit; edits a file of tools/gate, which none of her checks read; then edits mid again. Evidence is kept per item and keyed by each check's declared inputs, so the second and third requests need no job.

- ✓ the first request runs its 301 items (1 test file, 100 seeds, 200 torture programs): 301
- ✓ asked again on the same tree: 301 items from evidence, verdict at once
- ✓ after an edit to tools/gate: still nothing to run (301 from evidence)
- ✓ after an edit to mid: all 301 run again
- ✓ with today's whole-tree key the edit to tools/gate runs all 301 again

**Requests**

```text
request who   event      task          tree            at  waited   took  items: evidence/shared/run/deferred verdict
r1      ada   test       gvn-loads     ada.1         0:00    0:00   0:27  0/0/301/0                           pass
r5      ada   test       gvn-loads     ada.1         1:30       -   0:00  301/0/0/0                           pass
r6      ada   test       gvn-loads     ada.2         3:00       -   0:00  301/0/0/0                           pass
r7      ada   test       gvn-loads     ada.3         4:30    0:00   0:28  0/0/301/0                           pass
```

**Hosts**

```text
uu     x64    12 cores    8% busy     6 jobs  5.0 core-min
bling  arm64   4 cores    0% busy     0 jobs  0.0 core-min
```

**Timeline**

```text
                      0                                                           4:58
r1 ada test           ######                                                          
r5 ada test                              .                                            
r6 ada test                                                 .                         
r7 ada test                                                                    #######
uu (12 cores)         ▅▅▃▃▃▂                                                    ▅▅▃▃▃▃
bling (4 cores)                                                                       
```

**This scheduler against a model of today's gate, same script**

```text
                                           gated         today
test: mean time to a verdict                0:14          0:21
test: mean wait for a core                  0:00          0:00
test: longest wait                          0:00          0:00
checkpoint: mean                               -             -
integrate: mean                                -             -
pr: mean                                       -             -
last verdict at                             4:58          4:59
core-minutes spent                             5             8
jobs run                                       6             9
items run                                    602           903
items from evidence                          602           301
items shared between requests                  0             0
evenness of test delay across agents          1.00          1.00
```

### small-change-pr: A pull request for a small change costs what the change reaches

main's last full run passed. bo changed join ordering in apps/query and asks for `pr`, which requires every suite. ada changed mid and asks for `pr` too. Every suite is required for both, but only the suites whose inputs differ from main's have anything to run.

- ✓ bo's pull request runs the 6 test files of apps/query and takes 4988 items from main's evidence
- ✓ bo has a verdict in 0:20
- ✓ ada's change to mid reaches almost everything; the 49 items of suites that do not depend on mid come from evidence
- ✓ today, bo's pull request runs every suite: 4994 items, 23:36

**Requests**

```text
request who   event      task          tree            at  waited   took  items: evidence/shared/run/deferred verdict
r1      bo    pr         query-joins   bo.1          0:00    0:00   0:20  4988/0/6/0                          pass
r3      ada   pr         gvn-loads     ada.1         0:10    0:00  18:20  49/0/4945/0                         pass
```

**Hosts**

```text
uu     x64    12 cores   81% busy    38 jobs  180.8 core-min
bling  arm64   4 cores   15% busy     5 jobs  10.8 core-min
```

**Timeline**

```text
                      0                                                          18:30
r1 bo pr              ##                                                              
r3 ada pr             ################################################################
uu (12 cores)         ▄▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▆▆▆▆▆▆▆▇▇▇▇▇▇▆▇▇▇▇▆▆▇▇▇▇▇▇▇▇▇▇▇▇▇▇▅
bling (4 cores)       ▃███▇▄▇██▆▄▃                                                    
```

**Against today's gate**

```text
                                           gated         today
test: mean time to a verdict                   -             -
test: mean wait for a core                  0:00          0:00
test: longest wait                          0:00          0:00
checkpoint: mean                               -             -
integrate: mean                                -             -
pr: mean                                    9:20         25:19
last verdict at                            18:30         27:12
core-minutes spent                           192           398
jobs run                                      43           106
items run                                   4951          9988
items from evidence                         5037             0
items shared between requests                  0             0
evenness of test delay across agents          1.00          1.00
```

### same-work-twice: Two agents ask for the same work: it runs once

CTK-020 records two agents running the same 35-minute ladder on nearly the same tree at the same time. Here ada asks for `integrate` on her mid change, and cy, whose branch is ada's plus an edit to tools/gate, asks 30 seconds later. cy's request should attach to ada's queued and running jobs and run only what differs.

- ✓ cy runs only the 7 test files of tools/gate
- ✓ everything else comes from ada's jobs (4945 items shared) or from what they had already proven (0)
- ✓ 43 jobs ran for the two requests: one more than for ada's alone (42)
- ✓ both pass
- ✓ the shared jobs are charged to both in equal parts: ada 63 core-minutes, cy 64 (recent use, decayed)
- ✓ today both runs do all of it: 382 core-minutes against 191

**Requests**

```text
request who   event      task          tree            at  waited   took  items: evidence/shared/run/deferred verdict
r1      ada   integrate  gvn-loads     ada.1         0:00    0:00  18:19  0/0/4945/0                          pass
r44     cy    integrate  gate-tooling  cy.1          0:30    0:08  17:49  0/4945/7/0                          pass
```

**Hosts**

```text
uu     x64    12 cores   82% busy    38 jobs  180.1 core-min
bling  arm64   4 cores   15% busy     5 jobs  10.9 core-min
```

**Timeline**

```text
                      0                                                          18:19
r1 ada integrate      ################################################################
r44 cy integrate       ###############################################################
uu (12 cores)         ▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▆▆▆▆▆▆▆▆▇▇▇▇▇▆▇▇▇▇▇▇▆▇▇▇▇▇▇▇▇▇▇▇▇▇▇▅
bling (4 cores)       ████▅▆███▄▄▁                                                    
```

**What the scheduler noted**

```text
  0:30  r44 (cy) waits for 6 items of j2 test/packages/mid @x64, queued for ada
  0:30  r44 (cy) waits for 2 items of j3 test/packages/backend @x64, queued for ada
  0:30  r44 (cy) waits for 17 items of j4 test/apps/c @x64, queued for ada
  0:30  r44 (cy) waits for 23 items of j5 test/apps/wasm @x64, queued for ada
  0:30  r44 (cy) waits for 23 items of j6 test/apps/wasm @arm64, queued for ada
  0:30  r44 (cy) waits for 3 items of j7 test/apps/workbench @x64, queued for ada
  0:30  r44 (cy) waits for 1 items of j8 test/tools/bench @x64, queued for ada
  0:30  r44 (cy) waits for 240 items of j9 spec/native @x64, queued for ada
        … and 34 more
```

**Against today's gate**

```text
                                           gated         today
test: mean time to a verdict                   -             -
test: mean wait for a core                  0:00          0:00
test: longest wait                          0:00          0:00
checkpoint: mean                               -             -
integrate: mean                            18:04         23:21
pr: mean                                       -             -
last verdict at                            18:19         25:26
core-minutes spent                           191           382
jobs run                                      43            85
items run                                   4952          9897
items from evidence                            0             0
items shared between requests               4945             0
evenness of test delay across agents          1.00          1.00
```

### partial-overlap: A wider request runs only what a narrower one has not proven

ada's `test` ran the randomized optimizer check on seeds 1 to 100. Her `checkpoint` asks for seeds 1 to 1,000 on the same tree, and while that runs bo, reviewing the same tree, asks for seeds 1 to 500. Seeds are items, so coverage is set inclusion: no rule says that 1,000 seeds subsume 100.

- ✓ the checkpoint takes seeds 1 to 100 from evidence and runs 900
- ✓ bo runs nothing: 100 from evidence, 400 from ada's running job
- ✓ two jobs in all (100 seeds, 900 seeds)
- ✓ bo's verdict comes when ada's job ends, at 1:25

**Requests**

```text
request who   event      task          tree            at  waited   took  items: evidence/shared/run/deferred verdict
r1      ada   test       gvn-loads     ada.1         0:00    0:00   0:12  0/0/100/0                           pass
r3      ada   checkpoint gvn-loads     ada.1         1:00    0:00   0:25  100/0/900/0                         pass
r5      bo    test       review        ada.1         1:05       -   0:20  100/400/0/0                         pass
```

**Hosts**

```text
uu     x64    12 cores    7% busy     2 jobs  1.2 core-min
bling  arm64   4 cores    0% busy     0 jobs  0.0 core-min
```

**Timeline**

```text
                      0                                                           1:25
r1 ada test           #########                                                       
r3 ada checkpoint                                                  ###################
r5 bo test                                                             ###############
uu (12 cores)         ▁▁▁▁▁▁▁▁▁                                    ▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁
bling (4 cores)                                                                       
```

**What the scheduler noted**

```text
  1:05  r5 (bo) waits for 400 items of j4 mid/randomized @x64, running for ada
```

### supersede: An agent edits faster than its tests run: only the last request matters

cy works on variable-length arrays in the C front end and asks for `test` three times, six seconds apart, each on a new tree. A new request for the same task and event replaces the old one: its queued jobs are cancelled, its running jobs stopped, unless another request also waits for them.

- ✓ the first two requests are superseded, the third is answered: superseded, superseded, done
- ✓ the third passes
- ✓ 4 running jobs were stopped when their request was replaced
- ✓ 4.7 core-minutes, against 10.0 when all three run to their end
- ✓ the answer that matters comes at 0:52 (1:06 otherwise)

**Requests**

```text
request who   event      task          tree            at  waited   took  items: evidence/shared/run/deferred verdict
r1      cy    test       c-vla         cy.1          0:00    0:00   0:06  0/0/0/0                             superseded
r4      cy    test       c-vla         cy.2          0:06    0:00   0:06  0/0/0/0                             superseded
r7      cy    test       c-vla         cy.3          0:12    0:00   0:40  0/0/63/0                            pass
```

**Hosts**

```text
uu     x64    12 cores   46% busy     6 jobs  4.7 core-min
bling  arm64   4 cores    0% busy     0 jobs  0.0 core-min
```

**Timeline**

```text
                      0                                                           0:52
r1 cy test            ########                                                         superseded
r4 cy test                   ########                                                  superseded
r7 cy test                          ##################################################
uu (12 cores)         ▄▄▄▄▄▄▄▆▆▄▄▄▄▄▅█▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▃▃▃▃▃▃▃▃▃▃▃▃▃▃▃▃▃▃▃▃▃▃▃▃
bling (4 cores)                                                                       
```

**What the scheduler noted**

```text
  0:06  r1 superseded by r4
  0:12  r4 superseded by r7
```

## Who waits, and how long

Ranks, fair queueing, spare cores, backfilling, preemption and aging.

### waiting-on-an-answer: A short test does not wait behind two long runs

dax asks for `pr` on a change to the toolkit, which reaches every suite. fay asks for `integrate` on a C front-end change. A minute later eve starts iterating on join ordering in apps/query: a ten-second `test`, forty seconds of thought, twelve times. A `test` outranks the long runs, and the long runs leave two of uu's twelve cores free for work like hers. Today, eve would wait for one of uu's two slots.

- ✓ eve gets twelve verdicts
- ✓ each of eve's tests takes 0:10 on average, the longest 0:10
- ✓ none of them waits for a core
- ✓ today her first test takes 22:37: both slots of uu are held until a long run ends
- ✓ her twelfth verdict comes at 10:18; today at 32:45
- ✓ the long runs pass: dax after 18:33, fay after 35:34

**Requests**

```text
request who   event      task          tree            at  waited   took  items: evidence/shared/run/deferred verdict
r1      dax   pr         pass-api      dax.1         0:00    0:00  18:33  21/0/4973/0                         pass
r52     fay   integrate  c-vla         fay.1         0:20    2:15  35:34  0/0/3451/0                          pass
r85     eve   test       query-joins   eve.1         1:00    0:00   0:10  0/0/2/0                             pass
r87     eve   test       query-joins   eve.2         1:50    0:00   0:10  0/0/2/0                             pass
r89     eve   test       query-joins   eve.3         2:40    0:00   0:10  0/0/2/0                             pass
r91     eve   test       query-joins   eve.4         3:29    0:00   0:10  0/0/2/0                             pass
r93     eve   test       query-joins   eve.5         4:19    0:00   0:10  0/0/2/0                             pass
r95     eve   test       query-joins   eve.6         5:09    0:00   0:10  0/0/2/0                             pass
r97     eve   test       query-joins   eve.7         5:59    0:00   0:10  0/0/2/0                             pass
r99     eve   test       query-joins   eve.8         6:49    0:00   0:10  0/0/2/0                             pass
r101    eve   test       query-joins   eve.9         7:39    0:00   0:10  0/0/2/0                             pass
r103    eve   test       query-joins   eve.10        8:28    0:00   0:10  0/0/2/0                             pass
r105    eve   test       query-joins   eve.11        9:18    0:00   0:10  0/0/2/0                             pass
r107    eve   test       query-joins   eve.12       10:08    0:00   0:10  0/0/2/0                             pass
```

**Hosts**

```text
uu     x64    12 cores   83% busy    88 jobs  358.6 core-min
bling  arm64   4 cores   10% busy     6 jobs  14.2 core-min
```

**Timeline**

```text
                      0                                                          35:54
r1 dax pr             ##################################                              
r52 fay integrate     ....####........................################################
r85 eve test           ##                                                             
r87 eve test             #                                                            
r89 eve test              ##                                                          
r91 eve test                #                                                         
r93 eve test                 #                                                        
r95 eve test                   #                                                      
r97 eve test                    #                                                     
r99 eve test                      #                                                   
r101 eve test                      #                                                  
r103 eve test                        #                                                
r105 eve test                         #                                               
r107 eve test                           #                                             
uu (12 cores)         ▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▆▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▆▆▆▆▇▇▇▇▇▇▆▇▇▇▇▇▅
bling (4 cores)       ██▆██▇▄▂                                                        
```

**Against today's gate**

```text
                                           gated         today
test: mean time to a verdict                0:10          2:02
test: mean wait for a core                  0:00          1:52
test: longest wait                          0:00         22:27
checkpoint: mean                               -             -
integrate: mean                            35:34         26:05
pr: mean                                   18:33         23:27
last verdict at                            35:54         32:45
core-minutes spent                           373           378
jobs run                                      94            97
items run                                   8448          8469
items from evidence                           21             0
items shared between requests                  0             0
evenness of test delay across agents          1.00          1.00
```

### wide-job: A wide job is not starved by a stream of narrow ones

A Csmith campaign of 2,000 seeds runs as forty two-core batches, here not preemptible, and keeps uu busy. Thirty seconds in, gil asks for a checkpoint whose torture run is eight cores wide. It outranks the campaign but never fits in the two cores a finished batch frees. With backfilling, it reserves its start and batches run only where they do not delay it.

- ✓ with backfilling the wide job starts 0:25 after it was asked for
- ✓ without, it waits 6:36: until no batch is left to take the cores
- ✓ both pass
- ✓ all of it is done at 9:41 (9:40 without backfilling): holding cores for the wide job cost next to nothing overall

**Requests**

```text
request who   event      task          tree            at  waited   took  items: evidence/shared/run/deferred verdict
r1      fuzz  campaign   csmith        gil.1         0:00    0:00   9:41  0/0/2000/0                          pass
r42     gil   checkpoint c-vla         gil.1         0:30    0:25   3:00  0/0/1644/0                          pass
```

**Hosts**

```text
uu     x64    12 cores   79% busy    41 jobs  91.4 core-min
bling  arm64   4 cores    0% busy     0 jobs  0.0 core-min
```

**Timeline**

```text
                      0                                                           9:41
r1 fuzz campaign      ################################################################
r42 gil checkpoint       ...##################                                        
uu (12 cores)         ▇▇▇▇▇▇▆▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▄▃▃▃▃▂
bling (4 cores)                                                                       
```

### arm64-bottleneck: Three agents on four AArch64 cores

ada asks for the checkpoint of her AArch64 work: three spec runs, apps/wasm's tests (four cores wide) and the benchmarks' checksums, all on bling. bo and cy iterate on AArch64 changes of their own, each `test` a forty-script spec run on bling. The two who iterate should wait about equally, and the checkpoint, though outranked, must still end.

- ✓ bo and cy each get ten verdicts
- ✓ their tests take about the same: bo 0:22, cy 0:25 on average
- ✓ ada's checkpoint ends after 3:35
- ✓ bling is the bottleneck: 71% busy, uu 11%

**Requests**

```text
request who   event      task          tree            at  waited   took  items: evidence/shared/run/deferred verdict
r1      ada   checkpoint a64-addr      ada.1         0:00    0:00   3:35  0/0/914/0                           pass
r8      bo    test       a64-addr      bo.1          0:05    0:00   0:46  0/0/41/0                            pass
r11     cy    test       a64-addr      cy.1          0:08    0:00   0:56  0/0/41/0                            pass
r14     bo    test       a64-addr      bo.2          1:06    0:00   0:12  0/0/41/0                            pass
r17     cy    test       a64-addr      cy.2          1:19    0:00   0:12  0/0/41/0                            pass
r20     bo    test       a64-addr      bo.3          1:34    0:00   0:13  0/0/41/0                            pass
r23     cy    test       a64-addr      cy.3          1:46    0:00   1:13  0/0/41/0                            pass
r26     bo    test       a64-addr      bo.4          2:01    0:00   0:58  0/0/41/0                            pass
r29     bo    test       a64-addr      bo.5          3:14    0:00   0:33  0/0/41/0                            pass
r32     cy    test       a64-addr      cy.4          3:14    0:00   0:33  0/0/41/0                            pass
r35     bo    test       a64-addr      bo.6          4:02    0:00   0:12  0/0/41/0                            pass
r38     cy    test       a64-addr      cy.5          4:02    0:00   0:13  0/0/41/0                            pass
r41     bo    test       a64-addr      bo.7          4:30    0:00   0:12  0/0/41/0                            pass
r44     cy    test       a64-addr      cy.6          4:30    0:00   0:13  0/0/41/0                            pass
… and 7 more
```

**Hosts**

```text
uu     x64    12 cores   11% busy    21 jobs  8.9 core-min
bling  arm64   4 cores   71% busy    25 jobs  19.4 core-min
```

**Timeline**

```text
                      0                                                           6:48
r1 ada checkpoint     ###########################.######                              
r8 bo test            ###...###                                                       
r11 cy test            ###....###                                                     
r14 bo test                     ###                                                   
r17 cy test                       ###                                                 
r20 bo test                         ###                                               
r23 cy test                           ###.......###                                   
r26 bo test                              ###....###                                   
r29 bo test                                         ######                            
r32 cy test                                         ######                            
r35 bo test                                                 ##                        
r38 cy test                                                 ###                       
r41 bo test                                                     ###                   
r44 cy test                                                     ###                   
uu (12 cores)         ▂▄▄       ▁▁▁▁▁▁▁▁▁▁▁         ▁▃▁     ▃▃  ▂▃▁ ▁▃▂  ▃▂  ▂▃▁  ▁▁  
bling (4 cores)       ██████████▇███▆▇▅██████████████████▅  ██  ▅█▃ ▃█▅  ██  ▆█▂ ▁▄▃  
```

### sweep-yields: Background work yields, and keeps what it finished

ada's background sweep runs everything her mid change reaches, each suite one preemptible job, the longest first. Four minutes in, xz, zstd and micropython, each minutes long, hold every core of uu. bo asks for a ten-second `test`. Work that can be stopped at once may use the cores other long work must leave free; an urgent job that has waited two seconds stops the piece that started last. The items that piece had finished stay proven, and a new job takes the rest.

- ✓ bo's test starts 0:03 after it was asked for
- ✓ one piece was stopped: realworld/xz, with 6 of its 20 items done; the other 14 went to a new job
- ✓ the sweep still proves all 4945 of its items
- ✓ with neither preemption nor spare cores, bo waits 2:49 for a long piece to end
- ✓ with spare cores and no preemption bo does not wait, but the sweep, on ten cores, ends at 18:12 instead of 15:32

**Requests**

```text
request who   event      task          tree            at  waited   took  items: evidence/shared/run/deferred verdict
r1      ada   sweep      gvn-loads     ada.1         0:00    0:00  15:32  0/0/4945/0                          pass
r44     bo    test       query-joins   bo.1          4:00    0:03   0:13  0/0/2/0                             pass
```

**Hosts**

```text
uu     x64    12 cores   97% busy    39 jobs  180.8 core-min
bling  arm64   4 cores   18% busy     5 jobs  10.9 core-min
```

**Timeline**

```text
                      0                                                          15:32
r1 ada sweep          ################################################################
r44 bo test                           ##                                              
uu (12 cores)         ████████████████████████████▇████▆▇▇▇▇▇▇▇▇██████████▅▇█████████▅
bling (4 cores)       █████▄▆███▇▄▄▁                                                  
```

**What the scheduler noted**

```text
  4:03  j38 realworld/xz stopped on uu with 6 of 20 items done; j46 has the other 14
```

### campaign-in-the-gaps: A campaign fills idle cores without slowing anyone waiting

ada and eve iterate for ten minutes; their tests need a few cores for a few seconds at a time, and uu is mostly idle. The same ten minutes with a Csmith campaign of 2,000 seeds in the queue at the lowest rank.

- ✓ the campaign's 2,000 seeds are done at 8:34
- ✓ tests take 0:21 on average with the campaign, 0:18 without
- ✓ uu did 105 core-minutes of work instead of 29
- ✓ all 22 tests pass

**Requests**

```text
request who   event      task          tree            at  waited   took  items: evidence/shared/run/deferred verdict
r1      ada   test       gvn-loads     ada.1         0:00    0:00   0:27  0/0/301/0                           pass
r5      fuzz  campaign   csmith        main          0:00    0:00   8:34  0/0/2000/0                          pass
r46     eve   test       query-joins   eve.1         0:07    0:00   0:10  0/0/2/0                             pass
r48     eve   test       query-joins   eve.2         0:52    0:03   0:13  0/0/2/0                             pass
r51     ada   test       gvn-loads     ada.2         0:57    0:03   0:31  0/0/301/0                           pass
r57     eve   test       query-joins   eve.3         1:39    0:03   0:13  0/0/2/0                             pass
r60     ada   test       gvn-loads     ada.3         1:58    0:03   0:31  0/0/301/0                           pass
r66     eve   test       query-joins   eve.4         2:27    0:02   0:12  0/0/2/0                             pass
r69     ada   test       gvn-loads     ada.4         2:59    0:03   0:32  0/0/301/0                           pass
r74     eve   test       query-joins   eve.5         3:14    0:03   0:13  0/0/2/0                             pass
r77     ada   test       gvn-loads     ada.5         4:01    0:03   0:38  0/0/301/0                           pass
r81     eve   test       query-joins   eve.6         4:02    0:02   0:12  0/0/2/0                             pass
r85     eve   test       query-joins   eve.7         4:49    0:03   0:13  0/0/2/0                             pass
r88     ada   test       gvn-loads     ada.6         5:09    0:03   0:32  0/0/301/0                           pass
… and 9 more
```

**Hosts**

```text
uu     x64    12 cores   86% busy   104 jobs  104.5 core-min
bling  arm64   4 cores    0% busy     0 jobs  0.0 core-min
```

**Timeline**

```text
                      0                                                          10:10
r1 ada test           ###                                                             
r5 fuzz campaign      ######################################################          
r46 eve test          ##                                                              
r48 eve test               ##                                                         
r51 ada test                ####                                                      
r57 eve test                    ##                                                    
r60 ada test                      ####                                                
r66 eve test                         ##                                               
r69 ada test                            .####                                         
r74 eve test                              ##                                          
r77 ada test                                   #####                                  
r81 eve test                                   ##                                     
r85 eve test                                        ##                                
r88 ada test                                          ####                            
uu (12 cores)         ███████████████████████████████████████▇███████████▇▇▄▂▁ ▁▅▃▂   
bling (4 cores)                                                                       
```

**What the scheduler noted**

```text
  0:55  j10 csmith stopped on uu with 20 of 50 items done; j50 has the other 30
  1:00  j13 csmith stopped on uu with 0 of 50 items done; j55 has the other 50
  1:00  j12 csmith stopped on uu with 0 of 50 items done; j56 has the other 50
  1:42  j18 csmith stopped on uu with 5 of 50 items done; j59 has the other 45
  2:01  j20 csmith stopped on uu with 0 of 50 items done; j64 has the other 50
  2:01  j19 csmith stopped on uu with 27 of 50 items done; j65 has the other 23
  2:30  j24 csmith stopped on uu with 8 of 50 items done; j68 has the other 42
  3:02  j28 csmith stopped on uu with 0 of 50 items done; j73 has the other 50
        … and 14 more
```

### no-class-starves: The lowest rank still gets its turn

Three agents keep uu saturated with `integrate` requests, one after another, for forty minutes. A Csmith campaign waits at the lowest rank. Each five minutes a job waits raises it one rank, so after thirty minutes nothing ranks above it; among equals the campaign's requester has used the least and goes first.

- ✓ with aging, 1250 of the campaign's 2,000 seeds have run after forty minutes
- ✓ without it, 0: there is always an integrate job to run first
- ✓ its first batch starts at 35:20: after thirty minutes (six ranks, five minutes each) it is first in line, and starts when cores come free

**Requests**

```text
request who   event      task          tree            at  waited   took  items: evidence/shared/run/deferred verdict
r1      ada   integrate  gvn-loads     ada.1         0:00    0:00  18:35  0/0/4945/0                          pass
r44     cy    integrate  c-vla         cy.1          0:00    2:36  35:22  0/0/3451/0                          pass
r77     dax   integrate  pass-api      dax.1         0:00    3:12      -  0/0/915/0                           active
r128    fuzz  campaign   csmith        main          0:00   35:20      -  0/0/1250/0                          active
r169    ada   integrate  gvn-loads     ada.2        18:35    0:00      -  0/0/912/0                           active
r212    cy    integrate  c-vla         cy.2         35:22    0:00      -  0/0/169/0                           active
```

**Hosts**

```text
uu     x64    12 cores   83% busy   101 jobs  397.8 core-min
bling  arm64   4 cores   24% busy    17 jobs  39.0 core-min
```

**Timeline**

```text
                      0                                                          40:00
r1 ada integrate      ##############################                                  
r44 cy integrate      ....###......####............############################       
r77 dax integrate     .....#######....####............................................ active
r128 fuzz campaign    ........................................................######## active
r169 ada integrate                                 ######............................. active
r212 cy integrate                                                             ####.... active
uu (12 cores)         ▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▆▆▆▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▆▇▇▇▇▇▇▇▇▇▇▇▇
bling (4 cores)       ██▆███▇▅██▅▁                 ▂█▇▇█▄                     ▂▄▄▁    
```

## What goes wrong

Failing checks, flakes, slow and hung jobs, lost and sick hosts, missing data, and a restart of the scheduler itself.

### fail-fast: A failing check ends the request early and frees its cores

cy's VLA change breaks one c-testsuite program. Her `test` asks for three test files of apps/c (about forty seconds on four cores) and sixty c-testsuite programs (about twenty), and says to stop at the first failure. The verdict should come when the corpus job ends, and the apps/c job, which only this request waits for, should be stopped. After her fix the same request passes.

- ✓ the verdict is fail, for one item: corpus/c-testsuite prog7
- ✓ it comes after 0:21, when the corpus job ends
- ✓ the apps/c job is stopped after 0:22 instead of running its forty seconds
- ✓ its three test files are reported as not run, not as passed
- ✓ after the fix all 63 items run and pass

**Requests**

```text
request who   event      task          tree            at  waited   took  items: evidence/shared/run/deferred verdict
r1      cy    test       c-vla         cy.1          0:00    0:00   0:21  0/0/63/0                            fail
r4      cy    test       c-vla         cy.2          2:00    0:00   0:40  0/0/63/0                            pass
```

**Hosts**

```text
uu     x64    12 cores   17% busy     4 jobs  5.5 core-min
bling  arm64   4 cores    0% busy     0 jobs  0.0 core-min
```

**Timeline**

```text
                      0                                                           2:40
r1 cy test            #########                                                        fail
r4 cy test                                                           #################
uu (12 cores)         ▄▄▄▄▄▄▄▄▂                                       ▄▄▄▄▄▄▄▄▃▃▃▃▃▃▃▃
bling (4 cores)                                                                       
```

### flaky: A failure that passes on a second run is a flake, not a pass

bo asks for `pr` on his AArch64 change and asks for failures to be confirmed. One spec script fails on bling and passes when run again on the same inputs. The request must not pass, the item must not become evidence, and the next request for it must run it again.

- ✓ the pull request does not pass: spec/native script17 is flaky (failed in j6, passed in j10 on the same inputs)
- ✓ one more job ran, for that one script
- ✓ the next request takes the other 239 scripts from evidence and runs the flaky one again
- ✓ the scheduler remembers the item as flaky on these inputs

**Requests**

```text
request who   event      task          tree            at  waited   took  items: evidence/shared/run/deferred verdict
r1      bo    pr         a64-addr      bo.1          0:00    0:00   6:02  4054/0/940/0                        fail
r11     bo    checkpoint a64-addr      bo.1         10:00    0:00   0:05  239/0/1/0                           pass
```

**Hosts**

```text
uu     x64    12 cores   14% busy     3 jobs  16.9 core-min
bling  arm64   4 cores   28% busy     7 jobs  11.3 core-min
```

**Timeline**

```text
                      0                                                          10:05
r1 bo pr              #######################################                          fail
r11 bo checkpoint                                                                    #
uu (12 cores)         ▅▅▄▄▄▄▃▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁                          
bling (4 cores)       ████████▆▄▆█████▇▄▄▄▂                                          ▂
```

**What the scheduler noted**

```text
  0:38  j10 reruns 1 failed items of j6 spec/native @arm64
```

### slow-not-hung: A job that times out under load is given one more, longer run

suites.ts notes that xz's round-trip suite takes 14 minutes on a busy uu and over 20 beside Csmith; its timeout is 45. Here it runs four times slower than declared. The scheduler stops it at 45 minutes, keeps the 18 runs it had finished, and gives the other two one more job with twice the time.

- ✓ one timeout, one retry
- ✓ the retry runs the 2 runs the first attempt had not reached, not all 20
- ✓ the request passes after 46:19
- ✓ without the retry it fails with 2 runs timed out, and says so: "timed out after 45.0 min on uu"

**Requests**

```text
request who   event      task          tree            at  waited   took  items: evidence/shared/run/deferred verdict
r1      dax   checkpoint ladder-xz     dax.1         0:00    0:00  46:19  0/0/40/0                            pass
```

**Hosts**

```text
uu     x64    12 cores   21% busy     3 jobs  116.7 core-min
bling  arm64   4 cores    0% busy     0 jobs  0.0 core-min
```

**Timeline**

```text
                      0                                                          46:19
r1 dax checkpoint     ################################################################
uu (12 cores)         ▃▃▃▃▃▃▃▃▃▃▃▃▃▃▃▃▂▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁
bling (4 cores)                                                                       
```

**What the scheduler noted**

```text
 45:01  j3 realworld-rt/xz @x64 timed out on uu after 45.0 min; j4 runs it once more with 90.0 min
```

### hung: A job that hangs fails as a timeout, twice, and nothing else waits for it

The image check of apps/gb hangs. eve's checkpoint asks for it beside three other checks. It is stopped at its timeout, run once more with twice the time, stopped again, and reported as timed out. The other checks pass meanwhile and its core is the only one held.

- ✓ the verdict is fail: gb/image-check timeout (timed out after 30.0 min on uu, attempt 2)
- ✓ it comes after 45:02: 15 minutes, then 30
- ✓ the other three checks passed within the first minute

**Requests**

```text
request who   event      task          tree            at  waited   took  items: evidence/shared/run/deferred verdict
r1      eve   checkpoint gb-audio      eve.1         0:00    0:00  45:02  0/0/8/0                             fail
```

**Hosts**

```text
uu     x64    12 cores    9% busy     5 jobs  46.1 core-min
bling  arm64   4 cores    0% busy     0 jobs  0.0 core-min
```

**Timeline**

```text
                      0                                                          45:02
r1 eve checkpoint     ################################################################ fail
uu (12 cores)         ▂▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁
bling (4 cores)                                                                       
```

**What the scheduler noted**

```text
 15:01  j5 gb/image-check @x64 timed out on uu after 15.0 min; j6 runs it once more with 30.0 min
 45:02  j6 gb/image-check @x64 timed out on uu after 30.0 min
```

### host-lost: A host drops out: its jobs wait for it, and nobody is told "pass" meanwhile

ada asks for the checkpoint of her AArch64 work and wants a report after three minutes whatever the state. bling drops off the network two and a half minutes in, and is back after eight. What bling had finished stays proven. Its running jobs are queued again. The three-minute report says what is known and what is owed.

- ✓ after three minutes: no verdict, 651 items known, 263 owed
- ✓ asked why at five minutes: "spec/rt-native @arm64, 240 items: queued 5.0 min, rank 1: bling unreachable"
- ✓ 1 job was running on bling (apps/wasm's tests); it was queued again
- ✓ the verdict, pass, comes at 9:35, after bling is back
- ✓ 3 of its five AArch64 jobs had ended before the loss and did not run again; 2 ran after it

**Requests**

```text
request who   event      task          tree            at  waited   took  items: evidence/shared/run/deferred verdict
r1      ada   checkpoint a64-addr      ada.1         0:00    0:00   9:35  0/0/914/0                           pass
```

**Hosts**

```text
uu     x64    12 cores    1% busy     1 jobs  0.7 core-min
bling  arm64   4 cores   37% busy     6 jobs  14.3 core-min
```

**Timeline**

```text
                      0                                                           9:35
r1 ada checkpoint     #################....................................###########
uu (12 cores)         ▁▁                                                              
bling (4 cores)       ████████▅▄▄▇████▅                                    ▅██████▄▄▄▄
```

**What the scheduler noted**

```text
  0:00  uu joined: x64, 12 cores
  0:00  bling joined: arm64, 4 cores
  2:30  bling lost with 1 jobs running
  2:30  j6 test/apps/wasm @arm64 did not run on bling (bling was lost); queued again as j8
  8:00  bling is back
```

### sick-host: A host that fails every job fast does not eat the queue

CTK-017 records a fresh copy on uu without node_modules: every runner died with ERR_MODULE_NOT_FOUND. A host like that ends jobs in seconds and so looks like the fastest host in the cluster. Here uu is broken for five minutes while ada and cy ask for `integrate`; vv, a second x86-64 machine without the corpora, is healthy. After three such failures in a row uu gets no jobs for two minutes, then one job as a probe, then four minutes, then a probe again.

- ✓ both requests pass, once uu is whole again
- ✓ 8 jobs died on uu in all: the ones already started when it was found out, and one probe; it was paused 2 times
- ✓ meanwhile 11 jobs that need no corpus ran on vv
- ✓ without the pause, 178 jobs die on uu and both requests end incomplete, with 6190 items never run

**Requests**

```text
request who   event      task          tree            at  waited   took  items: evidence/shared/run/deferred verdict
r1      ada   integrate  gvn-loads     ada.1         0:00    0:00  22:18  0/0/4945/0                          pass
r49     cy    integrate  c-vla         cy.1          0:05    2:31  37:18  0/0/3451/0                          pass
```

**Hosts**

```text
uu     x64    12 cores   69% busy    64 jobs  309.9 core-min
vv     x64     8 cores   14% busy    12 jobs  40.7 core-min
bling  arm64   4 cores    9% busy     6 jobs  14.2 core-min
```

**Timeline**

```text
                      0                                                          37:23
r1 ada integrate      ########..#############################                         
r49 cy integrate      ....#########............####........###########################
uu (12 cores)         ▁         ▁▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▆▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▆
vv (8 cores)          ▆▆▆▆▆▆▆▆▆▆▅▄▁                                                   
bling (4 cores)       ██▆██▆▄▁                                                        
```

**What the scheduler noted**

```text
  0:00  uu joined: x64, 12 cores
  0:00  vv joined: x64, 8 cores
  0:00  bling joined: arm64, 4 cores
  0:03  uu takes no jobs for 2.0 min: 3 infrastructure failures in a row (ERR_MODULE_NOT_FOUND: node_modules is missing in the copy)
  2:06  uu takes no jobs for 4.0 min: 8 infrastructure failures in a row (ERR_MODULE_NOT_FOUND: node_modules is missing in the copy)
  6:26  uu takes jobs again: its probe ran
```

### nowhere-to-run: A check no host can run fails at once, with the reason

The Game Boy ROMs are not on this uu. eve's checkpoint includes the image check, which needs them. And bo asks for an AArch64 run in a cluster that has no AArch64 host. Neither may be skipped quietly and neither may wait for ever: both end incomplete, naming what is missing.

- ✓ eve's verdict is incomplete, not pass: gb/image-check: no x64 host has data:gb-roms
- ✓ her other three checks ran and passed
- ✓ bo's is incomplete after 0:12: 40 items, "no arm64 host"; his x86-64 test file ran

**Requests**

```text
request who   event      task          tree            at  waited   took  items: evidence/shared/run/deferred verdict
r1      eve   checkpoint gb-audio      eve.1         0:00    0:00   0:20  0/0/8/0                             incomplete
r5      bo    test       a64-addr      bo.1          0:00    0:00   0:12  0/0/41/0                            incomplete
```

**Hosts**

```text
uu     x64    12 cores   36% busy     4 jobs  1.5 core-min
```

**Timeline**

```text
                      0                                                           0:20
r1 eve checkpoint     ################################################################ incomplete
r5 bo test            ########################################                         incomplete
uu (12 cores)         ▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▃▃▃▃▃▃▃▃▃▃▃▃▃▃▃▂▂▂▂▂▂▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁
```

**What the scheduler noted**

```text
  0:00  r1 gb/image-check @x64: no x64 host has data:gb-roms
  0:00  r5 spec/native @arm64: no arm64 host
```

### scheduler-restart: The scheduler restarts in the middle of everything

ada and cy have `integrate` running, with jobs on both hosts and many queued. The scheduler process dies and a new one starts from its last snapshot, which is plain JSON. The hosts' jobs never noticed. Nothing should run twice, nothing should be lost, and what was proven before must still be evidence afterwards.

- ✓ 74 jobs ran, each once: as many as without the restart
- ✓ all three requests pass
- ✓ their verdicts come when they would have without it: ada integrate 18:12, ada pr 19:12, cy integrate 35:00
- ✓ 7 jobs that were running across the restart reported to the new scheduler and were accepted
- ✓ ada's pull request, asked for afterwards, needs no job: 4994 items from evidence, some of it proven before the restart

**Requests**

```text
request who   event      task          tree            at  waited   took  items: evidence/shared/run/deferred verdict
r1      ada   integrate  gvn-loads     ada.1         0:00    0:00  18:12  0/0/4945/0                          pass
r44     cy    integrate  c-vla         cy.1          0:05    2:31  34:55  0/0/3451/0                          pass
r77     ada   pr         gvn-loads     ada.1        19:12       -   0:00  4994/0/0/0                          pass
```

**Hosts**

```text
uu     x64    12 cores   83% busy    68 jobs  349.3 core-min
bling  arm64   4 cores   10% busy     6 jobs  14.0 core-min
```

**Timeline**

```text
                      0                                                          35:00
r1 ada integrate      ##################################                              
r44 cy integrate      ....####......#####..............###############################
r77 ada pr                                               .                            
uu (12 cores)         ▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▆▇▇▇▆▇▇▇▇▆
bling (4 cores)       ██▅██▇▄▃                                                        
```

## More than cores

Exclusive devices, data that is on one host only, machines that join, and jobs in order.

### one-at-a-time: The P4 board and the timing CPUs take one job at a time

gus and hal both changed the RV32 backend, and each checkpoint ends with the spec suite on the ESP32-P4 board, nine minutes. ivy and jon each ask for a timed benchmark run on uu's reserved CPUs, six minutes. dax's pull request keeps uu's other cores busy throughout. The board runs must not overlap, nor the timed runs, and neither waits for the cores of the gate.

- ✓ the board: 0:03 to 8:54, then 8:54 to 18:00
- ✓ the timing CPUs: 0:00 to 6:06, then 6:06 to 12:15
- ✓ the first of each starts at once, though the pull request has uu busy
- ✓ hal, asking why at one minute, is told: "p4/spec @x64, 240 items: queued 50 s, rank 2: board:p4 on uu is held by j55"
- ✓ all five requests pass

**Requests**

```text
request who   event      task          tree            at  waited   took  items: evidence/shared/run/deferred verdict
r1      dax   pr         pass-api      dax.1         0:00    0:00  22:34  21/0/4973/0                         pass
r52     gus   checkpoint rv32-sched    gus.1         0:00    0:03   8:54  0/0/700/0                           pass
r56     ivy   timing     timing        ivy.1         0:00    0:00   6:06  0/0/13/0                            pass
r59     jon   timing     timing        jon.1         0:05    6:01  12:10  0/0/13/0                            pass
r61     hal   checkpoint rv32-sched    hal.1         0:10    0:32  17:50  0/0/700/0                           pass
```

**Hosts**

```text
uu     x64    12 cores   78% busy    55 jobs  211.4 core-min
bling  arm64   4 cores   12% busy     5 jobs  10.8 core-min
```

**Timeline**

```text
                      0                                                          22:34
r1 dax pr             ################################################################
r52 gus checkpoint    ##########################                                      
r56 ivy timing        ##################                                              
r59 jon timing        .................##################                             
r61 hal checkpoint    .########................###########################            
uu (12 cores)         ▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▆▆▆▆▆▆▆▆▆▆▆▆▆▆▆▆▆▆▆▆▆▆▆▆▆▆▆▅▆▆▆▆▆▆▆▅▇▇▇▇▇▇▇▇▇▇▇▇▆
bling (4 cores)       ███▆▆██▅▄                                                       
```

### a-machine-joins: A second x86-64 machine joins: it takes what it can run

ada and cy ask for `integrate`. Three minutes in, vv joins: eight cores, x86-64, with the spec data and wasi-libc but none of the corpora. Jobs that need a corpus keep to uu; everything else may go to vv.

- ✓ 12 jobs ran on vv after it joined: test/apps/c, bench, spec/native, spec/native-checked …
- ✓ none of them needed data vv does not have
- ✓ both requests pass
- ✓ the last verdict comes at 31:03 instead of 35:00: most of this work is the ladder, which only uu can run

**Requests**

```text
request who   event      task          tree            at  waited   took  items: evidence/shared/run/deferred verdict
r1      ada   integrate  gvn-loads     ada.1         0:00    0:00  15:47  0/0/4945/0                          pass
r44     cy    integrate  c-vla         cy.1          0:05    2:31  30:58  0/0/3451/0                          pass
```

**Hosts**

```text
uu     x64    12 cores   83% busy    56 jobs  309.0 core-min
bling  arm64   4 cores   11% busy     6 jobs  14.0 core-min
vv     x64     8 cores   18% busy    12 jobs  40.5 core-min
```

**Timeline**

```text
                      0                                                          31:03
r1 ada integrate      #################################                               
r44 cy integrate      .....####.....########..........################################
uu (12 cores)         ▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▆▇▇▇▇▇▇▅
bling (4 cores)       ██▆▇██▆▄▂                                                       
vv (8 cores)                ▅▆▆▆▆▆▆▆▆▆▆▅▄▄▄▁                                          
```

**What the scheduler noted**

```text
  0:00  uu joined: x64, 12 cores
  0:00  bling joined: arm64, 4 cores
  3:00  vv joined: x64, 8 cores
```

### build-once: Jobs in order: compile the corpus once, then every engine

Today each engine's torture job compiles the 1,644 programs itself (55 seconds of each run). Here cy's request compiles them once and runs the three engines after it. In a second run of the scenario three programs fail to compile: the engines must not run, and must not be reported as passed.

- ✓ the three engines start when the build ends, at 0:57
- ✓ the request passes after 9:17
- ✓ when the build fails, no engine job runs
- ✓ the verdict is fail after 0:57: 3 programs failed to compile, 4932 runs are reported as not run ("corpus/torture-build, which it runs after, did not pass")

**Requests**

```text
request who   event      task          tree            at  waited   took  items: evidence/shared/run/deferred verdict
r1      cy    checkpoint c-vla         cy.1          0:00    0:00   9:17  0/0/6576/0                          pass
```

**Hosts**

```text
uu     x64    12 cores   56% busy     4 jobs  62.3 core-min
bling  arm64   4 cores    0% busy     0 jobs  0.0 core-min
```

**Timeline**

```text
                      0                                                           9:17
r1 cy checkpoint      ################################################################
uu (12 cores)         ▃▃▃▃▃▃▄▅▅▅▅▅▅▅▅▅▅▅▅▅▅▅▅▅▅▅▅▅▅▅▅▅▅▅▅▅▅▅▅▅▅▅▅▅▅▅▅▅▅▅▃▃▃▃▃▃▃▃▃▃▃▃▃▃
bling (4 cores)                                                                       
```

## All of it at once

Five agents and a campaign, under this scheduler and under a model of today's gate.

### merge-day: Five agents, five kinds of work, one day

ada works on load forwarding in mid (six iterations, a checkpoint every three, then `integrate` and `pr`); her third and fourth trees have a bug that breaks one randomized seed and 2% of the torture programs. bo works on AArch64 addressing modes, cy on VLAs in the C front end, dax on the zstd rung of the ladder, eve on join ordering in apps/query; each iterates, checkpoints and ends with `pr`. A Csmith campaign of 2,000 seeds waits in the background. Each agent thinks for a while after a verdict and then asks again, so a slow verdict delays everything after it. The same script runs under a model of today's gate.

- ✓ all five pull requests pass; the last verdict comes at 49:03
- ✓ every test gets the same verdict under both: ada ..FF..  bo ........  cy .....  dax ....  eve ............
- ✓ ada's bug shows in her third test, 0:38 after she asked: mid/randomized seed42, and 5 of the 200 torture programs
- ✓ a test waits 2.7 s for a core on average and takes 0:39 in all; today it waits 1:59 and takes 2:36
- ✓ today the last pull request's verdict comes at 82:55
- ✓ 571 core-minutes of work instead of 1066, the campaign's 2000 seeds included in both

**Requests**

```text
request who   event      task          tree            at  waited   took  items: evidence/shared/run/deferred verdict
r1      ada   test       gvn-loads     ada.1         0:00    0:00   0:27  0/0/301/0                           pass
r5      fuzz  campaign   csmith        main          0:00    0:00  25:40  0/0/2000/0                          pass
r46     bo    test       a64-addr      bo.1          0:10    0:00   0:14  0/0/41/0                            pass
r50     cy    test       c-vla         cy.1          0:20    0:03   0:43  0/0/63/0                            pass
r55     dax   test       ladder-zstd   dax.1         0:30    0:03   2:45  0/0/5/0                             pass
r58     eve   test       query-joins   eve.1         0:40    0:03   0:13  0/0/2/0                             pass
r61     bo    test       a64-addr      bo.2          0:54    0:00   0:14  0/0/41/0                            pass
r65     ada   test       gvn-loads     ada.2         1:12    0:03   0:46  0/0/301/0                           pass
r71     eve   test       query-joins   eve.2         1:23    0:00   0:10  0/0/2/0                             pass
r73     bo    test       a64-addr      bo.3          1:39    0:00   0:15  0/0/41/0                            pass
r77     eve   test       query-joins   eve.3         2:03    0:03   0:13  0/0/2/0                             pass
r79     cy    test       c-vla         cy.2          2:03    0:13   0:54  0/0/63/0                            pass
r84     bo    test       a64-addr      bo.4          2:24    0:00   0:15  0/0/41/0                            pass
r88     bo    checkpoint a64-addr      bo.4          2:39    0:00   3:05  41/0/873/0                          pass
… and 35 more
```

**Hosts**

```text
uu     x64    12 cores   90% busy   217 jobs  532.3 core-min
bling  arm64   4 cores   20% busy    24 jobs  38.4 core-min
```

**Timeline**

```text
                      0                                                          49:03
r1 ada test           #                                                               
r5 fuzz campaign      ##################################                              
r46 bo test           #                                                               
r50 cy test           ##                                                              
r55 dax test          #####                                                           
r58 eve test          ##                                                              
r61 bo test            #                                                              
r65 ada test           ##                                                             
r71 eve test           ##                                                             
r73 bo test             #                                                             
r77 eve test            #                                                             
r79 cy test             ##                                                            
r84 bo test              #                                                            
r88 bo checkpoint        #####                                                        
uu (12 cores)         ███████████▇███▇███████████████▇▇▇▇▆▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▆
bling (4 cores)       ▁▁▁▅█▆▇▂▁▁▁▇█▆██▅█▇▄▄                                           
```

**Against today's gate**

```text
                                           gated         today
test: mean time to a verdict                0:39          2:36
test: mean wait for a core                  0:03          1:59
test: longest wait                          0:15         26:56
checkpoint: mean                            4:42          3:32
integrate: mean                            29:33         31:21
pr: mean                                    3:02         21:35
last verdict at                            49:03         82:55
core-minutes spent                           571          1066
jobs run                                     241           335
items run                                  16690         30643
items from evidence                        27958         13805
items shared between requests                  0             0
evenness of test delay across agents          0.99          0.39
```

**When each pull request had its verdict (gated / today)**

```text
ada    34:35   45:49
bo     24:56   40:44
cy     49:03   71:31
dax    31:26   82:55
eve    12:04   69:18
```

