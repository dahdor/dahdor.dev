# dahdor.dev — Agent Notes

Conventions and non-obvious invariants not expressed by `package.json`, `tsconfig.json`, or `biome.json`.

## Rendering Invariants (ANGLE D3D11 / WebGL2)

- Keep rendering strictly single-pass (`DRAW_CALL_COUNT === 8`, `dpr <= 1.5`, zero depth prepass).
- GLSL helpers must use single-return structure, clamped `exp()` arguments, non-negative `pow()` bases, zero `isnan`/`isinf`, and zero multi-octave fragment FBM (`fbm3`/`fbm4`/`fbm5`).
- Apply explicit `acesFilm` -> `linearToSrgb` -> post-sRGB IGN dither in shaders (`renderer.toneMapping = THREE.NoToneMapping`).
- Never freeze the animation loop under `prefers-reduced-motion: reduce`; motion stays gentle by default.

## Geometry & Interaction Contracts

- `buildTepuyGeometry` occupies a circular disc of exact radius `INNER_DISC_RADIUS` (`50.0`) with `includeSisterTepuys = false`; all `SISTER_TEPUYS` vertices must stay strictly outside `INNER_DISC_RADIUS + 12` to prevent inner/outer Z-fighting.
- Salto Ángel anchors physically on the plateau cornice (`evaluateRimDistance(x, z) ≈ -0.40`) so the summit stream bends continuously over solid stone with zero air gap.
- Drag polarity is direct manipulation on both axes (`azimuth -= dx`, `elevation += dy`) with unclamped 360° azimuth; `Space` and clicking the brand mark recenter via `shortestArcAzimuth` with zero scroll.
- `allocateCrimsonPulseSlot` never evicts an active in-flight wave.

## Brand & Assets

- Brand tokens: lowercase `dahdor`, `Plus Jakarta Sans`, `JetBrains Mono`, Lacquer Crimson `#C8102E`, Ink `#0E0E10`, Chalk `#F4F2EE`.
- Public email is `dahdxr@gmail.com`; `/cv.pdf` is the locked production CV.
- Run `bun run check` and verify WebGL2 visually on a real GPU (0 console errors) after any shader or geometry change.
