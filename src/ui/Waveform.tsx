import { useId, useMemo } from 'react';
export function Waveform({ peaks, progress = 0, color = '#778462', onSeek }: { peaks?: Float32Array; progress?: number; color?: string; onSeek?: (fraction: number) => void }) {
  const id = useId().replace(/:/g, '');
  const bars = useMemo(() => peaks ? Array.from(peaks, (peak, index) => {
    const x = index * 720 / peaks.length, height = Math.max(2, Math.min(1, peak) * 88);
    const y = 50 - Math.min(1, peak) * 44, width = Math.max(1, 720 / peaks.length - 1);
    return `M${x} ${y}h${width}v${height}h${-width}z`;
  }).join('') : '', [peaks]);
  return <svg className={`waveform ${onSeek ? 'seekable' : ''}`} viewBox="0 0 720 100" preserveAspectRatio="none" role={onSeek ? 'slider' : 'img'} aria-label={onSeek ? 'Seek audio' : 'Audio waveform'} aria-valuemin={onSeek ? 0 : undefined} aria-valuemax={onSeek ? 100 : undefined} aria-valuenow={onSeek ? Math.round(progress * 100) : undefined} tabIndex={onSeek ? 0 : undefined} onClick={onSeek ? event => { const rect = event.currentTarget.getBoundingClientRect(); onSeek((event.clientX - rect.left) / rect.width); } : undefined} onKeyDown={event => { if (onSeek && (event.key === 'ArrowRight' || event.key === 'ArrowLeft')) { event.preventDefault(); onSeek(Math.max(0, Math.min(1, progress + (event.key === 'ArrowRight' ? 0.02 : -0.02)))); } }}>
    <defs><clipPath id={id}><rect width={Math.max(0, progress) * 720} height="100" /></clipPath>{peaks && <path id={`${id}-bars`} d={bars} />}</defs>
    <line x1="0" x2="720" y1="50" y2="50" stroke="#e0e1da" />
    {peaks ? <><use href={`#${id}-bars`} fill={color} opacity="0.52" /><use href={`#${id}-bars`} fill={color} clipPath={`url(#${id})`} /></> : <path d={Array.from({ length: 120 }, (_, index) => `M${index * 6} 47v6`).join('')} stroke="#d8dad2" />}
    {progress > 0 && <line x1={progress * 720} x2={progress * 720} y1="0" y2="100" stroke="#333a2d" />}
  </svg>;
}
