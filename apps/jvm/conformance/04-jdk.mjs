// The JVM suites run on Linux x64. Use a private directory for each concurrent
// download and publish only the fully extracted, checksum-verified JDK.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, mkdtempSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { thirdParty } from '../../wasm/src/spec/data.ts';

const [name, sha] = process.argv.slice(2);
const url = 'https://github.com/adoptium/temurin21-binaries/releases/download/jdk-21.0.13.1%2B2/OpenJDK21U-jdk_x64_linux_hotspot_21.0.13.1_2.tar.gz';
const root = thirdParty(), dir = join(root, name);
if (!existsSync(dir)) {
  mkdirSync(root, { recursive: true });
  const temp = mkdtempSync(join(root, '.ctk-jdk-'));
  try {
    const archive = join(temp, 'jdk.tar.gz'), target = join(temp, 'jdk');
    execFileSync('curl', ['-fsSL', '--proto', '=https', '--proto-redir', '=https', '--retry', '2', '-o', archive, url], { stdio: 'inherit' });
    const digest = createHash('sha256');
    for await (const chunk of createReadStream(archive)) digest.update(chunk);
    if (digest.digest('hex') !== sha) throw Error('Unexpected Temurin JDK checksum');
    mkdirSync(target);
    execFileSync('tar', ['-xzf', archive, '--strip-components=1', '--no-same-owner', '-C', target]);
    try {
      renameSync(target, dir);
    } catch (error) {
      if (!existsSync(dir)) throw error;
    }
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}
for (const tool of ['java', 'javac']) {
  const bin = join(dir, 'bin', tool);
  const recover = 'Remove ' + dir + ' and fetch again';
  if (!existsSync(bin)) throw Error('Incomplete JDK. ' + recover);
  const version = execFileSync(bin, ['--version'], { encoding: 'utf8' }).split('\n')[0];
  if (!version.includes('21.0.13.1')) throw Error('Unexpected JDK ' + version + '. ' + recover);
  console.log(version);
}
