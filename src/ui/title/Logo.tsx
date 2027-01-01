import type { CSSProperties } from 'react';

/**
 * The Splat Squad logo: our own fat paint lettering, drawn as strokes (no font to download, the same on every device).
 * Each letter is one path drawn four times: a dark edge, a white rim, the paint, and a wet highlight.
 */
const LETTERS: Record<string, { d: string; w: number }> = {
  S: { d: 'M64 24C52 6 14 8 15 31C16 52 63 48 64 71C65 96 22 98 9 78', w: 74 },
  P: { d: 'M15 93V11H36C69 11 69 57 36 57H15', w: 70 },
  L: { d: 'M15 9V91H56', w: 66 },
  A: { d: 'M9 93L37 10L65 93M20 66H54', w: 76 },
  T: { d: 'M7 12H67M37 12V93', w: 74 },
  Q: { d: 'M38 10C3 10 3 91 38 91C73 91 73 10 38 10M46 68L68 97', w: 80 },
  U: { d: 'M13 9V60C13 101 63 101 63 60V9', w: 76 },
  D: { d: 'M15 11V91H31C76 91 76 11 31 11Z', w: 78 },
};
/** Drips: letter index, x in the letter, how long. */
const ROWS = [
  { word: 'SPLAT', x: 0, y: 0, paint: 'url(#pink)', drips: [[1, 15, 30], [3, 65, 22], [4, 37, 36]] },
  { word: 'SQUAD', x: 48, y: 112, paint: 'url(#teal)', drips: [[0, 40, 18], [2, 38, 34], [4, 18, 24]] },
] as const;
const TILT = [-7, 4, -3, 5, -5];
const RISE = [4, -5, 3, -4, 2];

export function Logo() {
  let n = 0;
  return (
    <svg className="logo" viewBox="-34 -34 560 306" role="img" aria-label="Splat Squad">
      <defs>
        <linearGradient id="pink" x1="0" y1="0" x2="0" y2="100" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#ff7cc0" />
          <stop offset="0.5" stopColor="#ff2d95" />
          <stop offset="1" stopColor="#d1107a" />
        </linearGradient>
        <linearGradient id="teal" x1="0" y1="0" x2="0" y2="100" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#8dfff0" />
          <stop offset="0.5" stopColor="#14e0c8" />
          <stop offset="1" stopColor="#07a597" />
        </linearGradient>
      </defs>
      {ROWS.map((row) => {
        let x = row.x;
        return (
          <g key={row.word} transform={`translate(0 ${row.y})`}>
            {/* All the dark edges first, then all the white rims, so no letter's edge covers its neighbour. */}
            {(() => {
              const at = [...row.word].map((ch) => {
                const p = x;
                x += LETTERS[ch].w + 18;
                return p;
              });
              const order = n;
              n += row.word.length;
              return (['edge', 'rim', 'paint', 'shine'] as const).map((layer) => (
                <g key={layer} className={`logo-${layer}`} stroke={layer === 'paint' ? row.paint : undefined}>
                  {[...row.word].map((ch, i) => (
                    <g key={i} className="logo-letter" style={{ '--i': order + i } as CSSProperties}>
                      <g transform={`translate(${at[i]} ${RISE[i]}) rotate(${TILT[i]} 38 50)`}>
                        <path d={LETTERS[ch].d} transform={layer === 'shine' ? 'translate(-5 -6)' : undefined} />
                        {layer !== 'shine' &&
                          row.drips.filter(([k]) => k === i).map(([, dx, len]) => <path key={dx} className="logo-drip" d={`M${dx} 92v${len}`} style={{ '--len': len } as CSSProperties} />)}
                      </g>
                    </g>
                  ))}
                </g>
              ));
            })()}
          </g>
        );
      })}
    </svg>
  );
}
