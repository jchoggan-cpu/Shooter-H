import { useEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Vector3 } from 'three';
import { SKILL_TUNING, SOUND } from '../../config/constants';
import { net } from '../../net/link';
import { matchRunning, useGameStore } from '../../state/gameStore';
import type { Special } from '../characters/CharacterRig';
import { getCharacter, type SkillId } from '../characters/characters';
import type { GearId } from '../gear/gearDefs';
import type { GearRuntime } from '../gear/gearRuntime';
import { activeGear } from '../gear/inventory';
import type { MatchRuntime } from '../match/matchRuntime';
import { isOut } from '../match/splatState';
import type { PlayerEye } from '../player/Player';
import { pitDoors } from '../world/ballPitRuntime';
import { beltSpeedAt, carriedBy } from '../world/escalatorRide';
import type { GameMap } from '../world/mapTypes';
import { swingerEvents } from '../world/swingerEvents';
import { excuseBounce, freshBounce, stepBounce, type BounceWatch } from './bounceWatch';
import { castMember, type CastMember } from './cast';
import { sounds } from './engine';
import { freshFeet, stepFeet, type Feet } from './feet';
import { playBoing, playJump, playLanding, playSkill, playSkillEnd, playSmallBoing, playStep, playSwinger, playSwitch, playTrapdoor, type Spot } from './gameSounds';
import { groundKindAt } from './ground';
import type { SurfaceKind } from './surfaceKinds';

/** What was heard of somebody up to the last frame. */
interface Heard {
  feet: Feet;
  held: GearId | null;
  special: Special;
  /** Others only: whether a pad has just thrown them up. */
  bounce: BounceWatch;
  ground: SurfaceKind;
  /** In the air after a pounce: the landing is on four paws. */
  pounced: boolean;
  /** How far an escalator has carried them (m along x): that is no walking. */
  carried: number;
  x: number;
}
const fresh = (): Heard => ({ feet: freshFeet(), held: null, special: 'none', bounce: freshBounce(), ground: 'concrete', pounced: false, carried: 0, x: 0 });

/** Head height, roughly: where blasters and voices are. */
const CHEST = 1.2;

/**
 * The sounds people make by moving: footsteps by what is underfoot and how fast, jumps and landings, bounces, blasters
 * being switched and special moves. Every device works these out by itself, once a frame, from what it already knows
 * about everyone (on a guest: the host's snapshots), so they cost no network messages. It also moves the listener with
 * the camera. (Shots, paint, gear and voices are played where they happen: PaintSystem, matchRuntime, NetGuest.)
 */
