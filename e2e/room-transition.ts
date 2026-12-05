// #47 compatibility for pre-existing tests using instant debug exit buttons.
// Their assertions concern the destination, not the transition itself; advance
// only the paused fade, leaving the entry grace to normal simulation ticks.
// Older bundles have no fade hook (the dedicated #47 suite requires it).
import type { Page } from '@playwright/test';

export async function finishRoomFade(page: Page): Promise<void> {
  const remaining = () => page.evaluate(() => {
    const hook = (window as unknown as { __ml?: {
      getRoomFeedback?(): { fadeRemaining: number } | null;
    } }).__ml;
    return hook?.getRoomFeedback?.()?.fadeRemaining ?? 0;
  });
  for (let frame = 0; frame < 15; frame++) {
    if (await remaining() <= 0) return;
    await page.clock.runFor(Math.ceil(1000 / 60));
  }
  if (await remaining() > 0) throw new Error('Room fade did not finish');
}
