// Turn live handles into a worker message. In particular, never call graph.get here.
import type { Help, StageGraph } from '@go-go-golems/compiler-toolkit';

export interface GraphSnapshot {
  name: string;
  help: Help;
  stages: {
    name: string;
    dependencies: readonly string[];
    assigned: boolean;
    runs: number;
    label?: string;
    help: Help;
  }[];
}

export function graphSnapshot<N extends Record<string, unknown>>(graph: StageGraph<N>): GraphSnapshot {
  return {
    name: graph.name,
    help: graph.help(),
    stages: graph.stages().map(stage => ({
      name: stage.name, dependencies: stage.dependencies, assigned: stage.assigned,
      runs: stage.runs, label: stage.label, help: stage.help({ stage: stage.name }),
    })),
  };
}
