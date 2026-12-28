import { useEffect, useRef, useState } from 'react';
import { engine } from '../queue/engine';
import { allowServer, permitted, track, type Ready } from '../queue/phone-server';
import { clock } from './Player';

export function ServerPermission() {
  const [allowed, setAllowed] = useState(permitted);
  return <div><p>{allowed ? 'Server help is allowed for songs this phone cannot handle.' : 'Ask before sending audio for server processing.'}</p>
    {allowed && <button className="secondary-button" onClick={() => { allowServer(false); if (engine.getSnapshot().serverBusy) engine.cancel(); setAllowed(false); }}>Revoke server permission</button>}
  </div>;
}

export function ServerTracks({ result }: { result: Ready }) {
  const player = useRef<HTMLAudioElement>(null), seek = useRef(0), playing = useRef(false);
  const [selected, select] = useState('Instrumental'), [saving, save] = useState('');
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const close = () => {
      player.current?.pause();
      if (engine.getSnapshot().remote === result) {
        engine.clear();
        engine.setNotice('Server tracks expired. Saved downloads are still on your device.');
      }
    };
    const tick = () => {
      const left = Math.ceil((result.expires - Date.now()) / 1000);
      if (left <= 0) close(); else setSeconds(left);
    };
    tick();
    const timer = setInterval(tick, 500);
    window.addEventListener('pagehide', close);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(timer);
      window.removeEventListener('pagehide', close);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [result]);
  useEffect(() => {
    const cancel = new AbortController(), audio = player.current!;
    let url: string | undefined;
    void track(result, selected, 'mp3', cancel.signal).then(src => {
      if (cancel.signal.aborted) return URL.revokeObjectURL(src);
      url = src;
      audio.onloadedmetadata = () => {
        audio.currentTime = Math.min(seek.current, audio.duration);
        if (playing.current) void audio.play().catch(() => engine.setNotice('Tap play to continue.'));
      };
      audio.src = src;
    }).catch(error => { if (!cancel.signal.aborted) engine.setNotice(error.message); });
    return () => {
      cancel.abort(); audio.onloadedmetadata = null; audio.pause(); audio.removeAttribute('src'); audio.load();
      if (url) URL.revokeObjectURL(url);
    };
  }, [result, selected]);
  const download = async (name: string, format: string) => {
    save(name + format);
    try {
      // An export authorized before expiry may finish after the page timer.
      const url = await track(result, name, format, new AbortController().signal);
      const link = document.createElement('a');
      link.href = url; link.download = name + '.' + format; link.click();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch (error) { engine.setNotice(String(error)); } finally { save(''); }
  };
  return <section className="server-tracks" aria-label="Server tracks">
    <h2>Save your tracks</h2>
    <p>Available for <strong>{clock(seconds)}</strong>. Refreshing this page removes both tracks.</p>
    <audio ref={player} aria-label={selected} controls preload="auto" />
    {['Instrumental', 'Vocals'].map(name => <div key={name}>
      <button className="text-button" aria-pressed={name === selected} onClick={() => {
        const audio = player.current!;
        if (audio.readyState) { seek.current = audio.currentTime; playing.current = !audio.paused; }
        select(name);
      }}>{name}</button>
      {['mp3', 'wav'].map(format => <button key={format} className="secondary-button" disabled={!!saving}
        aria-label={'Download ' + name + ' ' + format.toUpperCase()} onClick={() => void download(name, format)}>
        {saving === name + format ? 'Saving…' : format.toUpperCase()}</button>)}
    </div>)}
  </section>;
}
