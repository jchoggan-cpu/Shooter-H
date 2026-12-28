import { useLayoutEffect, useMemo } from 'react';
import { SpriteMaterial, type Sprite } from 'three';
import type { CharacterRig } from '../characters/CharacterRig';
import { nameTagTexture } from './nameTag';

/**
 * One paint-bot as drawn: its animated rig (the bot body family, characters/lookSpecs.ts) and a floating name tag
 * that follows its head, in its paint colour. `friendly` tags (your own team; nobody in Free-for-All) show through
 * walls; rivals' are hidden behind walls like the bot.
 */
export function BotBody({ rig, color, name, friendly, tagRef }: { rig: CharacterRig; color: string; name: string; friendly: boolean; tagRef: (s: Sprite | null) => void }) {
  const tag = useMemo(() => {
    const { texture, aspect } = nameTagTexture(name, color);
    const material = new SpriteMaterial({ map: texture, transparent: true, depthWrite: false, depthTest: !friendly });
    return { texture, material, aspect };
  }, [name, color, friendly]);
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
