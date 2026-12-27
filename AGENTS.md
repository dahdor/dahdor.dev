# dahdor.dev — Agent Notes

## Rendering (ANGLE D3D11 / WebGL2)

- Keep rendering single-pass forward within 8 draw calls and `dpr <= 1.5` (render opaque terrain before the far-plane `LEQUAL` sky dome so hardware Early-Z discards occluded sky pixels).
- Write GLSL helpers with single-return flow, clamped `exp()` arguments, non-negative `pow()` bases, zero-guarded `atan(y, x)`, and flat 1-octave `vnoise1` calls in fragment shaders.
- Tone-map explicitly in shaders (`renderer.toneMapping = THREE.NoToneMapping`): opaque layers (`SKY_FRAG`, `TEPUY_FRAG`, `BASIN_FRAG`) end with `acesFilm` -> `linearToSrgb` -> post-sRGB `ignDither`; transparent layers stop at `linearToSrgb`.
- Keep the animation loop running under `prefers-reduced-motion: reduce`; motion stays calm by default.

## Geometry & Interaction

- Keep the inner Auyán-tepuy disc (`buildTepuyGeometry`) and outer `SISTER_TEPUYS` strictly disjoint so the two meshes never Z-fight.
- Anchor Salto Ángel directly onto solid plateau stone so the summit stream bends continuously over the cliff brink from every 360° angle.
- Keep single-viewport layout (wheel zooms camera instead of scrolling), direct-manipulation drag polarity (`azimuth -= dx`, `elevation += dy`) with unclamped 360° azimuth, and shortest-arc recenter on `Space` or brand click.

## Brand & Verification

- Keep the `dahdor` wordmark lowercase, preserve the public email spelling `dahdxr@gmail.com` verbatim, and treat `public/cv.pdf` as a locked production file.
- Run `bun run verify` and visually check WebGL2 on a real GPU (zero console errors) after shader or geometry edits.
