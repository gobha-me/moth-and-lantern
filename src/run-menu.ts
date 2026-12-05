import type { Room } from './run';

const PLACEHOLDER_STORAGE_KEY = 'moth-and-lantern.run-history.v1';
const PLACEHOLDER_NO_RECORD = '—';
const PLACEHOLDER_NO_RELICS = 'None';
const PLACEHOLDER_VICTORY_TITLE = 'Run complete';

export interface RunSummary {
  seed: string;
  floorsCleared: number;
  relics: readonly string[];
  elapsedMs: number;
}

interface BestRun {
  floorReached: number;
  elapsedMs: number;
}

interface RunHistory {
  lastSeed: string | null;
  best: BestRun | null;
}

let runHistory: RunHistory = { lastSeed: null, best: null };

function readRunHistory(): RunHistory {
  try {
    const saved: Partial<RunHistory> | null = JSON.parse(localStorage.getItem(PLACEHOLDER_STORAGE_KEY) ?? 'null');
    const best = saved?.best;
    return {
      lastSeed: typeof saved?.lastSeed === 'string' ? saved.lastSeed : null,
      best: best && Number.isInteger(best.floorReached) && best.floorReached >= 1 &&
        Number.isFinite(best.elapsedMs) && best.elapsedMs >= 0 ? best : null,
    };
  } catch {
    return runHistory;
  }
}

function saveRunHistory(history: RunHistory): void {
  runHistory = history;
  try {
    localStorage.setItem(PLACEHOLDER_STORAGE_KEY, JSON.stringify(history));
  } catch {
    // Keep the current tab playable when browser storage is unavailable.
  }
}

export function recordRunStart(seed: string): void {
  saveRunHistory({ ...readRunHistory(), lastSeed: seed });
}

export function recordBestRun({ floorReached, elapsedMs }: BestRun): void {
  const history = readRunHistory();
  const best = history.best;
  // Placeholder ranking: deepest floor first, then longest survival on that floor.
  if (!best || floorReached > best.floorReached ||
    (floorReached === best.floorReached && elapsedMs > best.elapsedMs)) {
    saveRunHistory({ ...history, best: { floorReached, elapsedMs } });
  }
}

export function randomSeed(previousSeed?: string): string {
  let seed: string;
  do {
    const values = crypto.getRandomValues(new Uint32Array(2));
    seed = Array.from(values, (value) => value.toString(16).padStart(8, '0')).join('');
  } while (seed === previousSeed);
  return seed;
}

function formatTime(elapsedMs: number): string {
  const seconds = Math.floor(elapsedMs / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

function requireElement<T extends HTMLElement>(selector: string): T {
  const element = document.querySelector<T>(`#ui-layer ${selector}`);
  if (!element) throw new Error(`Run menu element was not found: ${selector}`);
  return element;
}

export function createRunMenu(
  startRun: (seed: string) => void,
  restartRun: () => void,
  takeRoomExit: (exitId: string | null) => void,
) {
  const title = requireElement('[data-testid="title-screen"]');
  const summary = requireElement('[data-testid="summary-screen"]');
  const summaryTitle = requireElement('#summary-title');
  const deathTitle = summaryTitle.textContent;
  const roomExits = requireElement('#room-exits');
  const seedInput = requireElement<HTMLInputElement>('[data-testid="seed-input"]');
  const restartButton = requireElement<HTMLButtonElement>('[data-testid="restart-run"]');
  const initialSeed = randomSeed();
  const history = readRunHistory();

  seedInput.value = initialSeed;
  requireElement('#run-history').hidden = history.lastSeed === null && history.best === null;
  requireElement('[data-testid="last-seed"]').textContent = history.lastSeed ?? PLACEHOLDER_NO_RECORD;
  requireElement('[data-testid="best-floor"]').textContent = history.best?.floorReached.toString() ?? PLACEHOLDER_NO_RECORD;
  requireElement('[data-testid="best-time"]').textContent = history.best ? formatTime(history.best.elapsedMs) : PLACEHOLDER_NO_RECORD;

  function enteredSeed(): string {
    return seedInput.value.trim() ? seedInput.value : initialSeed;
  }

  requireElement('form').addEventListener('submit', (event) => {
    event.preventDefault();
    startRun(enteredSeed());
  });
  requireElement('[data-testid="random-seed"]').addEventListener('click', () => startRun(randomSeed(enteredSeed())));
  restartButton.addEventListener('click', restartRun);

  return {
    enteredSeed,
    hide() {
      title.hidden = true;
      summary.hidden = true;
      delete summary.dataset.runOutcome;
    },
    showRoom(floorNumber: number, room: Room) {
      const label = document.createElement('span');
      label.textContent = `Floor ${floorNumber} · ${room.type}`;
      const exits = room.exits.length > 0 ? room.exits : [null];
      const buttons = exits.map((exitId, index) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = room.type === 'shrine' ? 'Leave shrine' : `Exit ${index + 1}`;
        button.addEventListener('click', () => takeRoomExit(exitId));
        return button;
      });
      roomExits.replaceChildren(label, ...buttons);
      roomExits.hidden = false;
    },
    hideRoom() {
      roomExits.hidden = true;
    },
    showSummary(result: RunSummary, outcome: 'won' | 'lost') {
      summary.dataset.runOutcome = outcome;
      summaryTitle.textContent = outcome === 'won' ? PLACEHOLDER_VICTORY_TITLE : deathTitle;
      requireElement('[data-testid="summary-seed"]').textContent = result.seed;
      requireElement('[data-testid="summary-floors"]').textContent = String(result.floorsCleared);
      requireElement('[data-testid="summary-relics"]').textContent = result.relics.join(', ') || PLACEHOLDER_NO_RELICS;
      requireElement('[data-testid="summary-time"]').textContent = formatTime(result.elapsedMs);
      summary.hidden = false;
      restartButton.focus();
    },
  };
}
