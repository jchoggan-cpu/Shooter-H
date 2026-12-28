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
const NO_PAINT = new Set(['sheen']);

export const placeMatrix = (position: Vec3, yaw = 0) => new Matrix4().compose(new Vector3(...position), new Quaternion().setFromEuler(new Euler(0, yaw, 0)), new Vector3(1, 1, 1));

/** Builds each distinct prop once, then merges the copies into their groups. Pure geometry (tested in Node). */
export function assemble(props: readonly PropDef[], level: DetailLevel): { groups: DetailGroup[]; models: DetailModel[] } {
  const groups = new Map<string, DetailGroup>();
  const models = new Map<string, DetailModel>();
  for (const p of props) {
    const build = PROPS[p.kind];
    if (!build) throw new Error(`unknown detail prop "${p.kind}"`);
    const key = JSON.stringify([p.kind, p.size, p.color, p.color2, p.text, p.variant, p.style]);
    let model = models.get(key);
    if (!model) {
      const kit = new Kit(level);
      build(kit, p);
      models.set(key, (model = { kind: p.kind, kit, matrices: [] }));
    }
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
