import { useEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import { Group } from 'three';
import { CTF, TEAM_COLORS } from '../../config/constants';
import { useGameStore } from '../../state/gameStore';
import type { MatchRuntime } from './matchRuntime';
import { makeBasePad, makeBeam, makeFlagModel, returnRing, waveCloth, type Disposables, type FlagModel } from './flagModels';
import { TEAMS, type TeamId } from './teams';

/** A carried flag is a little smaller than one on its pad, so it sits on a back without hiding the carrier. */
const CARRIED_POLE = 1.35;

interface TeamFlag {
  team: TeamId;
  /** The flag on its pad or lying dropped (in the world). */
  free: FlagModel;
  /** Its beam of light (follows the free flag). */
  beam: ReturnType<typeof makeBeam>;
  /** The one on a carrier's back: hung on their drawn body (`Participant.body`), or placed in the world if none. */
  carried: FlagModel;
  ring: ReturnType<typeof returnRing>;
}

/**
 * Capture the Flag in the world: both base pads, and each flag where the flag state (`match.flags`) says it is: on
 * its pad, on a carrier's back (hung on their drawn body, so it moves and hides with it: the player's own only shows
 * in third person), or lying where it was dropped, leaning, with a ring counting down its return home. Reads only
 * the flag state and the participants, so on a home Wi-Fi guest (whose flag state comes from the host) it draws the
 * same, puppets included. No colliders: paint flies through flags, and grabbing is by distance (flagState.ts).
 */
export function FlagWorld({ match }: { match: MatchRuntime }) {
  const built = useMemo(() => {
    const own: Disposables = { geometries: [], materials: [] };
    const root = new Group();
    const flags = match.flags!;
    const teams: TeamFlag[] = TEAMS.map((team) => {
      const color = TEAM_COLORS[team];
      const f = flags.flags[team];
      const pad = makeBasePad(color, own);
      pad.group.position.set(f.homeX, f.homeY, f.homeZ);
      root.add(pad.group);
      const free = makeFlagModel(color, CTF.poleHeight, own);
      root.add(free.group);
      const beam = makeBeam(color, own);
      beam.scale.set(0.6, 0.7, 0.6);
      root.add(beam);
      const carried = makeFlagModel(color, CARRIED_POLE, own);
      // Marked, so the test hooks can tell a flag hung on someone's drawn body.
      carried.group.userData.carriedFlag = team;
      const ring = returnRing(color, own);
      root.add(ring.mesh);
      return { team, free, beam, carried, ring };
    });
    return { own, root, teams };
  }, [match]);

  useEffect(
    () => () => {
      for (const t of built.teams) {
        t.carried.group.removeFromParent();
        t.ring.mesh.geometry.dispose();
      }
      built.own.geometries.forEach((g) => g.dispose());
      built.own.materials.forEach((m) => m.dispose());
    },
    [built],
  );

  useFrame(() => {
    const flags = match.flags;
    if (!flags) return;
    const time = match.match.elapsed;
    const third = useGameStore.getState().thirdPerson;
    for (const t of built.teams) {
      const f = flags.flags[t.team];
      const carried = f.status === 'carried';
      const free = t.free.group;
      free.visible = !carried;
      t.beam.visible = f.status === 'dropped';
      t.ring.mesh.visible = f.status === 'dropped';
      if (f.status === 'home') {
        free.position.set(f.homeX, f.homeY, f.homeZ);
        free.rotation.set(0, time * 0.15, 0);
        waveCloth(t.free, time, 0.7);
      } else if (f.status === 'dropped') {
        // Lying where it fell, leaning over on its side, with the return countdown round it.
        free.position.set(f.x, f.y + 0.02, f.z);
        free.rotation.set(0, 0.6, 1.0);
        waveCloth(t.free, time, 0.25);
        t.beam.position.set(f.x, f.y, f.z);
        t.ring.mesh.position.set(f.x, f.y + 0.06, f.z);
        t.ring.set(f.returnIn / CTF.returnTime);
      }
      const c = t.carried.group;
      if (!carried) {
        if (c.parent) c.removeFromParent();
        continue;
      }
      const p = match.participants[f.carrier];
      const h = p?.height ?? 1.6;
      waveCloth(t.carried, time * 1.6, 1);
      if (p?.body) {
        // On their back: the body's +z is forward, so the flag sits a little behind and leans back.
        if (c.parent !== p.body) p.body.add(c);
        c.position.set(0.05, h * 0.45, -0.22 - h * 0.04);
        c.rotation.set(-0.18, Math.PI / 2, 0);
        c.visible = true;
      } else if (p) {
        // Nobody draws that body here: the flag stands where they are.
        if (c.parent !== built.root) built.root.add(c);
        c.position.set(p.feet.x + Math.sin(p.yaw) * 0.3, p.feet.y + h * 0.42, p.feet.z + Math.cos(p.yaw) * 0.3);
        c.rotation.set(0, p.yaw, 0);
        // This device's own player in first person never sees a flag hovering round the camera.
        c.visible = !(f.carrier === match.me && !third);
      }
    }
  });

  return <primitive object={built.root} />;
}
