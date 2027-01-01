import { CHARACTER_DETAIL, PAINT } from '../../config/constants';
import { useGameStore } from '../../state/gameStore';
import { blasterShapes, botLookSpec, CHARACTER_LOOKS, VISOR_TINTS } from './lookSpecs';
import type { BotVariant } from './botVariants';
import { getCharacter, type CharacterId } from './characters';
import type { CharacterKit } from './characterKit';
import { CharacterRig } from './CharacterRig';
import { buildLook } from './looks';

/** A playable character's rig (its look, size, blaster with its paint colour: `paintColorOf`, Pink by default). */
export function makeCharacterRig(kit: CharacterKit, id: CharacterId, paint: string = PAINT.color, opts: { shadows?: boolean } = {}): CharacterRig {
  const def = getCharacter(id);
  const { quality } = useGameStore.getState();
  const look = buildLook(kit, CHARACTER_LOOKS[def.id], { paint, shapes: blasterShapes }, CHARACTER_DETAIL[quality].shells);
  return new CharacterRig(kit, look, { quality, scale: def.scale, paint, screenColor: '#7df9ff', screenFaces: def.id === 'zappy' ? 'zappy' : 'bot', shadows: opts.shadows });
}

/** The look of a playable character, or of a paint-bot, in another paint colour (for `CharacterRig.repaint`). */
export const characterLook = (kit: CharacterKit, id: CharacterId, paint: string) => 
  buildLook(kit, CHARACTER_LOOKS[getCharacter(id).id], { paint, shapes: blasterShapes }, CHARACTER_DETAIL[useGameStore.getState().quality].shells);
export const botLook = (kit: CharacterKit, v: BotVariant, paint: string) => buildLook(kit, botLookSpec(v, paint), { paint, shapes: blasterShapes });

/** A paint-bot's rig: the bot body family in its paint colour (its team's, or in Free-for-All its own), varied by its variant. */
export function makeBotRig(kit: CharacterKit, v: BotVariant, paint: string): CharacterRig {
  const { quality } = useGameStore.getState();
  const look = buildLook(kit, botLookSpec(v, paint), { paint, shapes: blasterShapes });
  const shade = 0.93 + v.shade * 0.07;
  const tint = `rgb(${Math.round(255 * Math.min(1, shade))}, ${Math.round(255 * Math.min(1, shade))}, ${Math.round(255 * Math.min(1, shade))})`;
  // Drawn exactly as tall as its capsule (the hit area), hat and antennas included.
  return new CharacterRig(kit, look, { quality, scale: v.height / look.top, paint, tint, screenColor: VISOR_TINTS[v.visor % VISOR_TINTS.length] });
}
