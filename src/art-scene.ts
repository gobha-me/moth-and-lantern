import { animationFrame, drawSprite, flameRow, type Art, type SheetName, type Sprite } from './art';
import { resolveRoomExit, type Arena } from './arena';
import type { Enemy } from './enemies';
import type { Player } from './player';
import type { Room, Run } from './run';
import type { Point } from './relics';
import { NIGHTCLOAK_PICKUP_MULTIPLIER, swingReachMultiplier } from './relics';

type Action = 'swing' | 'flare' | 'dash';
const FX_INTERVAL = 1 / 3;
const INTERIOR_TILES = ['floor_a', 'floor_b', 'floor_c', 'floor_knot', 'floor_crack'];

// Visual state is aged on simulation ticks; removed enemies are retained only
// here, so art never delays pollen, cloud damage, or room progression.
export class ArtScene {
  private glows: Sprite[] = [];
  private action: { row: Action; start: number } | null = null;
  private effects: { row: string; start: number; angle: number; scale: number; x: number; y: number; pending: boolean }[] = [];
  private floorLayer: HTMLCanvasElement | null = null;
  private lastFx = -Infinity;
  private moving = false;
  private enemyVisuals = new WeakMap<Enemy, { row: string; since: number; health: number; hitUntil: number; lastHit: number }>();
  private deaths: { enemy: Enemy; since: number }[] = [];
  constructor(private ctx: CanvasRenderingContext2D, readonly art: Art) {}

  reset() {
    this.action = null;
    this.effects = [];
    this.lastFx = -Infinity;
    this.deaths = [];
    this.enemyVisuals = new WeakMap();
    this.moving = false;
    this.floorLayer = null;
  }

  trigger(row: Action, now: number, player: Player) {
    if (row === 'dash') {
      this.action = { row, start: now };
      this.effects = this.effects.filter(effect => !effect.pending);
      return;
    }
    // public/art/moth-fx.json: swing arc starts on moth swing frame 2, flare on 0.
    const start = now + (row === 'swing' ? 2 / this.art['moth-knight'].spec.animations.swing.fps : 0);
    if (start - this.lastFx < FX_INTERVAL - 1e-9) return;
    this.action = { row, start: now };
    this.effects = this.effects.filter(effect => !effect.pending);
    this.lastFx = start;
    this.effects.push({ row: row === 'swing' ? 'swing_arc' : 'flare_burst', start,
      x: player.x, y: player.y, pending: row === 'swing',
      angle: Math.atan2(player.facingY, player.facingX),
      scale: row === 'swing' ? swingReachMultiplier(player.relics ?? []) : 1 });
  }

  step(now: number, player: Player, before: Point, enemies: readonly Enemy[], previous: readonly Enemy[]) {
    this.moving = player.x !== before.x || player.y !== before.y;
    for (const enemy of previous) {
      if (!enemies.includes(enemy) && enemy.health <= 0) this.deaths.push({ enemy: { ...enemy }, since: now });
    }
    for (const enemy of enemies) {
      const row = this.enemyRow(enemy, player);
      const state = this.enemyVisuals.get(enemy);
      if (!state) {
        this.enemyVisuals.set(enemy, { row, since: now, health: enemy.health, hitUntil: -Infinity, lastHit: -Infinity });
      } else {
        if (state.row !== row) {
          state.row = row;
          state.since = now;
        }
        if (enemy.health < state.health && now - state.lastHit >= FX_INTERVAL) {
          state.lastHit = now;
          state.hitUntil = now + 0.1;
        }
        state.health = enemy.health;
      }
    }
    this.deaths = this.deaths.filter(({ enemy, since }) => now - since < this.duration(enemy.kind, 'death'));
    this.effects = this.effects.filter(effect => {
      if (effect.pending) {
        // An arc belongs to the position and facing that actually swung.
        // If the player moves/turns before the cue, omit the arc rather than
        // replaying it at their new location (or inventing a later hit).
        if (player.x !== effect.x || player.y !== effect.y ||
            Math.atan2(player.facingY, player.facingX) !== effect.angle) return false;
        if (now >= effect.start) effect.pending = false;
      }
      return now - effect.start < this.duration('moth-fx', effect.row);
    });
  }

