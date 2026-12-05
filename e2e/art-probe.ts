import type { Page } from '@playwright/test';
import moth from '../public/art/moth-knight.json' with { type: 'json' };

// Test-side canvas hook, for plain production only: observe the actual
// moth albedo draw without requiring the production bundle to expose __ml.
export async function installMothDrawProbe(page: Page) {
  await page.addInitScript(({ anchor: [ax, ay] }) => {
    const draw = CanvasRenderingContext2D.prototype.drawImage;
    CanvasRenderingContext2D.prototype.drawImage = function (...args: Parameters<typeof draw>) {
      const [image] = args;
      if (image instanceof HTMLImageElement && /\/moth-knight(?:-ghost)?\.png$/.test(image.src)) {
        const transform = this.getTransform();
        const dest = args as unknown as [CanvasImageSource, number, number, number, number, number, number, number, number];
        const point = new DOMPoint(dest[5] + ax, dest[6] + ay).matrixTransform(transform);
        (window as Window & { mothFrame?: unknown }).mothFrame = {
          sheet: image.src.split('/').at(-1), sourceX: dest[1], sourceY: dest[2], alpha: this.globalAlpha,
        };
        // Canvas flip uses the pixel boundary, not the pixel centre.
        (window as Window & { mothDraw?: { x: number; y: number } }).mothDraw = {
          x: point.x - (transform.a < 0 ? 1 : 0), y: point.y,
        };
      }
      Reflect.apply(draw, this, args);
    };
  }, moth);
}
export async function renderedPosition(page: Page) {
  return page.evaluate(() => {
    const point = (window as Window & { mothDraw?: { x: number; y: number } }).mothDraw;
    if (!point) throw new Error('Expected a rendered moth albedo');
    return point;
  });
}
