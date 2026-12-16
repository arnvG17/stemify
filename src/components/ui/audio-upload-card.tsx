import { useState, type ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { FileAudio, Music2, Upload, X, Check } from '../../ui/icons';

interface AudioUploadCardProps {
  file?: File;
  onBrowse: () => void;
  onFiles: (files: File[]) => void;
  onRemove: () => void;
  children?: ReactNode;
}
/** Adapted from the supplied AudioUploadCard; selection goes into the real local session. */
export function AudioUploadCard({ file, onBrowse, onFiles, onRemove, children }: AudioUploadCardProps) {
  const [dragging, setDragging] = useState(false), reduced = useReducedMotion();
  const transition = { duration: reduced ? 0 : .18, ease: 'easeOut' as const };
  return <section className="audio-upload-card" aria-label="Upload audio">
    <div className={`audio-drop-area ${dragging ? 'drag-over' : ''} ${file ? 'has-file' : ''}`}
      onDragOver={event => { event.preventDefault(); event.stopPropagation(); setDragging(true); }}
      onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false); }}
      onDrop={event => { event.preventDefault(); event.stopPropagation(); setDragging(false); onFiles(Array.from(event.dataTransfer.files)); }}>
      <button type="button" className="drop-select-button" onClick={onBrowse} aria-label={file ? 'Replace audio file' : 'Select or drop audio file'}>
        {!file && <span className="upload-stack" aria-hidden="true"><span className="upload-sheet sheet-back"><Music2 size={25} /></span><span className="upload-sheet sheet-front"><Upload size={30} /></span></span>}
        <span className="drop-caption">{file ? 'Replace audio' : 'Drop audio here'}</span>
      </button>
      <AnimatePresence mode="wait">
        {file && <motion.div key={file.name + file.lastModified} className="uploaded-audio" initial={reduced ? false : { opacity: 0, y: 16, scale: .94 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, scale: .94 }} transition={transition}>
          <span className="uploaded-file-icon"><FileAudio size={28} /></span><div><strong title={file.name}>{file.name}</strong><span><Check size={12} />{(file.size / 1048576).toFixed(1)} MB</span></div>
          <button type="button" className="icon-button remove-upload" aria-label="Remove selected audio" onClick={onRemove}><X size={16} /></button>
        </motion.div>}
      </AnimatePresence>
    </div>
    <div className="upload-card-actions">{children}</div>
    {!file && <span className="file-hint">WAV, MP3, FLAC & more · 10 min max</span>}
  </section>;
}