  private duration(name: SheetName, row: string) {
    const animation = this.art[name].spec.animations[row];
    return animation.frames / animation.fps;
  }

  private sprite(name: SheetName, row: string, point: Point, seconds: number, west = false, frame?: number, angle?: number, glowOnly = false, scale = 1) {
    const sprite: Sprite = { name, row, x: point.x, y: point.y, west, angle, scale,
      frame: frame ?? animationFrame(this.art[name].spec.animations[row], seconds) };
    if (!glowOnly) drawSprite(this.ctx, this.art, 'albedo', sprite);
    this.glows.push(sprite);
  }

  // public/art/floor-tiles.json: tile names and native dimensions.
  floor() {
    this.glows = [];
    if (!this.floorLayer) {
      const layer = document.createElement('canvas');
      layer.width = this.ctx.canvas.width;
      layer.height = this.ctx.canvas.height;
      const ctx = layer.getContext('2d')!;
      const { cell: [w, h], animations } = this.art['floor-tiles'].spec;
      const names = animations.tiles.names!;
      const rows = Math.ceil(layer.height / h);
      const sprite: Sprite = { name: 'floor-tiles', row: 'tiles', frame: 0, x: 0, y: 0 };
      for (let row = 0; row < rows; row++) for (let col = 0; col * w < layer.width; col++) {
        const tile = row === 0 ? 'wall_top' : row === rows - 1 ? 'wall_bottom'
          : row === 1 ? 'lip_top' : row === rows - 2 ? 'lip_bottom'
          : INTERIOR_TILES[(row * 7 + col * 3) % INTERIOR_TILES.length];
        sprite.frame = names.indexOf(tile);
        sprite.x = col * w;
        sprite.y = row * h;
        drawSprite(ctx, this.art, 'albedo', sprite);
      }
      this.floorLayer = layer;
    }
    this.ctx.drawImage(this.floorLayer, 0, 0);
  }

  // public/art/stinger.json, sporeling.json, lurewing.json, dewleech.json.
  private enemyRow(enemy: Enemy, player: Player): string {
    if (enemy.telegraph) return enemy.telegraph.kind === 'lunge' ? 'windup' : enemy.telegraph.kind;
    if (enemy.kind === 'dewleech' && enemy.latched) return 'latched';
    if (enemy.kind === 'lurewing') return enemy.lurewingPhase === 'dormant' ? 'sleep'
      : enemy.lurewingPhase === 'diving' ? 'dive' : 'hover';
    if (enemy.kind === 'stinger' && enemy.recoveryRemaining) return 'recover';
    return enemy.staggerRemaining > 0 || Math.hypot(player.x - enemy.x, player.y - enemy.y) < 1 ? 'idle' : 'move';
  }

  // public/art/door.json (glyphs already inside), shrine.json, pickups.json, spore-cloud.json.
  arena(arena: Arena, world: Run, floorIndex: number, room: Room, shrineUsed: boolean, player: Player, now: number) {
    for (const exit of arena.exits) {
      const dest = resolveRoomExit(world, floorIndex, room.id, exit.destinationRoomId);
      this.sprite('door', dest?.kind === 'room' ? dest.room.type : 'combat', exit, now);
    }
    if (room.type === 'shrine') this.sprite('shrine', shrineUsed ? 'used' : 'open',
      { x: this.ctx.canvas.width / 2, y: this.ctx.canvas.height / 2 }, now);
    for (const cloud of arena.sporeClouds) {
      // The hazard is visible from its first simulation tick, even while
      // the Sporeling's death sprite still overlaps it.
      this.sprite('spore-cloud', 'cloud', cloud, now);
    }
    for (const drop of arena.dewdrops) this.sprite('pickups', 'dewdrop', drop, now);
    for (const mote of arena.pollen) this.sprite('pickups', 'pollen', mote, now);
    for (const enemy of arena.enemies) {
      if (!enemy.latched) this.enemy(enemy, player, now);
    }
    for (const { enemy, since } of this.deaths) this.sprite(enemy.kind, 'death', enemy, now - since, enemy.x > player.x);
  }

