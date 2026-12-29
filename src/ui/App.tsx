import { ServerPermission, ServerTracks } from './ServerTracks';
import { enabled } from '../queue/phone-server';
import { ProcessingStatus } from './ProcessingStatus';
import { LightHeader, LightHome, ProjectBrowser, StudioBrand, type Recent } from './LightStudio';
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type MouseEvent } from 'react';
import { ArrowRight, AudioLines, Check, CircleHelp, Download, FileAudio, HardDrive, Headphones, House, Menu, Mic2, Minus, Moon, Plus, RotateCcw, Settings2, ShieldCheck, SlidersHorizontal, Split, Sun, Trash2, Upload, X } from './icons';
import { DEFAULT_STUDIO_TOOL, type ExportFormat, type Tool } from '../core/types';
import { engine, validTempo } from '../queue/engine';
import { cachedModelIds, clearModelCache } from '../models/cache';
import { MDX_VOCALS_MODEL, MOBILE_VOCALS_MODEL, SPLEETER_MODELS, MODELS } from '../models/registry';
import { Player, clock } from './Player';
import { YouTubeImport } from './YouTubeImport';
import { YouTubeDownload } from './YouTubeDownload';
import { ExplainPage } from './ExplainPage';
import { StudioWalkthrough } from './HeroWalkthrough';
import { HeroUpload } from './HeroUpload';
import HeroAndRecorder from '../sections/hero-and-recorder/App.jsx';
import '../sections/hero-and-recorder/style.css';
import { AudioUploadCard } from '../components/ui/audio-upload-card';
import { LoadingDots, LoadingLines, LoadingProgress } from '../components/ui/media-loaders';
import { MobileKaraokeActions, MobileKaraokeSetup } from './MobileKaraoke';
import { DeviceCheck } from './DeviceCheck';
import { downloadSource } from '../export/download';
import demoPeaks from './stem-demo-peaks.json';

const tools = {
  vocals: { label: 'Karaoke BGM', icon: Mic2, title: 'Karaoke BGM', action: 'Remove vocals', description: 'Remove vocals and keep the instrumental backing track.' },
  stems: { label: 'Stem Splitter', icon: Split, title: 'Stem splitter', action: 'Create stems', description: 'Separate vocals, drums, bass and other instruments.' },
  tempo: { label: 'BPM & Key', icon: SlidersHorizontal, title: 'BPM & key changer', action: 'Play preview', description: 'Adjust tempo and pitch independently, right in your browser.' },
};
const notes = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
type Section = 'home' | Tool | 'yt-mp3' | 'yt-mp4';
const sections = { ...tools, 'yt-mp3': { label: 'YT → MP3', icon: FileAudio, title: 'YT → MP3' }, 'yt-mp4': { label: 'YT → MP4', icon: Download, title: 'YT → MP4' } };
const studioTools = Object.keys(tools) as Tool[];
const youtubeTools = ['yt-mp3', 'yt-mp4'] as const;
const featureSections = [...studioTools, ...youtubeTools];
const explainPath = '/explain';
const isExplainPage = () => [explainPath, `${explainPath}/`, `${explainPath}.html`].includes(location.pathname);

function activeSection(): Section {
  if (isExplainPage()) return 'home';
  const value = location.hash.slice(1).split('?')[0];
  if (!value || value === 'home') return 'home';
  if (value === 'vocals' || value === 'stems' || value === 'tempo' || value === 'yt-mp3' || value === 'yt-mp4') return value;
  return DEFAULT_STUDIO_TOOL;
}
const themeKey = 'stemify-theme';
const heroWave = demoPeaks.peaks[0].filter((_, index) => index % 2 === 0);
const plainClick = (event: MouseEvent<HTMLAnchorElement>) => event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;

function savedTheme(): 'dark' | 'light' {
  try { return localStorage.getItem(themeKey) === 'light' ? 'light' : 'dark'; }
  catch { return 'dark'; }
}

