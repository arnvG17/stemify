import { createRoot } from 'react-dom/client';
import { ArrowUpRight, AudioLines, Disc3, Waves, LibraryBig } from 'lucide-react';

import './suite.css';


export const page = location.pathname.split('/')[1].replace('.html', '');
export const sample = new URLSearchParams(location.search).has('sample');
const libraryOrigin = 'https://unilab.kriv.workers.dev';
export const suiteOrigin = import.meta.env.VITE_SUITE_ORIGIN || '';
export const route = (name: string) => '/' + name + (sample ? '?sample=1' : '');

export function Brand() {
  return (
    <a className="wordmark" href={suiteOrigin + '/'}>
      <AudioLines size={34} strokeWidth={3} />
      StemFI
    </a>
  );
}

export function RecordArt() {
  return (
    <div className="record" aria-hidden="true">
      <div className="label">
        <Disc3 size={35} />
        <div />
        <b>STEMFI</b>
      </div>
    </div>
  );
}

function Mixer() {
  return (
    <div className="mixer" aria-hidden="true">
      {[2, 5, 1, 4, 3].map((n, i) => (
        <div key={i} className="rail">
          <div className="knob" style={{ top: n * 12 + '%' }}>
            <div />
          </div>
        </div>
      ))}
    </div>
  );
}

function Home() {
  return (
    <div className="shell">
      <header>
        <Brand />
        <nav>
          <a href="/studio">Studio</a>
          <a href={libraryOrigin + '/library'}>uniLab</a>
          <a href={libraryOrigin + '/transfer'}>
            Transfer &amp; Sync <ArrowUpRight size={15} />
          </a>
        </nav>
      </header>
      <main className="portal">
        <h1>
          Your music, <em>your way.</em>
        </h1>
        <div className="covers">
          <a className="cover orange" href="/studio">
            <div className="cover-top">
              <div>
                <h2>Studio</h2>
                <p>Split stems, isolate vocals and fine-tune pitch and tempo.</p>
              </div>
              <span>
                <ArrowUpRight />
              </span>
            </div>
            <Mixer />
          </a>
          <a className="cover violet" href={libraryOrigin + '/library'}>
            <div className="cover-top">
              <div>
                <h2>uniLab</h2>
                <p>Manage playlists, sync with Spotify and keep a private music journal.</p>
              </div>
              <span>
                <ArrowUpRight />
              </span>
            </div>
            <RecordArt />
          </a>
        </div>
        <div className="legend">
          <span>
            <Waves size={18} />
            Studio runs on your device
          </span>
          <span>
            <LibraryBig size={17} />
            uniLab uses Google sign-in
          </span>
        </div>
      </main>
    </div>
  );
}
if (!page && /^#(home|stems|vocals|tempo|yt-mp3|yt-mp4)($|\?)/.test(location.hash)) {
  location.replace('/studio' + location.search + location.hash);
} else if (libraryOrigin && libraryOrigin !== location.origin && ['library', 'transfer', 'insights'].includes(page)) {
  location.replace(libraryOrigin + route(page) + location.hash);
} else {
  createRoot(document.getElementById('root')!).render(<Home />);
}
