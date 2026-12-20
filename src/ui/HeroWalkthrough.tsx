import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Pause, Play, Volume2, VolumeX } from './icons';
import walkthrough from './motion/karaoke-walkthrough.mp4';
import poster from './motion/karaoke-walkthrough.jpg';

type DataConnection = EventTarget & { saveData?: boolean; effectiveType?: string };
const connection = () => (navigator as Navigator & { connection?: DataConnection }).connection;
const conserveData = () => !!connection()?.saveData || ['slow-2g', '2g'].includes(connection()?.effectiveType || '');
const subscribeData = (changed: () => void) => {
  const current = connection(); current?.addEventListener('change', changed);
  return () => current?.removeEventListener('change', changed);
};

export function HeroWalkthrough({ allowAutoPlay, onOpen, renderFrame }: {
  allowAutoPlay: boolean;
  onOpen: () => void;
  renderFrame: (video: ReactNode) => ReactNode;
}) {
  const saveData = useSyncExternalStore(subscribeData, conserveData, () => true);
  const video = useRef<HTMLVideoElement>(null);
  const intent = useRef<'play' | 'pause' | undefined>(undefined);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(true);
  const [unavailable, setUnavailable] = useState(false);
  const [visibility, setVisibility] = useState(0);

  useEffect(() => {
    const player = video.current;
    if (!player) return;
    const observer = new IntersectionObserver(([entry]) => {
      setVisibility(entry.intersectionRatio);
    }, { threshold: [0, .4] });
    observer.observe(player);
    return () => {
      observer.disconnect();
      player.pause();
    };
  }, []);

  useEffect(() => {
    const player = video.current;
    if (!player) return;
    const sync = () => {
      if (visibility === 0 || document.hidden || intent.current === 'pause' || ((!allowAutoPlay || saveData) && intent.current !== 'play')) {
        player.pause();
      } else if (intent.current === 'play' || visibility >= .4) {
        void player.play().catch(() => {});
      }
    };
    sync();
    document.addEventListener('visibilitychange', sync);
    return () => document.removeEventListener('visibilitychange', sync);
  }, [allowAutoPlay, saveData, visibility]);

  const toggle = () => {
    const player = video.current;
    if (!player) return;
    if (player.paused) {
      intent.current = 'play';
      onOpen();
      setUnavailable(false);
      if (player.error) player.load();
      void player.play().catch((error: DOMException) => {
        if (error.name !== 'AbortError') setUnavailable(true);
      });
    } else {
      intent.current = 'pause';
      player.pause();
    }
  };

  const toggleSound = () => {
    if (!video.current) return;
    video.current.muted = !video.current.muted;
    setMuted(video.current.muted);
  };

  return (
    <section className="hero-walkthrough" aria-labelledby="walkthrough-title">
      <header className="walkthrough-toolbar">
        <h2 id="walkthrough-title">Karaoke walkthrough</h2>
        <div className="walkthrough-controls">
          <button className="icon-button" type="button" aria-label={muted ? 'Unmute walkthrough' : 'Mute walkthrough'} onClick={toggleSound}>
            {muted ? <VolumeX size={19} /> : <Volume2 size={19} />}
          </button>
          <button className="walkthrough-toggle" type="button" aria-label={playing ? 'Pause walkthrough' : 'Play walkthrough'} onClick={toggle}>
            {playing ? <Pause size={18} weight="fill" /> : <Play size={18} weight="fill" />}
          </button>
        </div>
      </header>
      {renderFrame(
        <video
          ref={video} src={walkthrough} poster={poster} playsInline loop muted={muted} preload="none"
          aria-label="Stemify walkthrough from choosing a file to downloading the karaoke track"
          onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onError={() => setUnavailable(true)}
        />,
      )}
      {unavailable && <p className="walkthrough-status" role="status">The walkthrough couldn’t play. Press play to try again.</p>}
    </section>
  );
}
