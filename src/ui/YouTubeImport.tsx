import { useEffect, useRef, useState } from 'react';
import { Download, Play, X } from './icons';
import { FileUploadTile } from '../components/ui/file-upload';
import { LoadingProgress, LoadingSpinner } from '../components/ui/media-loaders';
import { importYoutubeAudio, normalizeYoutubeUrl } from '../import/youtube';
import { downloadSource, needsSaveGesture } from '../export/download';
import { addYoutubeCover, youtubeThumbnail } from '../import/youtube-cover';
import { checkAbort } from '../core/abort';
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
  const [ready, setReady] = useState<File>();
  const manualSave = needsSaveGesture();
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
    setReady(undefined);
    setAction(nextAction); setBusy(true); setError(''); setStatus(cached.current?.url === video ? 'Opening your audio…' : 'Finding available audio…'); setProgress(undefined);
    try {
      let file = cached.current?.url === video ? cached.current.file : await importYoutubeAudio(video, cancellation.signal, value => { if (mounted.current && !cancellation.signal.aborted) setProgress(value); }, () => { if (mounted.current && !cancellation.signal.aborted) setStatus('Downloading audio.'); }, hosted => { if (mounted.current && !cancellation.signal.aborted) setStatus(hosted ? 'Preparing a compatible MP3…' : 'Converting to MP3 on your device.'); });
      if (cancellation.signal.aborted || !mounted.current) return;
      let covered = cached.current?.url === video && cached.current.covered;
      cached.current = { url: video, file, covered };
      if (nextAction === 'download') {
        if (!covered) {
          setStatus('Adding the video thumbnail as cover art…');
          try { file = await addYoutubeCover(file, video, cancellation.signal); covered = true; }
          catch { checkAbort(cancellation.signal); /* Keep the completed audio when artwork is unavailable. */ }
        }
        if (cancellation.signal.aborted || !mounted.current) return;
        cached.current = { url: video, file, covered };
        if (manualSave) { setReady(file); setStatus('Your MP3 is ready. Tap Save MP3 to download it to your phone.'); }
        else { downloadSource(file); setStatus(`Downloaded ${file.name}${covered ? ' with cover art' : ''}. You can also import it into a tool.`); }
      }
      else { onImport(file); if (mounted.current) { setStatus(`Imported ${file.name}`); setUrl(''); } }
    } catch (error) { if (mounted.current && !cancellation.signal.aborted) { setError((error as Error).message); setStatus(''); } }
    finally { if (mounted.current && controller.current === cancellation) { setBusy(false); controller.current = undefined; } }
  };
  const panelId = `youtube-panel-${tool}`;
  return <div className={`youtube-import ${compact ? 'compact-youtube' : ''}`}>
    {collapsible && <FileUploadTile kind="youtube" disabled={disabled || busy} aria-expanded={showForm} aria-controls={showForm ? panelId : undefined} onClick={() => expand(!showForm)} />}
    {showForm && <div className="youtube-body" id={panelId}>
      <form className="youtube-import-form" onSubmit={event => { event.preventDefault(); void importVideo(); }}>
        <label htmlFor={`youtube-${tool}`}>YouTube video link</label>
        <input id={`youtube-${tool}`} type="url" required placeholder="https://www.youtube.com/watch?v=…" value={url} disabled={busy || disabled} onChange={event => { setUrl(event.target.value); setReady(undefined); setStatus(''); setError(''); }} />
        <div className="youtube-import-actions">
          <button className="primary-button" type="submit" disabled={disabled || busy || !url.trim()}>{busy && action === 'import' ? <LoadingSpinner size={14} /> : <Play size={14} />}Import audio</button>
          <button className="secondary-button youtube-download" type="button" disabled={disabled || busy || !url.trim()} onClick={() => void importVideo('download')}>{busy && action === 'download' ? <LoadingSpinner size={14} /> : <Download size={14} />}Download MP3</button>
          {busy && <button type="button" className="icon-button" aria-label="Cancel YouTube import" onClick={cancel}><X size={17} /></button>}
        </div>
      </form>
      {thumbnail && !missingThumbnail && <figure className="downloader-thumbnail"><img src={thumbnail} alt="YouTube video thumbnail" width="480" height="360" onError={() => setMissingThumbnail(true)} /><figcaption><strong>Your YouTube audio</strong><span>The thumbnail is added as cover art when you download the MP3.</span></figcaption></figure>}
      {busy && <LoadingProgress className="youtube-progress" label={action === 'download' ? 'Download progress' : 'YouTube import progress'} value={progress} />}
      {status && <p className="youtube-status" role="status">{status}</p>}
      {ready && <button className="primary-button" type="button" onClick={() => { downloadSource(ready); setStatus('Your MP3 is ready. The download has started.'); }}><Download size={16} />Save MP3</button>}
      {error && <p className="youtube-error" role="alert">{error}</p>}
      <p className="micro-copy">No account or API key. Use videos you have permission to save, up to 10 minutes.</p>
    </div>}
  </div>;
}
