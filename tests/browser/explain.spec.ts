import { expect, test } from '@playwright/test';

test('learns the first principles and explores Stemify diagrams without network requests', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', request => {
    if (/huggingface\.co|__models\/|\/api\/youtube\/|prexzyapis\.com|\/runtime\//.test(request.url())) requests.push(request.url());
  });
  await page.goto('/explain');
  const sound = page.getByRole('region', { name: 'Interactive sound wave' });
  await sound.getByRole('slider', { name: 'Frequency (pitch)' }).press('End');
  await expect(sound.getByRole('img', { name: /660 hertz tone/ })).toBeVisible();
  await sound.getByRole('checkbox', { name: 'Show digital samples' }).uncheck();
  await expect(sound.locator('svg circle')).toHaveCount(0);

  const mixing = page.getByRole('region', { name: 'Interactive mixing and frequencies' });
  await mixing.getByRole('button', { name: 'Make pitches match' }).click();
  await expect(mixing.getByText('Both tones share one frequency')).toBeVisible();
  await expect(mixing.locator('.lesson-spectrum-bar')).toHaveCount(1);
  await mixing.getByRole('button', { name: 'Reset', exact: true }).click();
  await expect(mixing.locator('.lesson-spectrum-bar')).toHaveCount(2);

  const learning = page.getByRole('region', { name: 'Interactive model training' });
  const error = learning.locator('.lesson-error-plot figcaption strong');
  const initial = Number(await error.textContent());
  await learning.getByRole('button', { name: 'Train 10 steps' }).click();
  expect(Number(await error.textContent())).toBeLessThan(initial);
  await expect(learning.getByText('10 steps', { exact: true })).toBeVisible();
  await learning.getByRole('button', { name: 'Reset training' }).click();
  expect(Number(await error.textContent())).toBe(initial);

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

  const spectrum = page.getByRole('region', { name: 'Interactive audio spectrum' });
  const spectrogram = spectrum.locator('canvas');
  await expect(spectrogram).toBeVisible();
  const original = await spectrogram.evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL());
  await spectrum.getByRole('button', { name: 'Drums', exact: true }).click();
  await expect(spectrum.getByRole('img', { name: /Drums spectrogram/ })).toBeVisible();
  await expect.poll(() => spectrogram.evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL())).not.toBe(original);
  const separation = page.getByRole('region', { name: 'Interactive separation diagram' });
  await separation.getByRole('button', { name: 'HTDemucs Trained neural network' }).click();
  await expect(separation.getByRole('heading', { name: 'Predict the individual sources' })).toBeVisible();
  await page.getByRole('button', { name: 'Window C' }).click();
  await expect(page.getByRole('button', { name: 'Window C' })).toHaveAttribute('aria-pressed', 'true');

  const youtube = page.getByRole('region', { name: 'Interactive YouTube download diagram' });
  await youtube.getByRole('button', { name: /Available audio links/ }).click();
  await expect(youtube.getByRole('heading', { name: 'Choose a compatible source' })).toBeVisible();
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
