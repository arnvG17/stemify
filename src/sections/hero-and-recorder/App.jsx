import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { motion, useMotionValue } from 'framer-motion';
import { HeroWalkthrough } from '../../ui/HeroWalkthrough';

const motionPreference = '(prefers-reduced-motion: reduce)';
const prefersReducedMotion = () => window.matchMedia(motionPreference).matches;
const watchReducedMotion = onChange => {
  const query = window.matchMedia(motionPreference);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
};

export default function HeroAndRecorder({ children }) {
  const reveal = useMotionValue(0);
  const scene = useMotionValue(0);
  const reducedMotion = useSyncExternalStore(watchReducedMotion, prefersReducedMotion, () => true);
  const started = useRef(false);
  const [hasScrolled, setHasScrolled] = useState(false);

  useEffect(() => {
    if (reducedMotion) return;

    const advance = () => {
      const available = Math.max(0, document.documentElement.scrollHeight - innerHeight);
      const distance = Math.min(available, innerWidth <= 640 ? 220 : 320);
      const offset = Math.max(0, window.scrollY);
      const progress = offset >= distance - 1 ? 1 : offset / distance;
      const depthDistance = Math.min(available, innerWidth <= 640 ? 330 : 640);
      scene.set(depthDistance > 0 ? Math.min(1, offset / depthDistance) : 0);
      // Once the screen has opened, scrolling back keeps it in place.
      if (progress > reveal.get()) reveal.set(progress);
      if (offset > 0 && offset >= Math.min(12, distance) - 1 && !started.current) {
        started.current = true;
        setHasScrolled(true);
      }
    };

    advance();
    window.addEventListener('scroll', advance, { passive: true });
    window.addEventListener('resize', advance);
    return () => {
      window.removeEventListener('scroll', advance);
      window.removeEventListener('resize', advance);
    };
  }, [reducedMotion, reveal, scene]);

  const renderFrame = screen => (
    <motion.div className="laptop" style={{ '--reveal': reveal }}>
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
    </motion.div>
  );

  return (
    <motion.div className="section-shell" style={{ '--scene-progress': scene }}>
      <div className="hero-depth" aria-hidden="true" />
      <div className="hero">
        <div className="hero-content">{children}</div>
      </div>
      <div className="demo">
        <HeroWalkthrough
          allowAutoPlay={hasScrolled && !reducedMotion}
          onOpen={() => reveal.set(1)}
          renderFrame={renderFrame}
        />
      </div>
    </motion.div>
  );
}
