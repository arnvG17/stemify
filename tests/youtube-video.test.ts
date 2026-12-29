import { afterEach, expect, it, vi } from 'vitest';
import { readFile } from 'node:fs/promises';
import { resolveYoutubeVideo, validateYoutubeVideo } from '../src/import/youtube-video';

it('accepts an MP4 with both H.264 video and AAC audio', async () => {
  await expect(validateYoutubeVideo(new File([await readFile('tests/fixtures/video.mp4')], 'Movie.mp4', { type: 'video/mp4' }))).resolves.toBeUndefined();
});
it('rejects silent video, audio-only files and truncated data', async () => {
  for (const fixture of ['video-only.mp4', 'video-audio.m4a']) {
    await expect(validateYoutubeVideo(new File([await readFile('tests/fixtures/' + fixture)], 'Movie.mp4', { type: 'video/mp4' }))).rejects.toThrow('missing video or audio');
  }
  await expect(validateYoutubeVideo(new File(['<html>gateway error</html>'], 'Movie.mp4', { type: 'video/mp4' }))).rejects.toThrow('incomplete or unsupported');
});

afterEach(() => vi.unstubAllGlobals());
it('looks up public video metadata without browser credentials', async () => {
  const mediaUrl = 'https://video.googlevideo.com/videoplayback?mime=video%2Fmp4&itag=18';
  const fetcher = vi.fn().mockResolvedValue(Response.json({ status: true, data: { title: 'Public video', downloads: [{ type: 'video', url: mediaUrl }] } })); vi.stubGlobal('fetch', fetcher);
  await expect(resolveYoutubeVideo('https://www.youtube.com/watch?v=jNQXAC9IVRw', new AbortController().signal)).resolves.toEqual({ mediaUrl, title: 'Public video' });
  expect(fetcher.mock.calls[0][1].credentials).toBe('omit');
});
it('does not hand an unapproved or silent media address to the Worker', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ status: true, data: { downloads: [{ type: 'video', url: 'https://untrusted.example/private' }] } })));
  await expect(resolveYoutubeVideo('https://www.youtube.com/watch?v=jNQXAC9IVRw', new AbortController().signal)).rejects.toThrow('MP4 with audio');
});
it('prefers an eligible audio-only stream, then uses a complete MP4 when there is no audio-only stream', async () => {
  const video = 'https://video.googlevideo.com/videoplayback?mime=video%2Fmp4&itag=18';
  const audio = 'https://video.googlevideo.com/videoplayback?mime=audio%2Fwebm&itag=251';
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ status: true, data: { downloads: [{ type: 'video', url: video }, { type: 'audio', url: audio }] } })).mockResolvedValueOnce(Response.json({ status: true, data: { downloads: [{ type: 'video', url: video }] } }));
  vi.stubGlobal('fetch', fetcher);
  const signal = new AbortController().signal;
  expect((await resolveYoutubeVideo('https://www.youtube.com/watch?v=jNQXAC9IVRw', signal, true)).mediaUrl).toBe(audio);
  expect((await resolveYoutubeVideo('https://www.youtube.com/watch?v=jNQXAC9IVRw', signal, true)).mediaUrl).toBe(video);
});

it('chooses audio-only AAC ahead of Opus and progressive video', async () => {
  const aac = 'https://video.googlevideo.com/videoplayback?mime=audio%2Fmp4&itag=140';
  const opus = 'https://video.googlevideo.com/videoplayback?mime=audio%2Fwebm&itag=251';
  const video = 'https://video.googlevideo.com/videoplayback?mime=video%2Fmp4&itag=18';
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ status: true, data: {
    downloads: [{ type: 'audio', url: opus }, { type: 'video', url: video }, { type: 'audio', url: aac }],
  } })));
  expect((await resolveYoutubeVideo('https://www.youtube.com/watch?v=jNQXAC9IVRw', new AbortController().signal, true)).mediaUrl).toBe(aac);
});
