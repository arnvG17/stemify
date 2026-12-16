import { useState } from 'react';
import { FileAudio, ShieldCheck, Upload } from './icons';
import { YouTubeImport } from './YouTubeImport';

export function HeroUpload({ onBrowse, onFiles, onImport, light }: {
  onBrowse: () => void; onFiles: (files: File[]) => void; onImport: (file: File) => void;
  light: boolean;
}) {
  const [dragging, setDragging] = useState(false);
  return <section className={`hero-upload ${dragging ? 'dragging' : ''}`} aria-label="Upload audio"
    onDragOver={event => {
      if (!event.dataTransfer.types.includes('Files')) return;
      event.preventDefault();
      setDragging(true);
    }}
    onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false); }}
    onDrop={event => {
      const files = Array.from(event.dataTransfer.files);
      if (!files.length) return;
      event.preventDefault();
      setDragging(false);
      onFiles(files);
    }}>
    <div className="hero-upload-main">
      <div className="hero-upload-intro">
        <span className="hero-file-icon" aria-hidden="true"><FileAudio size={24} /></span>
        <div className="hero-upload-copy"><h2>Drop audio here</h2><p>WAV, MP3, FLAC & more · 10 min max</p></div>
      </div>
      <button className="primary-button hero-browse" onClick={onBrowse}><Upload size={18} />Browse files</button>
    </div>
    <YouTubeImport compact collapsible={light} tool="stems" onImport={onImport} />
    <p className="hero-privacy"><ShieldCheck size={16} aria-hidden="true" />Files stay on your device.</p>
  </section>;
}
