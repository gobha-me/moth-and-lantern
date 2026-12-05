import { renderControlsRows, type ControlsDevice } from './controls-prompt';
import type { Player } from './player';
import type { Room } from './run';
import { getRelicState, hasRelic, oilCap, RELICS, shrineWarning } from './relics';
import { canBrighten, isShrineResolved, type ShrineChoiceRecord, type ShrineState } from './shrine';

const PLACEHOLDER_STORAGE_KEY = 'moth-and-lantern.run-history.v1';
const PLACEHOLDER_NO_RECORD = '—';
const PLACEHOLDER_NO_RELICS = 'None';
const PLACEHOLDER_VICTORY_TITLE = 'Run complete';
const PLACEHOLDER_SEED_REPLAY_NOTE = 'Replaying a seed may show different relic offers if the relic pool changes.';
const PLACEHOLDER_SHRINE_COPY = {
  leaveReason: 'Choose one option before leaving.',
  brightenConfirmation: 'You brightened your light.',
  moveOnConfirmation: 'You took nothing.',
  reservoirEmpty: 'No oil stored in the reservoir.',
  reservoirFull: 'Your light is already full.',
  steadyFlameConsequence: (before: string, after: string) => `Oil ${before} → ${after}.`,
};
const PLACEHOLDER_OIL_DISPLAY = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
const RELIC_EFFECTS: Readonly<Record<string, string>> = {
  'glass-wick': 'The light radius is 25% bigger at the same oil, but each hit drains 4 more oil.',
  'ember-trail': 'Dashing leaves a burning line for 2 s that damages enemies; each dash costs 2 oil.',
  'nightcloak': "Stingers and Sporelings outside your radius don't chase you, but pollen only flies to you from within half your radius (walk onto the rest).",
  'dew-reservoir': "Store up to 20 oil that can't be drained by hits; you can pour it back at any shrine.",
  'long-chain': 'The swing reaches 50% further, but recovers 0.15 s slower.',
  'steady-flame': 'The light floor rises (minimum radius about 25%); oil above 80 is capped at 80.',
  'moth-dust': 'A flare leaves a glowing decoy for 3 s that draws enemies; the flare costs 3 more oil.',
  'black-glass': 'Damage dealt while your oil is below 35 is doubled.',
  'petal-shield': 'Once per room, the first hit is absorbed; if you hold Dew Reservoir, it drains the stored oil instead.',
  'pollen-chorus': 'Killed enemies drop +2 pollen, but Dewdrops restore 10 instead of 20.',
};

