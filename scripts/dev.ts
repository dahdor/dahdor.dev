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
    '/index.html': homepage,
  },
  async fetch(req) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return new Response('Method Not Allowed', { status: 405 });
    }
    let pathname: string;
    try {
      pathname = decodeURIComponent(new URL(req.url).pathname);
    } catch {
      return new Response('Bad Request', { status: 400 });
    }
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
