import { lazy, Suspense, useEffect, useState } from 'react';
import { playBalloonBurst, playSwitch } from '../../game/audio/gameSounds';
import { session, useNetUi } from '../../net/session';
import { SoundOffNote } from '../StartScreen';
import { Quietly } from '../Quietly';
import { PortraitMaker } from '../select/CharacterSelect';
import { hooks, plainTitle, useCoversMap, useMenu } from '../menu';
import { BUTTONS, FREEZE } from './introScript';
import { Logo } from './Logo';

const IntroScene = lazy(() => import('./IntroScene').then((m) => ({ default: m.IntroScene })));

/** Never keep anyone waiting for the intro longer than this (ms): the title shows without it. */
const PATIENCE = hooks ? 120000 : 9000;

/**
 * The first page: a three-second action film with the whole squad that slams to a stop as the title, then the
 * buttons. A tap or any key skips it; it plays once per visit, and not for people who ask for less motion.
 */
export function TitleScreen() {
  const [stage, setStage] = useState<'loading' | 'film' | 'frozen' | 'menu'>(() => (useMenu.getState().introDone ? 'menu' : 'loading'));
  const [skip, setSkip] = useState(() => useMenu.getState().introDone);
  const [calm] = useState(() => useMenu.getState().introDone);
  const [drawn, setDrawn] = useState(false);
  useCoversMap();
  const online = useNetUi((s) => s.online);
  const known = useNetUi((s) => s.known);
  const show = useMenu((s) => s.show);
  const open = useMenu((s) => s.open);

  useEffect(() => {
    if (stage === 'loading') {
      const t = setTimeout(() => {
        setSkip(true);
        setStage('menu');
      }, PATIENCE);
      return () => clearTimeout(t);
    }
    if (stage === 'frozen') {
      const t = setTimeout(() => setStage('menu'), (BUTTONS - FREEZE) * 1000);
      return () => clearTimeout(t);
    }
    if (stage === 'menu') useMenu.setState({ introDone: true });
  }, [stage]);
  useEffect(() => {
    if (stage !== 'film') return;
    const stop = () => setSkip(true);
    window.addEventListener('pointerdown', stop);
    window.addEventListener('keydown', stop);
    return () => {
      window.removeEventListener('pointerdown', stop);
      window.removeEventListener('keydown', stop);
    };
  }, [stage]);

  const menu = stage === 'menu';
  const titled = menu || stage === 'frozen';
  const press = (go: () => void) => () => {
    playSwitch('splatShot');
    go();
  };
  return (
    <div className={`overlay title-page ${stage}${calm ? ' calm' : ''}${drawn ? ' drawn' : ''}`} data-stage={stage}>
      <div className="title-burst" aria-hidden />
      {!plainTitle && (
        <Quietly onFail={() => setStage('menu')}>
          <Suspense fallback={null}>
            <IntroScene
              skip={skip}
              onReady={() => {
                setDrawn(true);
                setStage((s) => (s === 'loading' ? 'film' : s));
              }}
              onFreeze={() => {
                if (!calm) playBalloonBurst(null);
                setStage((s) => (s === 'menu' ? s : 'frozen'));
              }}
            />
          </Suspense>
        </Quietly>
      )}
      {stage === 'loading' && (
        <div className="title-loading" role="status">
          <i />
          <i />
          <i />
          <span>Loading paint…</span>
        </div>
      )}
      {titled && !calm && <div className="title-flash" aria-hidden />}
      {stage === 'film' && <div className="title-speed" aria-hidden />}
      {stage === 'film' && <span className="title-skip">Tap to skip</span>}
      {titled && (
        <h1 className="title-logo">
          <Logo />
        </h1>
      )}
      {menu && (
        <nav className="title-menu" aria-label="Main menu">
          <SoundOffNote />
          <button type="button" className="title-button play-button" data-menu="play" onClick={press(() => show('setup', { pickFirst: true }))}>
            <strong>Play</strong>
            <small>on this device</small>
          </button>
          <button type="button" className="title-button host-button" data-net="host" disabled={!known} onClick={press(() => session.host())}>
            <strong>Host a game</strong>
            <small>{online ? 'invite friends anywhere' : 'for phones on your Wi-Fi'}</small>
          </button>
          <button type="button" className="title-button join-button" data-net="join" disabled={!known} onClick={press(() => useNetUi.setState({ mode: 'joining', status: 'idle', error: null, left: null }))}>
            <strong>Join a game</strong>
            <small>{online ? 'got a room code?' : 'someone is hosting?'}</small>
          </button>
          <div className="title-small">
            <button type="button" className="title-link" data-menu="help" onClick={press(() => open('help'))}>
              How to play
            </button>
            <button type="button" className="title-link" data-menu="settings" onClick={press(() => open('settings'))}>
              Settings
            </button>
          </div>
        </nav>
      )}
      {menu && !plainTitle && <PortraitMaker />}
    </div>
  );
}
