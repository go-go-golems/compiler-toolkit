# Garden

Run `npm run demo -w os/garden` after linking the workspaces. A quota service starts with five units and a deny-all policy. `garden(capacity)` returns host controls. Give an unprivileged client only its `request` function. `install(source)` compiles and publishes one version. `request('check', cost)` evaluates without consumption. `request('spend', cost)` consumes on success. `inspect()` copies the history, remaining balance and current compiler metadata.

`compilePolicy('cost remaining <=')` returns a test function and its metadata. Postfix operands are cost, remaining and U32 decimal constants. Combine comparisons (<, <=, ==) with `and` or `or`. Each operation consumes two values of the required type. The verifier accepts a single final predicate. Only trusted code receives administrative functions.

Read the [intern guide](../../ttmp/2026/12/19/CTK-OS-008--garden-installing-compiled-policies-in-a-running-service/design-doc/01-garden-intern-guide.md) and [implementation diary](../../ttmp/2026/12/19/CTK-OS-008--garden-installing-compiled-policies-in-a-running-service/log/01-implementation-diary.md).
