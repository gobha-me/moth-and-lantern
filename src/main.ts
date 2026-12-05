import { changeOil, SWING_ARC, swing } from './combat';
import { flare } from './flare';
import { readKeyboard } from './input';
import { createLightingMask } from './lighting';
import { createPlayer, stepPlayer } from './player';
import { generateRun, type Room, type Run } from './run';
import { createRunMenu, randomSeed, recordBestRun, recordRunStart, type RunSummary } from './run-menu';
import {
  createWarden,
  getWardenOutcome,
  getWardenPetals,
  getWardenVolleyTargets,
  stepWarden,
  swingAtWarden,
  WARDEN_CLOUD_RADIUS,
  type Warden,
} from './warden';

const NATIVE_WIDTH = 320;
const NATIVE_HEIGHT = 180;
const FIXED_DT = 1 / 60;
const PLAYER_RADIUS = 4;
const PLAYER_MARGIN = 7;
const SWING_FLASH_SECONDS = 0.12;
const PLACEHOLDER_DEATH_ANIMATION_MS = 240;
const PLACEHOLDER_RESTART_KEY = 'Enter';
const PLACEHOLDER_WARDEN_ARENA = { x: NATIVE_WIDTH / 2, y: NATIVE_HEIGHT / 2, playerOffset: 56 };
const PLACEHOLDER_PETAL_COUNT = 6;
const GAME_KEYS = new Set([
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight', 'Space', 'KeyE',
]);

declare global {
  interface Window {
    __ml?: {
      getOil(): number;
      getRun(): Run | null;
      leaveShrine(roomId: string, fixture?: { meleeOil: number; health: number }): boolean;
      renderLightingFrame(oil: number, drawScene: (context: CanvasRenderingContext2D) => void): void;
    };
  }
}

function getCanvas(): { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D } {
  const canvas = document.querySelector<HTMLCanvasElement>('#game-canvas');
  if (!canvas) throw new Error('Game canvas was not found');
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas 2D is not available');
  return { canvas, context };
}

type RunLocation =
  | { kind: 'room'; floorIndex: number; room: Room }
  | { kind: 'warden'; warden: Warden };

type RunState =
  | { phase: 'title' }
  | { phase: 'playing'; world: Run; startedAt: number; location: RunLocation; relics: string[] }
  | { phase: 'dying'; world: Run; endedAt: number; result: RunSummary }
  | { phase: 'summary'; world: Run };

const { canvas, context } = getCanvas();
let player = createPlayer(NATIVE_WIDTH / 2, NATIVE_HEIGHT / 2);
let runState: RunState = { phase: 'title' };
const heldKeys = new Set<string>();
let dashRequested = false;
let swingRequested = false;
let swingFlash: { x: number; y: number; angle: number; remaining: number } | undefined;

const menu = createRunMenu(startRun, restartRun, takeRoomExit);

function clearGameInput(): void {
  heldKeys.clear();
  dashRequested = false;
  swingRequested = false;
}

function startRun(seed: string): void {
  const world = generateRun(seed);
  player = createPlayer(NATIVE_WIDTH / 2, NATIVE_HEIGHT / 2);
  clearGameInput();
  swingFlash = undefined;
  const room = world.floors[0].rooms[0];
  const location: RunLocation = { kind: 'room', floorIndex: 0, room };
  runState = { phase: 'playing', world, startedAt: performance.now(), location, relics: [] };
  recordRunStart(world.seed);
  menu.hide();
  menu.showRoom(1, room);
  canvas.focus();
}

function restartRun(): void {
  if (runState.phase === 'summary') startRun(randomSeed(runState.world.seed));
}

function takeRoomExit(exitId: string | null): Warden | null {
  if (runState.phase !== 'playing' || runState.location.kind !== 'room' || player.runEnded) return null;

  const { world, location: { floorIndex, room } } = runState;
  const leavingFloor = room.type === 'shrine' && room.id === world.floors[floorIndex].endRoomId;
  if (exitId === null) {
    if (!leavingFloor || floorIndex !== world.floors.length - 1) return null;

    const { x, y, playerOffset } = PLACEHOLDER_WARDEN_ARENA;
    const warden = createWarden(x, y);
    runState.location = { kind: 'warden', warden };
    player.x = x - playerOffset;
    player.y = y;
    player.facingX = 1;
    player.facingY = 0;
    player.dashRemaining = 0;
    clearGameInput();
    swingFlash = undefined;
    menu.hideRoom();
    canvas.focus();
    return warden;
  }

  if (!room.exits.includes(exitId)) return null;
  const destinationFloor = floorIndex + Number(leavingFloor);
  const destination = world.floors[destinationFloor]?.rooms.find((candidate) => candidate.id === exitId);
  if (destination) {
    runState.location = { kind: 'room', floorIndex: destinationFloor, room: destination };
    menu.showRoom(destinationFloor + 1, destination);
    canvas.focus();
  }
  return null;
}

