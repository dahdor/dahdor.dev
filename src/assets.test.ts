import { describe, expect, test } from 'bun:test';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dir, '..');
const PUBLIC_DIR = join(ROOT, 'public');

describe('static assets & HTML integrity', () => {
  test('every local asset referenced by index.html exists on disk and is non-empty', () => {
    const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
    const localUrls = Array.from(html.matchAll(/(?:href|src)="(\.?\/[^"]+)"/g), (m) => m[1]!);

    expect(localUrls.length).toBeGreaterThanOrEqual(6);
    for (const url of localUrls) {
      const diskPath = url.startsWith('./')
        ? join(ROOT, url.slice(2))
        : join(PUBLIC_DIR, url.slice(1));
      expect(existsSync(diskPath)).toBe(true);
      expect(statSync(diskPath).size).toBeGreaterThan(0);
    }

    const ogCard = join(PUBLIC_DIR, 'og-card.png');
    expect(existsSync(ogCard)).toBe(true);
    expect(statSync(ogCard).size).toBeGreaterThan(0);
  });

  test('preserves lowercase dahdor brand and exact public email in index.html', () => {
    const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
    expect(html).toContain('data-email="dahdxr@gmail.com"');
    expect(html).toContain('<title>dahdor —');
    expect(html).toContain('title="dahdor"');
    expect(html).not.toMatch(/\bDahdor\b/);
  });
});
