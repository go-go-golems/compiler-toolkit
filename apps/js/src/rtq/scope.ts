import type { WhileStmt } from './ast.ts';
import type { Type } from './types.ts';
import type { Callable } from './check.ts';

interface Var {
  type: Type;
  mutable: boolean;
  what: 'parameter' | 'const' | 'let';
}
export class Scope {
  declare vars: Map<string, Var>;
  declare parent: Scope | null;
  constructor(parent: Scope | null) {
    this.vars = new Map();
    this.parent = parent;
  }
  get(name: string): Var | undefined {
    return this.vars.get(name) ?? this.parent?.get(name);
  }
}
interface LabelInfo {
  types: Type[];
  used: boolean;
}
export class Labels {
  declare labels: Map<string, LabelInfo>;
  declare parent: Labels | null;
  constructor(parent: Labels | null) {
    this.labels = new Map();
    this.parent = parent;
  }
  get(name: string): LabelInfo | undefined {
    return this.labels.get(name) ?? this.parent?.get(name);
  }
  names(): string[] {
    return [...this.labels.keys(), ...(this.parent?.names() ?? [])];
  }
}
export interface Ctx {
  callable: Callable;
  scope: Scope;
  labels: Labels;
  loops: { node: WhileStmt; broke: boolean }[];
}
