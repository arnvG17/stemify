import { useEffect, useRef, useState } from 'react';
import { Download, Pause, Play, Volume2, Mic2, Drum, Guitar, Piano, Music2 } from './icons';
import type { AudioResult, MixState } from '../core/types';
import { effectiveGains } from '../export/mix';
import { Transport } from '../playback/transport';
import { Waveform } from './Waveform';
import { LoadingSpinner } from '../components/ui/media-loaders';

export const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${Math.floor(seconds % 60).toString().padStart(2, '0')}`;
const appearance: Record<string, { color: string; icon: typeof Mic2 }> = {
  Vocals: { color: '#a99aff', icon: Mic2 }, Drums: { color: '#ff8191', icon: Drum },
  Bass: { color: '#e8cb57', icon: Guitar }, Other: { color: '#54d68a', icon: Piano },
  Instrumental: { color: '#54d68a', icon: Music2 },
};
interface Props {
  result: AudioResult; mix: MixState; busy: boolean; preview?: boolean;
  onMix: (mix: MixState) => void; onDownload: (index: number) => void;
  onPlay: () => void; onError: (message: string) => void;
}
export function Player({ result, mix, busy, preview, onMix, onDownload, onPlay, onError }: Props) {
  const player = useRef<Transport | undefined>(undefined), latestMix = useRef(mix);
  latestMix.current = mix;
  const [playback, setPlayback] = useState<'loading' | 'ready' | 'failed'>('loading');
  const ready = playback === 'ready';
  const [playing, setPlaying] = useState(false), [position, setPosition] = useState(0), [listening, setListening] = useState(0.7);
  useEffect(() => {
    let live = true; const transport = new Transport(); player.current = transport;
    setPlayback('loading'); setPlaying(false); setPosition(0);
    void transport.load(result.tracks, result.sampleRate, latestMix.current).then(() => {
      if (live) { transport.setMix(latestMix.current); transport.setListeningVolume(0.7); setListening(0.7); setPlayback('ready'); }
    }).catch(error => { if (live) { setPlayback('failed'); onError(String(error)); } });
    return () => { live = false; void transport.dispose(); player.current = undefined; };
  }, [result, onError]);
  useEffect(() => {
    if (!playing) return;
    let timer: ReturnType<typeof setInterval> | undefined;
    const update = () => {
      const transport = player.current; if (!transport) return;
      const current = transport.position(); setPosition(current);
      if (current >= transport.duration) { transport.pause(); setPlaying(false); }
    };
    const sync = () => {
      clearInterval(timer); timer = undefined;
      if (!document.hidden) { update(); timer = setInterval(update, 100); }
    };
    const retry = setTimeout(() => {
      const current = player.current;
      if (result.sampleRate === 22050 && current && current.position() === 0) void current.ensurePlaying().catch(() => current.pause()).finally(() => {
        if (player.current === current && !current.playing) setPlaying(false);
      });
    }, 700);
    sync(); document.addEventListener('visibilitychange', sync);
    return () => { clearTimeout(retry); clearInterval(timer); document.removeEventListener('visibilitychange', sync); };
  }, [playing, result.sampleRate]);
  useEffect(() => { player.current?.setMix(mix); }, [mix]);
  useEffect(() => { if (busy) { player.current?.pause(); setPlaying(false); } }, [busy]);
  const toggle = async () => {
    const transport = player.current; if (!transport) return;
    if (transport.playing) { transport.pause(); setPosition(transport.position()); }
    else { await transport.play(); if (player.current !== transport) return; if (transport.playing) onPlay(); }
    setPlaying(transport.playing);
  };
  const seek = (fraction: number) => { player.current?.seek(result.duration * fraction); setPosition(result.duration * fraction); };
  const gains = effectiveGains(mix);
  const audibleStems = gains.filter(gain => gain > 0).length;
  const playerDetail = preview ? 'Tempo & pitch preview' : mix.solo !== null ? `${result.tracks[mix.solo].name} solo` : `${audibleStems} ${audibleStems === 1 ? 'stem' : 'stems'} in your mix`;
  return <>
    <div className={preview ? 'preview-lanes' : 'stem-lanes'}>
      {result.tracks.map((track, index) => {
        const { color, icon: Icon } = appearance[track.name] ?? { color: '#54d68a', icon: Music2 };
        return <div className={`stem-lane ${gains[index] === 0 ? 'inaudible' : ''}`} key={track.name} style={{ '--stem-color': color } as React.CSSProperties}>
          <div className="stem-controls">
            <div className="stem-title"><Icon size={21} /><strong>{preview ? 'Your preview' : track.name}</strong>
              {!preview && <div className="stem-switches">
                <button className={mix.muted.includes(index) ? 'active' : ''} disabled={busy} aria-label={`Mute ${track.name}`} aria-pressed={mix.muted.includes(index)} onClick={() => onMix({ ...mix, muted: mix.muted.includes(index) ? mix.muted.filter(i => i !== index) : [...mix.muted, index] })}>M</button>
                <button className={mix.solo === index ? 'active' : ''} disabled={busy} aria-label={`Solo ${track.name}`} aria-pressed={mix.solo === index} onClick={() => onMix({ ...mix, solo: mix.solo === index ? null : index, muted: mix.muted.filter(i => i !== index) })}>S</button>
              </div>}
            </div>
            {!preview ? <div className="stem-volume-row"><input aria-label={`${track.name} volume`} disabled={busy} type="range" min="0" max="150" step="1" value={Math.round(mix.volumes[index] * 100)} onChange={event => onMix({ ...mix, volumes: mix.volumes.map((value, i) => i === index ? Number(event.target.value) / 100 : value) })} /><output>{Math.round(mix.volumes[index] * 100)}%</output><button className="icon-button stem-download" disabled={busy} aria-label={`Download ${track.name}`} title="Download original stem level" onClick={() => onDownload(index)}><Download size={19} /></button></div> : <span className="muted">Processed excerpt · {clock(result.duration)}</span>}
          </div>
          <Waveform peaks={track.peaks} progress={position / result.duration} color={color} onSeek={busy ? undefined : seek} />
        </div>;
      })}
    </div>
    <div className="bottom-player" aria-label="Audio player">
      <div className="playing-track"><span className="record-icon"><Music2 size={21} aria-hidden="true" /></span><div><strong title={result.name}>{result.name}</strong><span>{playerDetail}</span></div></div>
      <div className="playback-controls">
        <button className="round-play" disabled={!ready || busy} aria-label={playing ? 'Pause audio' : 'Play audio'} aria-busy={playback === 'loading'} onClick={() => void toggle().catch(error => onError(String(error)))}>{playback === 'loading' ? <LoadingSpinner size={21} /> : playing ? <Pause size={21} fill="currentColor" /> : <Play size={21} fill="currentColor" />}</button>
        <span className="timecode">{clock(position)}</span><input aria-label="Playback position" disabled={!ready || busy} type="range" min="0" max={result.duration} step="0.01" value={position} onChange={event => seek(Number(event.target.value) / result.duration)} /><span className="timecode">{clock(result.duration)}</span>
      </div>
      <label className="listening-volume" title="Listening volume only; downloads use your stem levels"><Volume2 size={19} /><input aria-label="Listening volume" type="range" min="0" max="100" value={Math.round(listening * 100)} onChange={event => { const volume = Number(event.target.value) / 100; setListening(volume); player.current?.setListeningVolume(volume); }} /><span>{Math.round(listening * 100)}%</span></label>
    </div>
  </>;
}
