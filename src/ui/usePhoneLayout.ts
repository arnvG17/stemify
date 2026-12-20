import { useSyncExternalStore } from 'react';
const touchQuery = '(pointer: coarse)';
const isPhone = () => /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) || window.matchMedia(touchQuery).matches;
const subscribe = (changed: () => void) => {
  const query = window.matchMedia(touchQuery); query.addEventListener('change', changed);
  return () => query.removeEventListener('change', changed);
};
export const usePhoneLayout = () => useSyncExternalStore(subscribe, isPhone, () => false);
