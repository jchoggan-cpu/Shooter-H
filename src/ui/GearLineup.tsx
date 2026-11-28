import { useMemo, useRef } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { ACESFilmicToneMapping, type Group } from 'three';
import { partMaterials } from '../game/characters/characterMaterials';
import { ALL_GEAR, GEAR_DEFS, type GearId } from '../game/gear/gearDefs';
import { gearParts, worldGearGeometry } from '../game/gear/gearModels';
import { StudioLight } from './CharacterPreview';

/** One toy, slowly turning to show its side (where the gauges, stickers and charms are). */
function Toy({ id, x, y }: { id: GearId; x: number; y: number }) {
  const g = useRef<Group>(null);
  const geometry = useMemo(() => worldGearGeometry(id, GEAR_DEFS[id].slot === 'extra' ? GEAR_DEFS[id].color : '#ff2d95'), [id]);
  const len = gearParts(id).length;
  useFrame((s) => {
    if (g.current) g.current.rotation.y = -Math.PI / 2 + 0.55 + Math.sin(s.clock.elapsedTime * 0.6 + x) * 0.25;
  });
  // Every toy drawn about the same width on screen, centred on its middle.
  const k = 0.9 / Math.max(0.5, len);
  return (
    <group ref={g} position={[x, y, 0]} scale={k * 2}>
      <mesh geometry={geometry} material={partMaterials().toy} position={[0, 0, -len * 0.35]} />
    </group>
  );
}

/** `?lineup=gear` on the start screen: every gear toy side by side with its name (screenshots, comparing looks). */
export function GearLineup() {
  const cols = 4;
  return (
    <div className="gear-lineup">
      <Canvas camera={{ fov: 30, position: [0, 0, 9] }} gl={{ toneMapping: ACESFilmicToneMapping, alpha: true }} dpr={[1, 2]}>
        <StudioLight />
        {ALL_GEAR.map((id, i) => (
          <Toy key={id} id={id} x={((i % cols) - (cols - 1) / 2) * 2.1} y={i < cols ? 1.3 : -0.8} />
        ))}
      </Canvas>
      <div className="gear-lineup-labels">
        {ALL_GEAR.map((id) => (
          <span key={id} style={{ color: GEAR_DEFS[id].color }}>
            {GEAR_DEFS[id].name}
          </span>
        ))}
      </div>
    </div>
  );
}
