/**
 * Zero-dependency headless Chromium WebGL2 smoke test for the built dist/ bundle.
 *
 * Run via:
 *   bun run smoke
 *   bun run smoke -- --software
 */

import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';

const DIST_ROOT = resolve(join(import.meta.dir, '..', 'dist'));

interface CdpMessage {
  id?: number;
  method?: string;
  sessionId?: string;
  params?: Record<string, unknown>;
  result?: Record<string, unknown>;
  error?: { code?: number; message?: string };
}

interface PendingCall {
  resolve: (value: Record<string, unknown>) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

type EventListener = (method: string, params: Record<string, unknown>, sessionId?: string) => void;

class CdpClient {
  private readonly ws: WebSocket;
  private nextId = 1;
  private readonly pending = new Map<number, PendingCall>();
  private readonly listeners = new Set<EventListener>();

  private constructor(ws: WebSocket) {
    this.ws = ws;
    ws.addEventListener('message', (event) => {
      const raw = typeof event.data === 'string' ? event.data : String(event.data);
      const msg = JSON.parse(raw) as CdpMessage;
      if (msg.id !== undefined) {
        const call = this.pending.get(msg.id);
        if (!call) return;
        this.pending.delete(msg.id);
        clearTimeout(call.timer);
        if (msg.error) {
          call.reject(
            new Error(`CDP error (${msg.error.code ?? '?'}): ${msg.error.message ?? ''}`),
          );
        } else {
          call.resolve(msg.result ?? {});
        }
        return;
      }
      if (msg.method) {
        const params = msg.params ?? {};
        for (const listener of this.listeners) {
          listener(msg.method, params, msg.sessionId);
        }
      }
    });
    ws.addEventListener('close', () => {
      for (const [, call] of this.pending) {
        clearTimeout(call.timer);
        call.reject(new Error('CDP WebSocket closed'));
      }
      this.pending.clear();
    });
  }

  static connect(wsUrl: string, timeoutMs = 10_000): Promise<CdpClient> {
    return new Promise((res, rej) => {
      const ws = new WebSocket(wsUrl);
      const timer = setTimeout(() => {
        ws.close();
        rej(new Error(`Timed out connecting to CDP at ${wsUrl}`));
      }, timeoutMs);
      ws.addEventListener('open', () => {
        clearTimeout(timer);
        res(new CdpClient(ws));
      });
      ws.addEventListener('error', () => {
        clearTimeout(timer);
        rej(new Error(`WebSocket connection failed for ${wsUrl}`));
      });
    });
  }

  onEvent(listener: EventListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  send(
    method: string,
    params: Record<string, unknown> = {},
    sessionId?: string,
    timeoutMs = 15_000,
  ): Promise<Record<string, unknown>> {
    if (this.ws.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error(`CDP WebSocket is not open (state=${this.ws.readyState})`));
    }
    const id = this.nextId++;
    return new Promise((res, rej) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        rej(new Error(`CDP call timed out: ${method}`));
      }, timeoutMs);
      this.pending.set(id, { resolve: res, reject: rej, timer });
      const payload: Record<string, unknown> = { id, method, params };
      if (sessionId) payload.sessionId = sessionId;
      try {
        this.ws.send(JSON.stringify(payload));
      } catch (err) {
        this.pending.delete(id);
        clearTimeout(timer);
        rej(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  async evaluate<T>(expression: string, sessionId: string): Promise<T> {
    const res = await this.send(
      'Runtime.evaluate',
      { expression, returnByValue: true, awaitPromise: true },
      sessionId,
    );
    const exception = res.exceptionDetails as { text?: string } | undefined;
    if (exception) {
      throw new Error(`Page evaluation threw: ${exception.text ?? 'unknown error'}`);
    }
    const remote = res.result as { value?: T } | undefined;
    return remote?.value as T;
  }

  close(): void {
    if (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING) {
      this.ws.close();
    }
  }
}

function requireCheck(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(message);
  }
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function formatConsoleArg(arg: { value?: unknown; description?: string }): string {
  if (
    typeof arg.value === 'string' ||
    typeof arg.value === 'number' ||
    typeof arg.value === 'boolean'
  ) {
    return String(arg.value);
  }
  return arg.description ?? '';
}

function findChromeExecutable(): string {
  const override = process.env.CHROME_PATH;
  if (override) {
    if (!existsSync(override)) {
      throw new Error(`CHROME_PATH does not exist: ${override}`);
    }
    return override;
  }

  const candidates: string[] = [];
  if (process.platform === 'win32') {
    const programFiles = process.env.ProgramFiles ?? 'C:\\Program Files';
    const programFilesX86 = process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)';
    const localAppData = process.env.LOCALAPPDATA ?? '';
    candidates.push(
      join(programFiles, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      join(programFilesX86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      ...(localAppData
        ? [join(localAppData, 'Google', 'Chrome', 'Application', 'chrome.exe')]
        : []),
      join(programFiles, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      join(programFilesX86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    );
  } else if (process.platform === 'darwin') {
    candidates.push(
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
    );
  } else {
    for (const bin of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser']) {
      const resolved = Bun.which(bin);
      if (resolved) candidates.push(resolved);
    }
  }

  for (const path of candidates) {
    if (existsSync(path)) return path;
  }
  throw new Error('No Chrome/Chromium executable found (set CHROME_PATH to override).');
}

function startDistServer(): ReturnType<typeof Bun.serve> {
  return Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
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
      const rel = pathname === '/' ? '/index.html' : pathname;
      const candidate = resolve(DIST_ROOT, `.${rel}`);
      if (candidate.startsWith(DIST_ROOT + sep)) {
        const file = Bun.file(candidate);
        if (await file.exists()) {
          return new Response(file);
        }
      }
      return new Response('Not Found', { status: 404 });
    },
  });
}

async function waitForDevToolsUrl(
  stderr: ReadableStream<Uint8Array>,
  timeoutMs = 15_000,
): Promise<string> {
  const reader = stderr.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let timer: ReturnType<typeof setTimeout> | undefined;

  const readPromise = (async () => {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) {
        throw new Error(`Chrome exited before exposing DevTools endpoint:\n${buffer}`);
      }
      buffer += decoder.decode(value, { stream: true });
      const match = buffer.match(/DevTools listening on (ws:\/\/\S+)[\r\n]/);
      if (match?.[1]) {
        return match[1];
      }
    }
  })();

