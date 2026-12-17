"""Derive eligible library policies from three independent, untimed workers."""
from collections import Counter
from statistics import median


def rank(worker, training, probe):
    digest = worker['image']
    assert digest == training['profile']['image'] == probe['profile']['image']
    block, = (b for b in worker['blocks'] if b['command'] == 'REPORT')
    trace = block['after']['profile']
    assert trace['entries'] == training['profile']['calls']
    verified = {p['key']: {f['id']: f['sites'] for f in p['functions']} for p in probe['proofs']}
    observed = {p['key']: p for p in training['observed']}
    assert len(observed) == len(verified) == len(probe['proofs']) == training['profile']['programs']
    assert observed.keys() == verified.keys()
    counts = {}
    for key, p in observed.items():
        assert key == f"{digest}:{p['ordinal']}"
        for fn in p['functions']:
            counts[p['ordinal'], fn['id']] = fn
    programs = {}
    for row in trace['rows']:
        ordinal, fn = row['program'], row['id']
        key = f"{digest}:{ordinal}"
        trained = counts.pop((ordinal, fn))
        assert trained['calls'] == row['entries']
        assert {k: trained[k] for k in ['file', 'start', 'end']} == row['span']
        p = programs.setdefault(key, dict(key=key, ordinal=ordinal, file=row['root']['file'],
                                          calls=0, vm=0, direct=0, eligible=0, operators=[], candidates=Counter()))
        p['calls'] += row['entries']
        p['vm'] += row['vm']
        p['direct'] += sum(row['direct'].values())
        # Name-level intersection is a proxy for eligibility. The census
        # cannot say which of two PCs with the same operator ran.
        proved = {name for pc, name in verified[key][fn]}
        names = sorted(proved.intersection(row['direct']))
        p['operators'].append([fn, names])
        for name in names:
            p['candidates'][name] += row['direct'][name]
            p['eligible'] += row['direct'][name]
    assert not counts
    assert all(p['calls'] == observed[k]['calls'] for k, p in programs.items())
    library = [p for p in programs.values() if not p['file'].startswith('/event-report/')]
    ranked = sorted(library, key=lambda p: (-p['vm'], p['ordinal']))
    call_leader = min(library, key=lambda p: (-p['calls'], p['ordinal']))
    eligible, direct = (sum(p[k] for p in library) for k in ['eligible', 'direct'])
    # Keep candidates above the current library's mean eligible count and
    # weighted eligible fraction. Each criterion excludes a different bias.
    dense = []
    ops = Counter()
    for p in programs.values():
        if p['file'].startswith('/event-report/'):
            reason = 'application control'
        elif p['eligible'] * len(library) <= eligible:
            reason = 'eligible count at or below library mean'
        elif p['eligible'] * direct <= p['direct'] * eligible:
            reason = 'eligible fraction at or below weighted library fraction'
        else:
            reason = 'above both library baselines'
            dense.append(p['key'])
            ops.update(p['candidates'])
        p['reason'] = reason
    assert dense and ops
    operator = min(ops, key=lambda op: (-ops[op], op))
    return dict(image=digest, programs=sorted(programs.values(), key=lambda p: p['ordinal']),
                criterion=dict(total_eligible=eligible, total_direct=direct, library_programs=len(library)),
                leaders=dict(frequency=[call_leader['key']], work=[ranked[0]['key']],
                             second=[ranked[1]['key']], pair=[p['key'] for p in ranked[:2]],
                             dense=sorted(dense)), operator=operator)


def request(choices, arm):
    base = 'dense' if arm in ('observed', 'omit', 'grouped', 'empty', 'warm', 'lazy') else arm
    keys = choices['leaders'].get(base, [])
    spec = dict(image=choices['image'], members=keys, group=arm in ('grouped', 'empty', 'warm'), lazy=arm=='lazy')
    if arm == 'omit':
        spec['omit'] = choices['operator']
    if arm == 'observed':
        spec['operators'] = {p['key']: p['operators'] for p in choices['programs'] if p['key'] in keys}
    return spec


def choose(rows):
    """Use training-input timings only. Retain each rejection and its cause."""
    groups = {}
    for row in rows:
        block, = (b for b in row['blocks'] if b['command'] == 'REPORT')
        groups.setdefault(row['study'], {}).setdefault(row['arm'], {})[row['rotation']] = (
            block['elapsed_ns'], block['elapsed_ns'] + row['launch_to_ready_ns'])
    table = []
    for study, arms in groups.items():
        vm = arms['vm']
        for arm, times in arms.items():
            if arm == 'vm':
                continue
            assert times.keys() == vm.keys()
            deltas = [times[i][0] - vm[i][0] for i in sorted(vm)]
            total = [times[i][1] - vm[i][1] for i in sorted(vm)]
            relative = [times[i][1]/vm[i][1]-1 for i in sorted(vm)]
            steady = all(d < 0 for d in deltas)
            profitable = all(d < 0 for d in total)
            reason = ('inconsistent or slower steady state' if not steady else
                      'launch cost not recovered consistently' if not profitable else
                      'improved block and launch plus block in every pairing')
            table.append(dict(study=study, arm=arm, deltas_ns=deltas,
                              total_deltas_ns=total, median_fraction=median(relative),
                              faster=sum(d < 0 for d in deltas), eligible=steady and profitable, reason=reason))
    candidates = [r for r in table if r['eligible']]
    winner = min(candidates, key=lambda r: (r['median_fraction'], r['arm']))['arm'] if candidates else 'vm'
    return dict(choice=winner, alternatives=table)
