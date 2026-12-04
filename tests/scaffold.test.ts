import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = process.cwd();
const htmlPath = resolve(root, 'index.html');

describe('browser scaffold', () => {
  it('provides a root page with a canvas and module entry', () => {
    expect(existsSync(htmlPath)).toBe(true);
    const html = readFileSync(htmlPath, 'utf8');
    expect(html).toMatch(/<canvas\b/i);
    expect(html).toMatch(/<script\b(?=[^>]*\btype\s*=\s*["']module["'])[^>]*>/i);
  });

  it('keeps the readable UI layer as a DOM sibling overlay of the game canvas', () => {
    const html = readFileSync(htmlPath, 'utf8');
    const canvasOpen = /<canvas\b[^>]*>/i.exec(html);
    const uiOpen = /<([a-z][\w:-]*)\b(?=[^>]*\bid\s*=\s*["']ui-layer["'])[^>]*>/i.exec(html);
    expect(canvasOpen, 'a game canvas must exist').not.toBeNull();
    expect(uiOpen, 'a DOM element with id="ui-layer" must exist').not.toBeNull();

    // Compare the nearest enclosing element for each opening tag. This catches
    // putting the UI inside the canvas while allowing either order in the DOM.
    const parentAt = (position: number): string | null => {
      const stack: string[] = [];
      const tags = /<!--[\s\S]*?-->|<\/?([a-z][\w:-]*)\b[^>]*>/gi;
      let match: RegExpExecArray | null;
      while ((match = tags.exec(html)) && match.index < position) {
        if (!match[1]) continue;
        const token = match[0];
        const tag = match[1].toLowerCase();
        if (token.startsWith('</')) {
          const index = stack.lastIndexOf(tag);
          if (index >= 0) stack.length = index;
        } else if (!/^(area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)$/i.test(tag) && !token.endsWith('/>')) {
          stack.push(tag);
        }
      }
      return stack.at(-1) ?? null;
    };

    expect(parentAt(canvasOpen!.index)).toBe(parentAt(uiOpen!.index));
    expect(html).not.toMatch(/<canvas\b[^>]*\baria-label\s*=\s*["'][^"']*(menu|dialog|text|ui)/i);
  });
});
