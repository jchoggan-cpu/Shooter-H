import { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Euler, Group, Mesh, MeshStandardMaterial, Object3D, Quaternion, Vector3, type Material } from 'three';
import { BLASTER, CAMERA, GEAR, PAINT, TEAM_COLORS } from '../../config/constants';
import { blasterDef, type MainGearId } from '../gear/gearDefs';
import { gearParts, type MovingName } from '../gear/gearModels';
import type { GearRuntime } from '../gear/gearRuntime';
import { activeGear } from '../gear/inventory';
import type { PaintRuntime } from './paintRuntime';
import { stylize } from './stylize';
import { viewModelOffset } from './viewModel';
import { refillProgress } from './tank';

/** The blaster's depth is squeezed into the nearest 2% of the depth range (see stylize's viewDepth). */
const VIEW_DEPTH = 0.02;

const damp = (from: number, to: number, rate: number, dt: number) => to + (from - to) * Math.exp(-rate * dt);

type HeldId = 'splatShot' | MainGearId;

/** One toy as a first-person view model: its static parts and its moving parts (each on its pivot). */
interface ViewModel {
  group: Group;
  moving: Partial<Record<MovingName, Object3D>>;
  muzzle: Vector3;
}

/**
 * The first-person blaster in hand: the Paint Popper or the pickup blaster selected (gearModels.ts), as chunky toys
 * with moving parts that show what is going on:
 * - Paint Popper: paint sloshes in the see-through hopper and drains as you fire, the gauge needle follows the tank,
 *   the pinwheel spins faster while firing, the star charm swings, the pump slides back while refilling. When the
 *   next ball is a Lucky Glob the star charm grows, twirls and the glow parts sparkle.
 * - Bloop Pump: the pump slides back with every blast and the duck charm bounces.
 * - Buzz Blaster: the rainbow barrels spin up before it fires.
 * - Hose Sprayer: paint drains from the big tank, the needle drops, the pump lever wobbles while spraying.
 * - Long Drip: the squeezy bulb swells and the drop at the tip glows as it charges (the view zooms in too).
 *
 * Drawn in the main scene with its depth squeezed right up to the near plane (never clips into walls). It follows
 * the camera each frame with a little lag when turning, a walking bob, a recoil kick per shot, a tip-down while
 * refilling and a dip when an extra item is used; the paint parts are in the player's team colour.
 */
