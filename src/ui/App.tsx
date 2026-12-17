import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type MouseEvent } from 'react';
import { ArrowRight, AudioLines, Check, CircleHelp, Download, FileAudio, HardDrive, Headphones, Mic2, Minus, Moon, Plus, RotateCcw, Settings2, ShieldCheck, SlidersHorizontal, Split, Sun, Trash2, Upload, X } from './icons';
import { type ExportFormat, type Tool } from '../core/types';
import { engine, validTempo } from '../queue/engine';
import { cachedModelIds, clearModelCache } from '../models/cache';
import { MODELS } from '../models/registry';
import { Player, clock } from './Player';
import { YouTubeImport } from './YouTubeImport';
import { YouTubeDownload } from './YouTubeDownload';
import { ExplainPage } from './ExplainPage';
import { DemoScreen } from './DemoScreen';
import { HeroUpload } from './HeroUpload';
import { HeroPreview } from './HeroPreview';
import { AudioUploadCard } from '../components/ui/audio-upload-card';
import { DeviceCheck } from './DeviceCheck';
import { downloadSource } from '../export/download';

const tools = {
  stems: { label: 'Stem Splitter', icon: Split, title: 'Stem splitter', action: 'Create stems' },
  vocals: { label: 'Vocal Remover', icon: Mic2, title: 'Vocal remover', action: 'Remove vocals' },
  tempo: { label: 'BPM & Key', icon: SlidersHorizontal, title: 'BPM & key changer', action: 'Play preview' },
};
const notes = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
type Section = 'home' | Tool | 'yt-mp3' | 'yt-mp4';
const sections = { ...tools, 'yt-mp3': { label: 'YT → MP3', icon: FileAudio, title: 'YT → MP3' }, 'yt-mp4': { label: 'YT → MP4', icon: Download, title: 'YT → MP4' } };
const explainPath = '/explain';
const isExplainPage = () => [explainPath, `${explainPath}/`, `${explainPath}.html`].includes(location.pathname);

const activeSection = (): Section => { if (isExplainPage()) return 'home'; const value = location.hash.slice(1).split('?')[0]; return !value || value === 'home' ? 'home' : value === 'tempo' || value === 'vocals' || value === 'yt-mp3' || value === 'yt-mp4' ? value : 'stems'; };
const themeKey = 'stemify-theme';

function savedTheme(): 'dark' | 'light' {
  try { return localStorage.getItem(themeKey) === 'light' ? 'light' : 'dark'; }
  catch { return 'dark'; }
}

