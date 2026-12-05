import { loadArtPack, flameRow, type PoolEdgeSpec } from './art';
import { ArtScene } from './art-scene';
import { createArena, findArenaExit, flareArena, resolveRoomExit, stepArena, swingArena, PLACEHOLDER_ROOM_ENTRY, type Arena } from './arena';
import { changeOil, SWING_ARC } from './combat';
import { createEnemy, getDewleechGlow, SPORELING_TUNING, type PollenMote } from './enemies';
import { flare } from './flare';
import { readKeyboard } from './input';
import { hasGamepadActivity, isStandardGamepad, readGamepad, readMenuNavigation, snapshotGamepad, type MenuNavigationState } from './gamepad';
import { createLightingMask } from './lighting';
import { ageGraceTimer, createPlayer, ENTRY_GRACE_SECONDS, PLAYER_HURTBOX_RADIUS, stepPlayer, type Player } from './player';
import {
  getRelicState, oilCap, resetRoomRelicEffects, storeReservoirOil, swingReachMultiplier,
  PLACEHOLDER_EMBER_TRAIL_RADIUS, type Point, type RelicState,
} from './relics';
import { generateRun, type EnemyKind, type Room, type Run } from './run';
import { createRunMenu, randomSeed, recordBestRun, recordRunStart, type RunSummary } from './run-menu';
import { brighten, createShrine, isShrineResolved, pourReservoirAtShrine, shrineChoiceRecord, takeRelic, type ShrineChoiceEntry, type ShrineChoiceRecord, type ShrineState } from './shrine';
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
const MAX_CATCH_UP_MS = 100;
const ROOM_FADE_SECONDS = 0.2;
const PLACEHOLDER_INITIAL_RUN_FADE = false;
const PLACEHOLDER_INITIAL_RUN_ENTRY_GRACE = true;
// Held movement resumes after the fade; one-shot inputs during it are dropped.
const PLACEHOLDER_DISCARD_ACTIONS_DURING_FADE = true;
const PLACEHOLDER_FADE_COLOR = '#000';
const DEBUG_EXIT_BUTTONS = import.meta.env.VITE_TEST_HOOKS === '1' ||
  new URLSearchParams(window.location.search).get('debug') === '1';
const PLACEHOLDER_ENEMY_COLORS = {
  stinger: '#e7a34f', sporeling: '#b58bd3', lurewing: '#81c6d7', dewleech: '#92b77d',
};
const PLACEHOLDER_ENEMY_RADIUS = 5;
const PLACEHOLDER_POLLEN_RADIUS = 2;
const PLAYER_MARGIN = 7;
const PLACEHOLDER_MOTH_DECOY_DRAW_RADIUS = 4;
const PLACEHOLDER_DEWDROP_DRAW_RADIUS = 3;
const PLACEHOLDER_BUFFER_SWING_INPUT = false;
const SWING_FLASH_SECONDS = 0.12;
const PLACEHOLDER_DEATH_ANIMATION_MS = 240;
const PLACEHOLDER_RESTART_KEY = 'Enter';
const PLACEHOLDER_WARDEN_ARENA = { x: NATIVE_WIDTH / 2, y: NATIVE_HEIGHT / 2 };
const PLACEHOLDER_PETAL_COUNT = 6;
const GAME_KEYS = new Set([
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyW', 'KeyA', 'KeyS', 'KeyD',
  'ShiftLeft', 'ShiftRight', 'Space', 'KeyE',
]);

