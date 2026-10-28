import { RigidBody } from '@react-three/rapier';
import { COLORS, type ArenaLayout, type Block } from './arenaLayout';

function ArenaBlock({ block }: { block: Block }) {
  return (
    <RigidBody
      type={block.dynamic ? 'dynamic' : 'fixed'}
      colliders="cuboid"
      position={block.position}
      userData={{ id: block.id, kind: block.kind }}
    >
      <mesh castShadow receiveShadow>
        <boxGeometry args={block.size} />
        <meshStandardMaterial color={block.color} />
      </mesh>
    </RigidBody>
  );
}

/** Visual-only marker; spawn points have no collider so they never block movement. */
function SpawnMarker({ position }: { position: [number, number, number] }) {
  return (
    <mesh position={[position[0], position[1] + 0.02, position[2]]} rotation={[-Math.PI / 2, 0, 0]}>
      <circleGeometry args={[0.8, 32]} />
      <meshBasicMaterial color={COLORS.spawn} transparent opacity={0.6} />
    </mesh>
  );
}

export function Arena({ layout }: { layout: ArenaLayout }) {
  return (
    <group>
      {layout.blocks.map((block) => (
        <ArenaBlock key={block.id} block={block} />
      ))}
      {layout.spawnPoints.map((spawn) => (
        <SpawnMarker key={spawn.id} position={spawn.position} />
      ))}
    </group>
  );
}