  private enemy(enemy: Enemy, player: Player, now: number) {
    const state = this.enemyVisuals.get(enemy);
    let row = this.enemyRow(enemy, player);
    let elapsed = state?.row === row ? now - state.since : 0;
    if (row === 'recover' && state && elapsed < this.duration('stinger', 'lunge')) row = 'lunge';
    if (state && now < state.hitUntil && !enemy.telegraph && !enemy.latched) {
      row = 'hit';
      elapsed = 0;
    }
    if (enemy.latched) {
      const [dx, dy] = this.art.dewleech.spec.animations.latched.latch_offset!;
      this.sprite('dewleech', 'latched', { x: player.x + dx, y: player.y + dy }, elapsed, player.facingX < 0);
    } else this.sprite(enemy.kind, row, enemy, elapsed, enemy.x > player.x);
  }

  // public/art/moth-knight.json, moth-knight-ghost.json, lantern.json.
  player(player: Player, now: number, ghost: boolean, deathSeconds: number | null) {
    const name = ghost ? 'moth-knight-ghost' : 'moth-knight';
    let row = this.moving ? 'run' : 'idle';
    let elapsed = ghost ? 0 : now;
    if (deathSeconds !== null) {
      row = 'death';
      elapsed = deathSeconds;
    } else if (this.action && now - this.action.start < this.duration(name, this.action.row)) {
      row = this.action.row;
      elapsed = now - this.action.start;
    }
    const animation = this.art[name].spec.animations[row];
    const frame = animationFrame(animation, elapsed);
    const west = player.facingX < 0;
    const sign = west ? -1 : 1;
    const [lx, ly] = animation.lantern![frame];
    const [hx, hy] = animation.hand!;
    const lantern = { x: player.x + sign * lx, y: player.y + ly };
    this.sprite(name, row, player, elapsed, west, frame);
    this.ctx.strokeStyle = '#6A5038';
    this.ctx.lineWidth = 1;
    this.ctx.beginPath();
    this.ctx.moveTo(Math.round(player.x + sign * hx) + 0.5, Math.round(player.y + hy) + 0.5);
    this.ctx.lineTo(Math.round(lantern.x) + 0.5, Math.round(lantern.y - 3) + 0.5);
    this.ctx.stroke();
    this.sprite('lantern', deathSeconds === null ? flameRow(player.oil) : 'gutter', lantern,
      deathSeconds ?? now, west);
  }

  latched(arena: Arena, player: Player, now: number) {
    for (const enemy of arena.enemies) if (enemy.latched && enemy.health > 0) this.enemy(enemy, player, now);
  }

  // public/art/nightcloak-ring.json, dewleech-glow-cutout.json, moth-fx.json.
  glow(player: Player, now: number, radius: number, borrowed: boolean) {
    if (borrowed) this.sprite('dewleech-glow-cutout', 'cutout', player, 0, false, 0, undefined, true);
    if (player.relics?.includes('nightcloak')) {
      const frames = this.art['nightcloak-ring'].spec.animations.ring.frames;
      const frame = Math.max(0, Math.min(frames - 1, Math.round(radius * NIGHTCLOAK_PICKUP_MULTIPLIER) - 16));
      this.sprite('nightcloak-ring', 'ring', player, 0, false, frame, undefined, true);
    }
    for (const effect of this.effects) {
      const elapsed = now - effect.start;
      if (!effect.pending && elapsed >= 0 && elapsed < this.duration('moth-fx', effect.row)) {
        this.sprite('moth-fx', effect.row, effect, elapsed, false, undefined, effect.angle, true, effect.scale);
      }
    }
    this.ctx.save();
    this.ctx.globalCompositeOperation = 'screen';
    for (const sprite of this.glows) drawSprite(this.ctx, this.art, 'glow', sprite);
    this.ctx.restore();
  }
}