export function Soundscape({ map, match, eye, gear }: { map: GameMap; match: MatchRuntime | null; eye: PlayerEye; gear: GearRuntime }) {
  const camera = useThree((s) => s.camera);
  const st = useMemo(
    () => ({
      heard: Array.from({ length: Math.max(1, match?.participants.length ?? 1) }, fresh),
      // In Practice there is only the player.
      solo: castMember({ name: '', isPlayer: true, character: useGameStore.getState().characterId }),
      fwd: new Vector3(),
      at: new Vector3(),
    }),
    [match],
  );

  // A hose or a charge must not drone on when the round's scene goes away.
  useEffect(() => () => sounds.releaseAll(), []);

  // The playground's bells, chains and springs, and a trapdoor swinging open.
  useEffect(() => {
    const at = { x: 0, y: 0, z: 0 };
    const place = (x: number, y: number, z: number) => Object.assign(at, { x, y, z });
    swingerEvents.listener = (index, kind, x, y, z, strength) => playSwinger(index, kind, place(x, y, z), strength);
    pitDoors.onOpen = (own, x, y, z) => playTrapdoor(own ? null : place(x, y, z));
    return () => {
      swingerEvents.listener = null;
      pitDoors.onOpen = null;
    };
  }, []);

  /** One person's frame. `at` null: this device's own player. */
  const listen = (h: Heard, who: CastMember, x: number, y: number, z: number, vx: number, vy: number, grounded: boolean, crouched: boolean, special: Special, held: GearId, out: boolean, at: Spot, dt: number) => {
    // A blaster switched. (Losing it by being painted out is no switch.)
    if (held !== h.held) {
      if (h.held !== null && !out) playSwitch(held, at);
      h.held = held;
    }
    const skill: SkillId | null = who.speaker === 'bot' ? null : getCharacter(who.speaker).skill;
    const now: Special = out ? 'none' : special;
    // Painted out in mid-pounce: no four-pawed landing when they are back.
    if (out) h.pounced = false;
    if (now !== h.special) {
      h.special = now;
      if (now === 'pounce') h.pounced = true;
      // A Super Jump leaves the ground as fast as a pad throws; a pad's own first bounce is in the skill's sound.
      if (now === 'hover') excuseBounce(h.bounce, 1);
      else if (skill === 'bouncePad' && now === 'cast') excuseBounce(h.bounce, 0.6);
      if (skill && now !== 'none') playSkill(skill, at);
      // Whiskers' landing says it all by itself (below); a paint-out cuts a skill short without its ending.
      else if (skill && !out && skill !== 'pounce') playSkillEnd(skill, at);
    }
    // Someone else thrown up by a pad (this device's own player tells its bounces itself, in Player.tsx).
    if (at && stepBounce(h.bounce, vy, dt) && !out) {
      const pad = map.bouncePads?.find((p) => Math.hypot(x - p.position[0], z - p.position[2]) < p.radius + 1.2);
      if (pad) playBoing(at, pad.launch);
      else if (match?.skillShows.some((s) => s.kind === 'pad' && Math.hypot(x - s.x, z - s.z) < SKILL_TUNING.padRadius + 1.2)) playSmallBoing(at);
    }
    if (map.detail?.escalators?.length) {
      const belt = beltSpeedAt(map, x, y, z) * dt;
      // Only what really moved them, their own walking apart: somebody held up at the end, or away, is not carried.
      if (belt && h.feet.known) h.carried += carriedBy(belt, x - h.x - vx * dt);
      h.x = x;
    }
    const r = stepFeet(h.feet, x - h.carried, z, vy, grounded, crouched, now === 'slide' || out, who.size, dt);
    if (r.event === 'none' || out) return;
    if (r.event === 'jump') {
      if (now === 'none' && vy < SOUND.padTakeoff) playJump(who.size, at);
      return;
    }
    h.ground = groundKindAt(map, x, y, z) ?? h.ground;
    if (r.event === 'land') {
      if (h.pounced) playSkillEnd('pounce', at);
      playLanding(h.ground, h.pounced ? r.force * 0.4 : r.force, who.size, at);
      h.pounced = false;
    } else playStep(h.ground, r.hard, r.force, who.size, who.speaker === 'bot' || who.speaker === 'zappy', at);
  };

  useFrame((_, rawDt) => {
    const c = camera.position;
    const l = sounds.listener;
    st.fwd.set(0, 0, -1).applyQuaternion(camera.quaternion);
    const yaw = Math.atan2(-st.fwd.x, -st.fwd.z);
    if (Number.isFinite(c.x + c.y + c.z + yaw)) {
      l.x = c.x;
      l.y = c.y;
      l.z = c.z;
      l.yaw = yaw;
    }
    sounds.tick();
    const s = useGameStore.getState();
    if (match ? !match.running : s.mode === 'team' && !matchRunning(s)) return;
    // (The physics catches up at most half a second per frame, so nobody moves further than that.)
    const dt = Math.min(rawDt, 0.5);
    const me = match?.me ?? 0;
    if (eye.ready && !match?.spectator) {
      const m = eye.motion;
      const f = eye.feet;
      listen(st.heard[me], match?.cast[me] ?? st.solo, f.x, f.y, f.z, m.vx, m.vy, m.grounded, m.crouched, m.special, activeGear(gear.people[me].inv), !!match && isOut(match.player.state), null, dt);
    }
    if (!match) return;
    const guest = net.role === 'guest';
    for (let i = 0; i < match.participants.length; i++) {
      if (i === me) continue;
      const p = match.participants[i];
      const h = st.heard[i];
      const k = p.look;
      const held = guest ? (net.feeds[i]?.latest.held ?? 'splatShot') : activeGear(gear.people[i].inv);
      const far = Math.hypot(p.feet.x - c.x, p.feet.y - c.y, p.feet.z - c.z);
      // Out of earshot: only skills (louder) and what they hold are followed, not their feet.
      if (far > SOUND.feetRange && k.special === h.special) {
        h.held = held;
        stepBounce(h.bounce, k.vy, dt);
        h.feet.known = false;
        continue;
      }
      listen(h, match.cast[i], p.feet.x, p.feet.y, p.feet.z, p.vel.x, k.vy, k.grounded, k.crouched, k.special, held, isOut(p.state), st.at.set(p.feet.x, p.feet.y + CHEST * 0.3, p.feet.z), dt);
    }
  });
  return null;
}
