import { useEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Euler } from 'three';
import { MINIMAP, PAINT } from '../../config/constants';
import { useGameStore } from '../../state/gameStore';
import type { MatchRuntime } from '../match/matchRuntime';
import { isOut } from '../match/splatState';
import { TEAMS, teamColor } from '../match/teams';
import type { PlayerEye } from '../player/Player';
import { hiddenInPit } from '../world/ballPit';
import type { GameMap } from '../world/mapTypes';
import { drawMiniMap, type MapFrame } from './draw';
import { isBelow, levelAt, levelHeight, levelsOf } from './levels';
import { placeDot, showsDot, toMapX, toMapY, type DotSpot, type Sighting } from './miniMapView';
import { bakeLevel, type Baked } from './paint';
import { miniMapScreen } from './miniMapScreen';

/**
 * Keeps the mini-map on screen up to date, straight on its canvas: no React, no second 3D
 * picture. Where everyone is comes from the match as this device has it (on a guest: the snapshots), so it costs no
 * network traffic. Each level is painted once.
 */
export function MiniMapFeed({ map, match, eye }: { map: GameMap; match: MatchRuntime | null; eye: PlayerEye }) {
  const camera = useThree((s) => s.camera);
  const mem = useMemo(() => {
    const frame: MapFrame = { size: 0, dpr: 1, pxPerM: 1, x: 0, z: 0, yaw: 0, color: PAINT.color, dots: [], dotCount: 0, pads: [] };
    return {
      wait: 0,
      level: -1,
      /** Everyone's level so far (levelAt's slack needs it). */
      levels: match ? match.participants.map(() => -1) : [],
      /** Who shows, as last looked at. */
      shows: match ? match.participants.map(() => false) : [],
      baked: new Map<number, Baked>(),
      bakedAt: 0,
      ticks: 0,
      frame,
      spot: { x: 0, y: 0, pinned: false } as DotSpot,
      see: { rival: false, gone: false, pit: false, below: false, meBelow: false } as Sighting,
      turn: new Euler(0, 0, 0, 'YXZ'),
    };
  }, [map, match]);
  useEffect(() => () => void (miniMapScreen.frame = null), []);

  useFrame((_, dt) => {
    mem.wait -= dt;
    // Everyone's level and whether they show: MINIMAP.rate times a second. The picture itself: every frame (low quality: as often).
    const look = mem.wait <= 0;
    const { canvas, label } = miniMapScreen;
    if (!canvas || !eye.ready || (!look && useGameStore.getState().quality === 'low')) return;
    if (look) mem.wait = Math.max(0, mem.wait + 1 / MINIMAP.rate);
    const size = canvas.clientWidth;
    if (size < 10) return;
    const s = useGameStore.getState();
    const options = match ? s.roundMiniMap : s.miniMap;
    if (!options.on) return;
    const f = mem.frame;
    const dpr = Math.min(2, Math.max(1, globalThis.devicePixelRatio || 1));
    const px = Math.round(size * dpr);
    if (canvas.width !== px) canvas.width = canvas.height = px;
    f.size = size;
    f.dpr = dpr;
    f.pxPerM = size / MINIMAP.span;

    const levels = levelsOf(map);
    const { x, y, z } = eye.feet;
    mem.level = levelAt(levels, levelHeight(map, x, y, z), mem.level);
    // A new size on screen (a turned phone): paint again at that sharpness.
    const want = f.pxPerM * dpr;
    if (mem.bakedAt !== want) {
      mem.baked.clear();
      mem.bakedAt = want;
    }
    let baked = mem.baked.get(mem.level);
    if (!baked) mem.baked.set(mem.level, (baked = bakeLevel(map, mem.level, want)));

    f.x = x;
    f.z = z;
    f.yaw = mem.turn.setFromQuaternion(camera.quaternion).y;
    f.color = match && match.me >= 0 ? match.paintColor(match.me) : s.myPaint;
    f.dotCount = 0;
    f.pads.length = 0;
    const mark = Math.max(size / 150, MINIMAP.minMark);
    const teams = match?.mode !== 'ffa';
    if (match) {
      const see = mem.see;
      see.meBelow = isBelow(map, y);
      const eyeAt = camera.position;
      // Opponents first, so team-mates are drawn over them.
      for (let pass = 0; pass < 2; pass++)
        for (let i = 0; i < match.participants.length; i++) {
          if (i === match.me) continue;
          see.rival = match.rivals(match.me, i);
          if (see.rival !== (pass === 0)) continue;
          const p = match.participants[i];
          if (look) {
            see.gone = isOut(p.state) || p.look.away;
            see.below = isBelow(map, p.feet.y);
            see.pit = hiddenInPit(map.ballPits, p.feet.x, p.feet.y, p.feet.z, p.look.crouched || p.look.special === 'slide', eyeAt.x, eyeAt.y, eyeAt.z, match.sinceShot(i));
            mem.shows[i] = showsDot(match.mode, options, see);
            if (mem.shows[i]) mem.levels[i] = levelAt(levels, levelHeight(map, p.feet.x, p.feet.y, p.feet.z), mem.levels[i]);
          }
          if (!mem.shows[i]) continue;
          const level = Math.sign(mem.levels[i] - mem.level);
          // Room for the whole dot, and for its arrow.
          const half = size / 2 - (level ? MINIMAP.rimArrow : MINIMAP.rim) * mark;
          if (!placeDot(toMapX(p.feet.x, x, f.pxPerM), toMapY(p.feet.z, z, f.pxPerM), half, see.rival, mem.spot, MINIMAP.corner)) continue;
          const d = (f.dots[f.dotCount++] ??= { index: 0, x: 0, y: 0, color: '', level: 0, pinned: false, diamond: false });
          d.index = i;
          d.x = mem.spot.x;
          d.y = mem.spot.y;
          d.pinned = mem.spot.pinned;
          d.color = match.paintColor(i);
          d.level = level;
          d.diamond = teams && see.rival;
        }
      if (match.flags && !see.meBelow)
        for (const team of TEAMS) {
          const g = match.flags.flags[team];
          const px0 = toMapX(g.homeX, x, f.pxPerM);
          const py0 = toMapY(g.homeZ, z, f.pxPerM);
          if (Math.max(Math.abs(px0), Math.abs(py0)) < size / 2 + 8) f.pads.push({ x: px0, y: py0, color: teamColor(team), level: Math.sign(levelAt(levels, g.homeY) - mem.level) });
        }
    }
    const c = canvas.getContext('2d');
    if (c) drawMiniMap(c, baked, f);
    const text = levels[mem.level].label ?? '';
    if (label && label.textContent !== text) label.textContent = text;
    // The other levels in the first moments, one at a time, so changing floors in the thick of it costs nothing.
    if (look && mem.baked.size < levels.length && ++mem.ticks % 8 === 0) {
      const next = levels.findIndex((_, i) => !mem.baked.has(i));
      mem.baked.set(next, bakeLevel(map, next, want));
    }
    miniMapScreen.frame = f;
    miniMapScreen.level = mem.level;
  });
  return null;
}
