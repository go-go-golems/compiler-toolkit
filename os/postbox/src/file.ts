import { compile } from './index.ts';

export const file = compile(`service File {
  read(length: U32) -> Bytes
  write(data: Bytes) -> U32
  seek(offset: U64) -> Unit
  close() -> Closed
}`);
