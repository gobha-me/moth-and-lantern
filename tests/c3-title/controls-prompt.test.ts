/**
 * C3 (#64), D1 (#68), DESIGN §7a ml.title / ml.controls:
 * "Moth & Lantern"
 * "The garden has gone dark. You carry the last lantern, and its light is your life."
 * GOAL: "Reach the shrine on every floor." / "Beat the Moonflower Warden on floor 3."
 * Verbs, exact prompts and reasons below. Other device:
 * "Gamepad: stick · X · A · RB · Menu"
 * "Keyboard: WASD/arrows · Space · Shift · E · Esc"
 * "Press Enter or A to light the lantern" / "Press Enter to light the lantern" /
 * "Press A to light the lantern"; primary "Light the lantern".
 *
 * API: src/controls-prompt.ts exports getControlsRows(device:
 * 'keyboard' | 'gamepad' | 'both'): readonly { verb: string; prompt: string;
 * reason?: string }[] and renderControlsRows(root: HTMLElement, device):
 * void. The latter renders the rows and other-device line in root and sets
 * data-device, reusable for the pause Controls card (#79).
 * Ambiguities: placeholders use the literal " or " for Move alternatives,
 * " / " between the two sets; no glyph family/art, sizing or final layout
 * prescribed. Seeded run… disclosure and seed-hidden layout deferred.
 * Start prompt punctuation follows the issue contract (no trailing period).
 */
import { describe, expect, it } from 'vitest';
import { getControlsRows } from '../../src/controls-prompt';

const keyboard = [
  { verb: 'Move', prompt: 'W A S D or ← ↑ ↓ →' },
  { verb: 'Swing', prompt: 'Space', reason: "Hit what's in front of you" },
  { verb: 'Dash', prompt: 'Shift', reason: 'Slip past a hit' },
  { verb: 'Flare', prompt: 'E', reason: 'Shove them back. Costs 8 oil' },
  { verb: 'Pause', prompt: 'Esc' },
];
const gamepad = [
  { verb: 'Move', prompt: 'Left stick or D-pad' },
  { verb: 'Swing', prompt: 'X', reason: "Hit what's in front of you" },
  { verb: 'Dash', prompt: 'A', reason: 'Slip past a hit' },
  { verb: 'Flare', prompt: 'RB', reason: 'Shove them back. Costs 8 oil' },
  { verb: 'Pause', prompt: 'Menu' },
];

describe('device-aware controls rows', () => {
  it('returns the exact keyboard verbs, prompts and reasons in order', () => {
    expect(getControlsRows('keyboard')).toEqual(keyboard);
  });
  it('returns the exact gamepad verbs, prompts and reasons in order', () => {
    expect(getControlsRows('gamepad')).toEqual(gamepad);
  });
  it('shows both primary sets, once per verb, before any input', () => {
    expect(getControlsRows('both')).toEqual(keyboard.map((row, index) => ({
      ...row, prompt: row.prompt + ' / ' + gamepad[index].prompt,
    })));
  });
  it('never carries another device’s prompts into the active rows on switching', () => {
    for (const device of ['keyboard', 'gamepad', 'keyboard'] as const) {
      const prompts = getControlsRows(device).map(row => row.prompt).join(' · ');
      if (device === 'gamepad') {
        expect(prompts).not.toMatch(/W A S D|[←↑↓→]|\b(?:Space|Shift|E|Esc)\b/);
      } else {
        // A belongs to WASD too; a standalone A dash is excluded by exact rows.
        expect(prompts).not.toMatch(/Left stick|D-pad|\b(?:X|RB|Menu)\b/);
        expect(getControlsRows(device)[2].prompt).not.toBe('A');
      }
    }
  });
});
