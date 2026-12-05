import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { loadArt, loadPoolEdge } from '../../src/art';

// Use the actual packaged fixtures, with loader-level stubs for the browser's
// image decode, JSON fetch and network failures. PNG dimensions come from IHDR.
function mockAssets(file?: string, mutate?: (spec: any) => void, missingImage?: string, shortImage?: string) {
  vi.stubGlobal('fetch', async (url: string) => {
    const name = url.split('/').at(-1)!;
    const spec = JSON.parse(readFileSync('public/art/' + name, 'utf8'));
    if (name === file) mutate?.(spec);
    return { ok: true, json: async () => spec };
  });
  vi.stubGlobal('Image', class {
    naturalWidth = 0;
    naturalHeight = 0;
    onload?: () => void;
    onerror?: () => void;
    set src(url: string) {
      const name = url.split('/').at(-1)!;
      if (name === missingImage) { this.onerror?.(); return; }
      const png = readFileSync('public/art/' + name);
      this.naturalWidth = png.readUInt32BE(16);
      this.naturalHeight = name === shortImage ? 1 : png.readUInt32BE(20);
      this.onload?.();
    }
  });
}

afterEach(() => vi.unstubAllGlobals());

describe('atlas metadata validation', () => {
  it('accepts the signed pack including manually indexed 0 fps rows', async () => {
    mockAssets();
    const art = await loadArt();
    expect(art).not.toBeNull();
    expect(Object.keys(art!)).toHaveLength(16);
    expect(await loadPoolEdge()).toMatchObject({ ambient_tint_rgb: [54, 58, 104], ambient_alpha: 1 });
  });

  it.each<[string, string, (spec: any) => void]>([
    ['zero cell', 'floor-tiles.json', s => { s.cell = [0, 16]; }],
    ['fractional cell', 'stinger.json', s => { s.cell = [24, 23.5]; }],
    ['bad anchor', 'lantern.json', s => { s.anchor = [17, 8]; }],
    ['missing row', 'moth-knight.json', s => { delete s.animations.idle; }],
    ['missing animations', 'spore-cloud.json', s => { delete s.animations; }],
    ['out-of-bounds row', 'moth-fx.json', s => { s.animations.swing_arc.row = 100; }],
    ['duplicate row', 'door.json', s => { s.animations.shrine.row = s.animations.combat.row; }],
    ['out-of-bounds frames', 'pickups.json', s => { s.animations.pollen.frames = 100; }],
    ['empty frames', 'shrine.json', s => { s.animations.open.frames = 0; }],
    ['fractional frames', 'dewleech.json', s => { s.animations.idle.frames = 1.5; }],
    ['zero animated fps', 'sporeling.json', s => { s.animations.death.fps = 0; }],
    ['not a number fps', 'lurewing.json', s => { s.animations.wake.fps = '7.5'; }],
    ['invalid loop', 'stinger.json', s => { s.animations.hit.loop = 0; }],
    ['short lantern array', 'moth-knight-ghost.json', s => { s.animations.run.lantern.pop(); }],
    ['malformed lantern pair', 'moth-knight.json', s => { s.animations.death.lantern[0] = [2]; }],
    ['missing hand', 'moth-knight.json', s => { delete s.animations.swing.hand; }],
    ['bad latch offset', 'dewleech.json', s => { s.animations.latched.latch_offset = [0, null]; }],
    ['missing required tile', 'floor-tiles.json', s => { s.animations.tiles.names[0] = 'unknown'; }],
    ['duplicate tile', 'floor-tiles.json', s => { s.animations.tiles.names[0] = s.animations.tiles.names[1]; }],
  ])('rejects %s in %s', async (_defect, file, mutate) => {
    mockAssets(file, mutate);
    expect(await loadArt()).toBeNull();
  });

  it('rejects a missing glow PNG and a truncated sheet even with valid JSON', async () => {
    mockAssets(undefined, undefined, 'dewleech-glow.png');
    expect(await loadArt()).toBeNull();
    mockAssets(undefined, undefined, undefined, 'moth-knight-glow.png');
    expect(await loadArt()).toBeNull();
  });

  it.each<[string, (spec: any) => void]>([
    ['invalid tint', s => { s.ambient_tint_rgb[0] = 256; }],
    ['non-numeric tint', s => { s.ambient_tint_rgb[2] = '104'; }],
    ['invalid alpha', s => { s.ambient_alpha = -1; }],
    ['missing band', s => { s.bands_px_offset_and_cutout_opacity.pop(); }],
    ['malformed band', s => { s.bands_px_offset_and_cutout_opacity[0] = [12]; }],
    ['negative arc offset', s => { s.bands_px_offset_and_cutout_opacity[0][0] = -100; }],
    ['invalid band opacity', s => { s.bands_px_offset_and_cutout_opacity[1][1] = 2; }],
    ['incorrect band order', s => { s.bands_px_offset_and_cutout_opacity.reverse(); }],
  ])('rejects %s in pool metadata', async (_defect, mutate) => {
    mockAssets('pool-edge.json', mutate);
    expect(await loadPoolEdge()).toBeNull();
  });
});
