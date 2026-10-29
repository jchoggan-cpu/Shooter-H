import { describe, expect, it } from 'vitest';
import { MODELS } from './assetRegistry.generated';
import { isModelId, kitPieces, modelCollisionBox, modelInfo, parseModelRef, scatterVariants } from './mapGeometry';

const KIT = 'modular_fort_01';
const PIECE = 'modular_fort_01_tower_round';

describe('model references', () => {
  it('split a kit piece reference at the first #', () => {
    expect(parseModelRef('a')).toEqual({ model: 'a' });
    expect(parseModelRef('a#b')).toEqual({ model: 'a', node: 'b' });
    expect(parseModelRef('a#b#c')).toEqual({ model: 'a', node: 'b#c' });
  });

  it('know whole models, kit pieces and nothing else', () => {
    expect(isModelId(KIT)).toBe(true);
    expect(isModelId(`${KIT}#${PIECE}`)).toBe(true);
    expect(isModelId(`${KIT}#no_such_piece`)).toBe(false);
    expect(isModelId('Barrel_01#anything')).toBe(false); // not a split model
    expect(isModelId('constructor')).toBe(false);
    expect(isModelId(`${KIT}#constructor`)).toBe(false);
  });

  it('give a piece its own bounds and triangles, measured from its origin', () => {
    const piece = modelInfo(`${KIT}#${PIECE}`)!;
    const whole = modelInfo(KIT)!;
    expect(piece.triangles).toBeGreaterThan(0);
    expect(piece.triangles).toBeLessThan(whole.triangles);
    // The tower sits ~40 m from the kit origin in the file, but its own bounds start at its base.
    expect(piece.min[1]).toBeCloseTo(0, 1);
    expect(Math.abs(piece.min[0] + piece.max[0]) / 2).toBeLessThan(1);
  });

  it('sum piece triangles to the whole kit', () => {
    const sum = kitPieces(KIT).reduce((n, ref) => n + modelInfo(ref)!.triangles, 0);
    expect(sum).toBeCloseTo(MODELS[KIT].triangles, -1);
  });

  it('collide a placed piece as its own box', () => {
    const b = modelCollisionBox({ id: 't', role: 'structure', shape: 'model', model: `${KIT}#${PIECE}`, position: [5, 0, 5] });
    const p = modelInfo(`${KIT}#${PIECE}`)!;
    expect(b.size[1]).toBeCloseTo(p.max[1] - p.min[1]);
    expect(b.position[0]).toBeCloseTo(5 + (p.min[0] + p.max[0]) / 2);
  });

  it('expand a split model to its pieces for scatter, but keep explicit references', () => {
    expect(scatterVariants('grass_medium_02')).toHaveLength(Object.keys(MODELS.grass_medium_02.nodes).length);
    expect(scatterVariants(['Barrel_01', 'grass_medium_02#grass_medium_02_a'])).toEqual(['Barrel_01', 'grass_medium_02#grass_medium_02_a']);
  });
});
