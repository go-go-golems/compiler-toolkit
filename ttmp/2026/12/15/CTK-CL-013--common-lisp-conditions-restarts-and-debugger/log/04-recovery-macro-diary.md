---
Title: Recovery macro diary
Ticket: CTK-CL-013
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Compiling recovery control into ordinary dynamic and lexical scopes."
LastUpdated: 2026-12-15T10:20:33.514183811-05:00
WhatFor: "Track source-level handler, restart, ASSERT and CHECK-TYPE behavior."
WhenToUse: "When reviewing CTK-CL-013 macro expansion, cleanup and restart association."
---

# Recovery macro diary

## Step 1 — Decide which scopes own the callback and clause bodies

I read the uploaded design at 5b92a52 and traced the live expander, place plans and VM exits. A handler must run in the signaling context and an escaping clause must run in the receiving context.

### Prompt Context

**User prompt (verbatim)**

> ok, the goal is to create an industrial-grade lisp compiler. continue following the roadmap and for whatever tickets ahead of you Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
>
> As you then go trough the tickets and work (in parallel subagents or serially), before you start a ticket, make sure to flesh out the design document in full with all the gained new knowledge, and then start working on them, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)
>
> After each ticket is done,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>
> Do add some "retrospective" tickets in there that are used to assess and refactor and tighten up things and take a step back, to stay in line with building a powerful reusable toolkit, using common lisp as a pressure point to make the thing coherent, elegant, reusable, consistent, around a set of sound core components.
>
> Leverage the fact that we can so easily define IRs and compiler passes and different approaches to be bold and not hesitate to run experiments and try different avenues.
>
>  Commit and push the bsidian vault when done (go-go-parc vault).

**Assistant interpretation** Implement source-level recovery control and correctable place operations while the coordinator installs Lisp condition and restart services.

**Inferred user intent** Preserve lexical binding, dynamic context, nonlocal exit behavior and observable values across real interactive recovery.

### What I did

I created this log with `docmgr doc add --ticket CTK-CL-013 --doc-type log --title 'Recovery macro diary'`. I inspected `expand.ts`, `syntax.ts`, `places.ts`, `machine.ts` and the uploaded guide. I checked [HANDLER-CASE](https://www.lispworks.com/documentation/HyperSpec/Body/m_hand_1.htm), [RESTART-BIND](https://www.lispworks.com/documentation/HyperSpec/Body/m_rst_bi.htm), [RESTART-CASE](https://www.lispworks.com/documentation/HyperSpec/Body/m_rst_ca.htm), [ASSERT](https://www.lispworks.com/documentation/HyperSpec/Body/m_assert.htm) and [CHECK-TYPE](https://www.lispworks.com/documentation/HyperSpec/Body/m_check_.htm).

### Why

The evaluator already knows how to restore active dynamic bindings, carry full result packets and run cleanups on block exit. Ordinary source uses that implementation directly.

### What worked

The existing MacroRuntime now has an extension point that passes syntax and a lexical PlaceContext. The coordinator confirmed a private stream prompt protocol and dynamic stack variables for handlers, restarts and associations.

### What didn't work

No implementation test has run for this step. The earlier ticket probe predates these definitions.

### What I learned

RESTART-CASE options describe functions by symbol or lambda, whereas RESTART-BIND options take evaluated forms. A HANDLER-CASE :NO-ERROR clause must execute after the protected group ends even when the expression returns no values.

### What was tricky to build

A selected handler cannot execute its clause immediately because cleanup may replace the transfer. The planned expansion returns a zero-argument function from a fresh inner block. The alternate normal path exits an outer block carrying the complete value packet.

### What warrants a second pair of eyes

Review how group installation orders side effects and which forms receive implicit condition associations. Confirm the interactive restart prompts use the same store plans as programmatic recovery.

### What should be done in the future

Test through Session.evaluate and Session.load, including collection stress, reentrant signaling and generalized places.

### Code review instructions

Start with `MacroRuntime.macro` and the group protocol in the guide. Compare the nested block form against the VM's RETURN-FROM and cleanup semantics.

### Technical details

The private CTK stack entries are Lisp lists. A handler group is an ordered list of type/function pairs. A restart group is an ordered list of restart words. Each association links a particular condition to a list of restarts.

## Step 2 — Generate recovery code and record the expected observations

I added source-level lowering for nine macros and wired it into MacroRuntime. The VM and condition definitions are being implemented in parallel. The test cases use the public Session and exercise normal source processing as well as loading into a fresh world.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Implement handlers, restarts and correctable operations with the existing compiler's composable forms.

**Inferred user intent** A branch taken through error recovery should preserve the same result and identity guarantees as an ordinary function call.

### What I did

- Added `apps/common-lisp/src/world/recovery-macros.ts` and tests in `apps/common-lisp/test/recovery-macros.test.ts`.
- With the coordinator's agreement, changed `expand.ts` to install the nine active macros and removed the previous ASSERT shortcut. Exported the existing `plan`, `scope` and `bind` functions from `places.ts` so new consumers do not duplicate the assignment implementation.
- Shared a dynamic stack binding operation, nested block selection and restart construction across the macros. Normalized syntax for RESTART-CASE function designators and separately handled evaluation of RESTART-BIND options in source order.
- Coordinated the CTK::PROMPT-ASSERT and CTK::PROMPT-VALUE contracts. The condition agent confirmed SIMPLE-TYPE-ERROR supplies the datum, expected type and format arguments.

### Why

Wrapping a selected restart in a delayed closure keeps ordinary parameter binding, suppliedness, keyword validation and defaults inside the normal compiler. A protected multiple-value expression reaches its :NO-ERROR continuation outside the handler binding via MULTIPLE-VALUE-CALL.

### What worked

The generated expansions reuse the machine's existing source vocabulary. A repeated place can share one plan and keep its address bindings live across the retry label. The final implementation will be checked in both modes after the dynamic services land.

### What didn't work

The runtime provider is still under construction. No whole-app result is claimed at this commit.

### What I learned

The lexical expansion environment for an assignment already supports a one-step macro expansion. Following only the outermost expansion chain is sufficient to recognize a directly signaled condition in RESTART-CASE. Descending into PROGN would bind a restart to an unrelated nested signal.

### What was tricky to build

Restart options are evaluated before installation. Generated captures for restart argument lists must survive destruction of the restart's activation frame and any intervening cleanup. CHECK-TYPE attaches the STORE-VALUE writer to an escaping clause. ASSERT attaches prompting to the interactive action only, allowing a handler to supply its own repair before invoking CONTINUE.

### What warrants a second pair of eyes

Review the tests for option order, nested handler decline, anonymous restart identity, general places, loaded clause closures and explicit versus implicit condition associations.

### What should be done in the future

Run scoped Gate against base c94d12a when the runtime and condition providers are installed. Expand tests for any query or invocation discrepancy.

### Code review instructions

Read `dispatch` and `handlerCase` first. Compare `makeRestart` and `restartCase` with the two distinct option syntaxes. Inspect the address plan outside the CHECK-TYPE TAGBODY and the prompts inside ASSERT's interactive closure.

### Technical details

The CHECK-TYPE error is a SIMPLE-TYPE-ERROR with the original type specifier and datum. STORE-VALUE repeats the read after the writer. The interactive prompt returns a single replacement. An ASSERT prompt returns a change flag and a replacement value.
