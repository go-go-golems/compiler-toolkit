"""Negative and positive controls for the real receipt reader.

Edit only a temporary copy, never the captured candidate receipt. Recompute
the envelope to isolate the transcript and ordered-identity checks.
"""
import base64
import gzip
import hashlib
from pathlib import Path
import subprocess
import sys
import tempfile

script = Path(__file__).resolve().parent
receipt = script.parent / 'sources/15-vm-arm64.gate.txt'
prefix = 'LEDGER-GZIP '
encoded, = [line.partition(prefix)[2] for line in receipt.read_text().splitlines() if prefix in line]
digest,data = encoded.split()
raw = gzip.decompress(base64.b64decode(data))
assert digest == hashlib.sha256(raw).hexdigest()


def pack(body):
    return prefix+hashlib.sha256(body).hexdigest()+' '+base64.b64encode(gzip.compress(body)).decode()+'\n'


def check(name,text,complete=False):
    test.write_text(text)
    result = subprocess.run([sys.executable,str(script/'03-ledger.py'),'--packed',str(test)],
                            text=True,capture_output=True)
    assert (result.returncode==0)==complete, (name,result.stdout,result.stderr)
    if not complete:
        assert 'AssertionError' in result.stderr, (name,result.stderr)
    print(name, 'complete' if complete else 'refused')


with tempfile.TemporaryDirectory(prefix='cl-packed-') as path:
    test = Path(path)/'receipt.txt'
    check('original',receipt.read_text(),True)
    check('last progress line alone','    | END ignored\n')
    check('duplicate envelope',(prefix+encoded+'\n')*2)
    check('wrong content digest',prefix+('1' if digest[0]=='0' else '0')+encoded[1:]+'\n')
    check('missing END',pack(raw[:raw.rindex(b'\nEND ')+1]))
    a = raw.index(b'START ')
    b = raw.index(b'START ',a+1)
    c = raw.index(b'START ',b+1)
    check('exchanged complete identities',pack(raw[:a]+raw[b:c]+raw[a:b]+raw[c:]))
    check('duplicate observation',pack(raw[:b]+raw[a:]))
    check('wrong random seed',pack(raw.replace(b'RNG SplitMix64 0',b'RNG SplitMix64 1')))
    check('wrong result digest',pack(raw[:-3]+(b'1' if raw[-3:-2]==b'0' else b'0')+raw[-2:]))
