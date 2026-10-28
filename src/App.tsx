import { useRef } from 'react';
import { Game } from './game/Game';
import { usePointerLock } from './hooks/usePointerLock';
import { Overlay } from './ui/Overlay';

export function App() {
  const containerRef = useRef<HTMLDivElement>(null);
  const { lock } = usePointerLock(containerRef);

  return (
    <div ref={containerRef} className="game-root">
      <Game />
      <Overlay onStart={lock} />
    </div>
  );
}
