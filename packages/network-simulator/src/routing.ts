import { cidrContainsIp, parseCidr } from './cidr';
import type { Route } from './model';

export interface RouteLookupResult {
  /** The selected route, or null when nothing matches. */
  route: Route | null;
  /** All routes whose destination contains the address (after BGP withdrawal), best first. */
  candidates: Route[];
  /** BGP routes that matched but were withdrawn because their next hop is down. */
  withdrawn: Route[];
}

/**
 * Longest-prefix-match route lookup.
 *
 * Rules (the same order real routers use, simplified):
 *  1. Keep only routes whose destination prefix contains the address.
 *  2. Dynamic (BGP) routes whose next hop is down are withdrawn; static routes stay
 *     installed even if the next hop is down (a classic failover pitfall).
 *  3. Longest prefix wins.
 *  4. Tie-break: route origin preference local > static > bgp, then lowest metric,
 *     then declaration order.
 */
export function lookupRoute(
  routes: Route[],
  dstIp: string,
  isNextHopUp: (r: Route) => boolean = () => true,
): RouteLookupResult {
  const matches = routes.filter((r) => {
    try {
      return cidrContainsIp(r.destination, dstIp);
    } catch {
      return false;
    }
  });
  const withdrawn = matches.filter((r) => r.origin === 'bgp' && !isNextHopUp(r));
  const usable = matches.filter((r) => !withdrawn.includes(r));
  const originRank = { local: 0, static: 1, bgp: 2 } as const;
  const candidates = usable
    .map((r, idx) => ({ r, idx, prefix: parseCidr(r.destination, false).prefix }))
    .sort(
      (a, b) =>
        b.prefix - a.prefix ||
        originRank[a.r.origin] - originRank[b.r.origin] ||
        (a.r.metric ?? 100) - (b.r.metric ?? 100) ||
        a.idx - b.idx,
    )
    .map((x) => x.r);
  return { route: candidates[0] ?? null, candidates, withdrawn };
}

export function describeRoute(r: Route): string {
  const t = r.target.type === 'gateway' || r.target.type === 'vpc' ? `${r.target.type}:${r.target.id}` : r.target.type;
  return `${r.destination} -> ${t} (${r.origin}${r.metric !== undefined ? `, metric ${r.metric}` : ''})`;
}
