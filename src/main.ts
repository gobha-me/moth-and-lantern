const NATIVE_WIDTH = 320;
const NATIVE_HEIGHT = 180;
const FIXED_DT = 1 / 60;

function getCanvas(): { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D } {
  const canvas = document.querySelector<HTMLCanvasElement>('#game-canvas');
  if (!canvas) throw new Error('Game canvas was not found');
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas 2D is not available');
  return { canvas, context };
}

const { canvas, context } = getCanvas();

canvas.width = NATIVE_WIDTH;
canvas.height = NATIVE_HEIGHT;
context.imageSmoothingEnabled = false;

function resizeCanvas(): void {
  const scale = Math.max(1, Math.floor(Math.min(
    window.innerWidth / NATIVE_WIDTH,
    window.innerHeight / NATIVE_HEIGHT,
  )));
  canvas.style.width = `${NATIVE_WIDTH * scale}px`;
  canvas.style.height = `${NATIVE_HEIGHT * scale}px`;
}

function update(_dt: number): void {
  // World updates will be added with gameplay.
}

function render(): void {
  context.fillStyle = '#10131a';
  context.fillRect(0, 0, NATIVE_WIDTH, NATIVE_HEIGHT);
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
