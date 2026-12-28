// Print C lookup checks for the headless Vulkan 1.1 profile described in docs/chromium.md.
// Input is a pristine Dawn checkout. No C++ parser, network access or driver required.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

if (process.argv.length !== 3) throw Error('usage: node examples/dawn-procs.mjs path/to/dawn');
const source = readFileSync(join(process.argv[2], 'src/dawn/native/vulkan/VulkanFunctions.cpp'), 'utf8')
  .replaceAll('\r\n', '\n');
const digest = '013439a6b3dc2afddd6098eba6c7073eb224e5935a9d8c336f41cab9a0b9510d';
if (createHash('sha256').update(source).digest('hex') !== digest)
  throw Error('different Dawn loader, review lookup conditions before changing the pin');

// The pinned source indents unconditional lookups by four spaces. Include both the
// 1.1 instance branches and device extensions promoted to core in 1.1.
const phases = { GLOBAL: [], INSTANCE: [], DEVICE: [] };
let include = false;
for (const line of source.split('\n')) {
  if (line.startsWith('    }')) include = false;
  if (
    line === '    if (globalInfo.apiVersion >= VK_API_VERSION_1_1) {' ||
    line === '    if (deviceInfo.HasExt(DeviceExt::GetMemoryRequirements2)) {'
  ) include = true;
  const found = /^(    |        )GET_(GLOBAL|INSTANCE|DEVICE)_PROC\((\w+)\);$/.exec(line);
  if (found && (found[1].length === 4 || include)) phases[found[2]].push('vk' + found[3]);
}
// Loaded outside the macro, required in practice by GatherGlobalInfo.
phases.GLOBAL.push('vkEnumerateInstanceVersion');
const counts = Object.values(phases).map((names) => names.length);
if (counts.join() !== '4,23,122' || new Set(Object.values(phases).flat()).size !== 149)
  throw Error('unexpected procedure set');

// Include after <vulkan/vulkan.h>. Check each phase as its handle becomes available.
// Calls only the supplied resolvers. A return value of zero says nothing about semantics.
console.log('#pragma once');
for (const [phase, names] of Object.entries(phases)) {
  const device = phase === 'DEVICE';
  const type = device ? 'Device' : 'Instance';
  const handle = phase === 'GLOBAL' ? '' : ', Vk' + type + ' handle';
  const arg = phase === 'GLOBAL' ? 'VK_NULL_HANDLE' : 'handle';
  console.log('static inline unsigned ctk_dawn_' + phase.toLowerCase() + '(');
  console.log('    PFN_vkGet' + type + 'ProcAddr get' + handle + ', void (*missing)(const char *)) {');
  console.log('    unsigned count = 0;');
  for (const name of names)
    console.log('    if (!get(' + arg + ', "' + name + '")) { ++count; if (missing) missing("' + name + '"); }');
  console.log('    return count;\n}');
}
