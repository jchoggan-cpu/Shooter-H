import { describe, expect, it } from 'vitest';
import { isKitKind, kitGeometry, kitSize } from './kitShapes';
import { parkMap } from './maps/park';
import { swingerGeometry } from './swingerShapes';

const triangles = (g: ReturnType<typeof kitGeometry>) => (g.index ? g.index.count : g.getAttribute('position').count) / 3;

describe('procedural shapes', () => {
  const kinds = [...new Set(parkMap.kit!.map((p) => p.kind))];
  it.each(kinds)('%s builds: finite, coloured, within a triangle budget', (kind) => {
    const g = kitGeometry(kind);
    const p = g.getAttribute('position');
    expect(p.count).toBeGreaterThan(3);
    expect([...(p.array as Float32Array)].every(Number.isFinite)).toBe(true);
    expect(g.getAttribute('color').count).toBe(p.count);
    expect(triangles(g)).toBeLessThan(4000);
  });
  it('playground shapes build within budget', () => {
    for (const s of parkMap.swingers!) expect(triangles(swingerGeometry(s.kind, s.variant)), s.kind).toBeLessThan(4500);
  });
  it('knows its kinds', () => {
    expect(isKitKind('crown:1')).toBe(true);
    expect(isKitKind('crown:x')).toBe(false);
    expect(isKitKind('nothing')).toBe(false);
  });
  it('nets and ladders are as tall as asked', () => {
    expect(kitSize('net:1.4:7.4').y).toBeCloseTo(7.4, 1);
    expect(kitSize('ladder:0.9:4.2').y).toBeCloseTo(4.2, 1);
  });
});
