/**
 * Which rivals a bot casts its few sight rays at first (Bots.tsx `perceiveAndThink`). Each think has only
 * `BOTS.sightRaysPerThink` rays, and a pair just checked waits `BOTS.sightRefresh` s; going through the rivals in
 * index order would hand every ray to the two lowest places (a bot would only ever find place 0, the player or the
 * host). Oldest answer first means every rival in view takes turns.
 */

/**
 * Writes the participants for which `eligible(i)` holds into `out`, oldest `sightAt` first (ties: lower index), and
 * returns how many. No allocation: `out` must hold `count` entries.
 */
export function sightOrder(count: number, sightAt: ArrayLike<number>, eligible: (i: number) => boolean, out: Int32Array | number[]): number {
  let n = 0;
  for (let i = 0; i < count; i++) {
    if (!eligible(i)) continue;
    // Insertion sort: at most 8 people.
    let j = n++;
    while (j > 0 && sightAt[out[j - 1]] > sightAt[i]) {
      out[j] = out[j - 1];
      j--;
    }
    out[j] = i;
  }
  return n;
}
