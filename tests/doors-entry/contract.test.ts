/**
 * #47 Arete ruling 7436782425 / Argus scheduling 7436912869.
 * All times seconds; native 320x180 coordinates; exactly 1/60 s per tick.
 * Proposed API (names are test seams, not additional design decisions):
 *   Player.entryGraceRemaining: number; Player.hitGraceRemaining: number
 *   stepPlayer ages both; standalone createPlayer starts with neither active.
 *   Runtime arms entryGraceRemaining after the paused transition; set it in
 *   unit fixtures to exercise the same combat path without a DOM.
 *   Existing createArena/findArenaExit, applyHit/applyOilEvent, stepEnemies,
 *   collectPollen and getDewleechGlow retain their contracts.
 * Unspecified: exact east-wall inset/entry tolerance, deterministic nudge
 * direction/algorithm, grace expiry sub-tick ordering, shield-absorbed hit
 * starting grace, fade input buffering, initial run fade, and whether entry
 * grace covers continuous drains. No art/color/flicker cadence is mandated.
 * See e2e/doors-entry.spec.ts for the renderer and runtime observation seam.
 */
import { describe, expect, it } from 'vitest';
import { createArena, findArenaExit } from '../../src/arena';
import { applyHit, applyOilEvent, type OilSource } from '../../src/combat';
import { collectPollen, createEnemy, getDewleechGlow, stepEnemies, stepSporeClouds, type EnemyState } from '../../src/enemies';
import { effectiveLightRadius } from '../../src/lighting';
import { createPlayer, DASH_IFRAME_SECONDS, stepPlayer, type Player } from '../../src/player';
import { getRelicState } from '../../src/relics';
import { generateRun, type EnemySpawn, type Room } from '../../src/run';
import { createWarden, stepWarden, WARDEN_TUNING } from '../../src/warden';

const DT = 1 / 60;
const ENTRY = { x: 40, y: 90 };
const ENTRY_CLEARANCE = 56;
const DOOR_CLEARANCE = 24;
const HIT_GRACE_TICKS = 24;
const ENTRY_GRACE_TICKS = 36;
const RECOVERY_TICKS = 36;
const EAST_WALL_MIN_X = 270; // existing east-wall inset; exact final x is up to Arete
type GracePlayer = Player & { entryGraceRemaining: number; hitGraceRemaining: number };
function player(): GracePlayer { return createPlayer(160, 90) as GracePlayer; }
function tick(p: Player, n = 1, state?: EnemyState) {
  for (let i = 0; i < n; i++) {
    stepPlayer(p, { moveX: 0, moveY: 0 }, DT);
    if (state) stepEnemies(p, state, DT);
  }
}
function room(enemies: EnemySpawn[] = []): Room {
  return { id: 'doors-fixture', type: 'combat', exits: ['a', 'b', 'c'], entries: [], enemies, shrineOffers: [], dewdrops: [] };
}
const distance = (a: {x:number;y:number}, b: {x:number;y:number}) => Math.hypot(a.x-b.x,a.y-b.y);

describe('doors and deterministic entry exclusion', () => {
  it('stacks three open east-side doors with 16px inclusive triggers, even with live enemies', () => {
    const arena = createArena(room([{ kind: 'stinger', x: .5, y: .5 }]));
    const exits = [...arena.exits].sort((a,b) => a.y-b.y);
    expect(exits).toHaveLength(3);
    expect(arena.enemies).toHaveLength(1);
    for (const [i, exit] of exits.entries()) {
      expect(exit.x).toBeGreaterThanOrEqual(EAST_WALL_MIN_X);
      expect(exit.x).toBe(exits[0].x);
      expect(exit.radius).toBe(16);
      if (i) expect(exit.y - exits[i-1].y).toBeGreaterThanOrEqual(40);
      expect(findArenaExit(createPlayer(exit.x-16, exit.y), arena)).toEqual(exit);
      expect(findArenaExit(createPlayer(exit.x-16.01, exit.y), arena)).toBeNull();
    }
  });

  it('nudges deliberately invalid spawns without moving safe spawns or mutating the room', () => {
    const doors = createArena(room()).exits;
    const spawns: EnemySpawn[] = [
      {kind:'stinger', x: ENTRY.x/320, y: ENTRY.y/180},
      ...doors.map(d => ({kind:'sporeling' as const,x:d.x/320,y:d.y/180})),
      {kind:'dewleech', x:.5,y:.5},
    ];
    const fixture = room(spawns);
    const original = structuredClone(fixture);
    const arena = createArena(fixture);
    expect(arena.enemies.map(e => e.kind)).toEqual(spawns.map(e => e.kind));
    for (const enemy of arena.enemies) {
      expect(distance(enemy, ENTRY)).toBeGreaterThanOrEqual(ENTRY_CLEARANCE);
      for (const door of arena.exits) expect(distance(enemy,door)).toBeGreaterThanOrEqual(DOOR_CLEARANCE);
      expect(enemy.x).toBeGreaterThanOrEqual(0);
      expect(enemy.x).toBeLessThanOrEqual(320);
      expect(enemy.y).toBeGreaterThanOrEqual(0);
      expect(enemy.y).toBeLessThanOrEqual(180);
    }
    expect(arena.enemies.at(-1)).toMatchObject({x:160,y:90});
    expect(createArena(fixture)).toEqual(arena);
    expect(fixture).toEqual(original);
  });

  it('keeps every seeded floor safe and replay-identical', () => {
    for (const seed of ['47-a','47-b','47-c','47-d']) {
      const a = generateRun(seed).floors.flatMap(f => f.rooms).map(createArena);
      const b = generateRun(seed).floors.flatMap(f => f.rooms).map(createArena);
      expect(a).toEqual(b);
      for (const arena of a) for (const enemy of arena.enemies) {
        expect(distance(enemy,ENTRY)).toBeGreaterThanOrEqual(56);
        for (const door of arena.exits) expect(distance(enemy,door)).toBeGreaterThanOrEqual(24);
      }
    }
  });
});

