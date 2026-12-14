"""Index source inputs without unpacking paths or vendoring upstream test files.
curl -fLsS https://codeload.github.com/argotorg/solidity/tar.gz/refs/tags/v0.9.0 -o /tmp/ctk-evm-001-solidity.tar.gz
python3 scripts/08-upstream.py /tmp/ctk-evm-001-solidity.tar.gz /tmp/ctk-evm-001-tools/yul-cases.json
"""
import hashlib, json, sys, tarfile
from pathlib import Path
archive, dest = map(Path, sys.argv[1:])
digest = hashlib.sha256(archive.read_bytes()).hexdigest()
if digest != '595cc60a3739e39e66c322adf418877e2c1a4c3ec479ed6732d2e35705b6f41b':
    raise SystemExit('expected the audited Solidity v0.9.0 source tarball')
prefix = 'solidity-0.9.0/test/libyul/'
with tarfile.open(archive) as tar:
    files = {i.name.removeprefix(prefix):tar.extractfile(i).read().decode('utf8')
             for i in tar if i.isfile() and i.name.startswith(prefix) and i.name.endswith('.yul')}
dest.write_text(json.dumps(files,sort_keys=True))
print('Solidity v0.9.0',digest,len(files),'Yul files')
