import { ID3Writer } from 'browser-id3-writer';
import { normalizeYoutubeUrl } from './youtube';
import { checkAbort, withAbortTimeout } from '../core/abort';

export function youtubeThumbnail(url: string): string | undefined {
  try { return '/api/youtube/thumbnail?id=' + new URL(normalizeYoutubeUrl(url)).searchParams.get('v'); }
  catch { return; }
}

/** Add the thumbnail without parsing or decoding the MP3's audio or track metadata. */
export async function addYoutubeCover(file: File, url: string, signal: AbortSignal): Promise<File> {
  const thumbnail = youtubeThumbnail(url);
  if (!thumbnail) throw new Error('Choose a YouTube video before adding cover art.');
  const cover = await withAbortTimeout(signal, 15_000, async timed => {
    const response = await fetch(thumbnail, { signal: timed, credentials: 'same-origin' });
    if (!response.ok || response.headers.get('Content-Type')?.split(';')[0] !== 'image/jpeg') { await response.body?.cancel(); throw new Error('The video thumbnail could not be loaded. Try downloading again.'); }
    return response.arrayBuffer();
  });
  if (!cover.byteLength || cover.byteLength > 2 * 1024 * 1024) throw new Error('The video thumbnail could not be loaded. Try downloading again.');
  checkAbort(signal);
  const writer = new ID3Writer(new ArrayBuffer(0));
  writer.setFrame('TIT2', file.name.replace(/\.mp3$/i, ''))
    .setFrame('WOAS', normalizeYoutubeUrl(url))
    .setFrame('APIC', { type: 3, data: cover, description: 'Video thumbnail', useUnicodeEncoding: false });
  const tag = writer.addTag();
  // ID3v2 uses a four-byte synchsafe size; v2.4 can also have a footer.
  const header = new Uint8Array(await file.slice(0, 10).arrayBuffer());
  let offset = 0;
  if (header.length === 10 && header[0] === 73 && header[1] === 68 && header[2] === 51) {
    if (![2, 3, 4].includes(header[3]) || header.slice(6).some(value => value > 127)) throw new Error('This MP3 has unsupported metadata. Try the link again.');
    offset = 10 + header.slice(6).reduce((size, value) => size * 128 + value, 0) + (header[3] === 4 && (header[5] & 16) ? 10 : 0);
    if (offset >= file.size) throw new Error('The MP3 transfer stopped early. Try the link again.');
  }
  checkAbort(signal);
  return new File([tag, file.slice(offset)], file.name, { type: 'audio/mpeg', lastModified: file.lastModified });
}
