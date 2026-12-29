import { useEffect, useRef, useState } from 'react';
import { Download, FileAudio, Play, X } from './icons';
import { LoadingProgress, LoadingSpinner } from '../components/ui/media-loaders';
import { importYoutubeAudio, importYoutubeVideo, normalizeYoutubeUrl } from '../import/youtube';
import { downloadSource, needsSaveGesture } from '../export/download';
import { addYoutubeCover, youtubeThumbnail } from '../import/youtube-cover';
import { checkAbort } from '../core/abort';

export function YouTubeDownload({ format }: { format: 'mp3' | 'mp4' }) {
  const [url, setUrl] = useState(''), [status, setStatus] = useState(''), [error, setError] = useState('');
  const [busy, setBusy] = useState(false), [progress, setProgress] = useState<number | undefined>();
  const [file, setFile] = useState<File>();
  const controller = useRef<AbortController | undefined>(undefined), mounted = useRef(true);
  const cache = useRef<{ url: string; file: File; covered: boolean } | undefined>(undefined);
  const audio = format === 'mp3', Icon = audio ? FileAudio : Play;
  const manualSave = needsSaveGesture();
  const thumbnail = audio ? youtubeThumbnail(url) : undefined;
  const [missingThumbnail, setMissingThumbnail] = useState(false);
  useEffect(() => setMissingThumbnail(false), [thumbnail]);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; controller.current?.abort(); }; }, []);
  useEffect(() => {
    if (!busy) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [busy]);
  const download = async () => {
    if (controller.current) return;
    let video: string;
    try { video = normalizeYoutubeUrl(url); } catch (error) { setError((error as Error).message); return; }
    const cancellation = new AbortController(); controller.current = cancellation;
    setBusy(true); setError(''); setFile(undefined); setProgress(undefined); setStatus(`Preparing your ${audio ? 'audio' : 'video'}…`);
    try {
      const retrieve = audio ? importYoutubeAudio : importYoutubeVideo;
      let source = cache.current?.url === video ? cache.current.file : await retrieve(video, cancellation.signal,
        value => { if (mounted.current && !cancellation.signal.aborted) setProgress(value); },
        () => { if (mounted.current && !cancellation.signal.aborted) setStatus(audio ? 'Downloading audio.' : 'Downloading MP4.'); },
        (hosted = false) => { if (mounted.current && !cancellation.signal.aborted) setStatus(audio ? (hosted ? 'Preparing a compatible MP3…' : 'Converting to MP3 on your device.') : 'Checking video and audio.'); });
      if (!mounted.current || cancellation.signal.aborted) return;
      let covered = cache.current?.url === video && cache.current.covered;
      cache.current = { url: video, file: source, covered };
      if (audio && !covered) {
        setStatus('Adding the video thumbnail as cover art…');
        try { source = await addYoutubeCover(source, video, cancellation.signal); covered = true; }
        catch { checkAbort(cancellation.signal); /* Artwork must not block a complete MP3. */ }
      }
      if (!mounted.current || cancellation.signal.aborted) return;
      cache.current = { url: video, file: source, covered }; setFile(source);
      const ready = audio && !covered ? 'Your MP3 is ready without cover art.' : 'Your file is ready.';
      if (manualSave) setStatus(`${ready} Tap Save ${format.toUpperCase()} to download it to your phone.`);
      else { downloadSource(source); setStatus(`${ready} The download has started.`); }
    } catch (error) {
      if (mounted.current && !cancellation.signal.aborted) { setError((error as Error).message); setStatus(''); }
    } finally {
      if (mounted.current && controller.current === cancellation) { controller.current = undefined; setBusy(false); }
    }
  };
  return <section className="youtube-downloader" aria-label={`YouTube ${format.toUpperCase()} downloader`}>
    <div className="downloader-intro"><span className="downloader-icon"><Icon size={28} /></span><div><h2>{audio ? 'Just the audio' : 'Keep the video, too'}</h2><p>{audio ? 'Save a YouTube video as an MP3. Ready to listen, share, or bring into the studio.' : 'Save a YouTube video with its audio as an MP4, ready to watch offline.'}</p></div></div>
    <form onSubmit={event => { event.preventDefault(); void download(); }}>
      <label htmlFor={`download-${format}`}>YouTube video link</label>
      <div className="downloader-input-row"><input id={`download-${format}`} type="url" required placeholder="https://www.youtube.com/watch?v=…" value={url} disabled={busy} onChange={event => { setUrl(event.target.value); setError(''); setStatus(''); setFile(undefined); }} />
        <button type="submit" className="primary-button" disabled={busy || !url.trim()}>{busy ? <LoadingSpinner /> : <Download size={18} />}{busy ? 'Downloading…' : `Download ${format.toUpperCase()}`}</button>
        {busy && <button type="button" className="icon-button" aria-label="Cancel download" onClick={() => { controller.current?.abort(); setStatus('Download cancelled.'); setProgress(undefined); }}><X size={18} /></button>}
      </div>
    </form>
    {thumbnail && !missingThumbnail && <figure className="downloader-thumbnail"><img src={thumbnail} alt="YouTube video thumbnail" width="480" height="360" onError={() => setMissingThumbnail(true)} /><figcaption><strong>{file?.name.replace(/\.mp3$/i, '') || 'Your YouTube audio'}</strong><span>{file ? cache.current?.covered ? 'This thumbnail is embedded in your MP3 as cover art.' : 'Cover art could not be added.' : 'This thumbnail will be saved as the MP3’s cover art.'}</span></figcaption></figure>}
    {busy && <LoadingProgress label="Download progress" value={progress} />}
    {status && <p className="downloader-status" role="status">{status}</p>}
    {error && <p className="youtube-error" role="alert">{error}</p>}
    {file && <div className="downloader-result"><div><strong>{file.name}</strong><span>{(file.size / 1024 / 1024).toFixed(1)} MB · {format.toUpperCase()}</span></div><button className={manualSave ? 'primary-button' : 'secondary-button'} onClick={() => { downloadSource(file); setStatus('Your file is ready. The download has started.'); }}><Download size={16} />{manualSave ? `Save ${format.toUpperCase()}` : 'Save again'}</button></div>}
    <p className="downloader-note">{audio ? 'No account or API key needed.' : 'MP4 with video and audio at the available quality.'} Download videos you have permission to save, up to 10 minutes and 300 MB.</p>
  </section>;
}
