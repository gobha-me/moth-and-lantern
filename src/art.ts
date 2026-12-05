export const FLAME_MEDIUM_MIN_OIL = 36;
export const FLAME_LARGE_MIN_OIL = 71;
export function flameRow(oil: number): 'flame_small' | 'flame_medium' | 'flame_large' {
  return oil >= FLAME_LARGE_MIN_OIL ? 'flame_large'
    : oil >= FLAME_MEDIUM_MIN_OIL ? 'flame_medium' : 'flame_small';
}

interface Animation {
  row: number;
  frames: number;
  fps: number;
  loop: boolean;
  lantern?: number[][];
  hand?: number[];
  latch_offset?: number[];
  names?: string[];
}
interface SheetSpec {
  cell: number[];
  anchor: number[];
  animations: Record<string, Animation>;
}
const sheetNames = [
  'moth-knight', 'moth-knight-ghost', 'lantern', 'moth-fx', 'stinger', 'sporeling',
  'spore-cloud', 'lurewing', 'dewleech', 'dewleech-glow-cutout', 'door', 'door-glyphs',
  'shrine', 'pickups', 'nightcloak-ring', 'floor-tiles',
] as const;
export type SheetName = typeof sheetNames[number];
type Layer = 'albedo' | 'glow';
interface Sheet { spec: SheetSpec; albedo: HTMLImageElement; glow: HTMLImageElement }
export type Art = Record<SheetName, Sheet>;

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Could not load ' + url));
    image.src = url;
  });
}

async function loadJson<T>(name: string): Promise<T> {
  const response = await fetch(import.meta.env.BASE_URL + 'art/' + name + '.json');
  if (!response.ok) throw new Error('Could not load ' + name);
  return response.json() as Promise<T>;
}

export interface PoolEdgeSpec {
  ambient_tint_rgb: number[];
  ambient_alpha: number;
  bands_px_offset_and_cutout_opacity: number[][];
}
export async function loadPoolEdge(): Promise<PoolEdgeSpec | null> {
  try {
    const spec = await loadJson<PoolEdgeSpec>('pool-edge');
    if (spec.ambient_tint_rgb.length !== 3 || !Number.isFinite(spec.ambient_alpha) ||
        spec.bands_px_offset_and_cutout_opacity.length !== 4) return null;
    return spec;
  } catch {
    return null;
  }
}

export async function loadArt(): Promise<Art | null> {
  // Start every request together, including metadata, and wait for every
  // sheet to settle before choosing the art or placeholder renderer.
  const entries = await Promise.allSettled(sheetNames.map(async name => {
    const base = import.meta.env.BASE_URL + 'art/' + name;
    const [specResult, albedoResult, glowResult] = await Promise.allSettled([loadJson<SheetSpec>(name),
      loadImage(base + '.png'), loadImage(base + '-glow.png')]);
    if (specResult.status === 'rejected' || albedoResult.status === 'rejected' || glowResult.status === 'rejected') {
      throw new Error('Atlas load failed: ' + name);
    }
    const spec = specResult.value, albedo = albedoResult.value, glow = glowResult.value;
    if (spec.cell.length !== 2 || !spec.cell.every(value => Number.isInteger(value) && value > 0) ||
        spec.anchor.length !== 2 || !spec.anchor.every(Number.isFinite) || !Object.keys(spec.animations).length) {
      throw new Error('Invalid atlas metadata: ' + name);
    }
    return [name, { spec, albedo, glow }] as const;
  }));
  const loaded: Partial<Art> = {};
  for (const entry of entries) {
    if (entry.status === 'rejected') return null;
    const [name, sheet] = entry.value;
    loaded[name] = sheet;
  }
  return loaded as Art;
}

export function animationFrame(animation: Animation, seconds: number): number {
  const frame = Math.max(0, Math.floor(seconds * animation.fps + 1e-9));
  return animation.loop ? frame % animation.frames : Math.min(frame, animation.frames - 1);
}

export interface Sprite {
  name: SheetName;
  row: string;
  frame: number;
  x: number;
  y: number;
  west?: boolean;
  angle?: number;
  scale?: number;
}

export function drawSprite(ctx: CanvasRenderingContext2D, art: Art, layer: Layer, sprite: Sprite): void {
  const { name, row, frame, x, y, west, angle, scale = 1 } = sprite;
  const sheet = art[name];
  const [w, h] = sheet.spec.cell;
  const [ax, ay] = sheet.spec.anchor;
  const animation = sheet.spec.animations[row];
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  if (angle !== undefined) {
    ctx.translate(Math.round(x), Math.round(y));
    ctx.rotate(angle);
    ctx.scale(scale, scale);
    ctx.drawImage(sheet[layer], frame * w, animation.row * h, w, h, -ax, -ay, w, h);
  } else if (west) {
    ctx.translate(Math.round(x - (w - 1 - ax)) + w, Math.round(y - ay));
    ctx.scale(-1, 1);
    ctx.drawImage(sheet[layer], frame * w, animation.row * h, w, h, 0, 0, w, h);
  } else {
    ctx.drawImage(sheet[layer], frame * w, animation.row * h, w, h,
      Math.round(x - ax), Math.round(y - ay), w, h);
  }
  ctx.restore();
}
