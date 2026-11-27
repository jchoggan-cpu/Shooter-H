import { useEffect, useRef } from 'react';
import { Game } from './game/Game';
import { unlockPaintAudio } from './game/paint/paintAudio';
import { usePointerLock } from './hooks/usePointerLock';
import { Overlay } from './ui/Overlay';

export function App() {
  const containerRef = useRef<HTMLDivElement>(null);
  const { lock } = usePointerLock(containerRef);

  // Browsers only allow sound after the player interacts with the page: start the audio on the first click or key.
  useEffect(() => {
    const unlock = () => unlockPaintAudio();
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  return (
    <div ref={containerRef} className="game-root">
      <Game />
      <Overlay onStart={lock} />
    </div>
  );
}
