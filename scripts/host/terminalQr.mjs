/**
 * Step 3b (plain JavaScript, unit-tested in src/net/terminalQr.test.ts): the QR code the host console prints, made
 * to scan on a black Command Prompt as well as on a light terminal.
 *
 * A terminal draws characters in its text colour on its background colour. On a black Command Prompt the text is
 * light, so a QR drawn the usual way (dark modules as block characters) comes out inverted, and the iPhone Camera
 * app often won't read an inverted code. So the light modules (and a 4-module quiet zone) are drawn as blocks and
 * the dark modules as spaces, and on a real terminal the colours are fixed to bright white on black (ANSI colours,
 * which Windows 10 / 11 consoles understand through Node), so it is the right way round on any theme. Two rows of
 * modules share one line of text (half blocks), so the code stays small enough to fit the window.
 */

export const QUIET = 4;
const ON = '\x1b[97;40m';
const OFF = '\x1b[0m';
// Top light / bottom light: both, top only, bottom only, neither.
const CHARS = ['█', '▀', '▄', ' '];

/**
 * @param {boolean[][]} dark the code's modules (true = dark), without a border
 * @param {{ color?: boolean }} [opts] color: wrap each line in white-on-black (default true)
 * @returns {string[]} the lines to print
 */
export function terminalQr(dark, opts = {}) {
  const color = opts.color ?? true;
  const n = dark.length;
  const size = n + QUIET * 2;
  /** Whether the module at (x, y) of the bordered code is light. */
  const light = (x, y) => {
    const cx = x - QUIET;
    const cy = y - QUIET;
    if (cx < 0 || cy < 0 || cx >= n || cy >= n) return true;
    return !dark[cy][cx];
  };
  const lines = [];
  for (let y = 0; y < size; y += 2) {
    let line = '';
    for (let x = 0; x < size; x++) {
      const top = light(x, y);
      // An odd size: the last line's lower half is the terminal's own background (dark): still quiet enough, as
      // the bordered code already ends in light quiet zone above it.
      const bottom = y + 1 < size ? light(x, y + 1) : false;
      line += CHARS[top && bottom ? 0 : top ? 1 : bottom ? 2 : 3];
    }
    lines.push(color ? ON + line + OFF : line);
  }
  return lines;
}

/**
 * Reads printed lines back into modules (true = dark, border included): the test's check that what is printed is
 * the code the right way round, assuming the text is light on a dark background.
 * @param {string[]} lines
 * @returns {boolean[][]}
 */
export function readTerminalQr(lines) {
  const rows = [];
  for (const raw of lines) {
    const line = raw.replace(/\x1b\[[0-9;]*m/g, '');
    const top = [];
    const bottom = [];
    for (const ch of line) {
      const i = CHARS.indexOf(ch);
      top.push(!(i === 0 || i === 1));
      bottom.push(!(i === 0 || i === 2));
    }
    rows.push(top, bottom);
  }
  return rows;
}