export function App() {
  const state = useSyncExternalStore(engine.subscribe, engine.getSnapshot);
  const [explaining, setExplaining] = useState(isExplainPage);
  const studioOrigin = useRef<{ href: string; trigger: HTMLAnchorElement; scroll: number } | null>(null);
  const [section, setSection] = useState<Section>(activeSection);
  const sectionRef = useRef(section), home = section === 'home', downloader = section === 'yt-mp3' || section === 'yt-mp4';
  const [theme, setTheme] = useState(savedTheme);
  const [heroIsolated, setHeroIsolated] = useState(false);
  const [format, setFormat] = useState<ExportFormat>('wav');
  const [dialog, setDialog] = useState<'models' | 'discard' | null>(null), [cached, setCached] = useState<string[]>([]);
  const input = useRef<HTMLInputElement>(null), dialogRef = useRef<HTMLDialogElement>(null), pending = useRef<(() => void) | undefined>(undefined);
  const { tool, settings, result, file, operation } = state, metadata = tools[tool], busy = !!operation;
  const tempo = tool === 'tempo', downloadReady = !!result && !busy && (!tempo || state.heardRevision === state.revision);
  const waitingForMobileSeparation = operation === 'separating' && state.devicePlan?.capabilities.mobile && state.progress === 0;
  const guarded = (action: () => void) => { if (engine.getSnapshot().dirty) { pending.current = action; setDialog('discard'); } else action(); };
  const showSection = (next: Section) => {
    sectionRef.current = next; setSection(next);
    if (next === 'home' || next === 'yt-mp3' || next === 'yt-mp4') engine.clear();
    else void engine.setTool(next);
  };
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'light' ? '#faf9f6' : '#000000');
    try { localStorage.setItem(themeKey, theme); } catch { /* Storage is optional. */ }
  }, [theme]);
  useEffect(() => {
    const initial = activeSection();
    if (initial !== 'home' && initial !== 'yt-mp3' && initial !== 'yt-mp4') void engine.setTool(initial);
    const navigate = () => {
      if (isExplainPage()) return;
      const next = activeSection(), current = engine.getSnapshot();
      if (next === sectionRef.current) return;
      if (current.dirty) {
        history.replaceState(null, '', '#' + sectionRef.current);
        pending.current = () => { history.pushState(null, '', '#' + next); showSection(next); };
        setDialog('discard');
      } else showSection(next);
    };
    const updatePage = () => setExplaining(isExplainPage());
    window.addEventListener('popstate', updatePage);
    window.addEventListener('hashchange', navigate);
    return () => {
      window.removeEventListener('popstate', updatePage);
      window.removeEventListener('hashchange', navigate);
    };
  }, []);
  useLayoutEffect(() => {
    document.title = explaining ? 'How Stemify works — Stemify' : 'Stemify — Your sound, your device';
    const origin = studioOrigin.current;
    if (!explaining && origin && origin.href === location.pathname + location.search + location.hash) {
      window.scrollTo(0, origin.scroll);
      origin.trigger.focus({ preventScroll: true });
    }
  }, [explaining]);
  useEffect(() => { if (dialog) dialogRef.current?.showModal(); else dialogRef.current?.close(); }, [dialog]);
  useEffect(() => { if (dialog === 'models') void cachedModelIds().then(setCached); }, [dialog]);
  useEffect(() => {
    if (!busy && !state.dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn); return () => window.removeEventListener('beforeunload', warn);
  }, [busy, state.dirty]);
  const selectTool = (next: Exclude<Section, 'home'>) => { if (next !== section) guarded(() => { history.pushState(null, '', '#' + next); showSection(next); }); };
  const addFile = (next: File) => guarded(() => {
    if (home) {
      const hash = '#stems';
      const origin = studioOrigin.current;
      if (isExplainPage() && origin) origin.href = origin.href.split('#')[0] + hash;
      else history.pushState(null, '', hash);
      showSection('stems');
    }
    void engine.load(next);
  });
  const files = (items: File[]) => { if (items.length > 1) engine.setNotice('Choose one song at a time.'); else if (items[0]) addFile(items[0]); };
  const key = state.analysis?.key ?? '', mode = state.analysis?.scale ?? 'minor';
  const root = notes.indexOf(({ Db: 'C#', Eb: 'D#', Gb: 'F#', Ab: 'G#', Bb: 'A#' } as Record<string, string>)[key] ?? key);
  const targetKey = root < 0 ? '—' : `${notes[(root + settings.semitones + 24) % 12]} ${mode}`;
  const light = theme === 'light';
  const nextTheme = light ? 'dark' : 'light';
  const themeLabel = `Switch to ${nextTheme} mode`;
  const themeButton = <button className="icon-button theme-toggle" aria-label={themeLabel} title={themeLabel} onClick={() => setTheme(nextTheme)}>{light ? <Moon size={19} /> : <Sun size={19} />}</button>;
  const openExplain = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    studioOrigin.current = { href: location.pathname + location.search + location.hash, trigger: event.currentTarget, scroll: scrollY };
    history.pushState(null, '', explainPath);
    setExplaining(true);
  };
  const returnToStudio = (event: MouseEvent<HTMLAnchorElement>) => {
    const origin = studioOrigin.current;
    if (!origin || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    history.pushState(null, '', origin.href);
    setExplaining(false);
  };
  return <>
    {explaining && <ExplainPage themeButton={themeButton} returnHref={studioOrigin.current?.href ?? '/#stems'} onReturn={returnToStudio} />}
    {(!explaining || studioOrigin.current) && <div hidden={explaining} className={`studio ${home ? 'hero-page' : ''} ${result ? 'has-player' : ''}`}>
    <header className="topbar">
      <a className="brand" href="#home" onClick={event => { event.preventDefault(); guarded(() => { history.pushState(null, '', '#home'); showSection('home'); }); }}><span className="brand-mark"><AudioLines size={23} /></span>{home ? 'Stemify' : 'stemify'}{!home && <span className="brand-period">.</span>}</a>
      {home ? <>
        <nav className="hero-nav" aria-label="Landing navigation">
          <a href={explainPath} onClick={openExplain}>How it works</a>
          <button onClick={() => setDialog('models')}>Models</button>
          <button onClick={() => selectTool('yt-mp3')}>YT → MP3</button>
          <button onClick={() => selectTool('yt-mp4')}>YT → MP4</button>
        </nav>
        <div className="hero-topbar-actions">{themeButton}<button className="primary-button open-studio" onClick={() => selectTool('stems')}>Open Studio</button></div>
      </> : <>
        <nav className="tool-nav" aria-label="Audio tools">{(Object.keys(sections) as Exclude<Section, 'home'>[]).map(item => {
          const Icon = sections[item].icon;
          return <button key={item} aria-current={section === item ? 'page' : undefined} className={`tool-tab ${section === item ? 'selected' : ''}`} onClick={() => selectTool(item)}><Icon size={17} /><span>{sections[item].label}</span></button>;
        })}</nav>
        <div className="topbar-actions">
          {themeButton}
          <a className="icon-button" aria-label="How it works" title="How it works" href={explainPath} onClick={openExplain}><CircleHelp size={20} /></a>
          <button className="icon-button" aria-label="Model settings" onClick={() => setDialog('models')}><Settings2 size={20} /></button>
        </div>
      </>}
    </header>
    <main className="workspace">
      <div className="page-heading">
        <div>
          {home && light ? <h1 className="light-hero-title">Split a song. <em>Keep what you want.</em></h1> : <h1>{home ? 'Pull your mix apart' : sections[section].title}<span>.</span></h1>}
          {home && <p>Separate vocals, drums, bass, and instruments.</p>}
        </div>
        {file && <button className="text-button" disabled={busy} onClick={() => input.current?.click()}><Upload size={16} />Change song</button>}
      </div>
      <input ref={input} type="file" accept="audio/*,.wav,.mp3,.flac,.m4a,.ogg" aria-label="Choose audio file" className="file-input" tabIndex={-1} onChange={event => { files(Array.from(event.target.files ?? [])); event.target.value = ''; }} />
      {downloader ? <YouTubeDownload key={section} format={section === 'yt-mp3' ? 'mp3' : 'mp4'} /> : <>
      {!home && !tempo && <DeviceCheck plan={state.devicePlan} requested={settings.backend} busy={busy} onInspect={engine.inspectDevice} onBackend={backend => guarded(() => engine.setSettings({ backend }))} />}
      {!file && home ? <HeroUpload onBrowse={() => input.current?.click()} onFiles={files} onImport={addFile} light={light} /> : !file ? <AudioUploadCard onBrowse={() => input.current?.click()} onFiles={files} onRemove={() => guarded(engine.clear)}><button className="primary-button" onClick={() => input.current?.click()}><Upload size={18} />Browse files</button><YouTubeImport key={tool} tool={tool} onImport={addFile} /></AudioUploadCard> : <>
        <div className="source-download"><button className="text-button" onClick={() => downloadSource(file)}><Download size={16} />Download original audio</button></div>
        {!result && !tempo && <AudioUploadCard file={file} onBrowse={() => input.current?.click()} onFiles={files} onRemove={() => guarded(engine.clear)}><button className="primary-button" disabled={busy} onClick={() => void engine.separate()}><Split size={18} />{metadata.action}<ArrowRight size={18} /></button></AudioUploadCard>}
        {tempo && <section className="tempo-workspace">
          <div className="tempo-track"><FileAudio size={24} /><strong>{file.name}</strong><button className="icon-button" aria-label="Reset tempo and pitch" disabled={busy && operation !== 'preview'} onClick={() => engine.setSettings({ targetBpm: settings.sourceBpm, semitones: 0 })}><RotateCcw size={18} /></button></div>
          <div className="tempo-grid"><div className="tempo-card"><div className="control-heading"><span className="control-icon"><SlidersHorizontal size={22} /></span><h2>Tempo</h2><span className="control-tag">Pitch preserved</span></div>
            <div className="bpm-pair"><label>Original BPM<input aria-label="Original BPM" type="number" min="20" max="400" step="0.1" disabled={busy && operation !== 'preview'} placeholder="—" value={settings.bpmDetected ? settings.sourceBpm || '' : ''} onChange={event => engine.setSettings({ sourceBpm: Number(event.target.value), bpmDetected: true })} /></label><ArrowRight size={22} /><label className="target-bpm">Target BPM<input aria-label="Target BPM" type="number" min={settings.sourceBpm / 2} max={settings.sourceBpm * 2} step="0.1" disabled={busy && operation !== 'preview'} value={settings.targetBpm || ''} onChange={event => engine.setSettings({ targetBpm: Number(event.target.value) })} /></label></div>
            <input aria-label="Tempo ratio" className="tempo-range" type="range" min="0.5" max="2" step="0.01" disabled={busy && operation !== 'preview'} value={settings.targetBpm / settings.sourceBpm || 1} onChange={event => engine.setSettings({ targetBpm: Math.round(settings.sourceBpm * Number(event.target.value) * 10) / 10 })} />
            <div className="range-labels"><span>0.5×</span><strong>{(settings.targetBpm / settings.sourceBpm || 1).toFixed(2)}× speed</strong><span>2×</span></div>
            <div className="tempo-presets"><button disabled={busy && operation !== 'preview'} onClick={() => engine.setSettings({ targetBpm: settings.sourceBpm / 2 })}>½×</button><button disabled={busy && operation !== 'preview'} onClick={() => engine.setSettings({ targetBpm: settings.sourceBpm })}>1×</button><button disabled={busy && operation !== 'preview'} onClick={() => engine.setSettings({ targetBpm: settings.sourceBpm * 2 })}>2×</button><button disabled={busy && operation !== 'preview'} onClick={() => void engine.prepareTempo(true)}>Detect BPM</button></div>
          </div><div className="tempo-card"><div className="control-heading"><span className="control-icon purple"><Mic2 size={22} /></span><h2>Pitch & key</h2><span className="control-tag">Tempo preserved</span></div>
            <div className="pitch-control"><button className="pitch-step" aria-label="Lower pitch" disabled={settings.semitones <= -12 || (busy && operation !== 'preview')} onClick={() => engine.setSettings({ semitones: settings.semitones - 1 })}><Minus size={22} /></button><div><strong>{settings.semitones > 0 ? '+' : ''}{settings.semitones}</strong><span>semitones</span></div><button className="pitch-step" aria-label="Raise pitch" disabled={settings.semitones >= 12 || (busy && operation !== 'preview')} onClick={() => engine.setSettings({ semitones: settings.semitones + 1 })}><Plus size={22} /></button></div>
            <div className="key-row"><label>Original key<div><select aria-label="Original key" value={key} disabled={busy && operation !== 'preview'} onChange={event => engine.correctKey(event.target.value, mode)}><option value="">Unknown</option>{notes.map(note => <option key={note}>{note}</option>)}</select><select aria-label="Original mode" value={mode} disabled={busy && operation !== 'preview'} onChange={event => engine.correctKey(key, event.target.value)}><option>minor</option><option>major</option></select></div></label><ArrowRight size={18} /><div className="target-key"><span>Target key</span><strong>{targetKey}</strong></div></div>
          </div></div>
          {!validTempo(settings) && operation !== 'analysing' && <p className="inline-hint">Enter the original BPM and choose a speed between 0.5× and 2×.</p>}
        </section>}
        {operation && <section className="operation-card" role="status" aria-label="Processing status">
          <div><AudioLines size={24} /><div>
            <strong>{operation === 'analysing' ? 'Finding your rhythm' : operation === 'preview' ? 'Preparing preview' : operation === 'rendering' ? 'Rendering full track' : operation === 'encoding' ? 'Preparing download' : 'Separating your song'}</strong>
            <span>{state.detail || 'Working on your device…'}</span>
          </div>{!waitingForMobileSeparation && <span className="progress-number">{Math.round(state.progress * 100)}%</span>}<button className="text-button" onClick={engine.cancel}>Cancel</button></div>
          <progress max={1} value={waitingForMobileSeparation ? undefined : state.progress} aria-label="Processing progress" />
        </section>}
        {result && <section className="mixer-card" aria-label={tempo ? 'Tempo preview' : 'Stem mixer'} data-metrics={JSON.stringify(result.metrics)} data-sample-count={result.tracks[0].channels[0].length} data-sample-rate={result.sampleRate} data-separation-profile={tempo ? undefined : result.metrics.profile}>
          <header className="mixer-heading"><div><h2>{file.name}</h2><p>{result.sampleRate / 1000} kHz <span>·</span> {tempo ? 'Up to 60 seconds of source audio' : `${result.tracks.length} stems · ${clock(result.duration)}`}</p></div><div className="export-controls"><label className="format-select"><span className="sr-only">Export format</span><select aria-label="Export format" disabled={busy} value={format} onChange={event => setFormat(event.target.value as ExportFormat)}><option value="wav">WAV</option><option value="mp3">MP3</option></select></label><button className="primary-button" disabled={!downloadReady} onClick={() => void engine.download(format)}><Download size={18} />{tempo ? 'Download full track' : 'Download mix'}</button></div></header>
          <Player result={result} mix={state.mix} busy={busy || explaining} preview={tempo} onMix={mix => engine.setMix(mix)} onDownload={index => void engine.download(format, index)} onPlay={() => engine.markHeard(state.revision)} onError={engine.setNotice} />
          <div className="mixer-footer">{tempo ? <span>{state.heardRevision === state.revision ? <><Check size={14} />Ready to export the full song</> : <><Headphones size={14} />Play your preview to unlock the full download</>}</span> : <><span>Stem downloads keep their original levels.</span><button className="text-button" disabled={busy} onClick={() => engine.setMix({ volumes: result.tracks.map(() => 1), muted: tool === 'vocals' ? [result.tracks.findIndex(track => track.name === 'Vocals')] : [], solo: null })}><RotateCcw size={14} />Reset mix</button></>}</div>
        </section>}
        {!busy && !result && tempo && state.detail.startsWith('Cancelled') && <button className="secondary-button" onClick={() => void engine.prepareTempo()}>Refresh preview</button>}
      </>}
      {state.error && <div className="notice" role="alert"><CircleHelp size={19} /><span>{state.error}</span><button className="icon-button" aria-label="Dismiss message" onClick={() => engine.setNotice('')}><X size={17} /></button></div>}
      {!file && (home ? <HeroPreview isolated={heroIsolated} onPreview={() => setHeroIsolated(!heroIsolated)} /> : <DemoScreen key={tool} tool={tool} />)}
      {!home && <footer className="workspace-footer"><span><ShieldCheck size={14} />Processed on your device.</span>{file && <button disabled={busy} onClick={() => guarded(engine.clear)}><Trash2 size={13} />Clear audio</button>}</footer>}
      </>}
      {home && <section className="home-downloaders" aria-label="YouTube download tools"><button onClick={() => selectTool('yt-mp3')}><FileAudio size={22} /><span><strong>YT → MP3</strong><small>Download just the audio</small></span><ArrowRight size={20} /></button><button onClick={() => selectTool('yt-mp4')}><Download size={22} /><span><strong>YT → MP4</strong><small>Download video with audio</small></span><ArrowRight size={20} /></button></section>}
      {home && <a className="mobile-explain-link" href={explainPath} onClick={openExplain}><CircleHelp size={18} />How it works</a>}
    </main>
    <dialog data-lenis-prevent ref={dialogRef} role={dialog === 'discard' ? 'alertdialog' : 'dialog'} aria-labelledby="dialog-title" aria-describedby={dialog === 'discard' ? 'discard-description' : undefined} onCancel={() => { pending.current = undefined; setDialog(null); }} onClick={event => { if (event.target === event.currentTarget && dialog !== 'discard') setDialog(null); }}>
      <div className="dialog-heading"><h2 id="dialog-title">{dialog === 'discard' ? 'Leave this mix?' : 'Models & storage'}</h2><button className="icon-button" aria-label="Close dialog" onClick={() => { pending.current = undefined; setDialog(null); }}><X size={20} /></button></div>
      {dialog === 'discard' ? <><p id="discard-description">Your current mix has unsaved changes. Download it first, or discard it to continue.</p><div className="dialog-actions"><button className="secondary-button" onClick={() => { pending.current = undefined; setDialog(null); }}>Keep working</button><button className="danger-button" onClick={() => { const action = pending.current; pending.current = undefined; setDialog(null); action?.(); }}>Discard changes</button></div></> : <><p>One shared HTDemucs model. Downloaded once, cached on this device.</p><div className="model-info"><HardDrive size={26} /><div><strong>HTDemucs · GPU or CPU</strong><span>44.1 kHz stereo · 25% overlap · 172 MB</span></div><span className="status-pill">{cached.length ? 'Cached' : 'Not downloaded'}</span></div><p>Automatic mode checks GPU features, reported device memory and CPU cores. Phones use conservative recording limits and reduced memory retention. Both engines use the same full-precision model and 25% overlap. This cannot guarantee that the model fits every phone.</p><button className="secondary-button" disabled={busy} onClick={() => { engine.release(); void clearModelCache().then(() => { setCached([]); }); }}><Trash2 size={16} />Clear model cache</button><details><summary>Model details</summary><p>{MODELS.stems.name}</p><code>{MODELS.stems.sha256}</code></details></>}
    </dialog>
    </div>}
  </>;
}
