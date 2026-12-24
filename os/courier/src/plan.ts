import { createHash } from 'node:crypto';
import { planStops as plan } from '@go-go-golems/ctk-continuations';
import type { RequestType } from '@go-go-golems/ctk-continuations';
import type { MidProgram } from '@go-go-golems/ctk-mid';

export { PAGE } from '@go-go-golems/ctk-continuations';
export type { Site } from '@go-go-golems/ctk-continuations';

export const identity = (text: string) => createHash('sha256').update(text).digest('hex');
/** Courier names a program by its portable snapshot. The kernel supplies the service contracts. */
export const planStops = (input: MidProgram | string, requests?: readonly RequestType[]) =>
  plan(input, { identify: identity, requests });
