"""Validate Gate's archived text before transport to the second host."""
from pathlib import Path
from hashlib import sha256
import base64
import gzip

for arch in ['x64', 'arm64']:
    record = Path(__file__).resolve().parent.parent / 'sources' / f'43-{arch}.txt'
    tag, origin, digest, encoded = record.read_text().split()
    assert (tag, origin) == ('IMAGE', arch)
    raw = gzip.decompress(base64.b64decode(encoded, validate=True))
    assert sha256(raw).hexdigest() == digest
    print(arch, len(raw), digest)
