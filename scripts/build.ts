import { cpSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dir, '..');
const outdir = join(root, 'dist');
const publicDir = join(root, 'public');

rmSync(outdir, { recursive: true, force: true });

const result = await Bun.build({
  entrypoints: [join(root, 'index.html')],
  outdir,
  target: 'browser',
  minify: true,
  splitting: true,
  publicPath: '/',
});

if (!result.success) {
  for (const log of result.logs) {
    console.error(log);
  }
  process.exit(1);
}

// Copy static files (cv.pdf, og-card.png, root favicons) verbatim to dist/.
cpSync(publicDir, outdir, { recursive: true });