  const timeoutPromise = new Promise<never>((_, rej) => {
    timer = setTimeout(() => {
      rej(new Error(`Timed out waiting for Chrome DevTools URL:\n${buffer}`));
    }, timeoutMs);
  });

  try {
    return await Promise.race([readPromise, timeoutPromise]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    await reader.cancel().catch(() => {});
  }
}

async function checkCvEndpoint(baseUrl: string): Promise<number> {
  const res = await fetch(`${baseUrl}/cv.pdf`);
  const body = await res.arrayBuffer();
  requireCheck(
    res.status === 200 && body.byteLength > 0,
    `/cv.pdf returned status=${res.status}, bytes=${body.byteLength}`,
  );
  return body.byteLength;
}

interface ViewportMetrics {
  overflowX: number;
  overflowY: number;
  canvasW: number;
  canvasH: number;
  fallbackHidden: boolean;
  lang: string;
}

interface BoxCenter {
  x: number;
  y: number;
}

async function runViewportCheck(
  cdp: CdpClient,
  baseUrl: string,
  label: string,
  width: number,
  height: number,
  sweepOrbit: boolean,
): Promise<void> {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];

  const ctx = await cdp.send('Target.createBrowserContext');
  const browserContextId = asString(ctx.browserContextId);
  requireCheck(browserContextId.length > 0, `${label}: failed to create BrowserContext`);

