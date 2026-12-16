// Repeat the original system operations and fresh installs on one source tree.
import type { GateConfig } from '@go-go-golems/ctk-gate';
import files from '../../CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/63-file-transfer.ts';
import asdf from '../../CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/64-asdf.ts';
import release from '../../CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/67-release.ts';
import images from '../../CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/70-image-transfer.ts';
import database from '../../CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/74-query.ts';
import construction from '../../CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/75-construction.ts';
import install from './81-install.ts';
import artifacts from './82-artifacts.ts';
import compatibility from './83-compatibility.ts';
import systems from './84-systems.ts';

export default (g:GateConfig) => {
  for (const register of [files,asdf,release,images,database,construction,install,artifacts,compatibility,systems]) register(g);
};
