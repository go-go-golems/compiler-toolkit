"""Offline audit of Gate receipts. Counts use completed full traces, never time."""
import json
from pathlib import Path
import re
import sys


def records(path):
    lines = path.read_text().splitlines()
    assert lines[0].endswith('its items passed')
    def rows(prefix):
        tag = '    | ' + prefix + ' '
        return [json.loads(line[len(tag):]) for line in lines if line.startswith(tag)]

    case, nested = rows('CONTROL')
    assert not case['nested'] and nested['nested']
    for item in (case,nested):
        a, b = item['rows']
        assert [a['coverage'][k]['missing'] for k in ('direct','scalar','arena','observed')] == [5,4,3,0]
        assert a['oldToYoung'] == 2 and a['oldWeakToYoung'] == 1
        assert b['liveOld'] == b['liveYoung'] == 0
    image, = rows('INPUT')
    end, = rows('RESULT')
    cycles = rows('CYCLE')
    assert len(cycles) == end['cycles'] == end['final']['collections'] - end['start']['collections']
    assert len(image['image']) == 64 and image['version'] == end['version']
    assert end['verified'] == 1000 and end['before'] != end['after']
    assert '    | VERIFIED 1000 reports and content-based edit' in lines
    phases = ['report','flush','edit','warm','final']
    positions = [phases.index(c['phase']) for c in cycles]
    assert positions == sorted(positions)
    assert end['service']['collections']-end['start']['collections'] == positions.count(0)
    assert positions.count(1) == positions.count(4) == 1
    prior = None
    for row in cycles:
        assert row['beforeWords'] == row['oldWords'] + row['youngWords']
        assert row['beforeObjects'] == row['oldObjects'] + row['youngObjects']
        assert row['liveOld'] <= row['oldObjects'] and row['liveYoung'] <= row['youngObjects']
        assert row['reclaimedWords'] == row['beforeWords'] - row['liveOldWords'] - row['liveYoungWords']
        assert row['unrecorded'] == 0 and row['dirtyFields'] <= row['oldFields']
        if prior is not None:
            assert row['oldWords'] == prior['liveOldWords'] + prior['liveYoungWords']
            assert row['oldObjects'] == prior['liveOld'] + prior['liveYoung']
        for field in ('missing','missingWords'):
            values = [row['coverage'][k][field] for k in ('direct','scalar','arena','observed')]
            assert values == sorted(values, reverse=True) and values[-1] == 0
        assert not any(s['extra'] for s in row['coverage'].values())
        prior = row
    for tag, stop in [('service',0),('flushed',1),('final',4)]:
        part = [c for c in cycles if phases.index(c['phase']) <= stop]
        for field in ('reclaimedWords','movedWords'):
            assert sum(c[field] for c in part) == end[tag][field]-end['start'][field]
        if tag != 'service':
            assert part[-1]['liveOldWords']+part[-1]['liveYoungWords'] == end[tag]['usedWords']
    return image, cycles


def summarize(arch, phase, cycles):
    def total(name):
        return sum(c[name] for c in cycles)
    def missing(key):
        return sum(c['coverage'][key]['missing'] for c in cycles)
    words = total('youngWords')
    return dict(arch=arch, phase=phase, cycles=len(cycles),
                young=total('youngObjects'), live=total('liveYoung'),
                youngWords=words, liveWords=total('liveYoungWords'),
                pctWords=f"{100*total('liveYoungWords')/words:.4f}" if words else '-',
                oldDeaths=total('oldObjects')-total('liveOld'),
                oldDeadWords=total('oldWords')-total('liveOldWords'),
                oldStrong=total('oldFields'), dirtyStrong=total('dirtyFields'),
                stores=total('scalarWrites'), copies=total('bulkWrites'),
                dirtyByStore=total('scalarOwners'), dirtyByCopy=total('bulkOwners'),
                oldEdges=total('oldToYoung'), oldWeak=total('oldWeakToYoung'),
                providers=total('providers'), yielded=total('providerFields'),
                oldSide=total('oldSide'), immediateSide=total('immediateSide'), youngSide=total('youngSide'),
                missedDirect=missing('direct'), missedSet=missing('scalar'), missedArena=missing('arena'),
                missedObserved=missing('observed'), moved=total('movedWords'))


def main(tag):
    source = Path(__file__).resolve().parent.parent / 'sources'
    log = (source/(tag+'.log')).read_text()
    request, = re.findall(r'^PASS .*\((r\d+)\) on tree ', log, re.M)
    rows = []
    for arch in ('x64','arm64'):
        file = source/f'{tag}-{arch}.txt'
        assert file.read_text().startswith(f'{request} cl/gc-age @{arch} ')
        image, cycles = records(file)
        reports = [c for c in cycles if c['phase'] == 'report']
        # The first row begins at the prior collection during restore.
        # The remaining full-to-full intervals lie entirely within service.
        rows.append(summarize(arch,'first',reports[:1]))
        rows.append(summarize(arch,'within-service',reports[1:]))
        for phase in ['flush','edit','warm','final']:
            rows.append(summarize(arch,phase,[c for c in cycles if c['phase']==phase]))
    print(*rows[0],sep='\t')
    for row in rows:
        print(*row.values(),sep='\t')


if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv)>1 else '03-study')
