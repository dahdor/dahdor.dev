# dahdor.dev

Personal portfolio for Diego Hernández (`dahdor`), live at [dahdor.dev](https://dahdor.dev).

[![Auyán-tepuy and Salto Ángel WebGL2 scene at dahdor.dev](docs/preview.webp)](https://dahdor.dev)

## The story behind it

I sat down to build a portfolio and ended up on Awwwards, where I found [Here Be Monsters](https://www.awwwards.com/sites/here-be-monsters). Clicking through to its author's site, I saw "maker of experiences / stories / websites / web apps" and got stuck on a harder question: who am I, and what am I building? My first instinct was to answer by building fast. I made 37 prototypes trying to match that spectacle, cut them down to four, and still hated how they felt.

To figure out why, I asked what the person on the other side of the screen should think of me. That question made me look outside software at the people who inspire me: Messi, Max Verstappen, and Magnus Carlsen. None of them reached the top by playing for the stands. They focus on playing the game, not on performing. Designing around an audience pulls attention off the craft itself, so turning my own domain into an ad felt backwards.

Once I stopped treating the page as a pitch, I asked what it would look like as a plain expression of who I am. Two things flashed right away: Venezuela and a tepuy. Growing up around broken systems, from sluggish everyday software to much heavier damage, leaves you hating the sight of something good getting turned into ruins. Putting Auyán-tepuy and Salto Ángel at dawn on the front door comes from the opposite instinct: building something solid that catches first light.

Before sculpting the scene, I wanted the name sitting over it to carry the same weight, so I paused and redrew my `ddr` katana mark with `Plus Jakarta Sans`, `JetBrains Mono`, and Lacquer Crimson (`#C8102E`). With the brand settled, I built the tepuy and cut everything that felt bolted on: a heavy Copernicus DEM terrain test, a multi-landmark tour, origami birds, and wind streamlines. Only the dark topographic massif, the waterfall, and the dawn atmosphere survived.

## How it runs

I kept the same constraint in the codebase. Bun 1.5 handles bundling, formatting, type-aware linting, type checking, and tests. Three.js is the only runtime dependency.

The scene renders in 8 single-pass WebGL2 draw calls with adaptive resolution. It runs at 165 FPS on desktop and 31.5 FPS on zero-GPU SwiftShader software rendering, with a 123 KiB Brotli initial load.

## Controls

- Drag to orbit 360 degrees.
- Scroll or pinch to zoom.
- Click or press `Space` to send a crimson elevation pulse and recenter.

## Run locally

Requires [Bun 1.5+](https://bun.sh).

```bash
bun install
bun run dev      # Dev server at http://127.0.0.1:4173
bun run verify   # Format, lint, type check, tests, and production build
bun run smoke    # Headless Chromium WebGL2 smoke check
```
