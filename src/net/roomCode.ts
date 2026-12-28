/**
 * Online play: room codes. Six characters from a set with no vowels (so a code never spells a word) and none that look
 * alike (no 0/O, 1/I/L, 2/Z, 5/S, 8/B). About 113 million codes; the server also limits how fast anyone can try them.
 * Pure: the pages, the Cloudflare worker and the tests share it.
 */
export const CODE_CHARS = 'CDFGHJKMNPQRTVWXY34679';
export const CODE_LENGTH = 6;

export const isRoomCode = (s: string): boolean => s.length === CODE_LENGTH && [...s].every((c) => CODE_CHARS.includes(c));

/** What someone typed or pasted (a code in any case, with spaces or dashes, or the whole invite link), as a code or ''. */
export function readRoomCode(raw: string): string {
  const inLink = /[?&]room=([^&#\s]+)/i.exec(raw);
  const s = (inLink ? inLink[1] : raw).toUpperCase().replace(/[^A-Z0-9]/g, '');
  return isRoomCode(s) ? s : '';
}

/** A fresh code. `fill` is `crypto.getRandomValues` (injected for the tests). */
export function newRoomCode(fill: (b: Uint8Array<ArrayBuffer>) => void = (b) => void crypto.getRandomValues(b)): string {
  let out = '';
  const b = new Uint8Array(CODE_LENGTH * 4);
  const fair = 256 - (256 % CODE_CHARS.length);
  while (out.length < CODE_LENGTH) {
    fill(b);
    for (const v of b) if (v < fair && out.length < CODE_LENGTH) out += CODE_CHARS[v % CODE_CHARS.length];
  }
  return out;
}

/** The link friends tap. */
export const inviteLink = (origin: string, code: string): string => `${origin}/?room=${code}`;

/** How a code is shown: CFH 479. */
export const showRoomCode = (code: string): string => `${code.slice(0, 3)} ${code.slice(3)}`;
