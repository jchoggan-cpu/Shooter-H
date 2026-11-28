import { PAINT, TEAM_COLORS } from '../../config/constants';
import type { TeamId } from '../world/mapTypes';
import { blasterShapes, botLookSpec, CHARACTER_LOOKS, VISOR_TINTS } from './lookSpecs';
import type { BotVariant } from './botVariants';
import { getCharacter, type CharacterId } from './characters';
import type { CharacterKit } from './characterKit';
import { CharacterRig } from './CharacterRig';
import { buildLook } from './looks';

/** A playable character's rig (its look, size, blaster with the team's paint). */
export function makeCharacterRig(kit: CharacterKit, id: CharacterId, team: TeamId = 'pink', opts: { shadows?: boolean } = {}): CharacterRig {
  const def = getCharacter(id);
  const paint = team === 'pink' ? PAINT.color : TEAM_COLORS[team];
  const look = buildLook(kit, CHARACTER_LOOKS[def.id], { paint, shapes: blasterShapes });
  return new CharacterRig(kit, look, { scale: def.scale, paint, screenColor: '#7df9ff', shadows: opts.shadows });
}

/** A paint-bot's rig: the bot body family in its team's colour, varied by its variant. */
export function makeBotRig(kit: CharacterKit, v: BotVariant, team: TeamId): CharacterRig {
  const look = buildLook(kit, botLookSpec(v, team), { paint: TEAM_COLORS[team], shapes: blasterShapes });
  const shade = 0.93 + v.shade * 0.07;
  const tint = `rgb(${Math.round(255 * Math.min(1, shade))}, ${Math.round(255 * Math.min(1, shade))}, ${Math.round(255 * Math.min(1, shade))})`;
  // Drawn exactly as tall as its capsule (the hit area), hat and antennas included.
  return new CharacterRig(kit, look, { scale: v.height / look.top, paint: TEAM_COLORS[team], tint, screenColor: VISOR_TINTS[v.visor % VISOR_TINTS.length] });
}
