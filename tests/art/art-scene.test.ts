import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { ArtScene } from '../../src/art-scene';
import type { Art } from '../../src/art';
import { createArena, stepArena, swingArena } from '../../src/arena';
import { createEnemy } from '../../src/enemies';
import { createPlayer } from '../../src/player';
import { generateRun } from '../../src/run';

function context() {
  return {
    canvas: { width: 320, height: 180 },
    drawImage: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn(),
    save: vi.fn(), restore: vi.fn(), translate: vi.fn(), rotate: vi.fn(), scale: vi.fn(),
  } as unknown as CanvasRenderingContext2D;
}

function fixture() {
  const art = Object.fromEntries(readdirSync('public/art').filter(p => p.endsWith('.json') && p !== 'pool-edge.json')
    .map(p => {
      const name = p.slice(0, -5);
      return [name, { spec: JSON.parse(readFileSync('public/art/' + p, 'utf8')), albedo: name, glow: name + '-glow' }];
    })) as unknown as Art;
  const ctx = context();
  const scene = new ArtScene(ctx, art);
  const player = createPlayer(40, 90);
  const draws = (name: string) => vi.mocked(ctx.drawImage).mock.calls.filter(call => call[0] === name as unknown);
  return { art, ctx, scene, player, draws };
}

afterEach(() => vi.unstubAllGlobals());

describe('art scene timing', () => {
  it('renders a new spore cloud on the same tick as the death sprite, before its first drain', () => {
    const { scene, player, draws } = fixture();
    const world = generateRun('art-cloud-test');
    const room = world.floors[0].rooms.find(r => r.id === world.floors[0].startRoomId)!;
    const arena = createArena(room);
    const enemy = createEnemy('sporeling', player.x + 12, player.y);
    enemy.health = 10;
    arena.enemies = [enemy];
    arena.pollen = [];
    arena.dewdrops = [];
    const oil = player.oil;
    // Entry grace isolates continuous drain from the discrete initial burst.
    player.entryGraceRemaining = 0.6;
    swingArena(player, arena);
    const dt = 1 / 60;
    let now = 0;
    while (arena.enemies.length && now < 1) {
      stepArena(player, arena, dt);
      now += dt;
      scene.step(now, player, player, arena.enemies, [enemy]);
    }
    expect(arena.enemies).toHaveLength(0);
    expect(arena.sporeClouds).toHaveLength(1);
    expect(player.oil).toBe(oil);
    scene.arena(arena, world, 0, room, false, player, now);
    expect(draws('spore-cloud')).toHaveLength(1);
    expect(draws('sporeling')).toHaveLength(1);
    scene.glow(player, now, 68, false);
    expect(draws('spore-cloud-glow')).toHaveLength(1);
    stepArena(player, arena, 1 / 60);
    expect(player.oil).toBeLessThan(oil);
  });

  it.each(['swing', 'flare'] as const)('suppressed %s retrigger keeps the original action frame and FX timing', row => {
    const { scene, player, art, draws, ctx } = fixture();
    const start = 1;
    const cue = row === 'swing' ? 2 / 15 : 0;
    scene.trigger(row, start, player);
    scene.trigger(row, start + 0.05, player);
    const now = start + (row === 'swing' ? cue : 0.17);
    scene.step(now, player, player, [], []);
    scene.player(player, now, false, null);
    const animation = art['moth-knight'].spec.animations[row];
    const [w, h] = art['moth-knight'].spec.cell;
    expect(draws('moth-knight')[0].slice(1, 3)).toEqual([2 * w, animation.row * h]);
    scene.glow(player, now, 68, false);
    expect(draws('moth-fx-glow')).toHaveLength(1);
    const fxFrame = row === 'swing' ? 0 : 2;
    expect(draws('moth-fx-glow')[0][1]).toBe(fxFrame * art['moth-fx'].spec.cell[0]);
    vi.mocked(ctx.drawImage).mockClear();
    scene.player(player, start + animation.frames / animation.fps + 0.01, false, null);
    expect(draws('moth-knight')[0][2]).toBe(art['moth-knight'].spec.animations.idle.row * h);
  });

  it.each(['move', 'turn', 'dash'] as const)('drops the pending swing arc after a %s before its cue', change => {
    const { scene, player, draws } = fixture();
    scene.trigger('swing', 1, player);
    if (change === 'move') player.x += 1;
    if (change === 'turn') { player.facingX = 0; player.facingY = 1; }
    if (change === 'dash') scene.trigger('dash', 1.05, player);
    scene.step(1.05, player, player, [], []);
    // Even returning to the old pose before the cue must not revive the arc.
    player.x = 40; player.facingX = 1; player.facingY = 0;
    scene.step(1.15, player, player, [], []);
    scene.glow(player, 1.15, 68, false);
    expect(draws('moth-fx-glow')).toHaveLength(0);
  });

  it('pre-renders static tiles only once until room reset', () => {
    const { scene, ctx, art } = fixture();
    const offscreen = context();
    const layer = { getContext: () => offscreen };
    const createElement = vi.fn(() => layer);
    vi.stubGlobal('document', { createElement });
    scene.floor();
    const [w, h] = art['floor-tiles'].spec.cell;
    const tiles = Math.ceil(ctx.canvas.width / w) * Math.ceil(ctx.canvas.height / h);
    expect(offscreen.drawImage).toHaveBeenCalledTimes(tiles);
    scene.floor();
    expect(offscreen.drawImage).toHaveBeenCalledTimes(tiles);
    expect(createElement).toHaveBeenCalledTimes(1);
    expect(ctx.drawImage).toHaveBeenCalledTimes(2);
    scene.reset();
    scene.floor();
    expect(createElement).toHaveBeenCalledTimes(2);
    expect(offscreen.drawImage).toHaveBeenCalledTimes(2 * tiles);
  });
});
