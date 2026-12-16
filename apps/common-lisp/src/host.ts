// The portable session may also run in a browser. Keep optional Node runtime
// capabilities here. Hostnames, site identities and environment are never read.
const host = typeof process === 'undefined' ? undefined : process;

export const machineType = host?.arch === 'x64' ? 'X86-64' : host?.arch === 'arm64' ? 'ARM64' : host?.arch;
export const softwareType = host?.platform === 'linux' ? 'Linux' : host?.platform;

/** All clocks use integer microseconds. process.cpuUsage reports these units
 * directly, while hrtime gives nanoseconds and Date gives milliseconds. */
export const clocks = {
  unix: () => BigInt(Date.now()) * 1000n,
  elapsed: () => host?.hrtime ? host.hrtime.bigint() / 1000n : BigInt(Math.floor(performance.now() * 1000)),
  cpu: () => {
    if (!host?.cpuUsage) throw Error('no process CPU clock installed');
    const { user, system } = host.cpuUsage();
    return BigInt(user) + BigInt(system);
  },
};

export function delay(microseconds: bigint) {
  const cell = new Int32Array(new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT));
  // The private cell has no other agent that can wake it.
  Atomics.wait(cell, 0, 0, Number(microseconds) / 1000);
}
