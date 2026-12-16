function ascii(view: DataView, offset: number, value: string) { for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i)); }
export function wavHeader(samples: number, channels: number, sampleRate: number): Uint8Array {
  const bytes = samples * channels * 4;
  if (bytes > 0xffffffff - 50) throw new Error('This WAV exceeds the RIFF size limit. Export a shorter selection.');
  const header = new Uint8Array(58), view = new DataView(header.buffer);
  ascii(view, 0, 'RIFF'); view.setUint32(4, bytes + 50, true); ascii(view, 8, 'WAVE');
  ascii(view, 12, 'fmt '); view.setUint32(16, 18, true); view.setUint16(20, 3, true); // IEEE float
  view.setUint16(22, channels, true); view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * channels * 4, true); view.setUint16(32, channels * 4, true); view.setUint16(34, 32, true);
  view.setUint16(36, 0, true); ascii(view, 38, 'fact'); view.setUint32(42, 4, true); view.setUint32(46, samples, true);
  ascii(view, 50, 'data'); view.setUint32(54, bytes, true);
  return header;
}
export function interleave(channels: Float32Array[], start: number, end: number): Uint8Array {
  const bytes = new Uint8Array((end - start) * channels.length * 4), view = new DataView(bytes.buffer);
  for (let s = start; s < end; s++) for (let c = 0; c < channels.length; c++) view.setFloat32(((s - start) * channels.length + c) * 4, channels[c][s], true);
  return bytes;
}
export function wavStream(channels: Float32Array[], sampleRate: number): ReadableStream<Uint8Array> {
  const samples = channels[0].length;
  let offset = -1;
  return new ReadableStream({ pull(controller) {
    if (offset === -1) { controller.enqueue(wavHeader(samples, channels.length, sampleRate)); offset = 0; return; }
    if (offset >= samples) { controller.close(); return; }
    const end = Math.min(samples, offset + 32768);
    controller.enqueue(interleave(channels, offset, end)); offset = end;
  } });
}
export function safeName(name: string): string { return name.replace(/\.[^.]+$/, '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 120) || 'audio'; }