export function App() {
  const state = useSyncExternalStore(engine.subscribe, engine.getSnapshot);
  const [explaining, setExplaining] = useState(isExplainPage);
  const studioOrigin = useRef<{ href: string; trigger: HTMLElement; scroll: number } | null>(null);
  const [section, setSection] = useState<Section>(activeSection);
  const sectionRef = useRef(section), home = section === 'home', downloader = section === 'yt-mp3' || section === 'yt-mp4';
  const [theme, setTheme] = useState(savedTheme);
  const [format, setFormat] = useState<ExportFormat>('wav');
  const [dialog, setDialog] = useState<'models' | 'discard' | 'navigation' | 'projects' | null>(null), [cached, setCached] = useState<string[]>([]);
  const input = useRef<HTMLInputElement>(null), dialogRef = useRef<HTMLDialogElement>(null), pending = useRef<(() => void) | undefined>(undefined);
  const menuTrigger = useRef<HTMLButtonElement>(null);
  const { tool, settings, result, file, operation } = state, metadata = tools[tool], busy = !!operation;
  const tempo = tool === 'tempo', downloadReady = !!result && !busy && (!tempo || state.heardRevision === state.revision);
  const readingAudio = (operation === 'separating' || operation === 'analysing') && state.stage === 'decoding';
  const progress = state.progress > 0 ? state.progress : undefined;
  const mobileKaraoke = tool === 'vocals' && state.devicePlan?.capabilities.mobile && state.devicePlan.compactVocalModel;
  const stagingSource = !!file && !result && !tempo;
  const guarded = (action: () => void) => { if (engine.getSnapshot().dirty) { pending.current = action; setDialog('discard'); } else action(); };
  const showSection = (next: Section) => {
    sectionRef.current = next; setSection(next);
    window.scrollTo(0, 0);
    if (next === 'home' || next === 'yt-mp3' || next === 'yt-mp4') engine.clear();
    else void engine.setTool(next);
  };
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'light' ? '#f7f6f2' : '#000000');
    try { localStorage.setItem(themeKey, theme); } catch { /* Storage is optional. */ }
  }, [theme]);
  useEffect(() => {
    const initial = activeSection();
    void engine.resume();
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
    document.title = explaining ? 'How StemFI works — StemFI' : 'StemFI — Your sound, your device';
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
  const closeMenu = () => {
    if (dialog !== 'navigation') return;
    dialogRef.current?.close();
    setDialog(null);
  };
  const goHome = () => {
    if (!home) guarded(() => {
      history.pushState(null, '', '#home');
      showSection('home');
    });
  };
  const followSection = (event: MouseEvent<HTMLAnchorElement>, next: Section) => {
    if (!plainClick(event)) return;
    event.preventDefault();
    closeMenu();
    if (next !== 'home') selectTool(next);
    else goHome();
  };
  const openModels = () => { closeMenu(); setDialog('models'); };
  const addFile = (next: File) => guarded(() => {
    if (home) {
      const hash = '#' + DEFAULT_STUDIO_TOOL;
      const origin = studioOrigin.current;
      if (isExplainPage() && origin) origin.href = origin.href.split('#')[0] + hash;
      else history.pushState(null, '', hash);
      showSection(DEFAULT_STUDIO_TOOL);
    }
    void engine.load(next);
  });
  const files = (items: File[]) => { if (items.length > 1) engine.setNotice('Choose one song at a time.'); else if (items[0]) addFile(items[0]); };
  const key = state.analysis?.key ?? '', mode = state.analysis?.scale ?? 'minor';
  const root = notes.indexOf(({ Db: 'C#', Eb: 'D#', Gb: 'F#', Ab: 'G#', Bb: 'A#' } as Record<string, string>)[key] ?? key);
  const targetKey = root < 0 ? '—' : `${notes[(root + settings.semitones + 24) % 12]} ${mode}`;
  const [recent, setRecent] = useState<Recent[]>([]);
  useEffect(() => {
    if (theme !== 'light' || !file || readingAudio || state.error || downloader || home) return;
    setRecent(list => [{ file, tool }, ...list.filter(item => item.file !== file)].slice(0, 6));
  }, [theme, file, tool, readingAudio, state.error, downloader, home]);
  const reopen = (item: Recent) => guarded(() => {
    setDialog(null);
    if (section !== item.tool) {
      history.pushState(null, '', '#' + item.tool);
      showSection(item.tool);
    }
    void engine.load(item.file);
  });
  const browse = () => {
    if (dialog === 'projects') {
      dialogRef.current?.close();
      setDialog(null);
    }
    input.current?.click();
  };
  const clearTrack = () => guarded(() => {
    setRecent(items => items.filter(item => item.file !== file));
    engine.clear();
  });
  const light = theme === 'light';
  const nextTheme = light ? 'dark' : 'light';
  const title = home ? '' : sections[section].title;
  const [firstWord, ...rest] = title.split(' ');
  const heading = light ? <>{firstWord} <em>{rest.join(' ')}</em></> : <>{title}<span>.</span></>;
  const themeLabel = `Switch to ${nextTheme} mode`;
  const themeButton = <button className="icon-button theme-toggle" aria-label={themeLabel} title={themeLabel} onClick={() => setTheme(nextTheme)}>{light ? <Moon size={19} /> : <Sun size={19} />}</button>;
  const openExplain = (event: MouseEvent<HTMLAnchorElement>) => {
    if (!plainClick(event)) return;
    event.preventDefault();
    studioOrigin.current = { href: location.pathname + location.search + location.hash, trigger: dialog === 'navigation' ? menuTrigger.current ?? event.currentTarget : event.currentTarget, scroll: scrollY };
    closeMenu();
    history.pushState(null, '', explainPath);
    setExplaining(true);
  };
  const returnToStudio = (event: MouseEvent<HTMLAnchorElement>) => {
    const origin = studioOrigin.current;
    if (!origin || !plainClick(event)) return;
    event.preventDefault();
    history.pushState(null, '', origin.href);
    setExplaining(false);
  };
  const notice = state.error && <div className="notice" role="alert"><CircleHelp size={19} /><span>{state.error}</span><button className="icon-button" aria-label="Dismiss message" onClick={() => engine.setNotice('')}><X size={17} /></button></div>;
  const originalAudio = file && <div className="source-download"><button className="text-button" onClick={() => downloadSource(file)}><Download size={16} />Download original audio</button></div>;
  const mobileStatus = operation && <>{state.consent && <section className="server-tracks" role="group" aria-label="Server permission">
    <strong>Use server help?</strong>
    <p>{state.consent} Stemify will send this recording through Cloudflare to Vercel for separation and delete the input after processing. Save both tracks within five minutes. Refreshing removes finished tracks.</p>
    <p>Automatic will only upload when this phone falls short. Revoke permission in Models &amp; storage.</p>
    <button className="primary-button" onClick={() => engine.answer(true)}>Allow on this site</button>
    <button className="text-button" onClick={() => engine.answer(false)}>Keep audio here</button>
  </section>}
  {state.fallback && <p role="status">{state.fallback} Continuing on this device.</p>}
  <ProcessingStatus detail={state.detail} startedAt={state.started} etaAt={state.etaAt} server={state.serverBusy}  key={operation} operation={operation} stage={state.stage} progress={state.progress} etaSeconds={state.etaSeconds} tool={tool} onCancel={engine.cancel} /></>;
  const operationStatus = mobileKaraoke ? mobileStatus : operation && <section className="operation-card" role="status" aria-label="Processing status">
    <div><LoadingDots /><div>
      <strong>{operation === 'analysing' ? 'Finding your rhythm' : operation === 'preview' ? 'Preparing preview' : operation === 'rendering' ? 'Rendering full track' : operation === 'encoding' ? 'Preparing download' : 'Separating your song'}</strong>
      <span>{state.detail || 'Working on your device…'}</span>
    </div>{progress !== undefined && <span className="progress-number">{Math.round(progress * 100)}%</span>}<button className="text-button" onClick={engine.cancel}>Cancel</button></div>
    <LoadingProgress label="Processing progress" value={progress} />
  </section>;
  const menuTool = (item: Exclude<Section, 'home'>) => {
    const { icon: Icon, label } = sections[item];
    return <a key={item} href={'/#' + item} aria-current={section === item ? 'page' : undefined} onClick={event => followSection(event, item)}><Icon size={19} aria-hidden="true" />{label}</a>;
  };
  const utilities = <>
    <a className="unilab-link" href="https://unilab.kriv.workers.dev/" aria-label="Open uniLab">uniLab <span aria-hidden="true">&#8599;</span></a>
    {themeButton}
    <a className={`icon-button topbar-explain${home && !light ? ' landing-explain' : ''}`} aria-label="How it works" title="How it works" href={explainPath} onClick={openExplain}><CircleHelp size={20} /></a>
    <button className="icon-button topbar-models" aria-label="Model settings" title="Model settings" onClick={openModels}><Settings2 size={20} /></button>
  </>;
  const navigationButton = <button ref={menuTrigger} className="icon-button topbar-menu" type="button" aria-label="Open menu" aria-haspopup="dialog" aria-expanded={dialog === 'navigation'} onClick={() => setDialog('navigation')}><Menu size={22} aria-hidden="true" /></button>;
  const workspaceMenu = <nav className="workspace-menu" aria-label="Workspace navigation">
    <a href="/#home" onClick={event => followSection(event, 'home')} aria-current={home ? 'page' : undefined}><House size={19} aria-hidden="true" />Home</a>
    <div className="workspace-menu-group"><h3>Audio tools</h3>{studioTools.map(menuTool)}</div>
    <div className="workspace-menu-group"><h3>YouTube</h3>{youtubeTools.map(menuTool)}</div>
    <div className="workspace-menu-utilities">
      {light && <button type="button" onClick={() => setDialog('projects')}><FileAudio size={19} />Projects</button>}
      <a href={explainPath} onClick={openExplain}><CircleHelp size={19} aria-hidden="true" />How StemFI works</a>
      <button type="button" onClick={openModels}><HardDrive size={19} aria-hidden="true" />Models &amp; storage</button>
    </div>
  </nav>;
  return <>
    {explaining && <ExplainPage themeButton={themeButton} returnHref={studioOrigin.current?.href ?? `/#${DEFAULT_STUDIO_TOOL}`} onReturn={returnToStudio} />}
    {(!explaining || studioOrigin.current) && <div hidden={explaining} data-tool={section} className={`studio ${light ? 'paper' : ''} ${home ? 'hero-page' : ''} ${result ? 'has-player' : ''}`}>
    {light ? <LightHeader active={section} home={goHome} projects={() => setDialog('projects')} brand={<StudioBrand />}
      tools={featureSections.map(menuTool)}
      utilities={utilities} menu={navigationButton}
    /> : <header className="topbar stemify-topbar">
      <a className="brand" href={home ? '/' : '/studio'} onClick={home ? undefined : event => followSection(event, 'home')}><span className="brand-mark"><AudioLines size={23} /></span>StemFI{!home && <span className="brand-period">.</span>}</a>
      <nav className="tool-nav feature-nav" aria-label={home ? 'Landing navigation' : 'Audio tools'}>{featureSections.map(item => {
          const Icon = sections[item].icon;
          return <button key={item} aria-current={section === item ? 'page' : undefined} className={`tool-tab ${section === item ? 'selected' : ''}`} onClick={() => selectTool(item)}><Icon size={17} aria-hidden="true" /><span>{sections[item].label}</span></button>;
      })}</nav>
      <div className="topbar-actions stemify-topbar-actions">
        {utilities}
        {home && <button className="primary-button open-studio" onClick={() => selectTool(DEFAULT_STUDIO_TOOL)}>Open Studio</button>}
        {navigationButton}
      </div>
    </header>}
    <div className={home ? light ? 'light-landing' : 'landing-shell' : 'studio-shell'}>
    <main className={`workspace${!home && !downloader ? ' studio-workspace' : ''}`}>
      <input ref={input} type="file" accept="audio/*,.wav,.mp3,.flac,.m4a,.ogg" aria-label="Choose audio file" className="file-input" tabIndex={-1} onChange={event => { files(Array.from(event.target.files ?? [])); event.target.value = ''; }} />
      {home && light ? <LightHome choose={selectTool} browse={browse} load={addFile} notice={notice} recent={recent} reopen={reopen} allowAutoPlay={!explaining} projects={() => setDialog('projects')} /> : home ? <div className="hero-and-recorder-root">
        <HeroAndRecorder>
          <div className="hero-copy">
            <h1>Split a song. <em>Keep what you want.</em></h1>
            <div className="hero-wave" aria-hidden="true">{heroWave.map((peak, index) => <i key={index} style={{ height: `${5 + peak * .28}px` }} />)}</div>
          </div>
          <HeroUpload onBrowse={() => input.current?.click()} onFiles={files} onImport={addFile} />
          {notice}
        </HeroAndRecorder>
      </div> : <>
      <div className="page-heading">
        <div><h1>{heading}</h1>{!downloader && <p>{tools[section as Tool].description}</p>}</div>
        {file && !stagingSource && <button className="text-button" disabled={busy} onClick={() => input.current?.click()}><Upload size={16} />Change song</button>}
      </div>
      {downloader ? <div className="downloader-session"><YouTubeDownload key={section} format={section === 'yt-mp3' ? 'mp3' : 'mp4'} /><StudioWalkthrough key={section + '-walkthrough'} tool={section} allowAutoPlay={!explaining} /></div> : <>
      <div className={`studio-session${tempo ? ' studio-session-tempo' : ''}${!file ? ' studio-session-empty' : ''}`}>
      <div className="studio-track">
      {state.remote ? <ServerTracks result={state.remote} /> : !file && state.serverBusy ? operationStatus : !file ? <AudioUploadCard onBrowse={() => input.current?.click()} onFiles={files}><YouTubeImport key={tool} tool={tool} onImport={addFile} /></AudioUploadCard> : <>
        {stagingSource ? <AudioUploadCard file={file} reading={readingAudio} sourceActions={originalAudio} onBrowse={() => input.current?.click()} onFiles={files} onRemove={clearTrack}>
          {mobileKaraoke && !busy && <MobileKaraokeSetup model={mobileKaraoke} />}
          {operationStatus ?? <button className="primary-button" onClick={() => void engine.separate()}><Split size={18} />{metadata.action}<ArrowRight size={18} /></button>}
        </AudioUploadCard> : originalAudio}
        {tempo && <section className="tempo-workspace">
          <div className="tempo-track" aria-busy={readingAudio}><FileAudio size={24} />{readingAudio ? <><strong className="sr-only">{file.name}</strong><LoadingLines /></> : <strong>{file.name}</strong>}<button className="icon-button" aria-label="Reset tempo and pitch" disabled={busy && operation !== 'preview'} onClick={() => engine.setSettings({ targetBpm: settings.sourceBpm, semitones: 0 })}><RotateCcw size={18} /></button></div>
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
        {!stagingSource && operationStatus}
        {result && <section className="mixer-card" aria-label={tempo ? 'Tempo preview' : 'Stem mixer'} data-metrics={JSON.stringify(result.metrics)} data-sample-count={result.tracks[0].channels[0].length} data-sample-rate={result.sampleRate} data-separation-profile={tempo ? undefined : result.metrics.profile}>
          <header className="mixer-heading"><div><h2>{file.name}</h2><p>{result.sampleRate / 1000} kHz <span>·</span> {tempo ? 'Up to 60 seconds of source audio' : `${result.tracks.length} stems · ${clock(result.duration)}`}</p></div><div className="export-controls"><label className="format-select"><span className="sr-only">Export format</span><select aria-label="Export format" disabled={busy} value={format} onChange={event => setFormat(event.target.value as ExportFormat)}><option value="wav">WAV</option><option value="mp3">MP3</option></select></label><button className="primary-button" disabled={!downloadReady} onClick={() => void engine.download(format)}><Download size={18} />{tempo ? 'Download full track' : 'Download mix'}</button></div></header>
          {mobileKaraoke && <MobileKaraokeActions key={result.id} result={result} busy={busy} format={format}
            rerun={() => guarded(() => void engine.separate(!result.metrics.stronger))} />}
          <Player mobileCompare={!!mobileKaraoke && !result.metrics.extraIsolation} result={result} mix={state.mix} busy={busy || explaining} preview={tempo} onMix={mix => engine.setMix(mix)} onDownload={index => void engine.download(format, index)} onPlay={() => engine.markHeard(state.revision)} onError={engine.setNotice} />
          <div className="mixer-footer">{tempo ? <span>{state.heardRevision === state.revision ? <><Check size={14} />Ready to export the full song</> : <><Headphones size={14} />Play your preview to unlock the full download</>}</span> : <><span>Stem downloads keep their original levels.</span><button className="text-button" disabled={busy} onClick={() => engine.setMix({ volumes: result.tracks.map(() => 1), muted: tool === 'vocals' ? [result.tracks.findIndex(track => track.name === 'Vocals')] : [], solo: null })}><RotateCcw size={14} />Reset mix</button></>}</div>
        </section>}
        {!busy && !result && tempo && state.detail.startsWith('Cancelled') && <button className="secondary-button" onClick={() => void engine.prepareTempo()}>Refresh preview</button>}
      </>}
      {notice}
      </div>
      {!file && !state.remote && !busy && <StudioWalkthrough key={tool} tool={tool} allowAutoPlay={!explaining} />}
      {!tempo && <DeviceCheck key={tool + '-device'} plan={state.devicePlan} onInspect={engine.inspectDevice} />}
      </div>
      <footer className="workspace-footer"><span><ShieldCheck size={14} />{state.remote || state.serverBusy ? 'Processed on Vercel.' : state.consent ? 'Waiting for your permission.' : 'Processed on your device.'}</span>{(file || state.remote) && <button disabled={busy} onClick={clearTrack}><Trash2 size={13} />Clear audio</button>}</footer>
      </>}
      </>}
      {home && !light && <section className="home-downloaders" aria-label="YouTube download tools"><button onClick={() => selectTool('yt-mp3')}><FileAudio size={22} /><span><strong>YT → MP3</strong><small>Download just the audio</small></span><ArrowRight size={20} /></button><button onClick={() => selectTool('yt-mp4')}><Download size={22} /><span><strong>YT → MP4</strong><small>Download video with audio</small></span><ArrowRight size={20} /></button></section>}
      {home && !light && <a className="mobile-explain-link" href={explainPath} onClick={openExplain}><CircleHelp size={18} />How it works</a>}
    </main>
    </div>
    <dialog data-lenis-prevent ref={dialogRef} className={dialog === 'navigation' ? 'workspace-drawer' : undefined} role={dialog === 'discard' ? 'alertdialog' : 'dialog'} aria-labelledby="dialog-title" aria-describedby={dialog === 'discard' ? 'discard-description' : undefined} onCancel={() => { pending.current = undefined; setDialog(null); }} onClick={event => { if (event.target === event.currentTarget && dialog !== 'discard') setDialog(null); }}>
      <div className="dialog-heading"><h2 id="dialog-title">{dialog === 'projects' ? 'Your projects' : dialog === 'navigation' ? 'Workspace' : dialog === 'discard' ? 'Leave this mix?' : 'Models & storage'}</h2><button className="icon-button" aria-label={dialog === 'navigation' ? 'Close menu' : 'Close dialog'} onClick={() => { pending.current = undefined; setDialog(null); }}><X size={20} /></button></div>
      {dialog === 'projects' ? <ProjectBrowser items={recent} reopen={reopen} browse={browse} /> : dialog === 'navigation' ? workspaceMenu : <>
      {dialog === 'discard' ? <><p id="discard-description">Your current mix has unsaved changes. Download it first, or discard it to continue.</p><div className="dialog-actions"><button className="secondary-button" onClick={() => { pending.current = undefined; setDialog(null); }}>Keep working</button><button className="danger-button" onClick={() => { const action = pending.current; pending.current = undefined; setDialog(null); action?.(); }}>Discard changes</button></div></> : <>
      {dialog === 'models' && tool === 'vocals' && !state.remote && state.devicePlan?.compactVocalModel && <div className="mobile-model">
        <label>Vocal model<select aria-label="Vocal model" disabled={busy} value={state.vocalModel} onChange={event => {
          const model = event.target.value as typeof state.vocalModel;
          guarded(() => engine.setVocalModel(model));
        }}>
          <option value="auto">Automatic · phone check</option>
          <option value="spleeter">Spleeter (44.1 kHz)</option>
          <option value="blend">Open-Unmix + Spleeter · two passes</option>
          <option value="open-unmix">Open-Unmix · fast</option>
          <option value="open-unmix-clean">Open-Unmix · cleaner split</option>
          <option value="open-unmix-strong">Open-Unmix · stronger</option>
          <option value="mdx23c">MDX23C · slower</option>
        </select></label>
        <label className="isolation-toggle">
          <input type="checkbox" checked={state.extraIsolation} disabled={busy} onChange={event => {
            const checked = event.target.checked;
            guarded(() => engine.setIsolation(checked));
          }} />
          Extra isolation
        </label>
        <p>{state.extraIsolation ? 'Reduces bleed in both tracks. Quiet details may sound softer.' : 'Keeps both tracks complementary so they add up to the original.'}</p>
        {(busy || result) && <p>{state.serverBusy ? 'Server · Studio vocals' : result?.metrics.engine || state.devicePlan.reason}</p>}
        {state.devicePlan.recovering && !busy && <p role="status">The previous run stopped early. Select the same file to reuse any saved sections.</p>}
      </div>}
        {enabled() && <ServerPermission />}
        <p>Models download on first use and are cached on this device.</p>
        <div className="model-info"><HardDrive size={26} /><div><strong>HTDemucs</strong><span>Stem Splitter and desktop vocal removal · 25% overlap · 172 MiB</span></div><span className="status-pill">{cached.includes(MODELS.stems.id) ? 'Cached' : 'Not downloaded'}</span></div>
        <div className="model-info"><HardDrive size={26} /><div><strong>Spleeter</strong><span>Mobile karaoke · 44.1 kHz · 75 MiB</span></div><span className="status-pill">{SPLEETER_MODELS.every(m => cached.includes(m.id)) ? 'Cached' : SPLEETER_MODELS.some(m => cached.includes(m.id)) ? 'Partial' : 'Not downloaded'}</span></div>
        <div className="model-info"><HardDrive size={26} /><div><strong>Open-Unmix</strong><span>Light vocal removal · 34 MiB</span></div><span className="status-pill">{cached.includes(MOBILE_VOCALS_MODEL.id) ? 'Cached' : 'Not downloaded'}</span></div>
        <div className="model-info"><HardDrive size={26} /><div><strong>MDX23C</strong><span>Direct vocal separation · 23 MiB</span></div><span className="status-pill">{cached.includes(MDX_VOCALS_MODEL.id) ? 'Cached' : 'Not downloaded'}</span></div>
        <button className="secondary-button" disabled={busy} onClick={() => { engine.release(); void clearModelCache().then(() => { setCached([]); }); }}><Trash2 size={16} />Clear model cache</button>
        <details><summary>Model details</summary>{[MODELS.stems, MOBILE_VOCALS_MODEL, MDX_VOCALS_MODEL, ...SPLEETER_MODELS].map(model => <div key={model.id}><p>{model.name}</p><code>{model.sha256}</code></div>)}</details>
      </>}
      </>}
    </dialog>
    </div>}
  </>;
}
