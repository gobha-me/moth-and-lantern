/**
 * #47 runtime contract, VITE_TEST_HOOKS=1.
 * New gated read-only observation seam:
 * window.__ml.getRoomFeedback(): null | {
 *   fadeRemaining: number; entryGraceRemaining: number; hitGraceRemaining: number;
 *   simulationTicks: number; // monotonically counts actual fixed game updates, NOT fade ticks
 *   playerFlickering: boolean; // legacy name: steady grace ghost active
 *   dewleechGlowDrawn: boolean; // actual last rendered frame included the latched glow, not just latch state
 *   floorsCleared: number; // shrines reached, Warden arrival = 3
 * };
 * Snapshot is detached/read-only. All durations in seconds. No hook advances
 * the clock or changes invulnerability. Reuse getArenaState, getOil, getRun,
 * getLightRadius and arrangeRelicTestEncounter from earlier integration tests.
 * The existing arrangement fixture bypasses spawn exclusion intentionally.
 * Production without debug has no __ml or Exit N buttons; VITE_TEST_HOOKS=1
 * enables both; ?debug=1 enables exit buttons (not a requirement to expose
 * mutation fixtures; retain the existing production __ml gate). Debug traversal may swap immediately but must still
 * pause sim for 12 ticks then grant 36 ticks grace. Art is Sienna's.
 * Ambiguities for Arete: exact west entry tolerance (ENTRY_TOLERANCE below
 * is a proposed test tolerance), east-wall inset, fade style, input buffering
 * during fade, initial run fade/grace, grace vs continuous exposure on entry,
 * whether a shield-absorbed hit arms grace, and whether debug query should
 * also expose read-only hooks (existing production gate is retained for now). Tests do not select those
 * policies. #53's shrine-choice lock takes precedence over open combat doors.
 */
import { expect, test, type Page } from '@playwright/test';
import { generateRun, type Floor, type Room } from '../src/run';
import type { Arena } from '../src/arena';
import type { Player } from '../src/player';
import { effectiveLightRadius } from '../src/lighting';
import { STINGER_TUNING } from '../src/enemies';
import { installMothDrawProbe } from './art-probe';

type Feedback = {
  fadeRemaining:number; entryGraceRemaining:number; hitGraceRemaining:number;
  simulationTicks:number; playerFlickering:boolean; dewleechGlowDrawn:boolean; floorsCleared:number;
};
type RoomState = Arena & {kind:'room';floorIndex:number;player:Pick<Player,'x'|'y'|'facingX'|'facingY'>};
type Hook = {getRoomFeedback(): Feedback|null;getArenaState(): RoomState|{kind:'warden'}|null;
  getOil():number;getLightRadius():number;arrangeRelicTestEncounter(fixture: {
    enemies:{kind:'stinger'|'dewleech'|'lurewing';x:number;y:number}[];
    pollen:{x:number;y:number}[];dewdrops?: {x:number;y:number}[];
  }):void};
