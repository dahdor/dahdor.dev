# dahdor.dev — Agent Notes

Invariants not expressed by `package.json`, `tsconfig.json`, or `bunfig.toml`.

## Rendering (ANGLE D3D11 / WebGL2)

- Render strictly single-pass (`DRAW_CALL_COUNT === 8`, `dpr <= 1.5`, no depth prepass).
- Write GLSL helpers with single-return flow, clamped `exp()` arguments, non-negative `pow()` bases, no `isnan`/`isinf`, and no multi-octave fragment FBM (`fbm3`/`fbm4`/`fbm5`).
- Apply `acesFilm` -> `linearToSrgb` -> post-sRGB IGN dither explicitly in shaders (`renderer.toneMapping = THREE.NoToneMapping`).
- Keep the animation loop running continuously under `prefers-reduced-motion: reduce`; motion stays calm by default.

## Geometry & Interaction

- `buildTepuyGeometry` fills a circular disc of exact radius `INNER_DISC_RADIUS` (`50.0`) with `includeSisterTepuys = false`; keep every `SISTER_TEPUYS` vertex strictly outside `INNER_DISC_RADIUS + 12` to prevent inner/outer Z-fighting.
- Anchor Salto Ángel directly on the plateau cornice (`evaluateRimDistance(x, z) ≈ -0.40`) so the summit stream bends continuously over solid stone.
- Keep direct-manipulation drag polarity on both axes (`azimuth -= dx`, `elevation += dy`) with unclamped 360° azimuth; recenter on `Space` or brand click via `shortestArcAzimuth` with zero scroll.
- `allocateCrimsonPulseSlot` preserves active in-flight waves; never evict a live slot.

## Brand & Verification

- Brand palette and type: lowercase `dahdor`, `Plus Jakarta Sans`, `JetBrains Mono`, Lacquer Crimson `#C8102E`, Ink `#0E0E10`, Chalk `#F4F2EE`; public email `dahdxr@gmail.com`; `/cv.pdf` is the locked production CV.
- Run `bun run verify` and visually check WebGL2 on a real GPU (zero console errors) after shader or geometry edits.
