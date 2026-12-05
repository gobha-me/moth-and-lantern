// DESIGN §7a ml.title / ml.controls. Text placeholders until glyph art (#74).
// The pause Controls card (#79) can call renderControlsRows with the same
// last-used device (null maps to 'both') used by the title.
export type ControlsDevice = 'keyboard' | 'gamepad' | 'both';

interface ControlsRow {
  verb: string;
  prompt: string;
  reason?: string;
}

const VERBS = [
  { verb: 'Move', keyboard: 'W A S D or ← ↑ ↓ →', gamepad: 'Left stick or D-pad' },
  { verb: 'Swing', keyboard: 'Space', gamepad: 'X', reason: "Hit what's in front of you" },
  { verb: 'Dash', keyboard: 'Shift', gamepad: 'A', reason: 'Slip past a hit' },
  { verb: 'Flare', keyboard: 'E', gamepad: 'RB', reason: 'Shove them back. Costs 8 oil' },
  { verb: 'Pause', keyboard: 'Esc', gamepad: 'Menu' },
] as const;

export function getControlsRows(device: ControlsDevice): readonly ControlsRow[] {
  return VERBS.map(row => ({
    verb: row.verb,
    prompt: device === 'both' ? `${row.keyboard} / ${row.gamepad}` : row[device],
    ...('reason' in row ? { reason: row.reason } : {}),
  }));
}

const OTHER_DEVICE = {
  keyboard: 'Gamepad: stick · X · A · RB · Menu',
  gamepad: 'Keyboard: WASD/arrows · Space · Shift · E · Esc',
};

// Owns the contents of root, including the dimmed other-device line.
// Keep each active row device-specific; show both sets only while unset.
export function renderControlsRows(root: HTMLElement, device: ControlsDevice): void {
  const rows = getControlsRows(device).map(({ verb, prompt, reason }) => {
    const row = root.ownerDocument.createElement('div');
    row.dataset.testid = `controls-row-${verb.toLowerCase()}`;
    row.textContent = [verb, prompt, reason].filter(Boolean).join(' ');
    return row;
  });
  const other = root.ownerDocument.createElement('div');
  other.dataset.testid = 'controls-other-device';
  other.className = 'controls-other-device';
  other.hidden = device === 'both';
  if (device !== 'both') other.textContent = OTHER_DEVICE[device];
  root.replaceChildren(...rows, other);
  root.dataset.device = device;
}