export function Blaster({ runtime, gear }: { runtime: PaintRuntime; gear: GearRuntime }) {
  const camera = useThree((s) => s.camera);
  const root = useRef<Group>(null);
  const kick = useRef<Group>(null);

  const materials = useMemo(() => {
    const opts = { viewDepth: VIEW_DEPTH, rimColor: '#ffe0b0', rimStrength: 0.5, rimPower: 2.5 };
    const paintColor = TEAM_COLORS[runtime.match?.roster[runtime.match.me]?.team ?? 'pink'] ?? PAINT.color;
    return {
      body: stylize(new MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0 }), opts),
      paint: stylize(new MeshStandardMaterial({ color: paintColor, roughness: 0.15, emissive: paintColor, emissiveIntensity: 0.15 }), opts),
      glow: stylize(new MeshStandardMaterial({ vertexColors: true, roughness: 0.3, emissive: '#ffffff', emissiveIntensity: 0.6 }), opts),
      glass: stylize(new MeshStandardMaterial({ color: '#dff6ff', roughness: 0.05, metalness: 0, transparent: true, opacity: 0.3, depthWrite: false }), {
        ...opts,
        rimColor: '#ffffff',
        rimStrength: 0.45,
        rimPower: 3,
      }),
    };
  }, [runtime]);

  // View models are built the first time each one is held, then kept.
  const models = useMemo(() => new Map<HeldId, ViewModel>(), []);
  const build = (id: HeldId): ViewModel => {
    const parts = gearParts(id);
    const group = new Group();
    // Modelled with the barrel along +z; the camera looks down -z. Flipping z (not turning round) keeps the side
    // facing the player (the gauge, the stickers) on the left where it can be seen.
    group.scale.set(1, 1, -1);
    const add = (geometry: Mesh['geometry'] | null, material: Material, parent: Object3D = group, order = 0) => {
      if (!geometry) return;
      const m = new Mesh(geometry, material);
      m.frustumCulled = false;
      m.renderOrder = order;
      parent.add(m);
    };
    add(parts.body, materials.body);
    add(parts.paint, materials.paint);
    add(parts.glow, materials.glow);
    const moving: ViewModel['moving'] = {};
    for (const mp of parts.moving) {
      const pivot = new Object3D();
      pivot.position.set(...mp.pivot);
      group.add(pivot);
      add(mp.geometry, mp.material === 'paint' ? materials.paint : mp.material === 'glow' ? materials.glow : mp.material === 'glass' ? materials.glass : materials.body, pivot);
      moving[mp.name] = pivot;
    }
    // Glass last, so the paint inside shows through it.
    add(parts.glass, materials.glass, group, 2);
    const vm = { group, moving, muzzle: new Vector3(parts.muzzle[0], parts.muzzle[1], -parts.muzzle[2]) };
    models.set(id, vm);
    kick.current?.add(group);
    return vm;
  };

  useLayoutEffect(
    () => () => {
      Object.values(materials).forEach((m) => m.dispose());
      models.clear();
    },
    [materials, models],
  );

  const state = useRef({
    recoil: 0,
    seenShots: 0,
    seenBlasts: 0,
    seenUses: 0,
    swayX: 0,
    swayY: 0,
    yaw: 0,
    pitch: 0,
    bobPhase: 0,
    bobAmp: 0,
    refill: 0,
    fill: 1,
    pump: 0,
    fan: 0,
    fanSpeed: 0,
    barrels: 0,
    charmX: 0,
    charmV: 0,
    lucky: 0,
    charge: 0,
    use: 0,
    swap: 1,
    held: '' as HeldId | '',
    last: new Vector3(),
    first: true,
  });
  const tmp = useMemo(() => ({ euler: new Euler(0, 0, 0, 'YXZ'), q: new Quaternion(), v: new Vector3() }), []);

  useFrame((frame, rawDt) => {
    const g = root.current;
    const k = kick.current;
    if (!g || !k) return;
    const dt = Math.min(Math.max(rawDt, 1e-4), CAMERA.maxFrameDt);
    const s = state.current;
    const me = gear.people[gear.local];
    const held = activeGear(me.inv) as HeldId;
    if (held !== s.held) {
      // Switching: the old one drops out of view and the new one comes up.
      s.held = held;
      s.swap = 0;
      s.fill = 1;
      for (const [id, vm] of models) vm.group.visible = id === held;
    }
    const vm = models.get(held) ?? build(held);
    vm.group.visible = true;
    s.swap = Math.min(1, s.swap + dt * 4);

    // Turning lag: how fast the view turned this frame tilts the blaster the other way a little.
    tmp.euler.setFromQuaternion(camera.quaternion, 'YXZ');
    if (s.first) {
      s.yaw = tmp.euler.y;
      s.pitch = tmp.euler.x;
      s.last.copy(camera.position);
      s.first = false;
    }
    let dyaw = tmp.euler.y - s.yaw;
    dyaw = Math.atan2(Math.sin(dyaw), Math.cos(dyaw));
    const dpitch = tmp.euler.x - s.pitch;
    s.yaw = tmp.euler.y;
    s.pitch = tmp.euler.x;
    const clampSway = (v: number) => Math.max(-BLASTER.maxSway, Math.min(BLASTER.maxSway, v));
    s.swayX = damp(s.swayX, clampSway((-dyaw / dt) * BLASTER.swayPerTurn), BLASTER.swayRecovery, dt);
    s.swayY = damp(s.swayY, clampSway((-dpitch / dt) * BLASTER.swayPerTurn), BLASTER.swayRecovery, dt);

    // Walking bob from how far the camera moved sideways this frame.
    const moved = Math.hypot(camera.position.x - s.last.x, camera.position.z - s.last.z);
    s.last.copy(camera.position);
    const speed = Math.min(moved / dt, 10);
    s.bobPhase += moved * BLASTER.bobPerMetre;
    s.bobAmp = damp(s.bobAmp, Math.min(speed / 5.5, 1.3), 8, dt);

    // Recoil kick per shot fired since the last frame (a pump blast kicks harder, a stream barely).
    const def = blasterDef(held);
    const kickPer = def.mode === 'pump' ? 2.2 : def.mode === 'stream' ? 0.12 : def.mode === 'spin' ? 0.35 : def.mode === 'charge' ? 0.8 + 1.2 * s.charge : 1;
    if (runtime.shotsFired !== s.seenShots) {
      s.recoil = Math.min(2.4, s.recoil + (runtime.shotsFired - s.seenShots) * kickPer);
      s.seenShots = runtime.shotsFired;
      s.fanSpeed = Math.min(40, s.fanSpeed + 8);
      s.charmV += (Math.random() - 0.5) * 6 + 3;
    }
    s.recoil = damp(s.recoil, 0, BLASTER.recoilRecovery, dt);
    if (me.blasts !== s.seenBlasts) {
      s.seenBlasts = me.blasts;
      s.pump = 1;
    }
    s.pump = damp(s.pump, 0, 5, dt);
    if (me.uses !== s.seenUses) {
      s.seenUses = me.uses;
      s.use = 1;
    }
    s.use = damp(s.use, 0, 6, dt);
    s.charge = damp(s.charge, me.charge, 20, dt);

    // Refill (Paint Popper): tip down and back up, and the paint level rises in the hopper.
    const refilling = held === 'splatShot' && runtime.tank.reloading > 0;
    const progress = refillProgress(runtime.tank, PAINT);
    s.refill = damp(s.refill, refilling ? Math.sin(progress * Math.PI) : 0, 12, dt);
    const fill = held === 'splatShot' ? (refilling ? progress : runtime.tank.shots / PAINT.tankSize) : me.inv.main ? me.inv.main.paint / blasterDef(me.inv.main.id).paint : 0;
    s.fill = damp(s.fill, fill, 10, dt);

    // Place at the camera, then offset in camera space (moved in on tall portrait screens: viewModel.ts).
    const pc = camera as { aspect?: number; fov?: number };
    const [ox, oy, oz] = viewModelOffset(pc.aspect ?? 16 / 9, pc.fov ?? 75);
    const bobX = Math.cos(s.bobPhase * 0.5) * BLASTER.bob * s.bobAmp;
    const bobY = -Math.abs(Math.sin(s.bobPhase * 0.5)) * BLASTER.bob * s.bobAmp;
    const swapDip = (1 - s.swap) * (1 - s.swap) * 0.25;
    // The Long Drip comes in to the middle a little while charging (sighting down it), with a slow sway.
    const sight = held === 'longDrip' ? s.charge : 0;
    const sway = sight * GEAR.zoomSway;
    const t = frame.clock.elapsedTime;
    g.position.copy(camera.position);
    g.quaternion.copy(camera.quaternion);
    tmp.v
      .set(ox * (1 - sight * 0.55) + bobX + s.swayX * 0.3, oy + bobY + s.swayY * 0.3 - s.refill * 0.04 - swapDip - s.use * 0.08 + sight * 0.06, oz)
      .applyQuaternion(camera.quaternion);
    g.position.add(tmp.v);
    tmp.q.setFromEuler(tmp.euler.set(s.swayY + s.refill * -0.5 - swapDip * 2 + Math.sin(t * 1.3) * sway, s.swayX + Math.cos(t * 0.9) * sway, s.refill * 0.35 + s.use * 0.4, 'YXZ'));
    g.quaternion.multiply(tmp.q);
    g.scale.setScalar(BLASTER.scale);
    // Kick: slide back and tip the barrel up, around the grip.
    k.position.set(0, 0, BLASTER.recoilBack * s.recoil);
    k.rotation.set(BLASTER.recoilTip * s.recoil, 0, 0);

    // Moving parts (in the model's own frame: barrel along +z).
    const m = vm.moving;
    const f = Math.max(0, Math.min(1, s.fill));
    if (m.slosh) {
      if (held === 'splatShot') {
        // The paint ball shrinks to the bottom of the hopper and sloshes with turns and steps.
        const sc = 0.25 + 0.75 * f;
        m.slosh.scale.setScalar(sc);
        m.slosh.position.y = 0.165 - 0.07 * (1 - sc);
        m.slosh.rotation.set(s.swayY * 3 + Math.sin(s.bobPhase) * 0.15, 0, -s.swayX * 3);
        m.slosh.visible = f > 0.02;
      } else {
        // Tanks and tubes along z: the paint column shortens.
        m.slosh.scale.set(1, 1, Math.max(0.02, f));
        m.slosh.visible = f > 0.01;
      }
    }
    if (m.needle) m.needle.rotation.x = (0.5 - f) * 2.6 + Math.sin(t * 30) * 0.02 * Math.min(1, s.recoil);
    if (m.fan) {
      s.fanSpeed = damp(s.fanSpeed, 2 + speed * 0.6, 1.5, dt);
      s.fan += s.fanSpeed * dt;
      m.fan.rotation.y = s.fan;
    }
    // The Paint Popper's next ball is a Lucky Glob: the charm grows and twirls, the glow parts sparkle.
    s.lucky = damp(s.lucky, held === 'splatShot' && gear.luckyNext(gear.local) ? 1 : 0, 10, dt);
    materials.glow.emissiveIntensity = 0.6 + s.lucky * (0.6 + 0.5 * Math.sin(t * 14));
    if (m.charm) {
      // A springy pendulum pushed by turns, steps and shots.
      const push = -s.swayX * 40 + Math.sin(s.bobPhase) * s.bobAmp * 3;
      s.charmV += (-s.charmX * 60 + push - s.charmV * 4) * dt;
      s.charmX += s.charmV * dt;
      m.charm.rotation.set(s.charmX * 0.5 + s.recoil * 0.3, t * 7 * s.lucky, s.charmX);
      m.charm.scale.setScalar(1 + s.lucky * (0.4 + 0.08 * Math.sin(t * 18)));
    }
    if (m.pump) {
      if (held === 'splatShot') m.pump.position.z = 0.24 - s.refill * 0.06;
      else if (held === 'bloopPump') m.pump.position.z = 0.25 - Math.sin(Math.min(1, s.pump) * Math.PI) * 0.08;
      else if (held === 'hoseSprayer') m.pump.rotation.x = Math.sin(t * 18) * 0.15 * Math.min(1, s.recoil * 4);
    }
    if (m.barrels) {
      s.barrels += me.trig.spin * 32 * dt;
      m.barrels.rotation.z = s.barrels;
    }
    if (m.bulb) m.bulb.scale.set(1 + s.charge * 0.35, 1 + s.charge * 0.35, 1 - s.charge * 0.15);
    if (m.drop) m.drop.scale.setScalar(0.6 + s.charge * 0.8 + (s.charge > 0.95 ? Math.sin(t * 20) * 0.08 : 0));

    g.updateMatrixWorld(true);
    runtime.muzzle.copy(vm.muzzle);
    vm.group.localToWorld(runtime.muzzle);
    runtime.muzzleOffset.subVectors(runtime.muzzle, camera.position);
  });

  return (
    <group ref={root}>
      <group ref={kick} />
    </group>
  );
}
