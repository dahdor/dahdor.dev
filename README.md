# dahdor.dev

Personal portfolio for Diego Hernández (`dahdor`) — a single-viewport, single-pass WebGL2 topographic monument of Auyán-tepuy and Salto Ángel at Venezuelan dawn.

## Stack

- **Runtime & tests:** Bun (`bun test`)
- **Bundler & language:** Vite 6 + strict TypeScript
- **3D rendering:** Three.js + custom WebGL2 shaders (8 single-pass draw calls, no depth prepass, no multi-octave fragment FBM)
- **Lint & format:** Biome

## Commands

```bash
bun install
bun run dev       # Local dev server at http://127.0.0.1:4173
bun run check     # Lint + typecheck + test + production build
bun run format    # Auto-format and fix lint issues via Biome
```

## Project Layout

```text
public/              Static icons, brand lockup, OG card, and cv.pdf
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
