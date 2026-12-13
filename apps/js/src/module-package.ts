// Data shared by the source compiler and the host linker.
import type { Program } from './program.ts';

type Link = { source: string; name: string | null };
export interface FileRecord {
  dependencies: string[];
  imports: Map<string, Link>;
  exports: Map<string, string | Link>;
  stars: string[];
  locals: string[];
}
export interface ModulePackage {
  entry: string;
  files: Map<string, FileRecord>;
  program: Program;
}

export function canonical(path: string): string {
  const parts: string[] = [];
  if (path.startsWith('/') || path.includes('\\') || path.includes('\0')) throw Error('Module is outside this package');
  for (const part of path.split('/')) {
    if (!part || part === '.') continue;
    if (part !== '..') parts.push(part);
    else if (!parts.pop()) throw Error('Module is outside this package');
  }
  if (!parts.length) throw Error('Empty module path');
  return parts.join('/');
}
