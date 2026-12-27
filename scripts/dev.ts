import { join, resolve, sep } from 'node:path';

import homepage from '../index.html';

const publicRoot = resolve(join(import.meta.dir, '..', 'public'));
const port = Number(process.env.PORT ?? 4173);

const server = Bun.serve({
  hostname: '127.0.0.1',
  port,
  development: {
    hmr: true,
    console: true,
  },
  routes: {
    '/': homepage,
  },
  async fetch(req) {
    const { pathname } = new URL(req.url);
    const candidate = resolve(publicRoot, `.${pathname}`);
    if (candidate.startsWith(publicRoot + sep)) {
      const file = Bun.file(candidate);
      if (await file.exists()) {
        return new Response(file);
      }
    }
    return new Response('Not Found', { status: 404 });
  },
});

console.log(`Dev server listening at ${server.url}`);
