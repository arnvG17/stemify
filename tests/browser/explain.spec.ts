import { expect, test } from '@playwright/test';

test('explores the interactive model, audio and YouTube diagrams without network requests', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', request => {
    if (/huggingface\.co|__models\/|\/api\/youtube\/|prexzyapis\.com|\/runtime\//.test(request.url())) requests.push(request.url());
  });
  await page.goto('/explain');
  const hero = page.getByRole('group', { name: 'Illustrated stem mix' });
  await hero.getByRole('button', { name: 'Karaoke' }).click();
  await expect(page.locator('.explain-signal-stems li.is-muted')).toHaveCount(1);
  await hero.getByRole('button', { name: 'Vocals only' }).click();
  await expect(page.locator('.explain-signal-stems li.is-muted')).toHaveCount(3);

  const model = page.getByRole('region', { name: 'Interactive browser model diagram' });
  await model.getByRole('button', { name: 'Model cached', exact: true }).click();
  await expect(model.getByRole('heading', { name: 'Start with a saved model' })).toBeVisible();
  await expect(model.getByText('Model download skipped')).toBeVisible();
  await model.getByRole('button', { name: 'CPU', exact: true }).click();
  await expect(model.getByRole('heading', { name: 'Run on your CPU via WebAssembly' })).toBeVisible();
  await model.getByRole('button', { name: 'Previous step' }).click();
  await expect(model.getByRole('heading', { name: 'Connect it to the audio' })).toBeVisible();
  await model.getByRole('button', { name: 'Animate', exact: true }).click();
  await expect(model.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
  await model.getByRole('button', { name: 'Pause', exact: true }).click();

  const separation = page.getByRole('region', { name: 'Interactive separation diagram' });
  const spectrogram = separation.locator('canvas');
  await expect(spectrogram).toBeVisible();
  const original = await spectrogram.evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL());
  await separation.getByRole('button', { name: 'Drums', exact: true }).click();
  await expect(separation.getByRole('img', { name: /Drums spectrogram/ })).toBeVisible();
  await expect.poll(() => spectrogram.evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL())).not.toBe(original);
  await separation.getByRole('button', { name: 'HTDemucs Trained neural network' }).click();
  await expect(separation.getByRole('heading', { name: 'Predict the individual sources' })).toBeVisible();
  await page.getByRole('button', { name: 'Window C' }).click();
  await expect(page.getByRole('button', { name: 'Window C' })).toHaveAttribute('aria-pressed', 'true');

  const youtube = page.getByRole('region', { name: 'Interactive YouTube download diagram' });
  await youtube.getByRole('button', { name: /Request an MP3/ }).click();
  await expect(youtube.getByRole('heading', { name: 'Ask Samplecut for audio' })).toBeVisible();
  await youtube.getByRole('button', { name: 'MP4', exact: true }).click();
  await expect(youtube.getByRole('heading', { name: 'Look up the video' })).toBeVisible();
  await youtube.getByRole('button', { name: /Available media links/ }).click();
  await expect(youtube.getByRole('heading', { name: 'Choose a complete MP4' })).toBeVisible();
  await youtube.getByRole('button', { name: /Verify & save/ }).click();
  await expect(youtube.getByRole('heading', { name: 'Verify both media tracks' })).toBeVisible();

  for (const width of [1440, 820, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await page.getByRole('button', { name: 'Switch to light mode' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(requests).toEqual([]);
});
