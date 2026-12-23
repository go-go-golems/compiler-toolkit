/** The home assigns a lifetime to each attached channel. The guest cannot name it. */
export interface Worker {
  node: string;
  worker: string;
}

export class Refused extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'Refused';
  }
}

interface Activation {
  state: 'running' | 'parked' | 'done';
  node: string;
  worker: string | null;
  generation: number;
}

export function requireOwner(process: string, p: Activation, { node, worker }: Worker, generation: number) {
  if (p.state !== 'running' || p.generation !== generation || p.node !== node || p.worker !== worker)
    throw new Refused(`${process} is ${p.state}${p.state === 'done' ? '' : ` ${p.state === 'parked' ? 'for' : 'on'} ${p.node}`} in generation ${p.generation}, not yours (${generation} on ${node})`);
}