window.addEventListener('keydown', (event) => {
  if (event.defaultPrevented || event.isComposing) return;

  if (runState.phase === 'summary') {
    if (event.key === PLACEHOLDER_RESTART_KEY && !event.ctrlKey && !event.altKey && !event.metaKey) {
      event.preventDefault();
      if (!event.repeat) restartRun();
    }
    return;
  }

  if (runState.phase === 'title') {
    if (event.code !== 'KeyE' || event.repeat || event.ctrlKey || event.altKey || event.metaKey ||
      event.target instanceof HTMLInputElement) return;
    startRun(menu.enteredSeed());
  }

  if (runState.phase !== 'playing' || player.runEnded) return;
  if (!GAME_KEYS.has(event.code)) return;
  event.preventDefault();
  heldKeys.add(event.code);
  if (event.repeat) return;

  if (event.code === 'ShiftLeft' || event.code === 'ShiftRight') dashRequested = true;
  if (event.code === 'Space') swingRequested = true;
  if (event.code === 'KeyE') {
    const { location } = runState;
    flare(player, [], location.kind === 'warden' ? location.warden.sporeClouds : []);
  }
});
window.addEventListener('keyup', (event) => heldKeys.delete(event.code));
window.addEventListener('blur', clearGameInput);

canvas.width = NATIVE_WIDTH;
canvas.height = NATIVE_HEIGHT;
context.imageSmoothingEnabled = false;
const applyLighting = createLightingMask(context);

if (import.meta.env.DEV || import.meta.env.VITE_TEST_HOOKS === '1') {
  window.__ml = {
    getOil: () => player.oil,
    getRun: () => runState.phase === 'title' ? null : runState.world,
    leaveShrine(roomId, fixture) {
      if (runState.phase !== 'playing' || runState.location.kind !== 'room' || player.runEnded) return false;

      const floorIndex = runState.world.floors.findIndex((floor) => floor.endRoomId === roomId);
      const shrine = runState.world.floors[floorIndex]?.rooms.find((room) => room.id === roomId);
      if (shrine?.type !== 'shrine') return false;

      runState.location = { kind: 'room', floorIndex, room: shrine };
      const warden = takeRoomExit(shrine.exits[0] ?? null);
      if (warden && fixture) {
        warden.health = fixture.health;
        player.x = warden.x - SWING_ARC.reach / 2;
        changeOil(player, fixture.meleeOil - player.oil);
      }
      return warden !== null;
    },
    renderLightingFrame(oil, drawScene) {
      context.clearRect(0, 0, NATIVE_WIDTH, NATIVE_HEIGHT);
      context.save();
      try {
        drawScene(context);
      } finally {
        context.restore();
      }
      applyLighting(oil, NATIVE_WIDTH / 2, NATIVE_HEIGHT / 2);
    },
  };
}

function resizeCanvas(): void {
  const scale = Math.max(1, Math.floor(Math.min(
    window.innerWidth / NATIVE_WIDTH,
    window.innerHeight / NATIVE_HEIGHT,
  )));
  canvas.style.width = `${NATIVE_WIDTH * scale}px`;
  canvas.style.height = `${NATIVE_HEIGHT * scale}px`;
}

function update(dt: number): void {
  if (runState.phase !== 'playing' || player.runEnded) return;
  const { location } = runState;

  stepPlayer(player, { ...readKeyboard(heldKeys), dash: dashRequested }, dt);
  dashRequested = false;

  player.x = Math.max(PLAYER_MARGIN, Math.min(NATIVE_WIDTH - PLAYER_MARGIN, player.x));
  player.y = Math.max(PLAYER_MARGIN, Math.min(NATIVE_HEIGHT - PLAYER_MARGIN, player.y));

  if (swingFlash) {
    swingFlash.remaining -= dt;
    if (swingFlash.remaining <= 0) swingFlash = undefined;
  }
  if (swingRequested) {
    if (location.kind === 'warden') swingAtWarden(player, location.warden);
    else swing(player, []);
    swingFlash = {
      x: player.x,
      y: player.y,
      angle: Math.atan2(player.facingY, player.facingX),
      remaining: SWING_FLASH_SECONDS,
    };
    swingRequested = false;
  }
  if (location.kind === 'warden') stepWarden(player, location.warden, dt);
}