  let unsub: (() => void) | undefined;
  try {
    const target = await cdp.send('Target.createTarget', {
      url: 'about:blank',
      browserContextId,
    });
    const targetId = asString(target.targetId);
    const attached = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
    const sessionId = asString(attached.sessionId);
    requireCheck(sessionId.length > 0, `${label}: failed to attach to target`);

    let resolveDomLoaded: (() => void) | undefined;
    const domLoadedPromise = new Promise<void>((res) => {
      resolveDomLoaded = res;
    });

    unsub = cdp.onEvent((method, params, sid) => {
      if (sid !== sessionId) return;
      if (method === 'Page.domContentEventFired') {
        resolveDomLoaded?.();
        return;
      }
      if (method === 'Runtime.consoleAPICalled') {
        const type = asString(params.type);
        const args =
          (params.args as Array<{ value?: unknown; description?: string }> | undefined) ?? [];
        const text = args.map(formatConsoleArg).join(' ');
        if (type === 'error' || text.includes('THREE.WebGLProgram')) {
          consoleErrors.push(text);
        }
      } else if (method === 'Log.entryAdded') {
        const entry = params.entry as { level?: unknown; text?: unknown } | undefined;
        const level = asString(entry?.level);
        const text = asString(entry?.text);
        if (level === 'error' || text.includes('THREE.WebGLProgram')) {
          consoleErrors.push(text);
        }
      } else if (method === 'Runtime.exceptionThrown') {
        const details = params.exceptionDetails as
          { text?: string; exception?: { description?: string } } | undefined;
        pageErrors.push(
          details?.exception?.description ?? details?.text ?? 'Uncaught page exception',
        );
      }
    });

    await cdp.send('Page.enable', {}, sessionId);
    await cdp.send('Runtime.enable', {}, sessionId);
    await cdp.send('Log.enable', {}, sessionId);
    await cdp.send(
      'Emulation.setDeviceMetricsOverride',
      { width, height, deviceScaleFactor: 1, mobile: !sweepOrbit },
      sessionId,
    );

    const nav = await cdp.send('Page.navigate', { url: baseUrl }, sessionId);
    const navError = asString(nav.errorText);
    requireCheck(navError.length === 0, `${label}: navigation failed (${navError})`);

    let domTimer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        domLoadedPromise,
        new Promise<never>((_, rej) => {
          domTimer = setTimeout(
            () => rej(new Error(`${label}: timed out waiting for DOMContentLoaded`)),
            15_000,
          );
        }),
      ]);
    } finally {
      if (domTimer !== undefined) clearTimeout(domTimer);
    }

    const deadline = Date.now() + 15_000;
    let ready = false;
    while (Date.now() < deadline) {
      try {
        ready = await cdp.evaluate<boolean>(
          `(() => {
            if (document.readyState === 'loading') return false;
            const canvas = document.getElementById('scene-canvas');
            if (!canvas) return false;
            const loader = document.getElementById('app-loader');
            return !loader || loader.classList.contains('is-ready');
          })()`,
          sessionId,
        );
      } catch (err) {
        if (!String(err).includes('Execution context was destroyed')) throw err;
      }
      if (ready) break;
      await Bun.sleep(100);
    }
    requireCheck(ready, `${label}: #app-loader did not dismiss within 15s`);
    await Bun.sleep(400);

    const metrics = await cdp.evaluate<ViewportMetrics>(
      `(() => {
        const canvas = document.getElementById('scene-canvas');
        const fallback = document.getElementById('webgl-fallback');
        return {
          overflowX: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
          overflowY: Math.max(0, document.documentElement.scrollHeight - window.innerHeight),
          canvasW: canvas ? canvas.width : 0,
          canvasH: canvas ? canvas.height : 0,
          fallbackHidden: fallback ? fallback.hidden : false,
          lang: document.documentElement.lang,
        };
      })()`,
      sessionId,
    );

    requireCheck(
      metrics.canvasW > 0 && metrics.canvasH > 0,
      `${label}: zero canvas ${JSON.stringify(metrics)}`,
    );
    requireCheck(metrics.fallbackHidden, `${label}: WebGL fallback visible`);
    requireCheck(metrics.overflowX === 0, `${label}: horizontal overflow ${metrics.overflowX}px`);
    requireCheck(metrics.overflowY === 0, `${label}: vertical overflow ${metrics.overflowY}px`);

    if (sweepOrbit) {
      const cx = width * 0.5;
      const cy = height * 0.55;
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: cx, y: cy }, sessionId);
      await cdp.send(
        'Input.dispatchMouseEvent',
        { type: 'mousePressed', x: cx, y: cy, button: 'left', clickCount: 1 },
        sessionId,
      );
      for (let step = 1; step <= 8; step++) {
        await cdp.send(
          'Input.dispatchMouseEvent',
          { type: 'mouseMoved', x: cx + step * 48, y: cy - 12, buttons: 1 },
          sessionId,
        );
        await Bun.sleep(35);
      }
      await cdp.send(
        'Input.dispatchMouseEvent',
        { type: 'mouseReleased', x: cx + 8 * 48, y: cy - 12, button: 'left', clickCount: 1 },
        sessionId,
      );
      await cdp.send(
        'Input.dispatchKeyEvent',
        { type: 'keyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 },
        sessionId,
      );
      await cdp.send(
        'Input.dispatchKeyEvent',
        { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 },
        sessionId,
      );
      await Bun.sleep(150);

      const scrollY = await cdp.evaluate<number>('window.scrollY', sessionId);
      requireCheck(scrollY === 0, `${label}: Space scrolled page to ${scrollY}px`);
    }

    const langCenter = await cdp.evaluate<BoxCenter | null>(
      `(() => {
        const btn = document.getElementById('lang-toggle');
        if (!btn) return null;
        const r = btn.getBoundingClientRect();
        return { x: r.left + r.width * 0.5, y: r.top + r.height * 0.5 };
      })()`,
      sessionId,
    );
    requireCheck(langCenter !== null, `${label}: #lang-toggle not found`);
    if (langCenter) {
      await cdp.send(
        'Input.dispatchMouseEvent',
        { type: 'mousePressed', x: langCenter.x, y: langCenter.y, button: 'left', clickCount: 1 },
        sessionId,
      );
      await cdp.send(
        'Input.dispatchMouseEvent',
        { type: 'mouseReleased', x: langCenter.x, y: langCenter.y, button: 'left', clickCount: 1 },
        sessionId,
      );
    }

    const afterLang = await cdp.evaluate<{ lang: string; overflowX: number; overflowY: number }>(
      `({
        lang: document.documentElement.lang,
        overflowX: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
        overflowY: Math.max(0, document.documentElement.scrollHeight - window.innerHeight),
      })`,
      sessionId,
    );
    requireCheck(
      afterLang.lang !== metrics.lang,
      `${label}: language toggle stayed ${metrics.lang}`,
    );
    requireCheck(
      afterLang.overflowX === 0,
      `${label}: horizontal overflow after lang switch (${afterLang.overflowX}px)`,
    );
    requireCheck(
      afterLang.overflowY === 0,
      `${label}: vertical overflow after lang switch (${afterLang.overflowY}px)`,
    );

    requireCheck(
      consoleErrors.length === 0,
      `${label}: console errors: ${JSON.stringify(consoleErrors)}`,
    );
    requireCheck(pageErrors.length === 0, `${label}: page errors: ${JSON.stringify(pageErrors)}`);
    console.log(`PASS [${label} ${width}x${height}] canvas=${metrics.canvasW}x${metrics.canvasH}`);
  } finally {
    unsub?.();
    await cdp.send('Target.disposeBrowserContext', { browserContextId }).catch(() => {});
  }
}