describe('Stinger recovery independent of whether a lunge hits', () => {
  it.each(['hit','miss','dash'] as const)('waits 0.6s after a %s lunge resolves', scenario => {
    const p = player();
    const enemy = createEnemy('stinger', p.x, p.y);
    const state: EnemyState = { enemies:[enemy], pollen:[], sporeClouds:[] };
    tick(p,1,state);
    expect(enemy.telegraph?.kind).toBe('lunge');
    if (scenario === 'miss') p.x += 80;
    for (let i=0;i<60 && enemy.telegraph;i++) {
      if (scenario === 'dash' && enemy.telegraph.remaining <= DT + 1e-9 && p.dashRemaining === 0) {
        stepPlayer(p,{moveX:1,moveY:0,dash:true},DT);
        stepEnemies(p,state,DT);
      } else tick(p,1,state);
    }
    expect(enemy.telegraph).toBeNull();
    expect(p.oil).toBe(scenario === 'hit' ? 88 : 100);
    p.x = enemy.x; p.y = enemy.y; p.dashRemaining = 0;
    for (let i=0;i<RECOVERY_TICKS-1;i++) {
      tick(p,1,state);
      expect(enemy.telegraph).toBeNull();
    }
    // Allow one tick of boundary ordering, but not an extra windup delay.
    tick(p,2,state);
    expect(enemy.telegraph?.kind).toBe('lunge');
  });
});

