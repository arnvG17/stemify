import { useEffect, useState } from 'react';
import type { AudioResult, CompactVocalModel, ExportFormat } from '../core/types';
import { cachedModelIds } from '../models/cache';
import { MDX_VOCALS_MODEL, MOBILE_VOCALS_MODEL, SPLEETER_MODELS } from '../models/registry';
import { engine } from '../queue/engine';
import { downloadSource } from '../export/download';
import { Download } from './icons';
import './mobile-karaoke.css';

export function MobileKaraokeSetup({ model }: { model: CompactVocalModel }) {
  const [cached, setCached] = useState<string[]>([]);
  useEffect(() => {
    let active = true;
    void cachedModelIds().then(ids => { if (active) setCached(ids); });
    return () => { active = false; };
  }, [model]);
  const assets = model === 'spleeter' ? SPLEETER_MODELS : model === 'blend' ? [MOBILE_VOCALS_MODEL, ...SPLEETER_MODELS] : [model === 'mdx23c' ? MDX_VOCALS_MODEL : MOBILE_VOCALS_MODEL];
  const bytes = assets.reduce((sum, item) => sum + (cached.includes(item.id) ? 0 : item.bytes), 0);
  return <p className="phone-model-info">
    {bytes ? `Model download up to ${Math.ceil(bytes / 1048576)} MiB.` : 'Model saved on this phone.'} Your audio stays on this device.
  </p>;
}

export function MobileKaraokeActions({ result, busy, format, rerun }: {
  result: AudioResult; busy: boolean; format: ExportFormat; rerun: () => void;
}) {
  const [ready, setReady] = useState<File>();
  useEffect(() => { setReady(undefined); }, [format]);
  const strong = !!result.metrics.stronger;
  const prepare = (index?: number) => {
    setReady(undefined);
    if (index === undefined) void engine.preparePair(setReady);
    else void engine.download(format, index, setReady);
  };
  return <section className="phone-karaoke" aria-label="Karaoke options">
    {!['blend-mobile-v1', MDX_VOCALS_MODEL.id].includes(result.metrics.profile ?? '') && <><div className="phone-reduction">
      <strong>{strong ? 'Stronger reduction' : 'Balanced reduction'}</strong>
      <button type="button" disabled={busy} onClick={rerun}>{strong ? 'Retry balanced' : 'Try stronger'}</button>
    </div>
    <p>{strong ? 'Switch back if instruments sound too quiet.' : 'Still hearing vocals? Stronger removal may soften instruments.'}</p></>}
    <div className="phone-files">
      {[...result.tracks.keys()].reverse().map(i => <button key={i} disabled={busy} onClick={() => prepare(i)}>
        <Download size={15} />{result.tracks[i].name} {format.toUpperCase()}
      </button>)}
      <button disabled={busy} onClick={() => prepare()}>Both WAVs in ZIP</button>
    </div>
    {ready && !busy && <div className="phone-ready">
      <span role="status">{ready.name} is ready</span>
      <button className="primary-button" onClick={() => downloadSource(ready)}>Save {ready.name.split('.').pop()?.toUpperCase()}</button>
    </div>}
  </section>;
}