const FRAME_MS=1000/60;
const ENTRY_TOLERANCE=2; // proposed tolerance, not an additional tuning ruling
const elapsed=new WeakMap<Page,number>();
async function tick(page:Page,n=1) {
  const before=elapsed.get(page)??0; elapsed.set(page,before+n);
  await page.clock.runFor(Math.ceil((before+n)*FRAME_MS)-Math.ceil(before*FRAME_MS));
}
async function start(page:Page,seed='int44-128') {
  const time=new Date();
  await page.clock.install({time});
  await page.clock.pauseAt(new Date(time.getTime()+1000));
  await page.goto('/');
  await page.getByTestId('seed-input').fill(seed);
  await page.getByTestId('start-run').click();
  return generateRun(seed);
}
const state=(page:Page)=>page.evaluate(()=>(window as unknown as {__ml:Hook}).__ml.getArenaState());
async function room(page:Page) {
  const s=await state(page); if(s?.kind!=='room') throw Error('Expected room'); return s;
}
const oil=(page:Page)=>page.evaluate(()=>(window as unknown as {__ml:Hook}).__ml.getOil());
const radius=(page:Page)=>page.evaluate(()=>(window as unknown as {__ml:Hook}).__ml.getLightRadius());
async function feedback(page:Page) {
  const f=await page.evaluate(()=>{
    const h=(window as unknown as {__ml:Hook}).__ml;
    if(typeof h?.getRoomFeedback!=='function') throw Error('Missing #47 read-only getRoomFeedback hook');
    return h.getRoomFeedback();
  });
  if(!f) throw Error('Expected active run feedback');
  return f;
}
async function until(page:Page,condition:()=>Promise<boolean>,limit:number) {
  for(let i=0;i<=limit;i++) { if(await condition()) return; if(i<limit) await tick(page); }
  throw Error('Condition did not become true within '+limit+' frames');
}
async function endFade(page:Page) {
  await until(page,async()=>(await feedback(page)).fadeRemaining===0,15);
}
async function arrange(page:Page,fixture:Parameters<Hook['arrangeRelicTestEncounter']>[0]) {
  await page.evaluate(f=>(window as unknown as {__ml:Hook}).__ml.arrangeRelicTestEncounter(f),fixture);
}
async function exit(page:Page,index=0) {
  await page.getByRole('button',{name:'Exit '+(index+1),exact:true}).click();
  await endFade(page);
}
function assertEntry(s:RoomState) {
  expect(Math.abs(s.player.x-40)).toBeLessThanOrEqual(ENTRY_TOLERANCE);
  expect(Math.abs(s.player.y-90)).toBeLessThanOrEqual(ENTRY_TOLERANCE);
  expect(s.player).toMatchObject({facingX:1,facingY:0});
}
const dist=(a:{x:number;y:number},b:{x:number;y:number})=>Math.hypot(a.x-b.x,a.y-b.y);

test('walk and dash through an open east door with enemies alive; fade pauses sim then entry grants steady ghost',async({page})=>{
  await start(page);
  await endFade(page);
  const initial=await room(page); assertEntry(initial);
  expect(initial.enemies.length).toBeGreaterThan(0);
  const door=initial.exits[0];
  expect(door.radius).toBe(16);
  expect(door.x).toBeGreaterThanOrEqual(270); // existing wall inset; no exact x requirement
  // Graze the enlarged trigger at a 14px lateral offset: the old 12px
  // trigger would miss this real eastward dash even without tunneling.
  const targetY=door.y+14;
  await page.locator('#game-canvas').focus();
  for(let i=0;i<220;i++) {
    const s=await room(page); const dy=targetY-s.player.y,dx=door.x-s.player.x;
    if(Math.abs(dy)<=1 && dx<=31) break;
    const key=Math.abs(dy)>1?(dy>0?'ArrowDown':'ArrowUp'):'ArrowRight';
    await page.keyboard.down(key);
    try {await tick(page,Math.abs(dy)>8||dx>50?5:1);} finally {await page.keyboard.up(key);}
  }
  const before=await room(page);
  expect(before.roomId).toBe(initial.roomId);
  expect(before.enemies.length).toBeGreaterThan(0);
  expect(dist(before.player,door)).toBeGreaterThan(16);
  expect(dist(before.player,door)).toBeLessThanOrEqual(35);
  expect(Math.abs(before.player.y-door.y)).toBeGreaterThan(12);
  expect(Math.abs(before.player.y-door.y)).toBeLessThan(16);
  await page.keyboard.down('ArrowRight');
  await page.keyboard.press('ShiftLeft');
  try {await until(page,async()=>(await feedback(page)).fadeRemaining>0,12);}
  finally {await page.keyboard.up('ArrowRight');}
  const fading=await feedback(page);
  expect(fading.fadeRemaining).toBeGreaterThanOrEqual(11/60-1e-8);
  expect(fading.fadeRemaining).toBeLessThanOrEqual(.2+1e-8);
  const frozen=await state(page),frozenOil=await oil(page);
  await tick(page,9);
  expect((await feedback(page)).fadeRemaining).toBeGreaterThan(0);
  expect((await feedback(page)).simulationTicks).toBe(fading.simulationTicks);
  expect(await state(page)).toEqual(frozen);
  expect(await oil(page)).toBe(frozenOil);
  await endFade(page);
  const entered=await room(page); expect(entered.roomId).toBe(door.destinationRoomId); assertEntry(entered);
  const grace=await feedback(page);
  expect(grace.entryGraceRemaining).toBeGreaterThanOrEqual(35/60-1e-8);
  expect(grace.entryGraceRemaining).toBeLessThanOrEqual(.6+1e-8);
  expect(grace.playerFlickering).toBe(true);
  for(const enemy of entered.enemies) {
    expect(dist(enemy,entered.player)).toBeGreaterThanOrEqual(56);
    for(const d of entered.exits) expect(dist(enemy,d)).toBeGreaterThanOrEqual(24);
  }
});

