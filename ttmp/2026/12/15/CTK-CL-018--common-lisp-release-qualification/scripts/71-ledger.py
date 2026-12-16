"""Reconcile the archived SBCL frame with the independent ordered registry.

Read only the Gate records produced by this ticket. Preserve mismatches as
text printed by the original RT, including whitespace and escaped characters.
"""
from collections import Counter
from hashlib import sha256
from pathlib import Path
import argparse
import base64
import csv
import gzip
import json

ticket = Path(__file__).resolve().parents[1]
sources = ticket / 'sources'
history = ticket.parents[1] / '13/CTK-CL-006--compile-common-lisp-strings-and-characters/sources/inventory.tsv'
with history.open() as src:
    registry = list(csv.DictReader(src, delimiter='\t'))
names = [row['name'] for row in registry]
assert len(names) == len(set(names)) == 21829
order = sha256('\n'.join(names).encode()).hexdigest()
assert order == '1e110b2456d8ba908584697170d5a2c5143355fd4a23fe0977963d09360200d3'
assert Counter(row['state'] for row in registry) == {'pending': 21823, 'disabled': 4, 'omitted-by-doit': 2}


def frame(path):
    raw = path.read_bytes()
    if path.suffix == '.gz':
        raw = gzip.decompress(raw)
    frames = [line.partition(b'SBCL-RT ')[2] for line in raw.splitlines() if b'SBCL-RT ' in line]
    assert len(frames) == 1, (path, len(frames))
    digest, encoded = frames[0].split()
    packet = gzip.decompress(base64.b64decode(encoded, validate=True))
    assert sha256(packet).hexdigest().encode() == digest
    print(path.name, 'json-bytes', len(packet), 'base64-bytes', len(encoded), 'sha256', digest.decode())
    return json.loads(packet)


def check(data, mode, manifest):
    assert data['revision'] == 'b9536e286dcff1c221c8aa8aa235e45d1cfc4b4b'
    assert data['digest'] == '751860c5cc616b4868b94fd8288cbb168347e061cff747504355d03fe36635c9'
    assert data['order'] == order and data['mode'] == mode
    assert len(data['rows']) == len(manifest)
    failed = []
    for expected, fields in zip(manifest, data['rows']):
        name, state, notes, expected_failure, result = fields
        assert (name, state) == (expected['name'], expected['state'])
        assert expected_failure in ('0', '1')
        if state == 'pending':
            assert result in ('pass', 'fail')
        else:
            assert result == 'unrun'
            if state == 'disabled':
                assert 'OPEN-IF-EXISTS-NEW-VERSION-NO-ERROR' in notes.split(',')
        if result == 'fail':
            failed.append(name)
    if mode == 'stock':
        assert data['transcript'] and not data['failures']
    else:
        assert list(data['failures']) == failed
        assert all(data['failures'].values())
    print(mode, Counter(row[-1] for row in data['rows']))
    return set(failed)


def save(ordered, stock):
    chapters = {}
    with (sources / '71-reference.tsv').open('w') as file:
        writer = csv.writer(file, delimiter='\t', lineterminator='\n')
        writer.writerow(['name', 'chapter', 'reference', 'notes', 'expected_failure', 'ordered', 'stock'])
        for entry, row, control in zip(registry, ordered['rows'], stock['rows']):
            name, state, notes, expected_failure, result = row
            chapter = entry['chapter']
            writer.writerow([name, chapter, state, notes, expected_failure, result, control[-1]])
            chapters.setdefault(chapter, Counter())[result] += 1
    with (sources / '71-chapters.tsv').open('w') as file:
        writer = csv.writer(file, delimiter='\t', lineterminator='\n')
        writer.writerow(['chapter', 'registered', 'pass', 'fail', 'unrun'])
        for name, counts in chapters.items():
            writer.writerow([name, sum(counts.values()), counts['pass'], counts['fail'], counts['unrun']])
    (sources / '71-failures.json').write_text(json.dumps(ordered['failures'], ensure_ascii=False, indent=2) + '\n')
    transcript = stock['transcript'].encode()
    (sources / '71-stock-transcript.txt.gz').write_bytes(gzip.compress(transcript, mtime=0))
    print('Stock transcript', len(transcript), 'bytes, sha256', sha256(transcript).hexdigest())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('ordered', type=Path)
    parser.add_argument('stock', type=Path)
    parser.add_argument('--save', action='store_true')
    args = parser.parse_args()
    ordered = frame(args.ordered)
    stock = frame(args.stock)
    print(ordered['flags'])
    assert ordered['flags'] == stock['flags']
    failed = check(ordered, 'ordered', registry)
    control = check(stock, 'stock', registry)
    for a, b in zip(ordered['rows'], stock['rows']):
        assert a[:-1] == b[:-1]
    print('Failures in both', len(failed & control))
    print('Ordered only', sorted(failed - control))
    print('Stock only', sorted(control - failed))
    if args.save:
        save(ordered, stock)


if __name__ == '__main__':
    main()