async function waitForExit(
  proc: ReturnType<typeof Bun.spawn>,
  timeoutMs: number,
): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      proc.exited.then(() => true),
      new Promise<boolean>((res) => {
        timer = setTimeout(() => res(false), timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

async function main(): Promise<void> {
  const software = process.argv.includes('--software');

  if (!existsSync(join(DIST_ROOT, 'index.html'))) {
    throw new Error('dist/index.html missing — run `bun run build` first.');
  }

  const chromePath = findChromeExecutable();

  let server: ReturnType<typeof Bun.serve> | undefined;
  let userDataDir: string | undefined;
  let proc: ReturnType<typeof Bun.spawn> | undefined;
  let cdp: CdpClient | undefined;

  try {
    server = startDistServer();
    const baseUrl = server.url.origin;
    userDataDir = mkdtempSync(join(tmpdir(), 'dahdor-smoke-'));

    const chromeArgs = [
      '--headless=new',
      '--remote-debugging-port=0',
      `--user-data-dir=${userDataDir}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-background-networking',
      '--disable-sync',
      '--mute-audio',
      '--enable-webgl',
      '--ignore-gpu-blocklist',
      '--use-gl=angle',
      ...(software ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : []),
    ];

    proc = Bun.spawn([chromePath, ...chromeArgs], {
      stdout: 'ignore',
      stderr: 'pipe',
    });

    const cvBytes = await checkCvEndpoint(baseUrl);
    console.log(`PASS [/cv.pdf] 200 OK (${cvBytes.toLocaleString('en-US')} bytes)`);

    const wsUrl = await waitForDevToolsUrl(proc.stderr as ReadableStream<Uint8Array>);
    cdp = await CdpClient.connect(wsUrl);

    await runViewportCheck(cdp, baseUrl, 'desktop', 1440, 900, true);
    await runViewportCheck(cdp, baseUrl, 'mobile', 390, 844, false);
  } finally {
    if (cdp) {
      await cdp.send('Browser.close').catch(() => {});
      cdp.close();
    }
    if (proc) {
      if (!(await waitForExit(proc, 3000))) {
        proc.kill();
        if (!(await waitForExit(proc, 2000))) {
          proc.kill(9);
          await waitForExit(proc, 1000);
        }
      }
    }
    if (server) {
      await server.stop(true);
    }
    if (userDataDir) {
      try {
        rmSync(userDataDir, { recursive: true, force: true });
      } catch {
        // Best-effort cleanup of temp Chrome profile on Windows.
      }
    }
  }
}

await main();
