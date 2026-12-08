// context.ts — who is changing the IR right now. Passes, rules and lowerings push their name while they run; every
// value created, replaced, moved or erased records it. That is all provenance needs: nobody declares anything.

const stack: string[] = [];

/** The name of the pass (or 'pass: rule', or lowering) that is running, or 'user' outside any. */
export const currentBy = (): string => (stack.length ? stack[stack.length - 1] : 'user');

/** Run f with `by` as the current actor. */
export function withBy<T>(by: string, f: () => T): T {
  stack.push(by);
  try {
    return f();
  } finally {
    stack.pop();
  }
}