function relicName(id: string): string {
  return RELICS.find(relic => relic.id === id)?.name ?? id;
}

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
  replaySeed: () => void,
  takeRoomExit: (exitId: string | null) => void,
  chooseShrine: (shrine: ShrineState, relicId: string | null) => void,
  pourReservoir: () => void,
  debugExitButtons: boolean,
) {
  const title = requireElement('[data-testid="title-screen"]');
  const controlsBlock = requireElement('[data-testid="controls-block"]');
  const startPrompt = requireElement('[data-testid="start-prompt"]');
  const randomButton = requireElement<HTMLButtonElement>('[data-testid="random-seed"]');
  const startButton = requireElement<HTMLButtonElement>('[data-testid="start-run"]');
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

  function startRandomRun(): void {
    startRun(randomSeed(enteredSeed()));
  }

  requireElement('form').addEventListener('submit', (event) => {
    event.preventDefault();
    startRun(enteredSeed());
  });
  randomButton.addEventListener('click', startRandomRun);
  restartButton.addEventListener('click', restartRun);
  requireElement('[data-testid="replay-seed"]').addEventListener('click', replaySeed);

  function updateTitleDevice(device: ControlsDevice): void {
    if (title.hidden || controlsBlock.dataset.device === device) return;
    renderControlsRows(controlsBlock, device);
    const confirmKey = device === 'both' ? 'Enter or A' : device === 'keyboard' ? 'Enter' : 'A';
    startPrompt.textContent = `Press ${confirmKey} to light the lantern`;
  }

  updateTitleDevice('both');
  randomButton.focus();

  function activePanel(): HTMLElement | null {
    if (!title.hidden) return title;
    if (!summary.hidden) return summary;
    if (!roomExits.hidden && roomExits.querySelector('.shrine-panel')) return roomExits;
    return null;
  }

  function enabledControls(panel: HTMLElement): HTMLElement[] {
    return [...panel.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled)')]
      .filter(control => !control.closest('[hidden]'));
  }

  function defaultControl(panel: HTMLElement, controls: HTMLElement[]): HTMLElement | undefined {
    if (panel === title) return controls.find(control => control.dataset.testid === 'random-seed');
    if (panel === roomExits) {
      // Enabled cards are the first choice; once resolved, prefer Leave
      // shrine over other actions (such as pouring a reservoir).
      return controls.find(control => control.closest('.shrine-cards')) ??
        controls.find(control => control.hasAttribute('data-shrine-leave')) ?? controls[0];
    }
    return controls[0];
  }

  function focusActiveControl(): HTMLElement | undefined {
    const panel = activePanel();
    if (!panel) return;
    const controls = enabledControls(panel);
    const control = controls.find(control => control === document.activeElement) ?? defaultControl(panel, controls);
    if (control && control !== document.activeElement) control.focus();
    return control;
  }

  function navigate(navX: number, navY: number): void {
    const panel = activePanel();
    if (!panel) return;
    const controls = enabledControls(panel);
    const focused = controls.find(control => control === document.activeElement);
    const current = focused ?? defaultControl(panel, controls);
    if (!current) return;
    let row = controls;
    let direction = navX || navY;
    if (panel === roomExits) {
      // Keep horizontal movement within the shrine card row, even at its edges.
      const cards = controls.filter(control => control.closest('.shrine-cards'));
      const other = controls.filter(control => !control.closest('.shrine-cards'));
      const inCards = cards.includes(current);
      if (navY > 0 && inCards && other.length) {
        other[0].focus();
        return;
      }
      if (navY < 0 && !inCards && cards.length && other[0] === current) {
        cards[0].focus();
        return;
      }
      row = inCards ? cards : other;
      direction = inCards ? navX : navX || navY;
    }
    const index = row.indexOf(current);
    (row[Math.max(0, Math.min(row.length - 1, index + direction))] ?? current).focus();
  }

  function confirm(): void {
    const control = focusActiveControl();
    // The seed field is typing-only. A activates buttons, never a text input.
    if (control instanceof HTMLButtonElement) control.click();
  }

  function updateShrine(shrine: ShrineState, player: Player, choice?: ShrineChoiceRecord): void {
    const held = player.relics ?? [];
    const cap = choice?.capBefore ?? oilCap(held);
    const oil = choice?.oilBefore ?? player.oil;
    const display = PLACEHOLDER_OIL_DISPLAY.format;
    const full = oil >= cap;
    const resolved = isShrineResolved(shrine);
    const status = roomExits.querySelector<HTMLElement>('[data-testid="shrine-status"]')!;
    status.textContent = choice
      ? choice.relicId !== null ? `You took ${relicName(choice.relicId)}.`
        : choice.choice === 'move-on' ? PLACEHOLDER_SHRINE_COPY.moveOnConfirmation : PLACEHOLDER_SHRINE_COPY.brightenConfirmation
      : `Oil ${display(oil)} · Relics ${held.length}/3`;

    for (const card of roomExits.querySelectorAll<HTMLElement>('[data-testid="shrine-card"]')) {
      const button = card.querySelector('button')!;
      const id = button.dataset.relicId;
      const consequence = card.querySelector<HTMLElement>('[data-testid="shrine-card-consequence"]')!;
      if (id === undefined) {
        card.querySelector<HTMLElement>('[data-testid="shrine-card-title"]')!.textContent = full ? 'Move on' : 'Brighten';
        card.querySelector<HTMLElement>('[data-testid="shrine-card-body"]')!.textContent = full
          ? 'Your light is already full.' : 'Refill your light to full.';
        consequence.textContent = full ? 'Take nothing.' : `Oil ${display(oil)} → ${display(cap)} (+${display(cap - oil)}). No relic.`;
        button.textContent = full ? 'Move on: take nothing' : 'Brighten';
        button.disabled = !canBrighten(shrine);
      } else {
        // Preserve the existing immediate Steady Flame cap; preview it honestly.
        const nextCap = oilCap([...held, id]);
        consequence.textContent = id === 'steady-flame' && oil > nextCap
          ? PLACEHOLDER_SHRINE_COPY.steadyFlameConsequence(display(oil), display(nextCap))
          : `Oil stays at ${display(oil)}.`;
        button.disabled = resolved;
      }
      const notTaken = resolved && (id ?? null) !== shrine.relicId;
      card.classList.toggle('not-taken', notTaken);
      const marker = card.querySelector<HTMLElement>('.shrine-not-taken')!;
      marker.textContent = notTaken ? 'Not taken' : '';
      marker.hidden = !notTaken;
    }

    const leaveReason = roomExits.querySelector<HTMLElement>('[data-testid="shrine-leave-reason"]')!;
    leaveReason.hidden = resolved;
    for (const button of roomExits.querySelectorAll<HTMLButtonElement>('[data-shrine-leave]')) {
      button.disabled = !resolved;
      if (resolved) button.removeAttribute('aria-describedby');
      else button.setAttribute('aria-describedby', leaveReason.id);
    }

    const pour = roomExits.querySelector<HTMLButtonElement>('[data-testid="shrine-reservoir-pour"]')!;
    const pourReason = roomExits.querySelector<HTMLElement>('#shrine-pour-reason')!;
    const stored = getRelicState(player).storedOil;
    pour.hidden = !hasRelic(held, 'dew-reservoir');
    pour.disabled = stored <= 0 || player.oil >= oilCap(held);
    pour.textContent = `Pour reservoir (${Math.floor(stored)} oil)`;
    pourReason.hidden = pour.hidden || !pour.disabled;
    if (pour.disabled) pour.setAttribute('aria-describedby', pourReason.id);
    else pour.removeAttribute('aria-describedby');
    pourReason.textContent = stored <= 0 ? PLACEHOLDER_SHRINE_COPY.reservoirEmpty : PLACEHOLDER_SHRINE_COPY.reservoirFull;
  }

  function shrinePanel(shrine: ShrineState, held: readonly string[]): HTMLElement {
    const panel = document.createElement('section');
    panel.className = 'shrine-panel';
    const heading = document.createElement('h2');
    heading.id = 'shrine-heading';
    heading.textContent = 'Bloom shrine: choose one';
    panel.setAttribute('aria-labelledby', heading.id);
    const status = document.createElement('p');
    status.id = 'shrine-status';
    status.dataset.testid = 'shrine-status';
    const group = document.createElement('div');
    group.className = 'shrine-cards';

    for (const id of [null, ...shrine.offers]) {
      const card = document.createElement('div');
      card.className = 'shrine-card';
      card.dataset.testid = 'shrine-card';
      const title = document.createElement('h3');
      title.dataset.testid = 'shrine-card-title';
      const body = document.createElement('p');
      body.dataset.testid = 'shrine-card-body';
      const consequence = document.createElement('p');
      consequence.dataset.testid = 'shrine-card-consequence';
      consequence.id = `shrine-consequence-${id ?? 'first'}`;
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.testid = id === null ? 'shrine-brighten' : 'shrine-relic';
      button.addEventListener('click', () => chooseShrine(shrine, id));
      button.setAttribute('aria-describedby', `${consequence.id} shrine-status`);
      card.append(title, body, consequence, button);

      if (id !== null) {
        title.textContent = relicName(id);
        body.textContent = RELIC_EFFECTS[id];
        button.dataset.relicId = id;
        button.textContent = `Take ${relicName(id)}`;
        const warningText = shrineWarning(held, id);
        if (warningText !== null) {
          const warning = document.createElement('span');
          warning.className = 'shrine-warning';
          warning.dataset.testid = 'shrine-relic-warning';
          warning.dataset.relicId = id;
          warning.id = `shrine-warning-${id}`;
          warning.textContent = warningText;
          button.setAttribute('aria-describedby', `${button.getAttribute('aria-describedby')} ${warning.id}`);
          card.append(warning);
        }
      }
      const notTaken = document.createElement('span');
      notTaken.className = 'shrine-not-taken';
      notTaken.id = `shrine-not-taken-${id ?? 'first'}`;
      button.setAttribute('aria-describedby', `${button.getAttribute('aria-describedby')} ${notTaken.id}`);
      notTaken.hidden = true;
      card.append(notTaken);
      group.append(card);
    }

    const pour = document.createElement('button');
    pour.type = 'button';
    pour.dataset.testid = 'shrine-reservoir-pour';
    pour.addEventListener('click', pourReservoir);
    const pourReason = document.createElement('span');
    pourReason.id = 'shrine-pour-reason';

    panel.append(heading, status, group, pour, pourReason);
    return panel;
  }

  return {
    setLoading(loading: boolean) {
      randomButton.disabled = loading;
      startButton.disabled = loading;
      if (loading) startPrompt.textContent = 'Loading…';
      else {
        // Refresh the original title hint and restore cold-load focus without
        // stealing focus from the seed field if the player has selected it.
        delete controlsBlock.dataset.device;
        updateTitleDevice('both');
        if (document.activeElement === document.body) randomButton.focus();
      }
    },
    startRandomRun,
    updateTitleDevice,
    activePanel,
    focusActiveControl,
    navigate,
    confirm,
    hide() {
      title.hidden = true;
      summary.hidden = true;
      delete summary.dataset.runOutcome;
    },
    showRoom(floorNumber: number, room: Room, shrine: ShrineState | null, player: Player, choice?: ShrineChoiceRecord) {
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
      if (shrine) {
        const reason = document.createElement('span');
        reason.id = 'shrine-leave-reason';
        reason.dataset.testid = 'shrine-leave-reason';
        reason.textContent = PLACEHOLDER_SHRINE_COPY.leaveReason;
        for (const button of buttons) {
          button.dataset.shrineLeave = '';
        }
        roomExits.replaceChildren(label, shrinePanel(shrine, player.relics ?? []), ...buttons, reason);
        updateShrine(shrine, player, choice);
      } else {
        roomExits.replaceChildren(label, ...(debugExitButtons ? buttons : []));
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
      requireElement('#summary-seed-replay-note').textContent = PLACEHOLDER_SEED_REPLAY_NOTE;
      summary.hidden = false;
      restartButton.focus();
    },
  };
}
