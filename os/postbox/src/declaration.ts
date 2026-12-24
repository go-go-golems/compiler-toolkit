export type Payload = 'Bytes' | 'U32' | 'U64';
export type Result = Payload | 'Unit' | 'Closed';
export type Method = {
  name: string;
  tag: number;
  params: { name: string; type: Payload }[];
  result: Result;
  next: 'Open' | 'Closed';
};

/** One source-ordered method table drives dispatch, encoding and inspection. */
export function parse(source: string) {
  const tokens = source.matchAll(/->|[a-zA-Z_][a-zA-Z_0-9]*|\S/g);
  let token = tokens.next().value;
  const peek = () => token?.[0];
  function fail(message: string): never {
    throw Error(`${message} at offset ${token?.index ?? source.length}`);
  }
  function take(expected: string) {
    if (peek() !== expected) fail('Expected ' + expected);
    token = tokens.next().value;
  }
  function identifier(seen?: Set<string>) {
    const name = peek();
    if (!name || !/^[a-zA-Z_]/.test(name)) fail('Expected identifier');
    if (seen?.has(name)) fail('Repeated name ' + name);
    seen?.add(name);
    take(name);
    return name;
  }
  function payload(): Payload {
    const value = peek();
    if (value !== 'Bytes' && value !== 'U32' && value !== 'U64') fail('Expected Bytes, U32 or U64');
    take(value);
    return value;
  }
  take('service');
  const name = identifier();
  take('{');
  const methods: Method[] = [];
  const names = new Set<string>();
  while (peek() !== '}') {
    const method = identifier(names);
    take('(');
    const params: Method['params'] = [];
    const fields = new Set<string>();
    if (peek() !== ')') {
      for (;;) {
        const field = identifier(fields);
        take(':');
        params.push({ name: field, type: payload() });
        if (peek() !== ',') break;
        take(',');
      }
    }
    take(')');
    take('->');
    const value = peek();
    const result = value === 'Unit' || value === 'Closed' ? value : payload();
    if (value === 'Unit' || value === 'Closed') take(value);
    methods.push({ name: method, tag: methods.length + 1, params, result,
      next: result === 'Closed' ? 'Closed' : 'Open' });
  }
  take('}');
  if (token) fail('Expected end of declaration');
  return { name, methods };
}
