// Selection is identical for the diagnostic, warm and first-call workers.
export function allow(choice) {
  const chars = choice === 'chars' || choice === 'all' || choice === 'leader-all';
  const reads = choice === 'all' || choice === 'leader-all';
  return site => {
    // Keep independent whole-loop and kernel choices out of the ablation.
    if (site.kind !== 'call') return false;
    if (site.operator === 'SCHAR' || site.operator === 'SVREF') return reads;
    if (site.operator.startsWith('CHAR')) return chars;
    return true;
  };
}

export function admit(entries) {
  return e => entries.some(([file,start,id]) => e.file === file && e.start === start && e.id === id);
}
