// Every time in a snapshot is the server's. A device's own clock may be minutes out.

/** Milliseconds from the device's clock to the server's, from a snapshot taken at `receivedAt` (device ms). */
export function clockOffset(serverNow: string, receivedAt: number): number {
  return Date.parse(serverNow) - receivedAt;
}

/** Whole seconds left until `deadline` (ISO), never negative. */
export function secondsLeft(deadline: string, offsetMs: number, now: number): number {
  return Math.max(0, Math.ceil((Date.parse(deadline) - (now + offsetMs)) / 1000));
}
