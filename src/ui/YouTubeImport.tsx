import { useEffect, useRef, useState } from 'react';
import { Download, Play, LoaderCircle, X } from './icons';
import { importYoutubeAudio, normalizeYoutubeUrl } from '../import/youtube';
import { downloadSource } from '../export/download';
import { addYoutubeCover, youtubeThumbnail } from '../import/youtube-cover';
import type { Tool } from '../core/types';

export function YouTubeImport({ tool, onImport, disabled = false, compact = false, collapsible = !compact }: { tool: Tool; onImport: (file: File) => void; disabled?: boolean; compact?: boolean; collapsible?: boolean }) {
  const [expanded, expand] = useState<boolean>(), [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false), [status, setStatus] = useState(''), [error, setError] = useState(''), [progress, setProgress] = useState<number | undefined>();
  const showForm = !collapsible || (expanded ?? !!(compact && url));
  const controller = useRef<AbortController | undefined>(undefined), mounted = useRef(true);
  const cached = useRef<{ url: string; file: File; covered?: boolean } | undefined>(undefined);
  const thumbnail = youtubeThumbnail(url);
  const [missingThumbnail, setMissingThumbnail] = useState(false);
  useEffect(() => setMissingThumbnail(false), [thumbnail]);
  const [action, setAction] = useState<'import' | 'download'>('import');
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; controller.current?.abort(); }; }, []);
  useEffect(() => {
    if (!busy) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn); return () => window.removeEventListener('beforeunload', warn);
  }, [busy]);
  const cancel = () => { controller.current?.abort(); setStatus('Import cancelled.'); setProgress(undefined); };
  const importVideo = async (nextAction: 'import' | 'download' = 'import') => {
    if (controller.current || disabled) return;
    if (compact) expand(true);
    let video: string;
    try { video = normalizeYoutubeUrl(url); } catch (error) { setError((error as Error).message); return; }
    const cancellation = new AbortController(); controller.current = cancellation;
    setAction(nextAction); setBusy(true); setError(''); setStatus(cached.current?.url === video ? 'Opening your audio…' : 'Fetching audio with Samplecut…'); setProgress(undefined);
    try {
      let file = cached.current?.url === video ? cached.current.file : await importYoutubeAudio(video, cancellation.signal, value => { if (mounted.current && !cancellation.signal.aborted) setProgress(value); }, () => { if (mounted.current && !cancellation.signal.aborted) setStatus('Downloading audio…'); });
      if (cancellation.signal.aborted || !mounted.current) return;
      const covered = cached.current?.url === video && cached.current.covered;
      cached.current = { url: video, file, covered };
      if (nextAction === 'download') {
        if (!covered) {
          setStatus('Adding the video thumbnail as cover art…');
          file = await addYoutubeCover(file, video, cancellation.signal);
        }
        if (cancellation.signal.aborted || !mounted.current) return;
        cached.current = { url: video, file, covered: true };
        downloadSource(file); setStatus(`Downloaded ${file.name} with cover art. You can also import it into a tool.`);
      }
      else { onImport(file); if (mounted.current) { setStatus(`Imported ${file.name}`); setUrl(''); } }
    } catch (error) { if (mounted.current && !cancellation.signal.aborted) { setError((error as Error).message); setStatus(''); } }
    finally { if (mounted.current && controller.current === cancellation) { setBusy(false); controller.current = undefined; } }
  };
  return <div className={`youtube-import ${compact ? 'compact-youtube' : ''}`}>
    {collapsible && <button className="youtube-toggle" disabled={disabled || busy} aria-expanded={showForm} onClick={() => expand(!showForm)}><Play size={16} />{compact ? 'Use a YouTube link' : 'Paste YouTube link'}</button>}
    {showForm && <div className="youtube-body">
      <form onSubmit={event => { event.preventDefault(); void importVideo(); }}>
        <label className={compact ? 'sr-only' : undefined} htmlFor={`youtube-${tool}`}>YouTube video link</label>
        <div className="youtube-input-row"><input id={`youtube-${tool}`} type="url" required placeholder={compact ? 'Or paste a YouTube link…' : 'https://www.youtube.com/watch?v=…'} value={url} disabled={busy || disabled} onChange={event => { setUrl(event.target.value); setError(''); }} />
          <button className="secondary-button" type="submit" disabled={disabled || busy || !url.trim()}>{busy && action === 'import' ? <LoaderCircle size={14} className="spin" /> : <Play size={14} />}{compact ? 'Load Link' : 'Import audio'}</button>
          <button className="secondary-button youtube-download" type="button" disabled={disabled || busy || !url.trim()} onClick={() => void importVideo('download')}>{busy && action === 'download' ? <LoaderCircle size={14} className="spin" /> : <Download size={14} />}Download MP3</button>
          {busy && <button type="button" className="icon-button" aria-label="Cancel YouTube import" onClick={cancel}><X size={17} /></button>}
        </div>
      </form>
      {thumbnail && !missingThumbnail && <figure className="downloader-thumbnail"><img src={thumbnail} alt="YouTube video thumbnail" width="480" height="360" onError={() => setMissingThumbnail(true)} /><figcaption><strong>Your YouTube audio</strong><span>The thumbnail is added as cover art when you download the MP3.</span></figcaption></figure>}
      {busy && <progress className="youtube-progress" aria-label="YouTube import progress" max={1} value={progress} />}
      {status && <p className="youtube-status" role="status">{status}</p>}
      {error && <p className="youtube-error" role="alert">{error}</p>}
      <p className="micro-copy">Public videos up to 10 minutes. Links are sent to <a href="https://samplecut.app/developers" target="_blank" rel="noopener noreferrer">Samplecut</a>.</p>
    </div>}
  </div>;
}
