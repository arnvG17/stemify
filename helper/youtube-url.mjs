export function normalizeYoutubeUrl(input) {
  if (typeof input !== 'string' || input.length > 2048) throw new Error('Paste a YouTube video link.');
  let url;
  try { url = new URL(input.trim()); } catch { throw new Error('Paste a complete YouTube video link, starting with https://.'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) throw new Error('Use a normal https:// YouTube video link.');
  let id;
  if (url.hostname === 'youtu.be') id = /^\/([\w-]{11})\/?$/.exec(url.pathname)?.[1];
  else if (['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com'].includes(url.hostname)) {
    if (url.pathname === '/watch') id = url.searchParams.get('v');
    else id = /^\/(?:shorts|embed|live)\/([\w-]{11})\/?$/.exec(url.pathname)?.[1];
  }
  if (!id || !/^[\w-]{11}$/.test(id)) throw new Error('Use a link to one YouTube video. Playlists and other websites are not supported.');
  return `https://www.youtube.com/watch?v=${id}`;
}
