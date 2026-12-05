import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { flameRow } from '../../src/art';

describe('slice art', () => {
  it.each([[0, 'flame_small'], [34, 'flame_small'], [35, 'flame_small'], [35.01, 'flame_medium'], [36, 'flame_medium'], [70, 'flame_medium'], [70.01, 'flame_large'], [71, 'flame_large'], [100, 'flame_large']] as const)(
    'selects oil %s as %s', (oil, row) => expect(flameRow(oil)).toBe(row),
  );

  it('ships every original atlas and JSON with its manifest checksum', () => {
    const manifest = readFileSync('public/art/SHA256SUMS', 'utf8').trim().split('\n');
    const names = manifest.map(line => {
      const [hash, path] = line.split(/\s+/);
      expect(createHash('sha256').update(readFileSync(path)).digest('hex'), path).toBe(hash);
      return path.replace('public/art/', '');
    });
    expect(names.sort()).toEqual(readdirSync('public/art').filter(name => name !== 'SHA256SUMS').sort());
  });
});
