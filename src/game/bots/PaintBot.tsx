import { useLayoutEffect, useMemo } from 'react';
import { SpriteMaterial, type Group, type Mesh, type Sprite } from 'three';
import { MATCH, TEAM_COLORS } from '../../config/constants';
import type { TeamId } from '../match/teams';
import { nameTagTexture, type BotKit } from './botKit';

/** The scene objects of one bot that the bots' frame loop moves (filled in by refs). */
export interface BotView {
  root: Group | null;
  /** Everything that wobbles, spins and squishes (not the name tag or the shield bubble). */
  body: Group | null;
  blaster: Group | null;
  waveArm: Mesh | null;
  footL: Mesh | null;
  footR: Mesh | null;
  bubble: Mesh | null;
  tag: Sprite | null;
  blobs: (Mesh | null)[];
}

export const emptyBotView = (): BotView => ({ root: null, body: null, blaster: null, waveArm: null, footL: null, footR: null, bubble: null, tag: null, blobs: [] });

/** Paint blobs a bot can wear before it is painted out (one more than it takes, in case two land on one step). */
export const BOT_BLOBS = MATCH.hitsToOut + 1;

/**
 * One paint-bot as drawn: the practice buddy's friendly shape (capsule body, round head, goggles, smile) in its team
 * colour, one arm waving and the other holding a chunky toy blaster, two little feet, a floating name tag and a
 * spawn-shield bubble. Front is local -z, like the buddy. Splats it takes stay on it as paint blobs.
 * `friendly` tags (your own team) show through walls; the other team's tags are hidden behind walls like the bot.
 */
export function PaintBot({ view, kit, team, name, friendly, seed }: { view: BotView; kit: BotKit; team: TeamId; name: string; friendly: boolean; seed: number }) {
  const t = kit.team[team];
  const tag = useMemo(() => {
    const { texture, aspect } = nameTagTexture(name, TEAM_COLORS[team]);
    const material = new SpriteMaterial({ map: texture, transparent: true, depthWrite: false, depthTest: !friendly });
    return { texture, material, aspect };
  }, [name, team, friendly]);
  useLayoutEffect(
    () => () => {
      tag.texture.dispose();
      tag.material.dispose();
    },
    [tag],
  );
  const { geo, mat } = kit;
  const shadow = { castShadow: true } as const;
  return (
    <group ref={(g) => void (view.root = g)}>
      <group ref={(g) => void (view.body = g)}>
        <mesh geometry={geo.body} material={t.body} position={[0, 0.72, 0]} {...shadow} />
        <mesh geometry={geo.head} material={mat.head} position={[0, 1.38, 0]} {...shadow} />
        {/* Goggles: two lenses on a strap; a smile below. */}
        <mesh geometry={geo.strap} material={mat.strap} position={[0, 1.43, 0]} rotation={[Math.PI / 2, 0, 0]} />
        <mesh geometry={geo.lens} material={mat.lens} position={[-0.09, 1.43, -0.225]} rotation={[Math.PI / 2, 0, 0]} />
        <mesh geometry={geo.lens} material={mat.lens} position={[0.09, 1.43, -0.225]} rotation={[Math.PI / 2, 0, 0]} />
        <mesh geometry={geo.smile} material={mat.smile} position={[0, 1.3, -0.235]} rotation={[0.25, 0, Math.PI]} />
        {/* Left arm up in a wave; right arm reaching forward to the blaster. */}
        <mesh ref={(m) => void (view.waveArm = m)} geometry={geo.arm} material={t.body} position={[-0.38, 1.02, 0]} rotation={[0, 0, -0.6]} />
        <mesh geometry={geo.arm} material={t.body} position={[0.3, 1.08, -0.12]} rotation={[Math.PI / 2 - 0.25, 0, 0.15]} />
        <group ref={(g) => void (view.blaster = g)} position={[0.26, 1.15, -0.28]}>
          <mesh geometry={geo.blaster} material={mat.blaster} {...shadow} />
          <mesh geometry={geo.hopper} material={t.hopper} position={[0, 0.11, 0.04]} />
          <mesh geometry={geo.barrel} material={mat.blaster} position={[0, 0.02, -0.25]} rotation={[Math.PI / 2, 0, 0]} />
          <mesh geometry={geo.tip} material={mat.tip} position={[0, 0.02, -0.34]} rotation={[Math.PI / 2, 0, 0]} />
        </group>
        <mesh ref={(m) => void (view.footL = m)} geometry={geo.foot} material={mat.foot} position={[-0.13, 0.07, -0.04]} scale={[1, 0.6, 1.35]} />
        <mesh ref={(m) => void (view.footR = m)} geometry={geo.foot} material={mat.foot} position={[0.13, 0.07, -0.04]} scale={[1, 0.6, 1.35]} />
        {Array.from({ length: BOT_BLOBS }, (_, i) => (
          <mesh
            key={i}
            ref={(m) => void (view.blobs[i] = m)}
            geometry={geo.blobs[(seed + i) % geo.blobs.length]}
            material={t.paint}
            visible={false}
            renderOrder={1}
          />
        ))}
      </group>
      <mesh ref={(m) => void (view.bubble = m)} geometry={geo.bubble} material={t.bubble} position={[0, 0.9, 0]} scale={[0.75, 1.05, 0.75]} visible={false} renderOrder={2} />
      <sprite ref={(s) => void (view.tag = s)} material={tag.material} position={[0, 2.05, 0]} scale={[0.34 * tag.aspect, 0.34, 1]} renderOrder={3} />
    </group>
  );
}
