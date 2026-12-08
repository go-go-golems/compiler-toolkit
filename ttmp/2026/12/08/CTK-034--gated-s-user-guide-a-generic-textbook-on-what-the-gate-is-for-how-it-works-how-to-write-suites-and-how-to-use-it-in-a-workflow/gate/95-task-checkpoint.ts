// 95-task-checkpoint.ts — this task's checkpoints also run its campaign once, with 50 seeds. It changes an event that
// 90-events.ts declares, so its number is above 90.
import type { GateConfig } from '@go-go-golems/ctk-gate';

export default (g: GateConfig) => {
  g.event.replace('checkpoint', p => ({ ...p, campaigns: 'once', campaignItems: 50 }));
};
