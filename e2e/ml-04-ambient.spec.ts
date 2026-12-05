import { expect, test } from '@playwright/test';

function brightness([red, green, blue]: number[]): number {
  return (0.2126 * red + 0.7152 * green + 0.0722 * blue) / 255;
}

test('the normal game frame has dim blue ambient light beyond the lantern', async ({ page }) => {
  await page.goto('/');
  await expect.poll(() => page.evaluate(() => window.__ml!.getArtState())).toMatchObject({ ready: true, loaded: true });

  const [lit, ...ambientSamples] = await page.locator('#game-canvas').evaluate(async (canvas: HTMLCanvasElement) => {
    // Let the game draw a frame before reading the canvas.
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Expected a Canvas 2D context');

    // The player spawns at (160, 90). The first sample is inside the lantern
    // and clear of the player. The other two are well beyond its full radius.
    return [140, 20, 300].map((x) => Array.from(context.getImageData(x, 90, 1, 1).data));
  });

  for (const ambient of ambientSamples) {
    const [red, green, blue, alpha] = ambient;
    const ambientBrightness = brightness(ambient);
    expect(alpha, 'ambient pixel opacity').toBe(255);
    expect(ambientBrightness, 'ambient brightness').toBeGreaterThan(0.015);
    expect(ambientBrightness, 'ambient brightness').toBeLessThanOrEqual(0.07);
    expect(blue, 'ambient blue tint').toBeGreaterThan(Math.max(red, green));
    expect(brightness(lit) - ambientBrightness, 'lantern dims the surrounding background').toBeGreaterThan(0.01);
  }
});

test('the shipped background preserves a dark silhouette beyond the lantern at low oil', async ({ page }) => {
  await page.goto('/');
  await expect.poll(() => page.evaluate(() => window.__ml!.getArtState())).toMatchObject({ ready: true, loaded: true });

  const samples = await page.locator('#game-canvas').evaluate((canvas: HTMLCanvasElement) => {
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Expected a Canvas 2D context');

    return [0, 17, 35].map((oil) => {
      // Draw a dark silhouette about 50
      // native pixels from the player, clear of the low-oil radius and falloff.
      window.__ml.renderLightingFrame(oil, (scene) => {
        scene.fillStyle = '#282e39';
        scene.fillRect(0, 0, canvas.width, canvas.height);
        scene.fillStyle = '#10131a';
        scene.fillRect(208, 87, 5, 6);
      });

      const background = Array.from(context.getImageData(210, 95, 1, 1).data);
      const silhouette = Array.from(context.getImageData(210, 90, 1, 1).data);
      return { oil, background, silhouette };
    });
  });

  for (const { oil, background, silhouette } of samples) {
    expect.soft(brightness(background) - brightness(silhouette), `silhouette contrast at ${oil} oil`)
      .toBeGreaterThanOrEqual(0.02);
  }
});

// Use Manhattan RGB distance: with the exact mandated tint the nearest
// pair (Sporeling/Lurewing) is ~26 L1 levels, but only ~17 Euclidean levels.
test('multiply preserves separation of all four placeholder enemy hues in gloom', async ({ page }) => {
  await page.goto('/');
  await expect.poll(() => page.evaluate(() => window.__ml!.getArtState())).toMatchObject({ ready: true, loaded: true });
  const colors = await page.locator('#game-canvas').evaluate((canvas: HTMLCanvasElement) => {
    const palette = ['#e7a34f', '#b58bd3', '#81c6d7', '#92b77d'];
    window.__ml!.renderLightingFrame(35, scene => {
      palette.forEach((color, i) => {
        scene.fillStyle = color;
        scene.fillRect(20 + i * 10, 90, 5, 5);
      });
    });
    return palette.map((_, i) => Array.from(canvas.getContext('2d')!.getImageData(22 + i * 10, 92, 1, 1).data).slice(0, 3));
  });
  for (let i = 0; i < colors.length; i++) for (let j = i + 1; j < colors.length; j++) {
    expect(colors[i].reduce((sum, channel, k) => sum + Math.abs(channel - colors[j][k]), 0)).toBeGreaterThanOrEqual(20);
  }
});
