---
Title: Implementation diary
Ticket: CTK-OS-012
Status: active
Topics:
    - backend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "From trying an interpreter as a Courier guest to a home that waits for people."
LastUpdated: 2026-12-23T16:45:00-05:00
WhatFor: ""
WhenToUse: ""
---

# Implementation diary

## Step 1: Can Courier carry programs that ask people things?

### Prompt Context

**User prompt (verbatim)**

> ok let's go back to the UI stuff, i don't really care about the phd thesis stuff per se, instead want to focus on concrete applications and how to build this for real. What do you think?

> ok actually look again, in os there's a thing called "courier" which might be interesting?

> open PR

**Assistant interpretation** Find out whether Courier can be the base of an application whose programs ask people questions, show it with something that runs, and send the changes it needs.

### What I did

Started from `1c3b9de1`. I gave Courier an existing guest first: Lua 5.4 with a small language for screens, compiled to WebAssembly by Zig. The planner refused only `memory.grow`, which I replaced by a counter over a memory of fixed size. Then I went the other way round and ran programs in plain JavaScript on `apps/js`, whose suspended async functions are explicit frames, with only Courier's home and `serve` underneath.

### What didn't work

Lowering the Lua guest stopped with

```text
TkError: verify-ssa: after atomic#3: 1 problem
  jump (jump) in next41 uses %223, which does not dominate it
```

This is a bug in `continueAt`: a constant defined in a loop head and used after the loop. It has a pull request of its own, from the branch `ctk/continue-constants`.

With that fixed the guest was lowered in 87 s. It has 2,392 sites. The program grew from 62,076 to 1,910,085 Mid values, because every site gets a copy of the rest of its function, and an interpreter's main function is large and full of calls. The process was then killed for lack of memory (`Killed`). Courier suits small compiled programs, not interpreters.

### What worked

A recipe in JavaScript with seven questions waits as 905 to 1,650 bytes of JSON. I ran 1,600 of them in 40 tests, with one worker in Node.js and one in Bun, while a test program killed the workers (173 times) and the home (44 times) at random moments. All runs ended with the expected actions. The journals held 16,000 performed requests, all with different numbers. Two devices answered the same question at the same moment 2,969 times. No question took two answers.

An early version of that test hung in some runs. The cause was in the test: it stopped restarting the home as soon as the last run was done, although the home had just been killed.

### What should be reviewed

- `request` in `home.ts`: a question that is open and one that is new take different paths to the same reply without an answer.
- `update` trusts whoever made the image, as `park` does.

### Checks

`npx tsc -p` for `os/courier`, `os/glass`, `os/continuum` and `os/keys`. The tests of `os/courier`, `os/glass`, `os/continuum`, `os/keys` and `packages/continuations`, with `TK_CHECKS` off and on, on x86-64 only.

`npm run -s gate -- test --base origin/main --here` passed all 25 items of its x86-64 part. The machine I worked on cannot reach uu or bling, so `test/os/courier` on AArch64 and a checkpoint have not run.

## Step 2: Two mistakes that the automatic review found

The Codex review of [#135](https://github.com/go-go-golems/compiler-toolkit/pull/135) at `b567b40` had two findings, and both were right.

- `update` called `perform` for the new version's request and dropped the answer. The next worker then had it performed again. `update` no longer takes the request and performs nothing. The worker makes the request as usual.
- `reply` checked only the request number. After an update, a device that still showed the old question could answer the new one, because both had the same number. Questions now have an `id` of their own.

The new test "an update takes back an open question, and does what the new program asks once" covers both.
