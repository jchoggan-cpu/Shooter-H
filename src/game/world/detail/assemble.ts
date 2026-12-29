import { Euler, Matrix4, Quaternion, Vector3 } from 'three';
import type { Vec3 } from '../mapTypes';
import { Kit, Pool, type DetailLevel } from './geoKit';
import { PROPS } from './props';
import type { PropDef } from './propTypes';

/** Props of one group merged for drawing. */
export interface DetailGroup {
  id: string;
  solid: Pool;
  glass: Pool;
  shadow: boolean;
}

/** One distinct prop model and everywhere it stands, for paint and sight. */
export interface DetailModel {
  kind: string;
  kit: Kit;
  matrices: Matrix4[];
}

/** Light pools on the floor are not things paint can hit. */
export const NO_PAINT = new Set(['sheen', 'wash']);

export const placeMatrix = (position: Vec3, yaw = 0) => new Matrix4().compose(new Vector3(...position), new Quaternion().setFromEuler(new Euler(0, yaw, 0)), new Vector3(1, 1, 1));

/** What makes two props the same model. */
export const modelKey = (p: PropDef) => JSON.stringify([p.kind, p.size, p.color, p.color2, p.text, p.variant, p.style]);

export function buildProp(p: PropDef, level: DetailLevel): Kit {
  const build = PROPS[p.kind];
  if (!build) throw new Error(`unknown detail prop "${p.kind}"`);
  const kit = new Kit(level);
  build(kit, p);
  return kit;
}

/** Builds each distinct prop once, then merges the copies into their groups. Pure geometry (for the tests; the game builds bit by bit, detailBuild.ts). */
export function assemble(props: readonly PropDef[], level: DetailLevel): { groups: DetailGroup[]; models: DetailModel[] } {
  const groups = new Map<string, DetailGroup>();
  const models = new Map<string, DetailModel>();
  for (const p of props) {
    const key = modelKey(p);
    let model = models.get(key);
    if (!model) models.set(key, (model = { kind: p.kind, kit: buildProp(p, level), matrices: [] }));
    const m = placeMatrix(p.position, p.yaw);
    model.matrices.push(m);
    let g = groups.get(p.group);
    if (!g) groups.set(p.group, (g = { id: p.group, solid: new Pool(), glass: new Pool(), shadow: false }));
    g.shadow ||= !!p.shadow;
    g.solid.append(model.kit.solid, m);
    g.glass.append(model.kit.glass, m);
  }
  return { groups: [...groups.values()], models: [...models.values()].filter((x) => !NO_PAINT.has(x.kind)) };
}