test('entry immunity rejects real simultaneous lunges, then hit grace draws a steady ghost and blocks the second lunge',async({page})=>{
  await start(page);
  await endFade(page);
  // Choose a combat destination by graph; fixture is only allowed in rooms.
  const startRoom=await room(page);
  const world=generateRun('int44-128');
  const floor=world.floors[0];
  const index=startRoom.exits.findIndex(e=>floor.rooms.find(r=>r.id===e.destinationRoomId)?.type==='combat');
  expect(index).toBeGreaterThanOrEqual(0);
  await exit(page,index);
  const entry=await feedback(page);
  const p=(await room(page)).player;
  const attackers={enemies:[{kind:'stinger' as const,x:p.x+5,y:p.y},{kind:'stinger' as const,x:p.x+6,y:p.y}],pollen:[],dewdrops:[]};
  await arrange(page,attackers);
  const before=await oil(page);
  await until(page,async()=>(await room(page)).enemies.every(e=>e.telegraph?.kind==='lunge'),4);
  await until(page,async()=>(await room(page)).enemies.every(e=>!e.telegraph),Math.ceil(STINGER_TUNING.windupSeconds*60)+3);
  expect(await oil(page)).toBe(before);
  expect((await feedback(page)).entryGraceRemaining).toBeGreaterThan(0);
  await until(page,async()=>(await feedback(page)).entryGraceRemaining===0,36);
  const expired=await feedback(page);
  expect(expired.playerFlickering).toBe(false);
  expect(expired.simulationTicks-entry.simulationTicks).toBeGreaterThanOrEqual(35);
  expect(expired.simulationTicks-entry.simulationTicks).toBeLessThanOrEqual(37);
  await until(page,async()=>await oil(page)<before,80);
  expect(await oil(page)).toBe(before-12);
  const hit=await feedback(page);
  expect(hit.hitGraceRemaining).toBeGreaterThanOrEqual(23/60-1e-8);
  expect(hit.hitGraceRemaining).toBeLessThanOrEqual(.4+1e-8);
  expect(hit.playerFlickering).toBe(true);
  await tick(page,20);
  expect(await oil(page)).toBe(before-12);
  expect((await feedback(page)).playerFlickering).toBe(true);
  await until(page,async()=>(await feedback(page)).hitGraceRemaining===0,6);
  expect((await feedback(page)).playerFlickering).toBe(false);
});

test('entry grace keeps the idle ghost albedo steady on every sampled frame', async ({ page }) => {
  await installMothDrawProbe(page);
  await start(page);
  await arrange(page, { enemies: [], pollen: [], dewdrops: [] });
  const frame = () => page.evaluate(() => (window as Window & { mothFrame?: unknown }).mothFrame);
  await tick(page, 2);
  const ghost = await frame();
  expect(ghost).toMatchObject({ sheet: 'moth-knight-ghost.png', alpha: 1 });
  for (let i = 0; i < 30; i++) {
    await tick(page);
    expect(await frame()).toEqual(ghost);
    expect((await feedback(page)).playerFlickering).toBe(true);
  }
  await until(page, async () => !(await feedback(page)).playerFlickering, 8);
  expect(await frame()).toMatchObject({ sheet: 'moth-knight.png', alpha: 1 });
});

