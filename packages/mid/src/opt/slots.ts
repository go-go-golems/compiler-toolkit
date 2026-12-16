/** Assign one stable, zero-based slot per identity. Supply a group for each
 * set of simultaneously required values. In order of first appearance,
 * choose the lowest slot free in every group containing the value. */
export function assignSlots<T>(groups: Iterable<readonly T[]>): Map<T, number> {
  type Site = { next: number; above?: Set<number> };
  const kept = new Map<T, Site[]>();
  for (const group of groups) {
    const site: Site = { next: 0 };
    for (const x of group) {
      const sites = kept.get(x);
      if (sites) sites.push(site);
      else kept.set(x, [site]);
    }
  }

  const home = new Map<T, number>();
  for (const [x, sites] of kept) {
    // Below the largest occupied prefix at least one site must conflict.
    // Above it, a slot can still be taken because of another site's choices.
    let slot = 0;
    for (const site of sites) slot = Math.max(slot, site.next);
    while (sites.some(s => s.above?.has(slot))) slot++;
    home.set(x, slot);
    for (const site of sites) {
      // Dense sites need only the prefix length. Store exceptions sparsely
      // so that one high-numbered slot never needs a full array at a site.
      if (slot === site.next) {
        site.next++;
        while (site.above?.delete(site.next)) site.next++;
      } else if (slot > site.next) (site.above ??= new Set()).add(slot);
    }
  }
  return home;
}