const discrete = [
  ['enemy-contact',12], ['enemy-projectile',12], ['boss-hit',15], ['sporeling-burst',10],
] as const satisfies readonly [OilSource,number][];
describe('discrete hit grace', () => {
  it.each(discrete)('%s arms 0.4s shared immunity, then another hit is accepted', (source, damage) => {
    const p = player();
    applyOilEvent(p, source);
    expect(p.oil).toBe(100-damage);
    expect(p.hitGraceRemaining).toBeCloseTo(.4);
    for (const [other] of discrete) applyOilEvent(p,other);
    expect(p.oil).toBe(100-damage);
    tick(p,HIT_GRACE_TICKS-1);
    applyOilEvent(p,source);
    expect(p.oil).toBe(100-damage);
    tick(p,2);
    applyOilEvent(p,source);
    expect(p.oil).toBe(100-2*damage);
  });

  it('two resolving Stingers on the same tick drain only once', () => {
    const p = player();
    const enemies = [createEnemy('stinger',p.x,p.y),createEnemy('stinger',p.x,p.y)];
    const state = {enemies,pollen:[],sporeClouds:[]};
    tick(p,1,state);
    expect(enemies.every(e=>e.telegraph?.kind==='lunge')).toBe(true);
    for(let i=0;i<60 && enemies.some(e=>e.telegraph);i++) tick(p,1,state);
    expect(enemies.every(e=>e.telegraph===null)).toBe(true);
    expect(p.oil).toBe(88);
  });

  it('does not suppress thorns, latch or spore cloud drain or add Glass Wick damage to them', () => {
    const p = player(); p.relics=['glass-wick'];
    applyOilEvent(p,'enemy-contact');
    expect(p.oil).toBe(84);
    applyOilEvent(p,'thorns');
    expect(p.oil).toBe(76);
    const leech = createEnemy('dewleech',p.x,p.y); leech.latched=true;
    const state: EnemyState={enemies:[leech],pollen:[],sporeClouds:[{kind:'sporeling',x:p.x,y:p.y,lifetimeRemaining:1,drain:4}]};
    for(let i=0;i<12;i++) {tick(p,1,state); stepSporeClouds(p,state.sporeClouds,DT);}
    expect(p.oil).toBeCloseTo(76-7*12*DT);
    applyOilEvent(p,'boss-hit');
    expect(p.oil).toBeCloseTo(76-7*12*DT);
  });

  it('swallows a real Sporeling burst during a previous hit grace, but creates its draining cloud', () => {
    const p=player();
    applyOilEvent(p,'enemy-contact');
    const spore=createEnemy('sporeling',p.x,p.y);
    spore.health=0;
    spore.telegraph={kind:'swell',remaining:DT};
    const state:EnemyState={enemies:[spore],pollen:[],sporeClouds:[]};
    tick(p,1,state);
    expect(state.enemies).toHaveLength(0);
    expect(state.sporeClouds).toHaveLength(1);
    expect(p.oil).toBe(88);
    stepSporeClouds(p,state.sporeClouds,DT);
    expect(p.oil).toBeCloseTo(88-state.sporeClouds[0].drain*DT);
  });

  it('does not block continuous Warden cloud exposure during boss-hit grace', () => {
    const p=player(); p.oil=35;
    const warden=createWarden(200,90);
    applyOilEvent(p,'boss-hit');
    expect(p.oil).toBe(20);
    expect(p.hitGraceRemaining).toBeCloseTo(.4);
    warden.sporeClouds.push({kind:'boss-volley',x:p.x,y:p.y,lifetimeRemaining:1,drain:WARDEN_TUNING.cloudDrainPerSecond});
    for(let i=0;i<12;i++) {tick(p);stepWarden(p,warden,DT);}
    expect(p.oil).toBeCloseTo(20-WARDEN_TUNING.cloudDrainPerSecond*12*DT);
  });

  it('entry grace swallows every discrete hit for 0.6s without consuming Shield or Glass Wick drain', () => {
    const p=player(); p.relics=['glass-wick','petal-shield'];
    p.entryGraceRemaining=.6;
    for(const [source] of discrete) applyOilEvent(p,source);
    tick(p,ENTRY_GRACE_TICKS-1);
    applyHit(p,12);
    expect(p.oil).toBe(100);
    expect(getRelicState(p).petalShieldUsed).toBe(false);
    tick(p,2);
    applyHit(p,12);
    expect(getRelicState(p).petalShieldUsed).toBe(true);
    expect(p.oil).toBe(100);
  });

  it('hit grace and dash independently swallow hits without extra drain or consuming an unused shield', () => {
    expect(DASH_IFRAME_SECONDS).toBe(.18); // unchanged pre-#47 dash i-frames
    const p=player(); p.relics=['glass-wick'];
    applyHit(p,12);
    expect(p.oil).toBe(84);
    p.relics=['glass-wick','petal-shield']; // isolate unused charge during existing grace
    applyHit(p,12);
    expect(p.oil).toBe(84);
    expect(getRelicState(p).petalShieldUsed).toBe(false);
    tick(p,25);
    stepPlayer(p,{moveX:1,moveY:0,dash:true},DT);
    applyHit(p,12);
    expect(p.oil).toBe(84);
    expect(getRelicState(p).petalShieldUsed).toBe(false);
    tick(p,Math.ceil(DASH_IFRAME_SECONDS/DT));
    applyHit(p,12);
    expect(getRelicState(p).petalShieldUsed).toBe(true);
  });
});

describe('Dewleech glow is visual only', () => {
  it.each([false,true])('preserves inside/outside pollen and Lurewing thresholds (latched=%s)', latched => {
    const p=player(); p.oil=20;
    const radius=effectiveLightRadius(p.oil,[]);
    const leech=createEnemy('dewleech',p.x,p.y); leech.latched=latched;
    const inside=createEnemy('lurewing',p.x+radius-1,p.y);
    const outside=createEnemy('lurewing',p.x+radius+1,p.y);
    const outerMote={x:outside.x,y:outside.y};
    const state={enemies:[leech,inside,outside],pollen:[{x:inside.x,y:inside.y},outerMote],sporeClouds:[]};
    expect(getDewleechGlow(p,state)!==null).toBe(latched);
    tick(p,1,state);
    expect(inside.lurewingPhase).toBe('waking');
    expect(outside.lurewingPhase).toBe('dormant');
    const oil=p.oil;
    collectPollen(p,state.pollen);
    expect(state.pollen).toEqual([outerMote]);
    expect(p.oil).toBeCloseTo(oil+4);
  });
});
