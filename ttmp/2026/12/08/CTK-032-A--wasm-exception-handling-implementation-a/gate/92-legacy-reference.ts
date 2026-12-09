import type { GateConfig } from '@go-go-golems/ctk-gate';

export default (g: GateConfig) => {
  for (const [project, min] of [['lua', 35], ['xz', 20], ['micropython', 386]] as const)
    g.suite.replace(`realworld/${project}/native`, old => ({
      ...old,
      expect: { ...old.expect, [`${project}/ref`]: { min } },
    }));
  g.event.replace('checkpoint', old => ({
    ...old,
    take: [...old.take, {
      suites: ['realworld/xz/native', 'realworld/micropython/native'],
      when: 'reached',
      strength: 'required',
      why: 'clang setjmp and longjmp through the legacy exception backend',
    }],
  }));
};
