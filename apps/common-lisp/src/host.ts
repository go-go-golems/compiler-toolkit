// The portable session may also run in a browser. Keep optional Node runtime
// capabilities here. Hostnames, site identities and environment are never read.
const host = typeof process === 'undefined' ? undefined : process;

export const machineType = host?.arch === 'x64' ? 'X86-64' : host?.arch === 'arm64' ? 'ARM64' : host?.arch;
export const softwareType = host?.platform === 'linux' ? 'Linux' : host?.platform;
