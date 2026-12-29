import { useEffect, useState, type CSSProperties } from 'react';
import type { Operation, Stage, Tool } from '../core/types';
import { LoadingProgress } from '../components/ui/media-loaders';
import './processing-status.css';

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${Math.floor(seconds % 60).toString().padStart(2, '0')}`;
export function ProcessingStatus({ detail, operation, stage, progress, etaSeconds, tool, onCancel, startedAt, etaAt, server }: {
  detail?: string; startedAt?: number; etaAt?: number; server?: boolean; operation: Operation; stage?: Stage; progress: number; etaSeconds?: number; tool: Tool; onCancel: () => void;
}) {
  const [mounted] = useState(Date.now), [elapsed, setElapsed] = useState(0);
  const started = startedAt ?? mounted;
  const left = etaSeconds !== undefined && etaSeconds > 0 && Math.max(1, Math.ceil(etaSeconds - Math.max(0, elapsed - ((etaAt ?? started) - started) / 1000)));
  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | undefined;
    const update = () => setElapsed(Math.floor((Date.now() - started) / 1000));
    const sync = () => { clearInterval(timer); update(); if (!document.hidden) timer = setInterval(update, 1000); };
    sync(); document.addEventListener('visibilitychange', sync);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', sync); };
  }, [started]);
  const separating = operation === 'separating';
  const title = stage === 'checking' ? 'Checking this phone' : stage === 'uploading' ? 'Sending your song' :
    server && stage === 'initializing' ? 'Starting the server' : server && stage === 'encoding' ? 'Saving both tracks' :
    server ? 'Separating on the server' : stage === 'decoding' ? 'Reading your song' : stage === 'downloading' ? detail || 'Getting the model ready' :
    stage === 'loading' || stage === 'initializing' || stage === 'verifying' ? 'Preparing separation' :
    stage === 'reconstructing' ? 'Finishing your tracks' : separating ? (tool === 'vocals' ? 'Separating vocals & music' : 'Separating your song') :
    operation === 'analysing' ? 'Finding BPM & key' : operation === 'preview' ? 'Preparing your preview' : 'Preparing your download';
  const fraction = (stage === 'reconstructing' && progress > 0 || ['processing', 'downloading', 'encoding', 'uploading'].includes(stage || '')) && Number.isFinite(progress) ? Math.max(0, Math.min(1, progress)) : undefined;
  return <section className="operation-card separation-status" role="status" aria-label="Processing status">
    <div className="separation-status-wave" aria-hidden="true">{Array.from({ length: 17 }, (_, index) =>
      <i key={index} style={{ '--bar': index, '--height': `${18 + 34 * Math.sin((index + 1) * .8) ** 2}px` } as CSSProperties} />)}</div>
    <div className="separation-status-heading"><strong>{title}</strong>{fraction !== undefined && <span>{Math.round(fraction * 100)}%</span>}</div>
    <LoadingProgress label="Processing progress" value={fraction} />
    <div className="separation-status-bottom"><span>{clock(elapsed)}{left ? ` · About ${clock(left)} left${stage === 'uploading' ? ' to upload' : ''}` : separating ? ' · Estimating…' : ''}</span>
      <button type="button" className="text-button" onClick={onCancel}>Cancel</button></div>
  </section>;
}
