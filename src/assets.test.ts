import { describe, expect, test } from 'bun:test';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dir, '..');
const PUBLIC_DIR = join(ROOT, 'public');

describe('static assets & HTML integrity', () => {
  test('every local static asset referenced by index.html exists in public/ and is non-empty', () => {
    const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
    const localUrls = Array.from(html.matchAll(/(?:href|src)="(\/[^"]+)"/g), (m) => m[1]!).filter(
      (url) => !url.startsWith('/src/'),
    );

    expect(localUrls.length).toBeGreaterThanOrEqual(5);
    for (const url of localUrls) {
      const diskPath = join(PUBLIC_DIR, url.slice(1));
      expect(existsSync(diskPath)).toBe(true);
      expect(statSync(diskPath).size).toBeGreaterThan(0);
    }

    // OpenGraph card is referenced as absolute URL in meta tags.
    const ogCard = join(PUBLIC_DIR, 'og-card.png');
    expect(existsSync(ogCard)).toBe(true);
    expect(statSync(ogCard).size).toBeGreaterThan(0);
  });
});
