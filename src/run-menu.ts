import type { Player } from './player';
import type { Room } from './run';
import { getRelicState, hasRelic, oilCap, RELICS, shrineWarning } from './relics';
import { BRIGHTEN_COST, canBrighten, isShrineResolved, type ShrineState } from './shrine';

const PLACEHOLDER_STORAGE_KEY = 'moth-and-lantern.run-history.v1';
const PLACEHOLDER_NO_RECORD = '—';
const PLACEHOLDER_NO_RELICS = 'None';
const PLACEHOLDER_VICTORY_TITLE = 'Run complete';
const PLACEHOLDER_SHRINE_COPY = {
  group: 'Bloom shrine choices',
  brighten: `Brighten (${BRIGHTEN_COST} oil)`,
  relic: (id: string) => `Take ${RELICS.find(relic => relic.id === id)?.name ?? id}`,
  resolved: 'Choice made',
};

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
  chooseShrine: (shrine: ShrineState, relicId: string | null) => void,
  pourReservoir: () => void,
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

  function updateShrine(shrine: ShrineState, player: Player): void {
    const brighten = roomExits.querySelector<HTMLButtonElement>('[data-testid="shrine-brighten"]');
    if (!brighten) return;
    brighten.disabled = !canBrighten(shrine);
    const pour = roomExits.querySelector<HTMLButtonElement>('[data-testid="shrine-reservoir-pour"]');
    if (pour) {
      const stored = getRelicState(player).storedOil;
      pour.hidden = !hasRelic(player.relics ?? [], 'dew-reservoir');
      pour.disabled = stored <= 0 || player.oil >= oilCap(player.relics ?? []);
      pour.textContent = `Pour reservoir (${Math.floor(stored)} oil)`;
    }
    const resolved = isShrineResolved(shrine);
    for (const offer of roomExits.querySelectorAll<HTMLButtonElement>('[data-testid="shrine-relic"]')) {
      offer.disabled = resolved;
    }
    const status = roomExits.querySelector<HTMLElement>('.placeholder-shrine-status');
    if (status) status.hidden = !resolved;
  }

  function shrineChoices(shrine: ShrineState, held: readonly string[]): HTMLElement {
    const group = document.createElement('div');
    group.className = 'placeholder-shrine-choices';
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', PLACEHOLDER_SHRINE_COPY.group);

    const brighten = document.createElement('button');
    brighten.type = 'button';
    brighten.dataset.testid = 'shrine-brighten';
    brighten.textContent = PLACEHOLDER_SHRINE_COPY.brighten;
    brighten.addEventListener('click', () => chooseShrine(shrine, null));
    group.append(brighten);

    const pour = document.createElement('button');
    pour.type = 'button';
    pour.dataset.testid = 'shrine-reservoir-pour';
    pour.addEventListener('click', pourReservoir);
    group.append(pour);

    for (const id of shrine.offers) {
      const offer = document.createElement('button');
      offer.type = 'button';
      offer.dataset.testid = 'shrine-relic';
      offer.dataset.relicId = id;
      offer.textContent = PLACEHOLDER_SHRINE_COPY.relic(id);
      offer.addEventListener('click', () => chooseShrine(shrine, id));
      const option = document.createElement('div');
      option.className = 'placeholder-shrine-offer';
      option.append(offer);
      const warningText = shrineWarning(held, id);
      if (warningText !== null) {
        const warning = document.createElement('span');
        warning.className = 'placeholder-shrine-warning';
        warning.dataset.testid = 'shrine-relic-warning';
        warning.dataset.relicId = id;
        warning.id = `shrine-warning-${id}`;
        warning.textContent = warningText;
        offer.setAttribute('aria-describedby', warning.id);
        option.append(warning);
      }
      group.append(option);
    }

    const status = document.createElement('span');
    status.className = 'placeholder-shrine-status';
    status.textContent = PLACEHOLDER_SHRINE_COPY.resolved;
    status.hidden = true;
    group.append(status);
    return group;
  }

  return {
    enteredSeed,
    hide() {
      title.hidden = true;
      summary.hidden = true;
      delete summary.dataset.runOutcome;
    },
    showRoom(floorNumber: number, room: Room, shrine: ShrineState | null, player: Player) {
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
      if (shrine) {
        roomExits.append(shrineChoices(shrine, player.relics ?? []));
        updateShrine(shrine, player);
      }
      roomExits.hidden = false;
    },
    updateShrine,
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