function updateRunFlow(nowMs: number): void {
  if (runState.phase === 'playing') {
    const { world, startedAt, location, relics } = runState;
    const outcome = location.kind === 'warden' ? getWardenOutcome(player, location.warden)
      : player.runEnded ? 'lost' : 'fighting';
    if (outcome !== 'fighting') {
      const floorsCleared = location.kind === 'room' ? location.floorIndex : world.floors.length;
      const elapsedMs = Math.max(0, nowMs - startedAt);
      const result: RunSummary = { seed: world.seed, floorsCleared, relics, elapsedMs };
      recordBestRun({ floorReached: Math.min(floorsCleared + 1, world.floors.length), elapsedMs });
      clearGameInput();
      swingFlash = undefined;
      menu.hideRoom();
      if (outcome === 'won') {
        runState = { phase: 'summary', world };
        menu.showSummary(result, 'won');
      } else {
        runState = { phase: 'dying', world, endedAt: nowMs, result };
      }
    }
  }

  if (runState.phase === 'dying' && nowMs - runState.endedAt >= PLACEHOLDER_DEATH_ANIMATION_MS) {
    const { world, result } = runState;
    runState = { phase: 'summary', world };
    menu.showSummary(result, 'lost');
  }
}

function renderWarden(warden: Warden): void {
  context.fillStyle = '#6a4895';
  for (const cloud of warden.sporeClouds) {
    context.beginPath();
    context.arc(cloud.x, cloud.y, WARDEN_CLOUD_RADIUS, 0, Math.PI * 2);
    context.fill();
  }
  context.strokeStyle = '#f9a0ba';
  context.lineWidth = 1;
  for (const target of getWardenVolleyTargets(warden)) {
    context.beginPath();
    context.arc(target.x, target.y, WARDEN_CLOUD_RADIUS, 0, Math.PI * 2);
    context.stroke();
  }

  // Placeholder flower silhouette for the open and closed states.
  const open = getWardenPetals(player) === 'open';
  context.fillStyle = open ? '#e09acc' : '#8f73af';
  for (let index = 0; index < PLACEHOLDER_PETAL_COUNT; index += 1) {
    const angle = index * Math.PI * 2 / PLACEHOLDER_PETAL_COUNT;
    const offset = open ? 10 : 4;
    context.beginPath();
    context.ellipse(warden.x + Math.cos(angle) * offset, warden.y + Math.sin(angle) * offset, 7, 4, angle, 0, Math.PI * 2);
    context.fill();
  }
  if (open) {
    context.fillStyle = '#ffca83';
    context.beginPath();
    context.arc(warden.x, warden.y, 5, 0, Math.PI * 2);
    context.fill();
  }
}

function render(nowMs: number): void {
  context.fillStyle = '#282e39';
  context.fillRect(0, 0, NATIVE_WIDTH, NATIVE_HEIGHT);

  const warden = runState.phase === 'playing' && runState.location.kind === 'warden'
    ? runState.location.warden : null;
  if (warden) renderWarden(warden);

  if (swingFlash) {
    const { x, y, angle } = swingFlash;
    const { reach, halfAngle } = SWING_ARC;
    context.beginPath();
    context.arc(x, y, reach, angle - halfAngle, angle + halfAngle);
    context.lineWidth = 2;
    context.strokeStyle = '#ffb74d';
    context.stroke();
  }

  const x = Math.round(player.x);
  const y = Math.round(player.y);
  context.fillStyle = player.dashRemaining > 0 ? '#9ee7ff' : '#e6ddcb';
  context.fillRect(x - PLAYER_RADIUS, y - PLAYER_RADIUS, PLAYER_RADIUS * 2, PLAYER_RADIUS * 2);
  if (runState.phase !== 'summary') {
    if (runState.phase === 'dying') {
      context.globalAlpha = Math.max(0, 1 - (nowMs - runState.endedAt) / PLACEHOLDER_DEATH_ANIMATION_MS);
    }
    context.fillStyle = '#ffb74d';
    context.fillRect(x + Math.round(player.facingX * 6) - 1, y + Math.round(player.facingY * 6) - 1, 2, 2);
    context.globalAlpha = 1;
  }

  applyLighting(player.oil, x, y);
  if (warden) {
    context.font = '10px sans-serif';
    context.fillStyle = '#f1e7d6';
    const hint = getWardenPetals(player) === 'closed' ? 'Petals closed · E to dim' : 'Petals open · Space to swing';
    context.fillText(`Moonflower Warden · ${hint}`, 8, 15);
  }
}

let previousTime = 0;
let accumulator = 0;
function frame(nowMs: number): void {
  const elapsed = previousTime === 0 ? 0 : Math.min((nowMs - previousTime) / 1000, 0.25);
  previousTime = nowMs;
  accumulator += elapsed;
  while (accumulator >= FIXED_DT) {
    update(FIXED_DT);
    accumulator -= FIXED_DT;
  }
  updateRunFlow(nowMs);
  render(nowMs);
  requestAnimationFrame(frame);
}

window.addEventListener('resize', resizeCanvas);
resizeCanvas();
requestAnimationFrame(frame);
