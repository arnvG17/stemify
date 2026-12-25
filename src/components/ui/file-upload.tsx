import type { ButtonHTMLAttributes } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { Upload, YoutubeLogo } from '../../ui/icons';

const tileVariants = {
  initial: { x: 0, y: 0, opacity: 1 },
  animate: { x: 20, y: -20, opacity: .9 },
};

const outlineVariants = {
  initial: { opacity: 0 },
  animate: { opacity: 1 },
};

type FileUploadTileProps = Pick<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick' | 'disabled' | 'aria-expanded' | 'aria-controls'> & {
  kind: 'file' | 'youtube';
  dragging?: boolean;
};

/** The supplied 21st.dev upload tile, shared by both audio sources. */
export function FileUploadTile({ kind, dragging = false, ...buttonProps }: FileUploadTileProps) {
  const reducedMotion = useReducedMotion();
  const youtube = kind === 'youtube';

  return <motion.button
    {...buttonProps}
    type="button"
    className={`file-upload-tile ${youtube ? 'youtube-toggle' : 'drop-select-button'}`}
    aria-label={youtube ? 'YouTube link' : 'Upload file'}
    initial="initial"
    animate={dragging && !reducedMotion ? 'animate' : 'initial'}
    whileHover={reducedMotion || buttonProps.disabled ? undefined : 'animate'}
  >
    <GridPattern />
    <span className="upload-prompt">
      <span className="drop-caption">{youtube ? 'YouTube link' : 'Upload file'}</span>
      <small>{youtube ? 'Paste a link to import audio' : 'Drop or browse audio files'}</small>
    </span>
    <span className="upload-tile-stack" aria-hidden="true">
      <motion.span className="upload-tile-outline" variants={outlineVariants} />
      <motion.span className="upload-tile" variants={tileVariants} transition={{ type: 'spring', stiffness: 300, damping: 20 }}>
        {youtube ? <YoutubeLogo size={24} weight="fill" /> : <>
          {dragging && <span>Drop it</span>}
          <Upload size={18} weight="regular" />
        </>}
      </motion.span>
    </span>
  </motion.button>;
}

function GridPattern() {
  return <span className="upload-grid-pattern" aria-hidden="true">
    <span className="upload-grid-cells">
      {Array.from({ length: 41 * 11 }, (_, index) => <span key={index} className="upload-grid-cell" />)}
    </span>
  </span>;
}
