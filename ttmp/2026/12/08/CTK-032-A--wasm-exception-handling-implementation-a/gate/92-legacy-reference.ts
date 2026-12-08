import type { GateConfig } from '@go-go-golems/ctk-gate';

export default (g: GateConfig) => {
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
