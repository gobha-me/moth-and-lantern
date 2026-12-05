export const FLAME_SMALL_MAX_OIL = 35;
export const FLAME_MEDIUM_MAX_OIL = 70;
export function flameRow(oil: number): 'flame_small' | 'flame_medium' | 'flame_large' {
  return oil > FLAME_MEDIUM_MAX_OIL ? 'flame_large'
    : oil > FLAME_SMALL_MAX_OIL ? 'flame_medium' : 'flame_small';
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
const mothRows = ['idle', 'run', 'swing', 'flare', 'dash', 'death'];
const tileNames = ['floor_a', 'floor_b', 'floor_c', 'floor_knot', 'floor_crack',
  'wall_top', 'wall_bottom', 'lip_top', 'lip_bottom'];
const doorNames = ['combat', 'hazard', 'quiet', 'shrine'];
const requiredRows: Record<SheetName, readonly string[]> = {
  'moth-knight': mothRows, 'moth-knight-ghost': mothRows,
  lantern: ['flame_small', 'flame_medium', 'flame_large', 'gutter'],
  'moth-fx': ['swing_arc', 'flare_burst'],
  stinger: ['idle', 'move', 'windup', 'lunge', 'recover', 'hit', 'death'],
  sporeling: ['idle', 'move', 'swell', 'hit', 'death'],
  'spore-cloud': ['cloud'], lurewing: ['sleep', 'wake', 'hover', 'dive', 'hit', 'death'],
  dewleech: ['idle', 'move', 'reach', 'latched', 'hit', 'death'],
  'dewleech-glow-cutout': ['cutout'], door: doorNames, 'door-glyphs': ['glyphs'],
  shrine: ['open', 'used'], pickups: ['pollen', 'dewdrop'],
  'nightcloak-ring': ['ring'], 'floor-tiles': ['tiles'],
};

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function integer(value: unknown): value is number {
  return finite(value) && Number.isSafeInteger(value);
}

function pair(value: unknown): value is [number, number] {
  return Array.isArray(value) && value.length === 2 && value.every(finite);
}

function unit(value: unknown): value is number {
  return finite(value) && value >= 0 && value <= 1;
}

function validNames(value: unknown, frames: number, required: readonly string[]): boolean {
  return Array.isArray(value) && value.length === frames && value.every(v => typeof v === 'string') &&
    new Set(value).size === frames && required.every(name => value.includes(name));
}

// Validate against every renderer row, not merely whichever entries the
// metadata happens to contain. Both atlas layers must cover all source cells.
function validSheet(name: SheetName, spec: unknown, albedo: HTMLImageElement, glow: HTMLImageElement): spec is SheetSpec {
  if (!record(spec) || !pair(spec.cell) || !spec.cell.every(v => integer(v) && v > 0) ||
      !pair(spec.anchor) || !record(spec.animations)) return false;
  const [w, h] = spec.cell;
  const [ax, ay] = spec.anchor;
  if (!integer(ax) || !integer(ay) || ax < 0 || ax >= w || ay < 0 || ay >= h) return false;
  if (!albedo.naturalWidth || !albedo.naturalHeight ||
      albedo.naturalWidth !== glow.naturalWidth || albedo.naturalHeight !== glow.naturalHeight ||
      albedo.naturalWidth % w !== 0 || albedo.naturalHeight % h !== 0) return false;
  const occupiedRows = new Set<number>();
  for (const row of requiredRows[name]) {
    const anim = spec.animations[row];
    // Only manually indexed static sheets use 0 fps; animated rows advance
    // on the 60 Hz simulation clock and must have a finite duration.
    const staticRow = name === 'floor-tiles' || name === 'nightcloak-ring' || name === 'door-glyphs';
    if (!record(anim) || !integer(anim.row) || anim.row < 0 || occupiedRows.has(anim.row) ||
        (anim.row + 1) * h > albedo.naturalHeight ||
        !integer(anim.frames) || anim.frames <= 0 || anim.frames * w > albedo.naturalWidth ||
        !finite(anim.fps) || anim.fps < 0 || anim.fps > 60 ||
        (!staticRow && (anim.fps === 0 || !Number.isFinite(anim.frames / anim.fps))) ||
        typeof anim.loop !== 'boolean') return false;
    occupiedRows.add(anim.row);
    if (name === 'moth-knight' || name === 'moth-knight-ghost') {
      if (!Array.isArray(anim.lantern) || anim.lantern.length !== anim.frames || !anim.lantern.every(pair) ||
          !pair(anim.hand) || (row === 'swing' && anim.frames < 3)) return false;
    }
    if (name === 'dewleech' && row === 'latched' && !pair(anim.latch_offset)) return false;
    if (name === 'floor-tiles' && !validNames(anim.names, anim.frames, tileNames)) return false;
    if (name === 'door-glyphs' && !validNames(anim.names, anim.frames, doorNames)) return false;
  }
  return true;
}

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
    const spec = await loadJson<unknown>('pool-edge');
    if (!record(spec) || !Array.isArray(spec.ambient_tint_rgb) || spec.ambient_tint_rgb.length !== 3 ||
        !spec.ambient_tint_rgb.every(v => integer(v) && v >= 0 && v <= 255) || !unit(spec.ambient_alpha) ||
        !Array.isArray(spec.bands_px_offset_and_cutout_opacity) ||
        spec.bands_px_offset_and_cutout_opacity.length !== 4) return null;
    const bands = spec.bands_px_offset_and_cutout_opacity;
    if (!bands.every(band => pair(band) && band[0] >= 0 && unit(band[1]))) return null;
    if (!bands.every((band, i) => i === 0 || band[0] < bands[i - 1][0] && band[1] > bands[i - 1][1]) ||
        bands[3][0] !== 0 || bands[3][1] !== 1) return null;
    return { ambient_tint_rgb: spec.ambient_tint_rgb, ambient_alpha: spec.ambient_alpha,
      bands_px_offset_and_cutout_opacity: bands };
  } catch {
    return null;
  }
}

export async function loadArt(): Promise<Art | null> {
  // Start every request together, including metadata, and wait for every
  // sheet to settle before choosing the art or placeholder renderer.
  const entries = await Promise.allSettled(sheetNames.map(async name => {
    const base = import.meta.env.BASE_URL + 'art/' + name;
    const [specResult, albedoResult, glowResult] = await Promise.allSettled([loadJson<unknown>(name),
      loadImage(base + '.png'), loadImage(base + '-glow.png')]);
    if (specResult.status === 'rejected' || albedoResult.status === 'rejected' || glowResult.status === 'rejected') {
      throw new Error('Atlas load failed: ' + name);
    }
    const spec = specResult.value, albedo = albedoResult.value, glow = glowResult.value;
    if (!validSheet(name, spec, albedo, glow)) {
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

// The entire pack gets one deadline; late results never replace the chosen
// renderer mid-run. The requests may finish later but cannot alter readiness.
export async function loadArtPack(timeoutMs = 5000): Promise<[Art | null, PoolEdgeSpec | null]> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      Promise.all([loadArt(), loadPoolEdge()]),
      new Promise<[null, null]>(resolve => { timer = setTimeout(() => resolve([null, null]), timeoutMs); }),
    ]);
  } finally {
    clearTimeout(timer);
  }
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
