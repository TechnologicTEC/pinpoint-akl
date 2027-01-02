// Kept outside the layout, which is taken down for a game or a party and put back after it.
let heard: { player: string; count: number } | null = null;

/** The count of friend requests last heard for this player. Null when none has been. */
export function requestsHeard(player: string | null): number | null {
  return heard && heard.player === player ? heard.count : null;
}

export function hearRequests(player: string, count: number): void {
  heard = { player, count };
}

/** For tests, which share this module. */
export function forgetRequestsHeard(): void {
  heard = null;
}
