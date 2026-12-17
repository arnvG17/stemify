import type { CSSProperties } from 'react';
import './media-loaders.css';

export function LoadingSpinner({ size = 18 }: { size?: number }) {
  return <svg className="media-loader-spin" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
    <circle cx="12" cy="12" r="9" opacity=".18" />
    <circle cx="12" cy="12" r="9" strokeLinecap="round" strokeDasharray="14 56.5" />
  </svg>;
}

export function LoadingDots() {
  return <span className="media-loader-dots" aria-hidden="true">
    {[0, 1, 2].map(index => <span key={index} style={{ '--dot': index } as CSSProperties}><i /></span>)}
  </span>;
}

export function LoadingLines() {
  return <div className="media-loader-lines" aria-hidden="true"><i /><i /></div>;
}

export function LoadingProgress({ label, value, className }: { label: string; value?: number; className?: string }) {
  if (value !== undefined) return <progress aria-label={label} max={1} value={value} className={className} />;

  return <span className="media-loader-track">
    <progress aria-label={label} max={1} className="sr-only" />
    <span aria-hidden="true" />
  </span>;
}
