import { useLayoutEffect, useMemo } from 'react';
import { SpriteMaterial, type Sprite } from 'three';
import { TEAM_COLORS } from '../../config/constants';
import type { CharacterRig } from '../characters/CharacterRig';
import type { TeamId } from '../match/teams';
import { nameTagTexture } from './nameTag';

/**
 * One paint-bot as drawn: its animated rig (the bot body family, characters/lookSpecs.ts) and a floating name tag
 * that follows its head. `friendly` tags (your own team) show through walls; the other team's are hidden behind
 * walls like the bot.
 */
export function BotBody({ rig, team, name, friendly, tagRef }: { rig: CharacterRig; team: TeamId; name: string; friendly: boolean; tagRef: (s: Sprite | null) => void }) {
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
  return (
    <>
      <primitive object={rig.root} />
      <sprite ref={tagRef} material={tag.material} scale={[0.34 * tag.aspect, 0.34, 1]} renderOrder={3} />
    </>
  );
}
