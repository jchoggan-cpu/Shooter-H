import { useLayoutEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { useBeforePhysicsStep, useRapier, type RapierCollider } from '@react-three/rapier';
import {
  CanvasTexture,
  CircleGeometry,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  Quaternion,
  SphereGeometry,
  SRGBColorSpace,
  TorusGeometry,
  Vector3,
  type Material,
} from 'three';
import { GEAR, TEAM_COLORS } from '../../config/constants';
import { partMaterials } from '../characters/characterMaterials';
import { GEAR_SENSOR_GROUPS } from '../paint/paintGroups';
import type { PaintRuntime } from '../paint/paintRuntime';
import { GEAR_DEFS, shieldDef } from './gearDefs';
import { gearIconAtlas, ICON_COLS, ICON_ROWS, iconCell } from './gearIcons';
import { pedestalGeometry, shieldCanopyGeometry, worldGearGeometry } from './gearModels';
import type { GearRuntime } from './gearRuntime';
import { mineBlink, type Mine } from './mines';
import type { Shield } from './shields';

const ZERO = new Matrix4().makeScale(0, 0, 0);
/** Most mines and shields drawn at once, and the size the toys are drawn at on a pedestal or the floor (they are
 *  modelled hand-sized): tuning in GEAR. */
const MAX_MINES = GEAR.drawnMines;
const MAX_SHIELDS = GEAR.drawnShields;
const ITEM_SCALE = GEAR.itemScale;
const BADGE = 0.46;

/**
 * Step 2.6 gear in the world: pickup pedestals, the items resting on them (bobbing, spinning, a glowing ring in the
 * item's colour and a floating icon badge), dropped items lying on the floor (blinking before they vanish), mines
 * (blinking faster as they arm and trigger) and pop-up shields (a rainbow umbrella with a team-coloured bubble that
 * ripples when paint hits it). Mines and shields also get sensor colliders, so paint rays stop on them.
 *
 * Draw calls: pedestals, rings and badges are one instanced draw each; each item visible is one; mines two each;
 * shields two each.
 */
export function GearWorld({ gear, runtime }: { gear: GearRuntime; runtime: PaintRuntime }) {
  const camera = useThree((s) => s.camera);
  const { world, rapier } = useRapier();
  const toy = partMaterials().toy;

  const pads = useMemo(() => {
    const n = Math.max(1, gear.spots.length);
    const mesh = new InstancedMesh(pedestalGeometry(), toy, n);
    const m = new Matrix4();
    gear.spots.forEach((s, k) => mesh.setMatrixAt(k, m.makeTranslation(s.position[0], s.position[1], s.position[2])));
    mesh.count = gear.spots.length;
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    return mesh;
  }, [gear, toy]);

  const items = useMemo(
    () =>
      gear.items.map((it) => {
        const mesh = new Mesh(worldGearGeometry(it.gear), toy);
        mesh.castShadow = true;
        mesh.visible = false;
        return { mesh, serial: -1, popT: 1, phase: it.id * 1.7 };
      }),
    [gear, toy],
  );

  const rings = useMemo(() => {
    const mat = new MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.85, depthWrite: false });
    const mesh = new InstancedMesh(new TorusGeometry(0.42, 0.045, 8, 32), mat, Math.max(1, gear.items.length));
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.frustumCulled = false;
    const c = new Color();
    gear.items.forEach((it, k) => {
      mesh.setMatrixAt(k, ZERO);
      mesh.setColorAt(k, c.set(GEAR_DEFS[it.gear].color).multiplyScalar(1.4));
    });
    return mesh;
  }, [gear]);

  const badges = useMemo(() => {
    const tex = new CanvasTexture(gearIconAtlas());
    tex.colorSpace = SRGBColorSpace;
    const mat = new MeshBasicMaterial({ map: tex, transparent: true, alphaTest: 0.4, depthWrite: false, side: DoubleSide });
    mat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('void main() {', 'attribute vec2 aCell;\nvoid main() {')
        .replace('#include <uv_vertex>', `#include <uv_vertex>\nvMapUv = (vMapUv + vec2(aCell.x, ${ICON_ROWS - 1}.0 - aCell.y)) * vec2(${1 / ICON_COLS}, ${1 / ICON_ROWS});`);
    };
    mat.customProgramCacheKey = () => 'gear-badge';
    const geo = new PlaneGeometry(BADGE, BADGE);
    const cells = new Float32Array(Math.max(1, gear.items.length) * 2);
    gear.items.forEach((it, k) => {
      const [col, row] = iconCell(it.gear);
      cells[k * 2] = col;
      cells[k * 2 + 1] = row;
    });
    geo.setAttribute('aCell', new InstancedBufferAttribute(cells, 2));
    const mesh = new InstancedMesh(geo, mat, Math.max(1, gear.items.length));
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.renderOrder = 2;
    for (let k = 0; k < gear.items.length; k++) mesh.setMatrixAt(k, ZERO);
    return mesh;
  }, [gear]);

  const mines = useMemo(() => {
    const blinkMat = new MeshBasicMaterial({ color: '#ff3355' });
    const blinkGeo = new SphereGeometry(0.06, 10, 8);
    return Array.from({ length: MAX_MINES }, () => {
      const mesh = new Mesh(worldGearGeometry('splatMine', TEAM_COLORS.pink), toy);
      mesh.castShadow = true;
      mesh.visible = false;
      const light = new Mesh(blinkGeo, blinkMat);
      // On top of the dome (the model's glow bulb), drawn bigger and brighter while it blinks.
      light.position.set(0, 0.16, 0);
      mesh.add(light);
      return { mesh, light, id: -1 };
    });
  }, [toy]);

  const shields = useMemo(() => {
    const def = shieldDef();
    const w = def.width;
    const h = def.height;
    const canopy = shieldCanopyGeometry(w / 2, h / 2);
    const disc = new CircleGeometry(w / 2 + 0.05, 40);
    return Array.from({ length: MAX_SHIELDS }, () => {
      const group = new Group();
      group.visible = false;
      const mesh = new Mesh(canopy, toy);
      mesh.position.y = h / 2;
      mesh.castShadow = true;
      const mat = new MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.2, depthWrite: false, side: DoubleSide });
      const bubble = new Mesh(disc, mat);
      bubble.position.set(0, h / 2, 0.06);
      bubble.renderOrder = 2;
      group.add(mesh, bubble);
      return { group, bubble, mat, id: -1 };
    });
  }, [toy]);

  useLayoutEffect(
    () => () => {
      rings.geometry.dispose();
      (rings.material as Material).dispose();
      badges.geometry.dispose();
      const bm = badges.material as MeshBasicMaterial;
      bm.map?.dispose();
      bm.dispose();
      mines[0]?.light.geometry.dispose();
      (mines[0]?.light.material as Material | undefined)?.dispose();
      shields[0]?.bubble.geometry.dispose();
      for (const s of shields) s.mat.dispose();
      pads.dispose();
      rings.dispose();
      badges.dispose();
    },
    [pads, rings, badges, mines, shields],
  );

  // Sensor colliders for mines and shields, kept in step with the gear's world (only when something appears or goes).
  const sensors = useMemo(() => ({ seen: -1, byId: new Map<number, RapierCollider>() }), []);
  const tmp = useMemo(() => ({ q: new Quaternion(), m: new Matrix4(), p: new Vector3(), s: new Vector3(), up: new Vector3(0, 1, 0), c: new Color() }), []);
  const syncSensors = () => {
    if (sensors.seen === gear.worldSerial) return;
    sensors.seen = gear.worldSerial;
    const live = new Set<number>();
    for (const m of gear.mines) {
      if (m.status === 'gone') continue;
      live.add(m.id);
      if (sensors.byId.has(m.id)) continue;
      const desc = rapier.ColliderDesc.ball(GEAR.mineRadius).setSensor(true).setCollisionGroups(GEAR_SENSOR_GROUPS).setTranslation(m.x, m.y + 0.15, m.z);
      const c = world.createCollider(desc);
      sensors.byId.set(m.id, c);
      runtime.sensors.set(c.handle, { mine: m, shield: null });
    }
    const def = shieldDef();
    for (const s of gear.shields) {
      if (s.gone) continue;
      live.add(s.id);
      if (sensors.byId.has(s.id)) continue;
      tmp.q.setFromAxisAngle(tmp.up, s.yaw);
      const desc = rapier.ColliderDesc.cuboid(def.width / 2, def.height / 2, GEAR.shieldThickness / 2)
        .setSensor(true)
        .setCollisionGroups(GEAR_SENSOR_GROUPS)
        .setTranslation(s.x, s.y + def.height / 2, s.z)
        .setRotation({ x: tmp.q.x, y: tmp.q.y, z: tmp.q.z, w: tmp.q.w });
      const c = world.createCollider(desc);
      sensors.byId.set(s.id, c);
      runtime.sensors.set(c.handle, { mine: null, shield: s });
    }
    for (const [id, c] of sensors.byId) {
      if (live.has(id)) continue;
      runtime.sensors.delete(c.handle);
      if (world.getCollider(c.handle)) world.removeCollider(c, false);
      sensors.byId.delete(id);
    }
  };
  useBeforePhysicsStep(syncSensors);
  // Layout effect: the sensors leave the physics world before anything else unmounts (and before the world itself).
  useLayoutEffect(
    () => () => {
      for (const c of sensors.byId.values()) {
        runtime.sensors.delete(c.handle);
        try {
          if (world.getCollider(c.handle)) world.removeCollider(c, false);
        } catch {
          // The physics world is already gone.
        }
      }
      sensors.byId.clear();
      sensors.seen = -1;
    },
    [world, runtime, sensors],
  );

  useFrame((state, rawDt) => {
    const dt = Math.min(rawDt, 0.1);
    const t = state.clock.elapsedTime;
    // Items: resting ones hover over their pad, dropped ones lie on the floor; rings and badges follow.
    gear.items.forEach((it, k) => {
      const v = items[k];
      const shown = it.status === 'resting' || it.status === 'dropped';
      if (!shown) {
        v.mesh.visible = false;
        rings.setMatrixAt(k, ZERO);
        badges.setMatrixAt(k, ZERO);
        return;
      }
      if (v.serial !== it.serial) {
        v.serial = it.serial;
        v.popT = 0;
      }
      v.popT = Math.min(1, v.popT + dt * 3);
      // A springy pop-in (overshoots a little).
      const pop = v.popT >= 1 ? 1 : 1 - Math.cos(v.popT * Math.PI * 2.5) * Math.exp(-v.popT * 5);
      const m = v.mesh;
      m.visible = true;
      // Dropped: blinks for its last few seconds, faster at the very end.
      if (it.status === 'dropped' && it.timer < GEAR.dropBlink) m.visible = Math.sin(t * (it.timer < GEAR.dropBlinkFast ? 22 : 12)) > -0.3;
      const resting = it.status === 'resting';
      const y = resting ? it.y + GEAR.hover + Math.sin(t * GEAR.bobSpeed + v.phase) * GEAR.bob : it.y + 0.14;
      m.position.set(it.x, y, it.z);
      if (resting) m.rotation.set(0.25, t * GEAR.spin + v.phase, 0, 'YXZ');
      else m.rotation.set(0, v.phase, Math.PI / 2 - 0.25, 'YXZ');
      m.scale.setScalar(ITEM_SCALE * pop);
      const ringY = resting ? it.y + 0.17 : it.y + 0.03;
      const pulse = (1 + Math.sin(t * 3 + v.phase) * 0.06) * pop;
      tmp.q.setFromAxisAngle(tmp.p.set(1, 0, 0), Math.PI / 2);
      tmp.m.compose(tmp.p.set(it.x, ringY, it.z), tmp.q, tmp.s.set(pulse, pulse, pulse));
      rings.setMatrixAt(k, m.visible ? tmp.m : ZERO);
      tmp.m.compose(tmp.p.set(it.x, y + (resting ? 0.62 : 0.55), it.z), camera.quaternion, tmp.s.setScalar(pop));
      badges.setMatrixAt(k, m.visible ? tmp.m : ZERO);
    });
    rings.instanceMatrix.needsUpdate = true;
    badges.instanceMatrix.needsUpdate = true;

    // Mines.
    let mi = 0;
    for (const mine of gear.mines) {
      if (mine.status === 'gone' || mi >= MAX_MINES) continue;
      drawMine(mines[mi++], mine, t);
    }
    for (; mi < MAX_MINES; mi++) {
      mines[mi].mesh.visible = false;
      mines[mi].id = -1;
    }

    // Shields.
    let si = 0;
    const def = shieldDef();
    for (const s of gear.shields) {
      if (s.gone || si >= MAX_SHIELDS) continue;
      drawShield(shields[si++], s, def.duration, def.health, t);
    }
    for (; si < MAX_SHIELDS; si++) shields[si].group.visible = false;
  });

  const drawMine = (v: (typeof mines)[number], mine: Mine, t: number) => {
    if (v.id !== mine.id) {
      v.id = mine.id;
      v.mesh.geometry = worldGearGeometry('splatMine', runtime.match?.paintColor(mine.owner) ?? TEAM_COLORS.pink);
    }
    v.mesh.visible = true;
    v.mesh.position.set(mine.x, mine.y + 0.02, mine.z);
    v.mesh.rotation.y = mine.id;
    // Squashes down while arming, wobbles when triggered.
    const arm = mine.status === 'arming' ? 0.7 + 0.3 * Math.min(1, mine.t) : 1;
    const wob = mine.status === 'triggered' ? 1 + Math.sin(t * 40) * 0.12 : 1;
    v.mesh.scale.set(1.6 * wob, 1.6 * arm / wob, 1.6 * wob);
    const on = mineBlink(mine, t);
    v.light.visible = on;
    v.light.scale.setScalar(mine.status === 'triggered' ? 1.8 : 1.2);
  };

  const drawShield = (v: (typeof shields)[number], s: Shield, duration: number, health: number, t: number) => {
    if (v.id !== s.id) {
      v.id = s.id;
      v.mat.color.set(runtime.match?.paintColor(s.owner) ?? TEAM_COLORS.pink);
    }
    const g = v.group;
    g.visible = true;
    g.position.set(s.x, s.y, s.z);
    g.rotation.set(0, s.yaw + Math.PI, 0);
    // Pops open over a quarter second, folds away in its last half second, shrinks a little as it wears down.
    const open = Math.min(1, s.t / 0.25);
    const close = Math.min(1, Math.max(0, (duration - s.t) / 0.5));
    const k = Math.min(open < 1 ? 1 - (1 - open) ** 3 : 1, close) * (0.85 + 0.15 * (s.health / health));
    g.scale.set(k, Math.max(0.05, k), k);
    // The bubble ripples when hit and flickers when nearly worn through.
    const hit = Math.exp(-s.hitT * 7);
    const weak = s.health / health < 0.3 ? 0.08 * Math.sin(t * 25) : 0;
    v.mat.opacity = 0.14 + hit * 0.45 + weak;
    const r = 1 + hit * 0.08 * Math.sin(s.hitT * 40);
    v.bubble.scale.set(r, r, 1);
  };

  // Each object as its own primitive (adding them to one group made in a memo loses them under StrictMode, which
  // runs memos twice and re-parents the children to the copy it then throws away).
  return (
    <group>
      <primitive object={pads} />
      <primitive object={rings} />
      <primitive object={badges} />
      {items.map((it, k) => (
        <primitive key={`i${k}`} object={it.mesh} />
      ))}
      {mines.map((m, k) => (
        <primitive key={`m${k}`} object={m.mesh} />
      ))}
      {shields.map((sh, k) => (
        <primitive key={`s${k}`} object={sh.group} />
      ))}
    </group>
  );
}
