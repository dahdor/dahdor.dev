import { join, resolve, sep } from 'node:path';

const distRoot = resolve(join(import.meta.dir, '..', 'dist'));
const port = Number(process.env.PORT ?? 4173);

const server = Bun.serve({
  hostname: '127.0.0.1',
  port,
  async fetch(req) {
    const { pathname } = new URL(req.url);
    const rel = pathname === '/' ? '/index.html' : pathname;
    const candidate = resolve(distRoot, `.${rel}`);
    if (candidate.startsWith(distRoot + sep)) {
      const file = Bun.file(candidate);
      if (await file.exists()) {
        return new Response(file);
      }
    }
    return new Response('Not Found', { status: 404 });
  },
});

console.log(`Preview server listening at ${server.url}`);
