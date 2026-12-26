import { useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Pause, Play, Volume2, VolumeX } from './icons';
import karaokeVideo from './motion/karaoke-walkthrough.mp4';
import karaokeWebm from './motion/karaoke-walkthrough.webm';
import karaokePoster from './motion/karaoke-walkthrough.jpg';
import stemVideo from './motion/stem-walkthrough.mp4';
import stemWebm from './motion/stem-walkthrough.webm';
import stemPoster from './motion/stem-walkthrough.jpg';
import tempoVideo from './motion/tempo-walkthrough.mp4';
import tempoWebm from './motion/tempo-walkthrough.webm';
import tempoPoster from './motion/tempo-walkthrough.jpg';
import mp3Video from './motion/yt-mp3-walkthrough.mp4';
import mp3Webm from './motion/yt-mp3-walkthrough.webm';
import mp3Poster from './motion/yt-mp3-walkthrough.jpg';
import mp4Video from './motion/yt-mp4-walkthrough.mp4';
import mp4Webm from './motion/yt-mp4-walkthrough.webm';
import mp4Poster from './motion/yt-mp4-walkthrough.jpg';

export type WalkthroughTool = 'vocals' | 'stems' | 'tempo' | 'yt-mp3' | 'yt-mp4';
const walkthroughs = {
  vocals: { title: 'Karaoke walkthrough', video: karaokeVideo, webm: karaokeWebm, poster: karaokePoster, description: 'Choose a song, remove vocals and download the karaoke backing track.' },
  stems: { title: 'Stem splitter walkthrough', video: stemVideo, webm: stemWebm, poster: stemPoster, description: 'Get You by Daniel Caesar: separate four stems, listen to each stem and export your mix.' },
  tempo: { title: 'BPM & key walkthrough', video: tempoVideo, webm: tempoWebm, poster: tempoPoster, description: 'About You by The 1975: detect BPM, change tempo and pitch, and export the processed audio.' },
  'yt-mp3': { title: 'YouTube MP3 walkthrough', video: mp3Video, webm: mp3Webm, poster: mp3Poster, description: 'Example MP3 download with the original Midnight Pocket demo and embedded cover art.' },
  'yt-mp4': { title: 'YouTube MP4 walkthrough', video: mp4Video, webm: mp4Webm, poster: mp4Poster, description: 'Example MP4 download with the original Neon Current demo, containing video and audio.' },
} satisfies Record<WalkthroughTool, { title: string; video: string; webm: string; poster: string; description: string }>;

type DataConnection = EventTarget & { saveData?: boolean; effectiveType?: string };
const connection = () => (navigator as Navigator & { connection?: DataConnection }).connection;
const conserveData = () => !!connection()?.saveData || ['slow-2g', '2g'].includes(connection()?.effectiveType || '');
const subscribeData = (changed: () => void) => {
  const current = connection(); current?.addEventListener('change', changed);
  return () => current?.removeEventListener('change', changed);
};

const motionPreference = '(prefers-reduced-motion: reduce)';
const reducedMotionEnabled = () => window.matchMedia(motionPreference).matches;
const subscribeMotion = (onChange: () => void) => {
  const preference = window.matchMedia(motionPreference);
  preference.addEventListener('change', onChange);
  return () => preference.removeEventListener('change', onChange);
};

// The same physical screen is used by the landing animation and the studio.
export function LaptopScreen({ children }: { children: ReactNode }) {
  return <>
    <div className="laptop-hinge">
      <div className="bezel">
        <div className="screen">
          <div className="screen-chrome" aria-hidden="true">
            <span className="screen-lights"><i /><i /><i /></span>
            <span className="screen-name">StemFI Studio</span>
          </div>
          {children}
        </div>
        <div className="screen-notch" aria-hidden="true"><i /></div>
      </div>
    </div>
    <div className="laptop-base" aria-hidden="true"><i /></div>
  </>;
}

export function StudioWalkthrough({ allowAutoPlay, tool }: { allowAutoPlay: boolean; tool: WalkthroughTool }) {
  const laptop = useRef<HTMLDivElement>(null);
  const [opened, setOpened] = useState(false);

  useEffect(() => {
    const frame = laptop.current;
    if (!frame || opened) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting && entry.intersectionRatio >= .2) {
        setOpened(true);
        observer.disconnect();
      }
    }, { threshold: .2 });
    observer.observe(frame);
    return () => observer.disconnect();
  }, [opened]);

  return <HeroWalkthrough
    key={tool}
    tool={tool}
    className="studio-walkthrough"
    allowAutoPlay={allowAutoPlay && opened}
    onOpen={() => setOpened(true)}
    renderFrame={screen => <div ref={laptop} className="laptop studio-laptop" data-open={opened}>
      <LaptopScreen>{screen}</LaptopScreen>
    </div>}
  />;
}

export function HeroWalkthrough({ allowAutoPlay, onOpen, renderFrame, className, tool = 'vocals' }: {
  allowAutoPlay: boolean;
  onOpen?: () => void;
  renderFrame?: (video: ReactNode) => ReactNode;
  className?: string;
  tool?: WalkthroughTool;
}) {
  const walkthrough = walkthroughs[tool];
  const titleId = useId();
  const saveData = useSyncExternalStore(subscribeData, conserveData, () => true);
  const reducedMotion = useSyncExternalStore(subscribeMotion, reducedMotionEnabled, () => true);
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
      if (visibility === 0 || document.hidden || intent.current === 'pause' || ((!allowAutoPlay || reducedMotion || saveData) && intent.current !== 'play')) {
        player.pause();
      } else if (intent.current === 'play' || visibility >= .4) {
        void player.play().catch(() => {});
      }
    };
    sync();
    document.addEventListener('visibilitychange', sync);
    return () => document.removeEventListener('visibilitychange', sync);
  }, [allowAutoPlay, reducedMotion, saveData, visibility]);

  const toggle = () => {
    const player = video.current;
    if (!player) return;
    if (player.paused) {
      intent.current = 'play';
      onOpen?.();
      setUnavailable(false);
      if (player.error || unavailable) player.load();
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

  const screen = <video
    ref={video} poster={walkthrough.poster} playsInline loop muted={muted} preload={saveData ? 'none' : 'metadata'}
    aria-label={walkthrough.description}
    onPlay={() => { setPlaying(true); setUnavailable(false); }} onPause={() => setPlaying(false)} onError={() => setUnavailable(true)}
  >
    <source src={walkthrough.webm} type="video/webm" />
    <source src={walkthrough.video} type="video/mp4" onError={() => setUnavailable(true)} />
  </video>;

  return (
    <section className={`hero-walkthrough${className ? ` ${className}` : ''}`} aria-labelledby={titleId}>
      <header className="walkthrough-toolbar">
        <h2 id={titleId}>{walkthrough.title}</h2>
        <div className="walkthrough-controls">
          <button className="icon-button" type="button" aria-label={muted ? 'Unmute walkthrough' : 'Mute walkthrough'} onClick={toggleSound}>
            {muted ? <VolumeX size={19} /> : <Volume2 size={19} />}
          </button>
          <button className="walkthrough-toggle" type="button" aria-label={playing ? 'Pause walkthrough' : 'Play walkthrough'} onClick={toggle}>
            {playing ? <Pause size={18} weight="fill" /> : <Play size={18} weight="fill" />}
          </button>
        </div>
      </header>
      {renderFrame ? renderFrame(screen) : screen}
      {unavailable && <p className="walkthrough-status" role="status">The walkthrough couldn’t play. Press play to try again.</p>}
    </section>
  );
}
