import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowRight, ArrowUpRight, AudioLines, Download, FileAudio, Link2, Search, Upload, X } from 'lucide-react';
import { StudioWalkthrough } from './HeroWalkthrough';
import { Artwork, Waveform } from '../mock/Artwork';
import { DEFAULT_STUDIO_TOOL, type Tool } from '../core/types';
import { YouTubeImport } from './YouTubeImport';
import '../hardware.css';
import '../mock/studio.css';
import './light-studio.css';

const cards = [
  { id: 'stems', title: 'Stem Splitter', description: 'Separate a song into individual tracks.' },
  { id: 'vocals', title: 'Karaoke', description: 'Remove vocals for a backing track.' },
  { id: 'tempo', title: 'BPM & Key', description: 'Change the tempo and pitch.' },
] as const;

export type Recent = { file: File; tool: Tool };
type Section = 'home' | Tool | 'yt-mp3' | 'yt-mp4';

export function LightHeader({ active, home, projects, brand, utilities, menu, tools }: {
  active: Section; home: () => void; projects: () => void; brand: ReactNode;
  utilities: ReactNode; menu: ReactNode; tools: ReactNode;
}) {
  const quickTools = useRef<HTMLElement>(null);
  useEffect(() => {
    const strip = quickTools.current;
    const current = strip?.querySelector('[aria-current="page"]');
    if (!strip || !current) return;
    const { left, right } = current.getBoundingClientRect();
    const bounds = strip.getBoundingClientRect();
    if (left < bounds.left) strip.scrollLeft -= bounds.left - left;
    if (right > bounds.right) strip.scrollLeft += right - bounds.right;
  }, [active]);
  return <div className="desk paper-head">
    <header>
      <div className="identity">{brand}<span>Studio</span></div>
      <nav aria-label="Studio">
        <button aria-current={active === 'home' ? 'page' : undefined} onClick={home}>Home</button>
        <button onClick={projects}>Projects</button>
      </nav>
      <div className="utilities">{utilities}{menu}</div>
    </header>
    <nav ref={quickTools} className="quick-tools" aria-label="Quick access to audio tools">
      {tools}
    </nav>
  </div>;
}

export function LightHome({ choose, browse, load, recent, reopen, projects, notice, allowAutoPlay }: {
  choose: (tool: Exclude<Section, 'home'>) => void; browse: () => void; load: (file: File) => void;
  recent: Recent[]; reopen: (item: Recent) => void; projects: () => void; notice: ReactNode; allowAutoPlay: boolean;
}) {
  const link = useRef<HTMLDialogElement>(null);
  const [guide, setGuide] = useState<Tool>(DEFAULT_STUDIO_TOOL);
  return <div className="desk paper-home" onDragOver={event => event.preventDefault()} onDrop={event => {
    event.preventDefault();
    if (event.dataTransfer.files[0]) load(event.dataTransfer.files[0]);
  }}>
    <div className="row intro">
      <h1>Your <em>studio</em><span className="star" aria-hidden="true" /></h1>
      <div className="buttons">
        <button className="pill" onClick={() => link.current?.showModal()}><Link2 />Paste link</button>
        <button className="pill dark" onClick={browse}><Upload />Upload audio</button>
      </div>
    </div>
    {notice}
    <div className="tools">
      {cards.map(({id,title,description}, i) => <button key={id} className={'tool tool' + i} onClick={() => choose(id)}>
        <span className="tool-copy"><strong>{title}</strong>{description}</span>
        <span className="launch"><ArrowUpRight /></span>
        <Artwork index={i} />
      </button>)}
    </div>
    {!!recent.length && <>
      <div className="row recents"><h2>Recent projects</h2><button onClick={projects}>View all <ArrowRight size={17} /></button></div>
      <Projects items={recent.slice(0,3)} reopen={reopen} />
    </>}
    <div className="row recents"><h2>More tools</h2></div>
    <div className="shortcuts">
      <button onClick={() => choose('yt-mp3')}><FileAudio /><span>YouTube to MP3<small>Download just the audio</small></span><ArrowUpRight /></button>
      <button onClick={() => choose('yt-mp4')}><Download /><span>YouTube to MP4<small>Save video with audio</small></span><ArrowUpRight /></button>
    </div>
    <div className="paper-tour">
      <div className="row recents">
        <h2>Walkthroughs</h2>
        <select aria-label="Choose walkthrough" value={guide} onChange={event => setGuide(event.target.value as Tool)}>
          {cards.map(card => <option key={card.id} value={card.id}>{card.title}</option>)}
        </select>
      </div>
      <StudioWalkthrough key={guide} tool={guide} allowAutoPlay={allowAutoPlay} />
    </div>
    <dialog ref={link} aria-label="Paste link" data-lenis-prevent="">
      <div className="sheet">
        <div className="row"><h2>Paste link</h2><button className="round" aria-label="Close" onClick={() => link.current?.close()}><X /></button></div>
        <YouTubeImport tool={DEFAULT_STUDIO_TOOL} collapsible={false} onImport={load} />
      </div>
    </dialog>
  </div>;
}

export function Projects({ items, reopen }: { items: Recent[]; reopen: (item: Recent) => void }) {
  return <div className="project-shelf">
    {items.map(({file, tool}, i) => {
      const index = cards.findIndex(c => c.id === tool);
      return <button key={i} className="real-track" onClick={() => reopen({file, tool})}>
        <span className={'album art' + i % 5} />
        <span className="name">{file.name}<small>{(file.size / 1048576).toFixed(1)} MB</small></span>
        <Waveform seed={i} />
        <span className={'tag tool' + index}>{cards[index].title}</span>
        <ArrowUpRight size={20} />
      </button>;
    })}
  </div>;
}

export function ProjectBrowser({ items, reopen, browse }: { items: Recent[]; reopen: (item: Recent) => void; browse: () => void }) {
  const [search, setSearch] = useState('');
  const filtered = items.filter(({file}) => file.name.toLowerCase().includes(search.trim().toLowerCase()));
  return <div className="desk">
    <p>Reopen a source file from this session. Mix settings reset when you reopen a track.</p>
    {items.length > 0 && <label className="search"><Search size={18} /><input type="search" aria-label="Search projects" placeholder="Search projects" value={search} onChange={event => setSearch(event.target.value)} /></label>}
    <Projects items={filtered} reopen={reopen} />
    {!filtered.length && <p>{items.length ? 'No matching projects.' : 'Choose an audio file to start your first project.'}</p>}
    <button className="pill dark" onClick={browse}><Upload />Upload audio</button>
  </div>;
}

export function StudioBrand() {
  return <a className="wordmark" href="/" aria-label="StemFI home"><AudioLines size={33} strokeWidth={3} />StemFI</a>;
}
