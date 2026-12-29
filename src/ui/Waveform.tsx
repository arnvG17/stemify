import { useId } from 'react';
export function Waveform({ peaks, progress = 0, color = '#778462', onSeek }: { peaks?: Float32Array; progress?: number; color?: string; onSeek?: (fraction: number) => void }) {
  const id = useId().replace(/:/g, '');
  return <svg className={`waveform ${onSeek ? 'seekable' : ''}`} viewBox="0 0 720 100" preserveAspectRatio="none" role={onSeek ? 'slider' : 'img'} aria-label={onSeek ? 'Seek audio' : 'Audio waveform'} aria-valuemin={onSeek ? 0 : undefined} aria-valuemax={onSeek ? 100 : undefined} aria-valuenow={onSeek ? Math.round(progress * 100) : undefined} tabIndex={onSeek ? 0 : undefined} onClick={onSeek ? event => { const rect = event.currentTarget.getBoundingClientRect(); onSeek((event.clientX - rect.left) / rect.width); } : undefined} onKeyDown={event => { if (onSeek && (event.key === 'ArrowRight' || event.key === 'ArrowLeft')) { event.preventDefault(); onSeek(Math.max(0, Math.min(1, progress + (event.key === 'ArrowRight' ? 0.02 : -0.02)))); } }}>
    <defs><clipPath id={id}><rect width={Math.max(0, progress) * 720} height="100" /></clipPath></defs>
    <line x1="0" x2="720" y1="50" y2="50" stroke="#e0e1da" />
    {peaks ? <><g fill={color} opacity="0.52">{Array.from(peaks, (peak, index) => <rect key={index} x={index * 720 / peaks.length} y={50 - Math.min(1, peak) * 44} width={Math.max(1, 720 / peaks.length - 1)} height={Math.max(2, Math.min(1, peak) * 88)} rx="0.7" />)}</g><g fill={color} clipPath={`url(#${id})`}>{Array.from(peaks, (peak, index) => <rect key={index} x={index * 720 / peaks.length} y={50 - Math.min(1, peak) * 44} width={Math.max(1, 720 / peaks.length - 1)} height={Math.max(2, Math.min(1, peak) * 88)} rx="0.7" />)}</g></> : <g stroke="#d8dad2">{Array.from({ length: 120 }, (_, index) => <line key={index} x1={index * 6} x2={index * 6} y1="47" y2="53" />)}</g>}
    {progress > 0 && <line x1={progress * 720} x2={progress * 720} y1="0" y2="100" stroke="#333a2d" />}
  </svg>;
}
