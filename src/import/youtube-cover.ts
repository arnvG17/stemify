import { ID3Writer } from 'browser-id3-writer';
import { parseBlob } from 'music-metadata';
import { normalizeYoutubeUrl } from './youtube';

export function youtubeThumbnail(url: string): string | undefined {
  try { return '/api/youtube/thumbnail?id=' + new URL(normalizeYoutubeUrl(url)).searchParams.get('v'); }
  catch { return; }
}

/** Replace metadata without decoding, re-encoding, or copying the MP3 payload. */
export async function addYoutubeCover(file: File, url: string, signal: AbortSignal): Promise<File> {
  const thumbnail = youtubeThumbnail(url);
  if (!thumbnail) throw new Error('Choose a YouTube video before adding cover art.');
  const response = await fetch(thumbnail, { signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]), credentials: 'same-origin' });
  if (!response.ok || response.headers.get('Content-Type')?.split(';')[0] !== 'image/jpeg') { await response.body?.cancel(); throw new Error('The video thumbnail could not be loaded. Try downloading again.'); }
  const cover = await response.arrayBuffer();
  if (!cover.byteLength || cover.byteLength > 2 * 1024 * 1024) throw new Error('The video thumbnail could not be loaded. Try downloading again.');
  signal.throwIfAborted();
  const metadata = await parseBlob(file, { skipCovers: true, skipPostHeaders: true });
  const writer = new ID3Writer(new ArrayBuffer(0));
  const common = metadata.common;
  writer.setFrame('TIT2', common.title || file.name.replace(/\.mp3$/i, ''))
    .setFrame('WOAS', normalizeYoutubeUrl(url))
    .setFrame('APIC', { type: 3, data: cover, description: 'Video thumbnail', useUnicodeEncoding: false });
  if (common.artists?.length) writer.setFrame('TPE1', common.artists);
  else if (common.artist) writer.setFrame('TPE1', [common.artist]);
  if (common.album) writer.setFrame('TALB', common.album);
  if (common.albumartist) writer.setFrame('TPE2', common.albumartist);
  if (common.year) writer.setFrame('TYER', common.year);
  if (common.genre?.length) writer.setFrame('TCON', common.genre);
  if (common.track.no) writer.setFrame('TRCK', `${common.track.no}${common.track.of ? '/' + common.track.of : ''}`);
  const tag = writer.addTag();
  // ID3v2 uses a four-byte synchsafe size; v2.4 can also have a footer.
  const header = new Uint8Array(await file.slice(0, 10).arrayBuffer());
  let offset = 0;
  if (header.length === 10 && header[0] === 73 && header[1] === 68 && header[2] === 51) {
    if (![2, 3, 4].includes(header[3]) || header.slice(6).some(value => value > 127)) throw new Error('This MP3 has unsupported metadata. Try the link again.');
    offset = 10 + header.slice(6).reduce((size, value) => size * 128 + value, 0) + (header[3] === 4 && (header[5] & 16) ? 10 : 0);
    if (offset >= file.size) throw new Error('The MP3 transfer stopped early. Try the link again.');
  }
  signal.throwIfAborted();
  return new File([tag, file.slice(offset)], file.name, { type: 'audio/mpeg', lastModified: file.lastModified });
}
