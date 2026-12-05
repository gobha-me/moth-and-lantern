import type { DewleechGlow } from './enemies';
import { MAX_OIL } from './player';
import { lightRadiusFloor, lightRadiusMultiplier } from './relics';

const NATIVE_SHORT_SIDE = 180;
const FLOOR_OIL = 35;
const FLOOR_RADIUS = NATIVE_SHORT_SIDE * 0.18;
const FULL_RADIUS = NATIVE_SHORT_SIDE * 0.38;
const AMBIENT_MASK = 'rgba(29, 42, 53, 0.93)';
const PLACEHOLDER_DEWLEECH_GLOW_OPACITY = 0.55;
const PLACEHOLDER_DEWLEECH_GLOW_TINT = 'rgba(146, 183, 125, 0.22)';
const FALLOFF_BANDS = [
  { offset: 8, opacity: 0.35 },
  { offset: 4, opacity: 0.55 },
  { offset: 0, opacity: 1 },
];

export function lightRadiusForOil(oil: number): number {
  const clampedOil = Math.max(FLOOR_OIL, Math.min(MAX_OIL, oil));
  const fraction = (clampedOil - FLOOR_OIL) / (MAX_OIL - FLOOR_OIL);
  return FLOOR_RADIUS + (FULL_RADIUS - FLOOR_RADIUS) * fraction;
}

// Placeholder stacking order: multiply the ordinary radius, then enforce the
// raised floor. All radius-dependent gameplay uses this same effective radius.
export function effectiveLightRadius(oil: number, held: readonly string[]): number {
  return Math.max(lightRadiusForOil(oil) * lightRadiusMultiplier(held), lightRadiusFloor(held) ?? 0);
}

export function createLightingMask(scene: CanvasRenderingContext2D) {
  const mask = document.createElement('canvas');
  mask.width = scene.canvas.width;
  mask.height = scene.canvas.height;
  const context = mask.getContext('2d');
  if (!context) throw new Error('Lighting mask requires Canvas 2D');

  return function applyLighting(oil: number, x: number, y: number, held: readonly string[] = [], glow: DewleechGlow | null = null): number {
    context.globalCompositeOperation = 'copy';
    context.globalAlpha = 1;
    context.fillStyle = AMBIENT_MASK;
    context.fillRect(0, 0, mask.width, mask.height);

    // Erase progressively more of the mask toward the fully lit center.
    context.globalCompositeOperation = 'destination-out';
    context.fillStyle = '#fff';
    const radius = effectiveLightRadius(oil, held);
    const centerX = Math.round(x);
    const centerY = Math.round(y);
    for (const { offset, opacity } of FALLOFF_BANDS) {
      context.globalAlpha = opacity;
      context.beginPath();
      context.arc(centerX, centerY, radius + offset, 0, 2 * Math.PI);
      context.fill();
    }

    // Borrowed light is a second, visual-only cutout in the lighting mask.
    // Do not include it in the returned oil radius or gameplay calculations.
    if (glow) {
      const gradient = context.createRadialGradient(glow.x, glow.y, 0, glow.x, glow.y, glow.radius);
      gradient.addColorStop(0, '#fff');
      gradient.addColorStop(1, 'transparent');
      context.globalAlpha = PLACEHOLDER_DEWLEECH_GLOW_OPACITY;
      context.fillStyle = gradient;
      context.beginPath();
      context.arc(glow.x, glow.y, glow.radius, 0, Math.PI * 2);
      context.fill();
    }

    // Dim bright pixels toward the ambient blue while preserving darker silhouette detail.
    scene.save();
    scene.globalCompositeOperation = 'darken';
    scene.drawImage(mask, 0, 0);

    // Keep the borrowed light visible even when the lantern already lights
    // its whole radius. This is a temporary tint, not final glow artwork.
    if (glow) {
      scene.globalCompositeOperation = 'screen';
      const gradient = scene.createRadialGradient(glow.x, glow.y, 0, glow.x, glow.y, glow.radius);
      gradient.addColorStop(0, PLACEHOLDER_DEWLEECH_GLOW_TINT);
      gradient.addColorStop(1, 'transparent');
      scene.fillStyle = gradient;
      scene.beginPath();
      scene.arc(glow.x, glow.y, glow.radius, 0, Math.PI * 2);
      scene.fill();
    }
    scene.restore();
    return radius;
  };
}
