// Expected browser API: window.__ml.renderLightingFrame(oil, drawScene) synchronously renders
// #game-canvas with the player at (160, 90), calling drawScene(ctx) before compositing the mask.

import { expect, test } from '@playwright/test';

type LightingHook = {
  renderLightingFrame(oil: number, drawScene: (context: CanvasRenderingContext2D) => void): void;
};

test('light tracks oil, low oil preserves silhouettes, and the canvas scales cleanly', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 650 });
  await page.goto('/');
  await expect.poll(() => page.evaluate(() => window.__ml!.getArtState())).toMatchObject({ ready: true, loaded: true });

  const canvas = page.locator('#game-canvas');
  const scaling = await canvas.evaluate((element: HTMLCanvasElement) => {
    const { width, height } = element.getBoundingClientRect();
    return {
      nativeWidth: element.width,
      nativeHeight: element.height,
      scaleX: width / element.width,
      scaleY: height / element.height,
      imageRendering: getComputedStyle(element).imageRendering,
      smoothing: element.getContext('2d')?.imageSmoothingEnabled,
    };
  });

  expect(scaling).toMatchObject({
    nativeWidth: 320,
    nativeHeight: 180,
    imageRendering: 'pixelated',
    smoothing: false,
  });
  expect(scaling.scaleX).toBeGreaterThan(1);
  expect(Number.isInteger(scaling.scaleX)).toBe(true);
  expect(scaling.scaleY).toBe(scaling.scaleX);

  const [fullOil, ...lowOil] = await canvas.evaluate((element: HTMLCanvasElement) => {
    const lighting = (window as Window & { __ml?: LightingHook }).__ml;
    if (typeof lighting?.renderLightingFrame !== 'function') {
      throw new Error('Expected window.__ml.renderLightingFrame');
    }
    const context = element.getContext('2d');
    if (!context) throw new Error('Expected a Canvas 2D context');

    function sample(context: CanvasRenderingContext2D, x: number, y: number) {
      const [red, green, blue] = context.getImageData(x, y, 1, 1).data;
      return { red, green, blue, brightness: (0.2126 * red + 0.7152 * green + 0.0722 * blue) / 255 };
    }

    return [100, 0, 17, 35].map((oil) => {
      lighting.renderLightingFrame(oil, (scene) => {
        // The fixture sits about 50 native pixels from the player, between the two radii.
        scene.fillStyle = '#fff';
        scene.fillRect(200, 80, 24, 20);
        scene.fillStyle = '#303030';
        scene.fillRect(208, 87, 5, 6);
      });

      return { oil, background: sample(context, 210, 95), threat: sample(context, 210, 90) };
    });
  });

  for (const { oil, background, threat } of lowOil) {
    expect(fullOil.background.brightness - background.brightness, `brightness lost at ${oil} oil`).toBeGreaterThan(0.15);
    expect(background.brightness, `ambient brightness at ${oil} oil`).toBeGreaterThanOrEqual(0.22);
    expect(background.brightness, `ambient brightness at ${oil} oil`).toBeLessThanOrEqual(0.26);
    expect(background.blue, `ambient blue tint at ${oil} oil`).toBeGreaterThan(Math.max(background.red, background.green));
    expect(background.brightness - threat.brightness, `silhouette contrast at ${oil} oil`).toBeGreaterThan(0.04);
  }
});
