# dahdor.dev

Personal portfolio for Diego Hernández (`dahdor`) — a zero-framework, single-viewport, single-pass WebGL2 topographic monument of Auyán-tepuy and Salto Ángel at Venezuelan dawn.

## Stack

- **Toolchain:** Bun 1.5 (runtime, HTML bundler, type checker, type-aware linter, formatter, test runner — zero Vite, ESLint, Prettier, Biome, or `tsc` dependencies)
- **Rendering:** Vanilla TypeScript + Three.js + custom WebGL2 shaders (8 single-pass draw calls, no depth prepass, no multi-octave fragment FBM)

## Commands

```bash
bun install
bun run dev       # Local HMR dev server at http://127.0.0.1:4173
bun run verify    # Format check + type-aware lint + type check + tests + production build
bun fmt           # Format code in place
bun lint --fix    # Auto-fix lint issues
bun check         # Native TypeScript type check
bun test          # Unit and invariant tests
bun run build     # Production build to dist/
bun run preview   # Serve dist/ at http://127.0.0.1:4173
```

## Project Layout

```text
public/              Static icons, brand lockup, OG card, and cv.pdf
scripts/             Bun 1.5 dev, build, and preview entrypoints
src/
  i18n/              EN/ES copy dictionary and browser locale detection
  scene/
    AuyanScene.ts    WebGL2 orchestrator, input handling, and render loop
    camera.ts        Orbit defaults, shortest-arc recenter, and 360° collision safety
    pulse.ts         6-slot non-evicting Lacquer Crimson wave allocator
    terrain.ts       Procedural Auyán-tepuy & Gran Sabana SDF heightfield and mesh builders
    shaders/         Shared GLSL helpers, environment shaders, and particle/waterfall shaders
  styles/            Minimal translucent HUD and responsive layout styles
  main.ts            DOM wiring (scene mount, Space recenter, language toggle, email copy)
```
