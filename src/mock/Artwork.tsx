import { Disc3 } from 'lucide-react';

export function Artwork({ index }: { index: number }) {
  if (index === 0) return (
    <div className="mixer" aria-hidden="true">
      {[33, 10, 43, 21, 35].map(top => (
        <div key={top} className="rail">
          <div className="knob" style={{ top: top + '%' }}><div /></div>
        </div>
      ))}
    </div>
  );
  if (index === 1) return (
    <div className="microphone" aria-hidden="true">
      <div className="handle"><i /></div>
      <div className="grille"><i /></div>
    </div>
  );
  return (
    <div className="turntable" aria-hidden="true">
      <div className="record">
        <div className="label"><Disc3 /><div /><b>STEMFI</b></div>
      </div>
      <div className="tonearm"><i /></div>
    </div>
  );
}

export function Waveform({ seed }: { seed: number }) {
  return <span className="waveform" aria-hidden="true">
    {Array.from({length: 108}, (_, i) => {
      const x = i + seed * 25;
      const envelope = Math.abs(Math.sin(x * .084) * .64 + Math.cos(x * .28) * .36);
      const peak = .22 + .78 * Math.abs(Math.sin(x * 12.37));
      return <i key={i} style={{height: (8 + peak * envelope * 92) + '%'}} />;
    })}
  </span>;
}
