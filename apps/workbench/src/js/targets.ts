import type { TargetInfo } from '@go-go-golems/ctk-workbench';

export const nativeNames = { rv32: 'RV32', x64: 'x86-64', a64: 'AArch64' };
export type NativeTarget = keyof typeof nativeNames;
export const isNative = (id: string): id is NativeTarget => Object.hasOwn(nativeNames, id);
export const targets: TargetInfo[] = [
  { id: 'bytecode', title: 'Bytecode', about: 'Ignition bytecode. Hover for operands or click for source.', runs: true },
  ...Object.entries(nativeNames).map(([id, title]) => ({
    id, title, about: 'Inspect ' + title + ' assembly and the passes that produced it. Run uses Ign.', runs: false, inspect: true,
  })),
];
