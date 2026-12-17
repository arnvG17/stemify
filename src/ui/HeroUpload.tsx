import { AudioUploadCard } from '../components/ui/audio-upload-card';
import { DEFAULT_STUDIO_TOOL } from '../core/types';
import { YouTubeImport } from './YouTubeImport';

export function HeroUpload({ onBrowse, onFiles, onImport }: {
  onBrowse: () => void;
  onFiles: (files: File[]) => void;
  onImport: (file: File) => void;
}) {
  return <div className="landing-upload">
    <AudioUploadCard landing onBrowse={onBrowse} onFiles={onFiles}>
      <YouTubeImport compact collapsible tool={DEFAULT_STUDIO_TOOL} onImport={onImport} />
    </AudioUploadCard>
  </div>;
}
