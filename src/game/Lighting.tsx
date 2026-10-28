export function Lighting() {
  return (
    <>
      <color attach="background" args={['#87a8c9']} />
      <fog attach="fog" args={['#87a8c9', 30, 90]} />
      <hemisphereLight args={['#dfe9ff', '#3d4451', 1.0]} />
      <directionalLight
        position={[15, 25, 10]}
        intensity={1.6}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-25}
        shadow-camera-right={25}
        shadow-camera-top={25}
        shadow-camera-bottom={-25}
      />
    </>
  );
}