declare global {
  interface Window {
    __ml?: {
      getOil(): number;
      getPlayerPosition(): Point;
      getArtState(): { ready: boolean; loaded: boolean; flameRow: string };
      getInputState(): { lastDevice: 'keyboard' | 'gamepad' | null; swingCount: number };
      getLightRadius(): number;
      arrangeRelicTestEncounter(fixture: {
        enemies: { kind: EnemyKind; x: number; y: number; health?: number }[];
        pollen: PollenMote[];
        dewdrops?: Point[];
      }): void;
      getRun(): Run | null;
      getRelicState(): RelicState;
      arrangeReservoirTestOil(amount: number): void;
      getRelics(): readonly string[];
      getShrineChoiceLog(): readonly ShrineChoiceEntry[];
      getArenaState(): ArenaSnapshot;
      getRoomFeedback(): RoomFeedback | null;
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

type RoomLocation = { kind: 'room'; floorIndex: number; room: Room; arena: Arena; shrine: ShrineState | null };
type RunLocation =
  | RoomLocation
  | { kind: 'warden'; warden: Warden };

type ArenaSnapshot = null | { kind: 'warden' } | (Arena & {
  kind: 'room';
  floorIndex: number;
  player: Pick<Player, 'x' | 'y' | 'facingX' | 'facingY'>;
});

type RoomFeedback = {
  fadeRemaining: number;
  entryGraceRemaining: number;
  hitGraceRemaining: number;
  simulationTicks: number;
  playerFlickering: boolean;
  dewleechGlowDrawn: boolean;
  floorsCleared: number;
};

type RunState =
  | { phase: 'title' }
  | { phase: 'playing'; world: Run; startedAt: number; location: RunLocation; relics: string[] }
  | { phase: 'dying'; world: Run; endedAt: number; result: RunSummary }
  | { phase: 'summary'; world: Run };

const { canvas, context } = getCanvas();
let player = createPlayer(NATIVE_WIDTH / 2, NATIVE_HEIGHT / 2);
let runState: RunState = { phase: 'title' };
// Per-run room-keyed choices, in acceptance order; no replay of awards.
const shrineChoices = new Map<string, ShrineChoiceRecord>();
const openedShrines = new Map<string, ShrineState>();
const heldKeys = new Set<string>();
let previousPad: Gamepad | null = null;
let padMove = { moveX: 0, moveY: 0 };
let padSuppressed = false;
let menuNavigation: MenuNavigationState | null = null;
let previousPanel: HTMLElement | null = null;
let lastDevice: 'keyboard' | 'gamepad' | null = null;
let swingCount = 0;
let dashRequested = false;
let swingRequested = false;
let lastLightRadius = 0;
let fadeRemaining = 0;
let simulationTicks = 0;
let previousTime = performance.now();
let accumulator = 0;
let playerFlickering = false;
let dewleechGlowDrawn = false;
const reachedShrines = new Set<string>();
let artScene: ArtScene | null = null;
let artReady = false;
let poolEdge: PoolEdgeSpec | null = null;
let deathStartedAt: number | null = null;
let lastPlaceholderSwingFx = -Infinity;
let swingFlash: { x: number; y: number; angle: number; remaining: number } | undefined;

const menu = createRunMenu(startRun, restartRun, replaySeed, takeRoomExit, chooseShrine, pourReservoir, DEBUG_EXIT_BUTTONS);

function createRoomLocation(floorIndex: number, room: Room): RoomLocation {
  let shrine: ShrineState | null = null;
  if (room.type === 'shrine') {
    reachedShrines.add(room.id);
    // Filter against live inventory on first opening. Re-entry must keep
    // the original cards and resolution, even after inventory has changed.
    shrine = openedShrines.get(room.id) ?? createShrine(room, player.oil, player.relics);
    shrine.oil = player.oil;
    openedShrines.set(room.id, shrine);
  }
  return { kind: 'room', floorIndex, room, arena: createArena(room), shrine };
}

function chooseShrine(shrine: ShrineState, relicId: string | null): void {
  if (runState.phase !== 'playing' || runState.location.kind !== 'room' ||
      runState.location.shrine !== shrine || player.runEnded || fadeRemaining > 0 || isShrineResolved(shrine)) return;

  // Existing gameplay can spend oil in shrine rooms, so transact on live oil.
  const roomId = runState.location.room.id;
  const oilBefore = player.oil;
  const capBefore = oilCap(runState.relics);
  shrine.oil = oilBefore;
  const accepted = relicId === null ? brighten(shrine, capBefore) : takeRelic(shrine, relicId, runState.relics);
  if (accepted) {
    // Resolving a choice changes what A confirms from a card to Leave shrine.
    latchPadActions();
    shrineChoices.set(roomId, shrineChoiceRecord(roomId, oilBefore, capBefore, relicId));
    if (shrine.relicId !== null) runState.relics.push(shrine.relicId);
    // Run the atomic shrine award through the live cap, including when the
    // newly acquired relic lowers the cap below the player's arrival oil.
    changeOil(player, shrine.oil - player.oil);
    shrine.oil = player.oil;
    canvas.focus();
  }
  menu.updateShrine(shrine, player, shrineChoices.get(runState.location.room.id));
  if (lastDevice === 'gamepad') menu.focusActiveControl();
}

function pourReservoir(): void {
  if (runState.phase !== 'playing' || runState.location.kind !== 'room' || fadeRemaining > 0) return;
  const { room, shrine } = runState.location;
  if (!shrine || !pourReservoirAtShrine(player, room)) return;
  latchPadActions();
  shrine.oil = player.oil;
  menu.updateShrine(shrine, player, shrineChoices.get(room.id));
  canvas.focus();
  if (lastDevice === 'gamepad') menu.focusActiveControl();
}

function syncShrineOil(location: RoomLocation): void {
  const { shrine } = location;
  if (shrine && shrine.oil !== player.oil) {
    shrine.oil = player.oil;
    menu.updateShrine(shrine, player, shrineChoices.get(location.room.id));
    if (lastDevice === 'gamepad') menu.focusActiveControl();
  }
}

function clearGameInput(): void {
  heldKeys.clear();
  dashRequested = false;
  swingRequested = false;
}

function currentPad(): Gamepad | null {
  return Array.from(navigator.getGamepads?.() ?? []).find(isStandardGamepad) ?? null;
}

// Sample at the actual screen change, including changes between frames caused
// by keyboard or pointer input. Each held button must be released to rearm.
function latchPadActions(pad = currentPad()): void {
  previousPad = pad ? snapshotGamepad(pad) : null;
  padMove = { moveX: 0, moveY: 0 };
  menuNavigation = null;
}

function suspendGameInput(): void {
  clearGameInput();
  latchPadActions();
  padSuppressed = true;
}

function rearmNeutralPad(): void {
  if (!padSuppressed || document.hidden) return;
  const pad = currentPad();
  if (!pad || !hasGamepadActivity(pad, null)) {
    latchPadActions(pad);
    padSuppressed = false;
  }
}

function resetPadLifecycle(event: GamepadEvent): void {
  const pad = currentPad();
  // Ignore lifecycle changes for unrelated slots (including nonstandard pads).
  if (event.gamepad && event.gamepad.index !== pad?.index &&
      event.gamepad.index !== previousPad?.index) return;
  latchPadActions(pad);
  dashRequested = false;
  swingRequested = false;
  // A reconnect may occur at the same index/id between polls. Treat the
  // connection's initial sample as a new baseline, not as fresh presses.
  padSuppressed = document.hidden || (pad !== null && hasGamepadActivity(pad, null));
}

function startRun(seed: string): void {
  if (!artReady) return;
  latchPadActions();
  const world = generateRun(seed);
  shrineChoices.clear();
  openedShrines.clear();
  reachedShrines.clear();
  player = createPlayer(PLACEHOLDER_ROOM_ENTRY.x, PLACEHOLDER_ROOM_ENTRY.y);
  const relics: string[] = [];
  player.relics = relics;
  fadeRemaining = PLACEHOLDER_INITIAL_RUN_FADE ? ROOM_FADE_SECONDS : 0;
  player.entryGraceRemaining = !fadeRemaining && PLACEHOLDER_INITIAL_RUN_ENTRY_GRACE ? ENTRY_GRACE_SECONDS : 0;
  playerFlickering = false;
  dewleechGlowDrawn = false;
  clearGameInput();
  swingFlash = undefined;
  lastPlaceholderSwingFx = -Infinity;
  swingCount = 0;
  deathStartedAt = null;
  artScene?.reset();
  const floor = world.floors[0];
  const room = floor.rooms.find((candidate) => candidate.id === floor.startRoomId)!;
  const location = createRoomLocation(0, room);
  const startedAt = performance.now();
  previousTime = startedAt;
  accumulator = 0;
  runState = { phase: 'playing', world, startedAt, location, relics };
  recordRunStart(world.seed);
  menu.hide();
  menu.showRoom(1, room, location.shrine, player);
  canvas.focus();
}

function restartRun(): void {
  if (runState.phase === 'summary') startRun(randomSeed(runState.world.seed));
}

function replaySeed(): void {
  if (runState.phase === 'summary') startRun(runState.world.seed);
}

function setLastDevice(device: 'keyboard' | 'gamepad'): void {
  lastDevice = device;
  document.documentElement.dataset.inputDevice = device;
  menu.updateTitleDevice(device);
}

function requestFlare(): void {
  if (!artReady || runState.phase !== 'playing' || player.runEnded) return;
  const { location } = runState;
  artScene?.trigger('flare', simulationTicks * FIXED_DT, player);
  if (location.kind === 'warden') flare(player, [], location.warden.sporeClouds);
  else {
    flareArena(player, location.arena);
    syncShrineOil(location);
  }
}

function pollGamepad(nowMs: number): void {
  // Poll all slots even on the title and when no controller is connected.
  const pad = currentPad();
  const prior = pad && previousPad?.index === pad.index && previousPad.id === pad.id ? previousPad : null;
  const input = readGamepad(pad, prior);
  previousPad = pad ? snapshotGamepad(pad) : null;
  padMove = { moveX: 0, moveY: 0 };

  // Polling must not repopulate held movement or actions following focus
  // loss; wait for an observed neutral sample before accepting new input.
  if (document.hidden || padSuppressed) {
    padSuppressed = document.hidden || (pad !== null && hasGamepadActivity(pad, null));
    return;
  }
  if (pad && hasGamepadActivity(pad, prior)) setLastDevice('gamepad');

  const panel = menu.activePanel();
  if (panel !== previousPanel) menuNavigation = null;
  previousPanel = panel;
  if (panel && lastDevice === 'gamepad') menu.focusActiveControl();
  if (runState.phase === 'playing' && !panel) padMove = input;
  if (runState.phase === 'dying' || fadeRemaining > 0) return;
  if (panel) {
    const navigation = readMenuNavigation(input, nowMs, menuNavigation);
    menuNavigation = navigation.state;
    if (navigation.navX || navigation.navY) menu.navigate(navigation.navX, navigation.navY);
    if (runState.phase === 'summary' && input.sameSeed) replaySeed();
    else if (input.confirm) menu.confirm();
    return;
  }
  if (runState.phase !== 'playing' || player.runEnded) return;
  if (input.dash) dashRequested = true;
  if (input.swing) swingRequested = true;
  if (input.flare) requestFlare();
  // Menu's pause edge is sampled, but no pause UI/action belongs to C2.
}

function beginRoomTransition(): void {
  // Swap immediately under a fading overlay, then arm grace on fade completion.
  latchPadActions();
  player.x = PLACEHOLDER_ROOM_ENTRY.x;
  player.y = PLACEHOLDER_ROOM_ENTRY.y;
  player.facingX = 1;
  player.facingY = 0;
  player.dashRemaining = 0;
  player.entryGraceRemaining = 0;
  player.hitGraceRemaining = 0;
  dashRequested = false;
  swingRequested = false;
  swingFlash = undefined;
  artScene?.reset();
  fadeRemaining = ROOM_FADE_SECONDS;
}

function floorsCleared(): number {
  if (runState.phase !== 'playing') return 0;
  return runState.location.kind === 'warden' ? runState.world.floors.length : reachedShrines.size;
}

function takeRoomExit(exitId: string | null): Warden | null {
  if (runState.phase !== 'playing' || runState.location.kind !== 'room' || player.runEnded || fadeRemaining > 0) return null;

  const { world, location: { floorIndex, room, shrine } } = runState;
  if (shrine && !isShrineResolved(shrine)) return null;
  const destination = resolveRoomExit(world, floorIndex, room.id, exitId);
  if (!destination) return null;

  resetRoomRelicEffects(player);
  beginRoomTransition();
  if (destination.kind === 'warden') {
    const { x, y } = PLACEHOLDER_WARDEN_ARENA;
    const warden = createWarden(x, y);
    runState.location = { kind: 'warden', warden };
    clearGameInput();
    menu.hideRoom();
    canvas.focus();
    return warden;
  }

  runState.location = createRoomLocation(destination.floorIndex, destination.room);
  menu.showRoom(destination.floorIndex + 1, destination.room, runState.location.shrine, player,
    shrineChoices.get(destination.room.id));
  canvas.focus();
  if (lastDevice === 'gamepad') menu.focusActiveControl();
  return null;
}

window.addEventListener('click', (event) => {
  if (artReady && event.isTrusted && event.target instanceof Element &&
      event.target.closest('#ui-layer button, #ui-layer input')) setLastDevice('keyboard');
}, { capture: true });
window.addEventListener('keydown', (event) => {
  if (!artReady) {
    if (event.key === 'Enter' || (!(event.target instanceof HTMLInputElement) && GAME_KEYS.has(event.code))) event.preventDefault();
    return;
  }
  setLastDevice('keyboard');
  if (event.defaultPrevented || event.isComposing) return;

  if (runState.phase === 'summary') {
    if (event.key === PLACEHOLDER_RESTART_KEY && !event.ctrlKey && !event.altKey && !event.metaKey) {
      event.preventDefault();
      if (!event.repeat) {
        if (event.target instanceof HTMLButtonElement && event.target.dataset.testid === 'replay-seed') replaySeed();
        else restartRun();
      }
    }
    return;
  }

  if (runState.phase === 'title') {
    // Leave Enter on the seed field and buttons to their native form actions.
    if (event.key === 'Enter') {
      if (event.repeat || event.ctrlKey || event.altKey || event.metaKey) {
        event.preventDefault();
      } else if (!(event.target instanceof HTMLInputElement) && !(event.target instanceof HTMLButtonElement)) {
        event.preventDefault();
        menu.startRandomRun();
      }
    }
    return;
  }

  if (runState.phase !== 'playing' || player.runEnded) return;
  // Let every focused panel button use native keyboard activation, not a swing.
  if ((event.code === 'Space' || event.code === 'Enter') &&
      event.target instanceof HTMLButtonElement && event.target.closest('#ui-layer')) return;
  if (!GAME_KEYS.has(event.code)) return;
  event.preventDefault();
  heldKeys.add(event.code);
  if (event.repeat || (fadeRemaining > 0 && PLACEHOLDER_DISCARD_ACTIONS_DURING_FADE)) return;

  if (event.code === 'ShiftLeft' || event.code === 'ShiftRight') dashRequested = true;
  if (event.code === 'Space') swingRequested = true;
  if (event.code === 'KeyE') requestFlare();
});
window.addEventListener('keyup', (event) => heldKeys.delete(event.code));
window.addEventListener('blur', suspendGameInput);
window.addEventListener('focus', rearmNeutralPad);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) suspendGameInput();
  else rearmNeutralPad();
});
window.addEventListener('gamepadconnected', resetPadLifecycle);
window.addEventListener('gamepaddisconnected', resetPadLifecycle);

