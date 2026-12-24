# Postbox

Run `npm run -s demo -w os/postbox` at the repository root. The File service accepts a write, seek, read and close through a local Keys handle. A read after close fails in the client. Revoking the broker grant separately blocks a direct request.

```ts
import { compile, inspect } from '@go-go-golems/ctk-postbox';
const echo = compile('service Echo { echo(word: U64) -> U64 end() -> Closed }');
const dispatch = echo.server({ echo: word => word, end() {} });
const client = echo.client(frame => dispatch(frame));
console.log(await client.echo(9007199254740993n));
await client.end();
console.log(echo.describe(), echo.diagram(), client[inspect]());
```

Compile one ordered declaration. Arguments can be U32 numbers, U64 bigints and Bytes (Uint8Array). Unit and Closed are empty replies. `protocol.check(names)` checks a known call sequence. The generated methods check payload types at runtime. Each session permits one in-flight request and uses one handler set. A delivery or reply error stops the affected participant. No retries occur.

The peers must agree on the source order. The wire carries a little-endian U32 tag followed by positional fields. Bytes carry a U32 length. A transport must frame each exchange and limit untrusted traffic before accepting it. The example uses the PatchOS wire limit for incoming requests. No authority is serialized. The broker separately grants access to `exchange`.

Read the [intern guide](../../ttmp/2026/12/19/CTK-OS-011--postbox-compiling-stateful-service-protocols-for-message-passing/design-doc/01-postbox-intern-guide.md) and [implementation diary](../../ttmp/2026/12/19/CTK-OS-011--postbox-compiling-stateful-service-protocols-for-message-passing/log/01-implementation-diary.md).
