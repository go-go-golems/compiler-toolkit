# Continuum

Run `npm run demo -w os/continuum` with Node 24 after `npm ci`. A fresh host handles each command. The child deliberately exits inside the second delivery transaction, then a new host opens the database, verifies the waiting state, and completes with 12. Only the temporary demo directory is removed.

For a reusable database, from this directory run `node --conditions=ctk-source src/cli.ts /tmp/account.db start`. Use the same command with `post A 7`, `post B 5`, `step`, `inspect` and `step`. The `crash` action is a deliberate fault injection for disposable experiments.

`new Mailbox(path)` opens a trusted single-guest SQLite file. Start a zero-argument export with `start(programText, entry)`. Its contract is `mail.next() -> i32` and one final i32. `enqueue(name, amount)` deduplicates by message identity. `advance()` commits at most one input and the corresponding continuation. `inspect()` returns the pending request, image size, result and message identities. Close the connection with `close()`. This protocol only covers effects stored with the guest.

Read the [intern guide](../../ttmp/2026/12/19/CTK-OS-007--continuum-restarting-a-compiled-process-at-a-pending-message/design-doc/01-continuum-intern-guide.md) and [implementation diary](../../ttmp/2026/12/19/CTK-OS-007--continuum-restarting-a-compiled-process-at-a-pending-message/log/01-implementation-diary.md).
