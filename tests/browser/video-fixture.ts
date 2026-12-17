import { expect, type Page } from '@playwright/test';
export const VIDEO_SOURCE = { mediaUrl: 'https://video.example.googlevideo.com/videoplayback?mime=video%2Fmp4&itag=18', title: 'Test download' };
export async function videoLookupFixture(page: Page) {
  await page.route('https://prexzyapis.com/download/ytdlv8?*', route => {
    expect(new URL(route.request().url()).searchParams.get('url')).toMatch(/^https:\/\/www.youtube.com\/watch\?v=/);
    return route.fulfill({ json: { status: true, data: { title: VIDEO_SOURCE.title, downloads: [{ type: 'video', url: VIDEO_SOURCE.mediaUrl }] } }, headers: { 'Access-Control-Allow-Origin': '*' } });
  });
}