function path(floor:Floor):Room[] {
  const queue=[[floor.rooms.find(r=>r.id===floor.startRoomId)!]];
  while(queue.length) {
    const p=queue.shift()!,last=p.at(-1)!;
    if(last.id===floor.endRoomId) return p;
    for(const id of last.exits) {const next=floor.rooms.find(r=>r.id===id)!;if(next.type!=='hazard'&&!p.includes(next))queue.push([...p,next]);}
  }
  throw Error('No safe graph path');
}
for(const target of [1,2,3,'floor2-start','warden'] as const) {
  test('summary counts reached shrines on '+target+' arrival and preserves best floor',async({page})=>{
    const world=await start(page,'int44-59'); await endFade(page);
    const count=target==='warden'?3:target==='floor2-start'?1:target;
    for(let f=0;f<count;f++) {
      const route=path(world.floors[f]);
      for(const [i,r] of route.entries()) {
        expect((await room(page)).roomId).toBe(r.id);
        if(i+1<route.length) {
          expect((await feedback(page)).floorsCleared).toBe(f);
          await exit(page,r.exits.indexOf(route[i+1].id));
        }
      }
      expect((await feedback(page)).floorsCleared).toBe(f+1);
      if(f+1<count||target==='warden'||target==='floor2-start') {
        await page.getByTestId('shrine-brighten').click();
        await page.getByRole('button',{name:'Leave shrine'}).click();
        await endFade(page);
      }
    }
    if(target==='warden')expect(await state(page)).toEqual({kind:'warden'});
    if(target==='floor2-start') {
      expect(await state(page)).toMatchObject({kind:'room',floorIndex:1,roomId:world.floors[1].startRoomId});
      expect((await feedback(page)).floorsCleared).toBe(1);
    }
    // Normal flare spending kills even inside discrete hit grace.
    for(let n=0;n<13;n++)await page.keyboard.press('KeyE');
    await tick(page,30);
    await expect(page.getByTestId('summary-floors')).toHaveText(String(count));
    await page.reload();
    await expect(page.getByTestId('best-floor')).toHaveText(String(target==='floor2-start'?2:count));
  });
}

test('Dewleech glow is drawn while latched and removed by a real dash; both radii stay oil-based',async({page})=>{
  await start(page); await endFade(page);
  await arrange(page,{enemies:[],pollen:[],dewdrops:[]});
  await tick(page,38);
  for(let i=0;i<10;i++)await page.keyboard.press('KeyE');
  const p=(await room(page)).player;
  const light=effectiveLightRadius(await oil(page),[]);
  const outside={x:p.x+light+1,y:p.y},inside={x:p.x+light-1,y:p.y};
  await arrange(page,{enemies:[{kind:'dewleech',x:p.x,y:p.y}],pollen:[]});
  await tick(page,2);
  expect((await feedback(page)).dewleechGlowDrawn).toBe(false);
  await until(page,async()=>(await room(page)).enemies[0].latched===true,30);
  expect((await feedback(page)).dewleechGlowDrawn).toBe(true);
  expect(await radius(page)).toBeCloseTo(light);
  // Extend the existing fixture with a real latched leech plus threshold
  // probes by arranging before the latch, then testing while it is active.
  // A second encounter retains the same low-oil radius throughout.
  await arrange(page,{enemies:[{kind:'dewleech',x:p.x,y:p.y},{kind:'lurewing',...outside},{kind:'lurewing',...inside}],pollen:[outside,inside]});
  await until(page,async()=>(await room(page)).enemies.some(e=>e.latched),30);
  // Let pickup and wake logic run with a previously latched leech.
  await tick(page,2);
  const latched=await room(page);
  expect((await feedback(page)).dewleechGlowDrawn).toBe(true);
  expect(latched.pollen).toEqual([outside]);
  expect(latched.enemies.find(e=>e.kind==='lurewing'&&e.x===outside.x)?.lurewingPhase).toBe('dormant');
  expect(latched.enemies.some(e=>e.kind==='lurewing'&&e.lurewingPhase!=='dormant')).toBe(true);
  expect(await radius(page)).toBeCloseTo(light);
  await page.keyboard.press('ShiftLeft'); await tick(page,2);
  expect((await room(page)).enemies.some(e=>e.latched)).toBe(false);
  expect((await feedback(page)).dewleechGlowDrawn).toBe(false);
});

test('the #47 feedback snapshot cannot mutate the live run',async({page})=>{
  await start(page);
  const before=await feedback(page);
  await page.evaluate(()=>{
    const f=(window as unknown as {__ml:Hook}).__ml.getRoomFeedback()!;
    try { f.floorsCleared=99; f.hitGraceRemaining=999; f.dewleechGlowDrawn=true; }
    catch { /* frozen read-only snapshots are also valid */ }
  });
  expect(await feedback(page)).toEqual(before);
});
