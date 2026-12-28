import { encode } from 'uqr';
import { describe, expect, it } from 'vitest';
import { QUIET, readTerminalQr, terminalQr } from '../../scripts/host/terminalQr.mjs';

const url = 'http://192.168.1.23:4173/?join';

describe('the host console QR code', () => {
  const qr = encode(url, { ecc: 'M', border: 0 });

  it('prints the very same modules, the right way round for light text on a dark console', () => {
    const lines = terminalQr(qr.data);
    const read = readTerminalQr(lines);
    const size = qr.size + QUIET * 2;
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const inside = x >= QUIET && y >= QUIET && x < QUIET + qr.size && y < QUIET + qr.size;
        // Dark modules are spaces (the black background); the quiet zone is light all round.
        expect(read[y][x]).toBe(inside ? qr.data[y - QUIET][x - QUIET] : false);
      }
  });

  it('the finder pattern in the corner is dark-ringed (dark = background), so it is not an inverted code', () => {
    const read = readTerminalQr(terminalQr(qr.data, { color: false }));
    // The top-left finder: a dark 7x7 ring round a light ring round a dark 3x3 centre.
    expect(read[QUIET][QUIET]).toBe(true);
    expect(read[QUIET + 1][QUIET + 1]).toBe(false);
    expect(read[QUIET + 3][QUIET + 3]).toBe(true);
    expect(read[QUIET - 1][QUIET - 1]).toBe(false);
  });

  it('fixes the colours to white on black on a terminal, and leaves them out when asked', () => {
    const lines = terminalQr(qr.data);
    expect(lines.every((l) => l.startsWith('\x1b[97;40m') && l.endsWith('\x1b[0m'))).toBe(true);
    expect(terminalQr(qr.data, { color: false }).some((l) => l.includes('\x1b'))).toBe(false);
    // Two module rows per line, with the 4-module quiet zone all round.
    expect(lines.length).toBe(Math.ceil((qr.size + QUIET * 2) / 2));
  });
});
