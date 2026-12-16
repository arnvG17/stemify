import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFile } from 'node:fs/promises';
import { parseBlob } from 'music-metadata';
import { ID3Writer } from 'browser-id3-writer';
import { addYoutubeCover, youtubeThumbnail } from '../src/import/youtube-cover';

describe('YouTube MP3 cover art', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('embeds the JPEG as front cover, preserves common track metadata and keeps audio duration', async () => {
    const audio = await readFile('tests/fixtures/tone.mp3'), jpeg = await readFile('tests/fixtures/thumbnail.jpg');
    const original = new ID3Writer(Uint8Array.from(audio).buffer);
    original.setFrame('TIT2', 'Original title').setFrame('TPE1', ['Test artist']).setFrame('TALB', 'Test album');
    const file = new File([original.addTag()], 'Test video.mp3', { type: 'audio/mpeg' });
    const before = await parseBlob(file);
    const fetcher = vi.fn().mockResolvedValue(new Response(jpeg, { headers: { 'Content-Type': 'image/jpeg' } }));
    vi.stubGlobal('fetch', fetcher);
    const tagged = await addYoutubeCover(file, 'https://youtu.be/jNQXAC9IVRw?t=2', new AbortController().signal);
    const metadata = await parseBlob(tagged);
    expect(tagged.name).toBe(file.name);
    expect(metadata.common.title).toBe('Original title');
    expect(metadata.common.artist).toBe('Test artist');
    expect(metadata.common.album).toBe('Test album');
    expect(metadata.common.picture?.[0].type).toBe('Cover (front)');
    expect(metadata.common.picture?.[0].data).toEqual(new Uint8Array(jpeg));
    expect(metadata.format.duration).toBeCloseTo(before.format.duration!, 6);
    expect(fetcher.mock.calls[0][0]).toBe('/api/youtube/thumbnail?id=jNQXAC9IVRw');
  });
  it('rejects an unavailable thumbnail and never embeds an HTML error page', async () => {
    const file = new File([await readFile('tests/fixtures/tone.mp3')], 'Test.mp3', { type: 'audio/mpeg' });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html>error</html>', { headers: { 'Content-Type': 'text/html' } })));
    await expect(addYoutubeCover(file, 'https://youtu.be/jNQXAC9IVRw', new AbortController().signal)).rejects.toThrow('thumbnail could not be loaded');
    expect(youtubeThumbnail('https://untrusted.example/video')).toBeUndefined();
  });
});