canvas.width = NATIVE_WIDTH;
canvas.height = NATIVE_HEIGHT;
context.imageSmoothingEnabled = false;
const applyLighting = createLightingMask(context);

if (import.meta.env.DEV || import.meta.env.VITE_TEST_HOOKS === '1') {
  window.__ml = {
    getOil: () => player.oil,
    getPlayerPosition: () => ({ x: player.x, y: player.y }),
    getArtState: () => ({ ready: artReady, loaded: artScene !== null, flameRow: flameRow(player.oil) }),
    getInputState: () => ({ lastDevice, swingCount }),
    getLightRadius: () => lastLightRadius,
    arrangeRelicTestEncounter(fixture) {
      if (runState.phase !== 'playing' || runState.location.kind !== 'room' ||
          runState.location.room.type === 'shrine' || player.runEnded) return;
      const { arena } = runState.location;
      arena.enemies = fixture.enemies.map(({ kind, x, y, health }) => {
        const enemy = createEnemy(kind, x, y);
        if (health !== undefined) enemy.health = health;
        return enemy;
      });
      arena.pollen = fixture.pollen.map(({ x, y }) => ({ x, y }));
      arena.sporeClouds = [];
      if (fixture.dewdrops !== undefined) arena.dewdrops = fixture.dewdrops.map(({ x, y }) => ({ x, y }));
    },
    getRelicState: () => structuredClone(getRelicState(player)),
    arrangeReservoirTestOil(amount) {
      if (runState.phase !== 'playing' || runState.location.kind !== 'room' ||
          runState.location.room.type === 'shrine' || player.runEnded) return;
      const accepted = storeReservoirOil(player, Math.min(amount, player.oil));
      if (accepted > 0) changeOil(player, -accepted);
    },
    getRun: () => runState.phase === 'title' ? null : runState.world,
    getRelics: () => runState.phase === 'playing' ? [...runState.relics] : [],
    getShrineChoiceLog: () => [...shrineChoices.values()].map(({ roomId, oilBefore, oilBand, choice, relicId }) =>
      ({ roomId, oilBefore, oilBand, choice, relicId })),
    getRoomFeedback() {
      if (runState.phase !== 'playing') return null;
      return {
        fadeRemaining, entryGraceRemaining: player.entryGraceRemaining,
        hitGraceRemaining: player.hitGraceRemaining, simulationTicks, playerFlickering,
        dewleechGlowDrawn, floorsCleared: floorsCleared(),
      };
    },
    getArenaState() {
      if (runState.phase !== 'playing') return null;
      const { location } = runState;
      if (location.kind === 'warden') return { kind: 'warden' };
      const { x, y, facingX, facingY } = player;
      return structuredClone({
        kind: 'room', floorIndex: location.floorIndex, ...location.arena,
        player: { x, y, facingX, facingY },
      });
    },
    leaveShrine(roomId, fixture) {
      if (runState.phase !== 'playing' || runState.location.kind !== 'room' || player.runEnded) return false;

      const floorIndex = runState.world.floors.findIndex((floor) => floor.endRoomId === roomId);
      const shrine = runState.world.floors[floorIndex]?.rooms.find((room) => room.id === roomId);
      if (shrine?.type !== 'shrine' || !shrineChoices.has(roomId)) return false;

      runState.location = createRoomLocation(floorIndex, shrine);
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
      applyLighting(oil, NATIVE_WIDTH / 2, NATIVE_HEIGHT / 2, [], null, null, poolEdge);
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
  if (fadeRemaining > 0) {
    fadeRemaining = ageGraceTimer(fadeRemaining, dt);
    if (fadeRemaining === 0) player.entryGraceRemaining = ENTRY_GRACE_SECONDS;
    return;
  }
  simulationTicks++;
  const { location } = runState;

  const before = { x: player.x, y: player.y };
  const enemiesBefore = location.kind === 'room' ? [...location.arena.enemies] : [];
  const wasDashing = player.dashRemaining > 0;
  const keyboard = readKeyboard(heldKeys);
  stepPlayer(player, {
    moveX: Math.sign(keyboard.moveX + padMove.moveX),
    moveY: Math.sign(keyboard.moveY + padMove.moveY),
    dash: dashRequested,
  }, dt);
  if (!wasDashing && player.dashRemaining > 0) artScene?.trigger('dash', simulationTicks * FIXED_DT, player);
  dashRequested = false;

  player.x = Math.max(PLAYER_MARGIN, Math.min(NATIVE_WIDTH - PLAYER_MARGIN, player.x));
  player.y = Math.max(PLAYER_MARGIN, Math.min(NATIVE_HEIGHT - PLAYER_MARGIN, player.y));

  if (swingFlash) {
    swingFlash.remaining -= dt;
    if (swingFlash.remaining <= 0) swingFlash = undefined;
  }
  if (swingRequested && getRelicState(player).swingRecoveryRemaining === 0) {
    swingCount++;
    artScene?.trigger('swing', simulationTicks * FIXED_DT, player);
    if (location.kind === 'warden') swingAtWarden(player, location.warden);
    else swingArena(player, location.arena);
    if (!artScene && simulationTicks * FIXED_DT - lastPlaceholderSwingFx >= 1 / 3 - 1e-9) {
      lastPlaceholderSwingFx = simulationTicks * FIXED_DT;
      swingFlash = {
        x: player.x,
        y: player.y,
        angle: Math.atan2(player.facingY, player.facingX),
        remaining: SWING_FLASH_SECONDS,
      };
    }
    swingRequested = false;
  }
  if (!PLACEHOLDER_BUFFER_SWING_INPUT) swingRequested = false;
  if (location.kind === 'warden') {
    stepWarden(player, location.warden, dt);
    artScene?.step(simulationTicks * FIXED_DT, player, before, [], []);
  }
  else {
    stepArena(player, location.arena, dt);
    syncShrineOil(location);
    artScene?.step(simulationTicks * FIXED_DT, player, before, location.arena.enemies, enemiesBefore);
    const exit = findArenaExit(player, location.arena);
    if (exit) takeRoomExit(exit.destinationRoomId);
  }
}

function updateRunFlow(nowMs: number): void {
  if (runState.phase === 'playing' && fadeRemaining === 0) {
    const { world, startedAt, location, relics } = runState;
    const outcome = location.kind === 'warden' ? getWardenOutcome(player, location.warden)
      : player.runEnded ? 'lost' : 'fighting';
    if (outcome !== 'fighting') {
      const cleared = floorsCleared();
      const floorReached = location.kind === 'room' ? location.floorIndex + 1 : world.floors.length;
      const elapsedMs = Math.max(0, nowMs - startedAt);
      const result: RunSummary = { seed: world.seed, floorsCleared: cleared, relics, elapsedMs };
      recordBestRun({ floorReached, elapsedMs });
      clearGameInput();
      latchPadActions();
      swingFlash = undefined;
      menu.hideRoom();
      if (outcome === 'won') {
        runState = { phase: 'summary', world };
        menu.showSummary(result, 'won');
      } else {
        deathStartedAt = nowMs;
        runState = { phase: 'dying', world, endedAt: nowMs, result };
      }
    }
  }

  if (runState.phase === 'dying' && nowMs - runState.endedAt >= PLACEHOLDER_DEATH_ANIMATION_MS) {
    const { world, result } = runState;
    latchPadActions();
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

function renderArena(arena: Arena): void {
  // Placeholder silhouettes and numbered exits, rendered in native pixels.
  for (const [index, exit] of arena.exits.entries()) {
    context.strokeStyle = '#b8c7a2';
    context.lineWidth = 1;
    context.beginPath();
    context.arc(exit.x, exit.y, exit.radius, 0, Math.PI * 2);
    context.stroke();
    context.fillStyle = '#e6ddcb';
    context.font = '10px sans-serif';
    context.textAlign = 'center';
    context.fillText(String(index + 1), exit.x, exit.y + 3);
    context.textAlign = 'start';
  }
  context.fillStyle = '#6a4895';
  for (const cloud of arena.sporeClouds) {
    context.beginPath();
    context.arc(cloud.x, cloud.y, SPORELING_TUNING.cloudRadius, 0, Math.PI * 2);
    context.fill();
  }
  context.fillStyle = '#81c6d7';
  for (const drop of arena.dewdrops) {
    context.beginPath();
    context.arc(drop.x, drop.y, PLACEHOLDER_DEWDROP_DRAW_RADIUS, 0, Math.PI * 2);
    context.fill();
  }
  context.fillStyle = '#ffca83';
  for (const mote of arena.pollen) {
    context.beginPath();
    context.arc(mote.x, mote.y, PLACEHOLDER_POLLEN_RADIUS, 0, Math.PI * 2);
    context.fill();
  }
  for (const enemy of arena.enemies) {
    context.fillStyle = enemy.staggerRemaining > 0 ? '#9ee7ff' : PLACEHOLDER_ENEMY_COLORS[enemy.kind];
    context.beginPath();
    context.arc(enemy.x, enemy.y, PLACEHOLDER_ENEMY_RADIUS, 0, Math.PI * 2);
    context.fill();
    if (enemy.telegraph) {
      context.strokeStyle = '#f9a0ba';
      context.lineWidth = 1;
      context.stroke();
    }
  }
}

function render(nowMs: number): void {
  const now = simulationTicks * FIXED_DT;
  if (artScene) artScene.floor();
  else {
    context.fillStyle = '#282e39';
    context.fillRect(0, 0, NATIVE_WIDTH, NATIVE_HEIGHT);
  }

  const warden = runState.phase === 'playing' && runState.location.kind === 'warden'
    ? runState.location.warden : null;
  if (warden) renderWarden(warden);
  else if (runState.phase === 'playing' && runState.location.kind === 'room') {
    const { arena, floorIndex, room, shrine } = runState.location;
    if (artScene) artScene.arena(arena, runState.world, floorIndex, room, shrine !== null && isShrineResolved(shrine), player, now);
    else renderArena(arena);
  }

  if (!artScene && swingFlash) {
    const { x, y, angle } = swingFlash;
    const { reach, halfAngle } = SWING_ARC;
    context.beginPath();
    context.arc(x, y, reach * swingReachMultiplier(player.relics ?? []), angle - halfAngle, angle + halfAngle);
    context.lineWidth = 2;
    context.strokeStyle = '#ffb74d';
    context.stroke();
  }

  const x = Math.round(player.x);
  const y = Math.round(player.y);
  playerFlickering = runState.phase === 'playing' &&
    (player.entryGraceRemaining > 0 || player.hitGraceRemaining > 0);
  if (artScene) {
    artScene.player(player, now, playerFlickering, deathStartedAt === null ? null : (nowMs - deathStartedAt) / 1000);
    if (runState.phase === 'playing' && runState.location.kind === 'room') artScene.latched(runState.location.arena, player, now);
  } else {
    context.globalAlpha = playerFlickering ? 0.55 : 1;
    context.fillStyle = player.dashRemaining > 0 ? '#9ee7ff' : '#e6ddcb';
    context.fillRect(x - PLAYER_HURTBOX_RADIUS, y - PLAYER_HURTBOX_RADIUS, PLAYER_HURTBOX_RADIUS * 2, PLAYER_HURTBOX_RADIUS * 2);
    if (runState.phase !== 'summary') {
      if (runState.phase === 'dying') context.globalAlpha = Math.max(0, 1 - (nowMs - runState.endedAt) / PLACEHOLDER_DEATH_ANIMATION_MS);
      context.fillStyle = '#ffb74d';
      context.fillRect(x + Math.round(player.facingX * 6) - 1, y + Math.round(player.facingY * 6) - 1, 2, 2);
    }
    context.globalAlpha = 1;
  }

  const glow = runState.phase === 'playing' && runState.location.kind === 'room'
    ? getDewleechGlow(player, runState.location.arena) : null;
  lastLightRadius = applyLighting(player.oil, x, y, player.relics, glow, artScene?.art, poolEdge);
  artScene?.glow(player, now, lastLightRadius, glow !== null);
  dewleechGlowDrawn = glow !== null;
  if (runState.phase === 'playing') {
    // Placeholder emissive rendering, visible even outside the lantern mask.
    context.save();
    context.globalCompositeOperation = 'screen';
    const { emberTrails, mothDecoys } = getRelicState(player);
    context.strokeStyle = '#dc8848';
    context.lineWidth = PLACEHOLDER_EMBER_TRAIL_RADIUS * 2;
    context.lineCap = 'round';
    for (const trail of emberTrails) {
      context.beginPath();
      context.moveTo(trail.from.x, trail.from.y);
      context.lineTo(trail.to.x, trail.to.y);
      context.stroke();
    }
    context.lineCap = 'butt';
    context.fillStyle = '#f6df91';
    for (const decoy of mothDecoys) {
      context.beginPath();
      context.arc(decoy.x, decoy.y, PLACEHOLDER_MOTH_DECOY_DRAW_RADIUS, 0, Math.PI * 2);
      context.fill();
    }
    context.restore();
  }
  if (warden) {
    context.font = '10px sans-serif';
    context.fillStyle = '#f1e7d6';
    const hint = getWardenPetals(player) === 'closed' ? 'Petals closed · E to dim' : 'Petals open · Space to swing';
    context.fillText(`Moonflower Warden · ${hint}`, 8, 15);
  }
  if (fadeRemaining > 0) {
    context.save();
    context.fillStyle = PLACEHOLDER_FADE_COLOR;
    context.globalAlpha = fadeRemaining / ROOM_FADE_SECONDS;
    context.fillRect(0, 0, NATIVE_WIDTH, NATIVE_HEIGHT);
    context.restore();
  }
}

function frame(nowMs: number): void {
  pollGamepad(nowMs);
  const elapsed = Math.max(0, Math.min(nowMs - previousTime, MAX_CATCH_UP_MS)) / 1000;
  previousTime = nowMs;
  accumulator += elapsed;
  // Avoid losing a fixed tick to floating-point rounding at exact budgets.
  const steps = Math.floor(accumulator / FIXED_DT + 1e-9);
  accumulator = Math.max(0, accumulator - steps * FIXED_DT);
  for (let i = 0; i < steps; i++) {
    update(FIXED_DT);
  }
  updateRunFlow(nowMs);
  render(nowMs);
  requestAnimationFrame(frame);
}

window.addEventListener('resize', resizeCanvas);
resizeCanvas();
// Draw a non-playing placeholder title while the pack settles. No game input
// or clock runs until the final renderer is chosen (including timeout fallback).
menu.setLoading(true);
render(performance.now());
void loadArtPack().then(([art, pool]) => {
  poolEdge = pool;
  artScene = art && pool ? new ArtScene(context, art) : null;
  const pad = currentPad();
  latchPadActions(pad);
  padSuppressed = document.hidden || (pad !== null && hasGamepadActivity(pad, null));
  previousTime = performance.now();
  render(previousTime);
  artReady = true;
  menu.setLoading(false);
  requestAnimationFrame(frame);
});
