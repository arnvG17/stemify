import { useState, type ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { FileAudio, Upload, X } from '../../ui/icons';
import { LoadingLines, LoadingSpinner } from './media-loaders';
import './audio-upload-card.css';

interface AudioUploadCardProps {
  file?: File;
  reading?: boolean;
  landing?: boolean;
  onBrowse: () => void;
  onFiles: (files: File[]) => void;
  onRemove?: () => void;
  sourceActions?: ReactNode;
  children?: ReactNode;
}
/** Adapted from the supplied AudioUploadCard; selection goes into the real local session. */
export function AudioUploadCard({ file, reading = false, landing = false, onBrowse, onFiles, onRemove, sourceActions, children }: AudioUploadCardProps) {
  const [dragging, setDragging] = useState(false), reduced = useReducedMotion();
  const label = landing ? 'Upload audio' : 'Browse files';
  return <section className={`audio-upload-card waveform-uploader${landing ? ' landing-upload-card' : ''}${file ? ' source-upload-card' : ''}`} aria-label={file ? 'Source audio' : 'Add audio'}>
    <h2 className="upload-card-title">{file ? 'Source audio' : 'Add audio'}</h2>
    <div className={`audio-drop-area ${dragging ? 'drag-over' : ''} ${file ? 'has-file' : ''}`}
      onDragOver={event => {
        if (!event.dataTransfer.types.includes('Files')) return;
        event.preventDefault(); event.stopPropagation(); event.dataTransfer.dropEffect = 'copy'; setDragging(true);
      }}
      onDragLeave={event => { const next = event.relatedTarget; if (!(next instanceof Node) || !event.currentTarget.contains(next)) setDragging(false); }}
      onDrop={event => {
        if (!event.dataTransfer.types.includes('Files')) return;
        event.preventDefault(); event.stopPropagation(); setDragging(false);
        const files = Array.from(event.dataTransfer.files);
        if (files.length) onFiles(files);
      }}>
      {file ? <AnimatePresence mode="wait">
        <motion.div key={`${file.name}-${file.lastModified}`} className="uploaded-audio upload-file-chip" aria-busy={reading}
          initial={reduced ? false : { opacity: 0, y: 5 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
          transition={{ duration: reduced ? 0 : .2, ease: 'easeOut' }}>
          <span className="upload-file-mark"><FileAudio size={24} aria-hidden="true" /></span>
          <div className="upload-file-identity">
            <strong title={file.name}>{file.name}</strong>
          </div>
          {reading ? <div className="upload-chip-reading"><LoadingSpinner size={15} /><LoadingLines /></div> : <svg className="upload-chip-waveform" viewBox="0 0 180 32" aria-hidden="true">
            {waveHeights.map((height, index) => <rect key={index} x={index * 4.5 + 1} y={16 - height / 2} width={2} height={height} rx={1} fill="currentColor" />)}
          </svg>}
          {onRemove && <button type="button" className="icon-button remove-upload" aria-label="Remove selected audio" title="Remove selected audio" onClick={onRemove}><X size={17} /></button>}
        </motion.div>
      </AnimatePresence> : <button type="button" className="drop-select-button" onClick={onBrowse} aria-label={label}>
        <span className="upload-file-mark"><Upload size={22} aria-hidden="true" /></span>
        <span className="upload-prompt"><span className="drop-caption">{dragging ? 'Release to open' : label}</span><small>Drag and drop an audio file</small></span>
      </button>}
    </div>
    {file && <div className="source-file-actions">
      <button type="button" className="text-button" onClick={onBrowse} aria-label="Replace audio file"><Upload size={16} />Replace audio</button>
      {sourceActions}
    </div>}
    {children && <div className="upload-card-actions">{children}</div>}
    {!file && !landing && <span className="file-hint">WAV, MP3, FLAC & more · 10 min max</span>}
  </section>;
}

const waveHeights = Array.from({ length: 40 }, (_, index) => 5 + 21 * Math.abs(Math.sin(index * 1.91) * Math.cos(index * .32)));
