import { SWING_ARC, swing } from './combat';
import { flare } from './flare';
import { readKeyboard } from './input';
import { createLightingMask } from './lighting';
import { createPlayer, stepPlayer } from './player';

const NATIVE_WIDTH = 320;
const NATIVE_HEIGHT = 180;
const FIXED_DT = 1 / 60;
const PLAYER_RADIUS = 4;
const PLAYER_MARGIN = 7;
const SWING_FLASH_SECONDS = 0.12;
const GAME_KEYS = new Set([
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight', 'Space', 'KeyE',
]);

declare global {
  interface Window {
    __ml?: {
      getOil(): number;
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

const { canvas, context } = getCanvas();
const player = createPlayer(NATIVE_WIDTH / 2, NATIVE_HEIGHT / 2);
const heldKeys = new Set<string>();
let dashRequested = false;
let swingRequested = false;
let swingFlash: { x: number; y: number; angle: number; remaining: number } | undefined;

window.addEventListener('keydown', (event) => {
  if (!GAME_KEYS.has(event.code)) return;
  event.preventDefault();
  heldKeys.add(event.code);
  if (event.repeat) return;

  if (event.code === 'ShiftLeft' || event.code === 'ShiftRight') dashRequested = true;
  if (event.code === 'Space') swingRequested = true;
  if (event.code === 'KeyE') flare(player, [], []);
});
window.addEventListener('keyup', (event) => heldKeys.delete(event.code));
window.addEventListener('blur', () => {
  heldKeys.clear();
  dashRequested = false;
  swingRequested = false;
});

canvas.width = NATIVE_WIDTH;
canvas.height = NATIVE_HEIGHT;
context.imageSmoothingEnabled = false;
const applyLighting = createLightingMask(context);

if (import.meta.env.DEV || import.meta.env.VITE_TEST_HOOKS === '1') {
  window.__ml = {
    getOil: () => player.oil,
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
  if (player.runEnded) return;

  stepPlayer(player, { ...readKeyboard(heldKeys), dash: dashRequested }, dt);
  dashRequested = false;

  player.x = Math.max(PLAYER_MARGIN, Math.min(NATIVE_WIDTH - PLAYER_MARGIN, player.x));
  player.y = Math.max(PLAYER_MARGIN, Math.min(NATIVE_HEIGHT - PLAYER_MARGIN, player.y));

  if (swingFlash) {
    swingFlash.remaining -= dt;
    if (swingFlash.remaining <= 0) swingFlash = undefined;
  }
  if (swingRequested) {
    swing(player, []);
    swingFlash = {
      x: player.x,
      y: player.y,
      angle: Math.atan2(player.facingY, player.facingX),
      remaining: SWING_FLASH_SECONDS,
    };
    swingRequested = false;
  }
}

function render(): void {
  context.fillStyle = '#282e39';
  context.fillRect(0, 0, NATIVE_WIDTH, NATIVE_HEIGHT);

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
  context.fillStyle = '#ffb74d';
  context.fillRect(x + Math.round(player.facingX * 6) - 1, y + Math.round(player.facingY * 6) - 1, 2, 2);

  applyLighting(player.oil, x, y);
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
  render();
  requestAnimationFrame(frame);
}

window.addEventListener('resize', resizeCanvas);
resizeCanvas();
requestAnimationFrame(frame);
