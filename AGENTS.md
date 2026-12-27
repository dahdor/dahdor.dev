# dahdor.dev — Agent Notes

## Rendering (ANGLE D3D11 / WebGL2)

- Keep rendering single-pass forward with opaque terrain drawn before the far-plane `LEQUAL` sky dome so hardware Early-Z discards occluded sky pixels.
- Write GLSL helpers with single-return flow, clamped `exp()` arguments, non-negative `pow()` bases, zero-guarded `atan(y, x)`, and flat 1-octave `vnoise1` calls in fragment shaders.
- Keep the animation loop running under `prefers-reduced-motion: reduce`; motion stays calm by default.

## Geometry, Interaction & Bundling

- Anchor Salto Ángel directly onto solid plateau stone so the summit stream bends continuously over the cliff brink from every 360° angle.
- Keep single-viewport layout (wheel zooms camera instead of scrolling), direct-manipulation drag polarity (`azimuth -= dx`, `elevation += dy`) with unclamped 360° azimuth, and shortest-arc recenter on `Space` or brand click.
- Reference bundled assets in `index.html` with relative `./public/...` paths so `Bun.build` resolves them; `scripts/build.ts` copies `public/` verbatim to `dist/` for root URLs like `/cv.pdf`.
- Update `public/cv.pdf` only when given a replacement file; keep the existing binary untouched otherwise.

## Review & Verification

- In review, guard non-mechanical frame-rate and lifecycle invariants: `dt`-independent damping, 60Hz-safe adaptive DPR thresholds, and complete pointer-capture / `webglcontextlost` / `pagehide` teardown.
- Run `bun run verify` and `bun run smoke` (`bun run smoke -- --software` for SwiftShader) after shader, geometry, or layout edits.
