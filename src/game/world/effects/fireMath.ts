/** A stable 0..1 number per fire from its position, so neighbouring torches flicker out of step. */
export const fireSeed = ([x, y, z]: readonly number[]) => {
  const s = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453;
  return s - Math.floor(s);
};

/** Light flicker: a few incommensurate sines, so it never visibly repeats. Mean 1, within ±25 %. */
export const flicker = (t: number, seed: number) =>
  1 + 0.12 * Math.sin(t * 9.7 + seed * 40) + 0.08 * Math.sin(t * 17.3 + seed * 13) + 0.05 * Math.sin(t * 31.1 + seed * 7);
