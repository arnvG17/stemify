import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { HeroWalkthrough } from '../../ui/HeroWalkthrough';

const motionPreference = '(prefers-reduced-motion: reduce)';
const prefersReducedMotion = () => window.matchMedia(motionPreference).matches;
const watchReducedMotion = onChange => {
  const query = window.matchMedia(motionPreference);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
};

export default function HeroAndRecorder({ children }) {
  const shell = useRef(null), laptop = useRef(null), reveal = useRef(0);
  const openScreen = value => {
    reveal.current = Math.max(reveal.current, value);
    laptop.current?.style.setProperty('--reveal', String(reveal.current));
  };
  const reducedMotion = useSyncExternalStore(watchReducedMotion, prefersReducedMotion, () => true);
  const started = useRef(false);
  const [hasScrolled, setHasScrolled] = useState(false);

  useEffect(() => {
    if (reducedMotion) return;

    let frame = 0, available = 0;
    const measure = () => { available = Math.max(0, document.documentElement.scrollHeight - innerHeight); schedule(); };
    const advance = () => {
      frame = 0;
      const distance = Math.min(available, innerWidth <= 640 ? 220 : 320);
      const offset = Math.max(0, window.scrollY);
      const progress = offset >= distance - 1 ? 1 : offset / distance;
      const depthDistance = Math.min(available, innerWidth <= 640 ? 330 : 640);
      shell.current?.style.setProperty('--scene-progress', String(depthDistance > 0 ? Math.min(1, offset / depthDistance) : 0));
      openScreen(progress);
      if (offset > 0 && offset >= Math.min(12, distance) - 1 && !started.current) {
        started.current = true; setHasScrolled(true);
      }
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(advance); };
    const resize = new ResizeObserver(measure);
    resize.observe(document.documentElement);
    measure();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', measure);
    return () => {
      cancelAnimationFrame(frame); resize.disconnect();
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', measure);
    };
  }, [reducedMotion]);

  const renderFrame = screen => (
    <div className="laptop" ref={laptop}>
      <div className="laptop-hinge">
        <div className="bezel">
          <div className="screen">
            <div className="screen-chrome" aria-hidden="true">
              <span className="screen-lights"><i /><i /><i /></span>
              <span className="screen-name">Stemify Studio</span>
            </div>
            {screen}
          </div>
          <div className="screen-notch" aria-hidden="true"><i /></div>
        </div>
      </div>
      <div className="laptop-base" aria-hidden="true"><i /></div>
    </div>
  );

  return (
    <div className="section-shell" ref={shell}>
      <div className="hero-depth" aria-hidden="true" />
      <div className="hero">
        <div className="hero-content">{children}</div>
      </div>
      <div className="demo">
        <HeroWalkthrough
          allowAutoPlay={hasScrolled && !reducedMotion}
          onOpen={() => openScreen(1)}
          renderFrame={renderFrame}
        />
      </div>
    </div>
  );
}
