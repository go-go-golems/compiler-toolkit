# Keys

Run `npm run demo -w os/keys` at the repository root after `npm ci` with Node 24. Two separate WebAssembly processes exchange a document grant. The receiver freezes at the read and resumes in a new engine. Revocation before delivery of the read prevents document access. Revocation after the reply leaves the already returned 42 intact.

`pair()` provisions the endpoints. `sender.call(outbox, 'give', source)` and `receiver.call(inbox, 'take', null)` carry a derived read grant through a one-entry mailbox. `receiver.describe()` copies slot metadata. Use `exchange('before')` or `exchange('after')` to run the compiled scenario. The trusted driver retains both handle tables. A broker owner accounts for both cooperating guests. The broker and tables stay local.

Read the [intern guide](../../ttmp/2026/12/19/CTK-OS-006--keys-delegating-and-revoking-authority-between-compiled-processes/design-doc/01-keys-intern-guide.md) and [implementation diary](../../ttmp/2026/12/19/CTK-OS-006--keys-delegating-and-revoking-authority-between-compiled-processes/log/01-implementation-diary.md).
