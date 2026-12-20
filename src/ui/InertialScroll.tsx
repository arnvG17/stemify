import { useEffect } from 'react';
import Lenis from 'lenis';
import 'lenis/dist/lenis.css';

export function InertialScroll() {
  useEffect(() => {
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
    const mouse = window.matchMedia('(hover: hover) and (pointer: fine)');
    let lenis: Lenis | undefined;
    let geometry = '';
    const configure = () => {
      lenis?.destroy(); lenis = undefined;
      if (!preference.matches && mouse.matches && !document.hidden) lenis = new Lenis({
        autoRaf: true, lerp: 0.085, smoothWheel: true, syncTouch: false,
        // File selection and route changes can resize the page between frames.
        virtualScroll: () => {
          const next = [innerWidth, innerHeight, document.documentElement.scrollHeight].join(':');
          if (next !== geometry) { geometry = next; lenis?.resize(); }
          return true;
        },
        prevent: node => !!node.closest('dialog,input,select,textarea,[data-lenis-prevent]'),
      });
      syncDialog();
    };
    const syncDialog = () => {
      if (document.querySelector('dialog[open]')) lenis?.stop(); else lenis?.start();
    };
    const observer = new MutationObserver(syncDialog);
    observer.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['open'] });
    configure(); preference.addEventListener('change', configure);
    mouse.addEventListener('change', configure);
    document.addEventListener('visibilitychange', configure);
    return () => {
      observer.disconnect(); preference.removeEventListener('change', configure);
      mouse.removeEventListener('change', configure);
      document.removeEventListener('visibilitychange', configure);
      lenis?.destroy();
    };
  }, []);
  return null;
}
