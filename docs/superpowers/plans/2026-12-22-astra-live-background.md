# Hybrid Astra Live Background Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the liquid-silk shader rig in `GlobalSpatialCanvas.tsx` with a ChatGPT-Astra-inspired hybrid live background combining a full-viewport volumetric nebula/aurora sky, a hero-centered 3D swirling plasma core with atmospheric halo, and a depth-layered starfield.

**Architecture:** `GlobalSpatialCanvas.tsx` keeps its exported `GlobalSpatialCanvas({ worldRef })` interface and `<Canvas>` lifecycle, swapping `SilkWaveRig` for `AstraLiveRig` with three GPU shader layers synchronized to `SpatialWorldState` (`MODULE_PALETTES`, `scrollProgress`, `ndcX/Y`, `velX/Y`, `isDragging`, `isProcessing`, `pulse`, `mode`, `isDark`). `GlobalSpatialCanvasClient.tsx` updates `SpatialAtmosphereFallback` to support both light (`#eceae3`) and dark (`#060609`) themes cleanly when WebGL is unavailable or `prefers-reduced-motion` is enabled.

**Tech Stack:** Next.js 16, React 19, TypeScript, Three.js (`ShaderMaterial`), `@react-three/fiber`, Tailwind CSS v4.

**Spec:** [2026-12-22-astra-live-background-design.md](file:///Users/vigneshreddy/Desktop/fileforge/docs/superpowers/specs/2026-12-22-astra-live-background-design.md)

## Global Constraints
- Keep `GlobalSpatialCanvas` props (`{ worldRef: React.MutableRefObject<SpatialWorldState> }`) and `StudioShell.tsx` / `spatial-world-types.ts` contracts unchanged.
- Add zero new npm dependencies.
- Perform zero heap allocations (`new THREE.*`) inside `useFrame`; update shader uniforms strictly via refs.
- Preserve `dpr={[1, 2]}`, `frameloop={isTabHidden ? 'demand' : 'always'}`, `prefers-reduced-motion` skip, and WebGL error boundary fallback.
- Maintain crisp card/text legibility in dark (`#060609`) and light (`#eceae3`) modes, dimming intensity in `mode === 'tool'` and receding the hero plasma core on scroll.

## Review Focus
- **WebGL Shader Compilation:** Any GLSL syntax/precision mismatch across `ASTRA_SKY`, `ASTRA_CORE`, `ASTRA_HALO`, or `ASTRA_STAR` shaders will silently blank the canvas or log WebGL errors; verify zero WebGL/console errors in browser.
- **Light Mode Washout:** Bright additive blending against `#eceae3` can clip to white or obscure dark text; use `uIsDark`-scaled alpha/color mixing so light mode stays warm alabaster with soft pastel prism diffusion.
- **Scroll & Workspace Transition Popping:** Sudden disappearance of the plasma core as `scrollProgress` increases or when navigating to `/tools/[slug]` looks jarring; use continuous `smoothstep` fade/scale/recession driven by damped `scroll` and `workspaceMix`.
- **Tab Visibility & Reduced Motion:** Hidden tabs must pause `frameloop` (`'demand'`), and `prefers-reduced-motion: reduce` must render the static CSS fallback in `GlobalSpatialCanvasClient.tsx` in both light and dark modes.
- **Geometry/Material Disposal:** Unmounting must dispose all geometries and materials cleanly without WebGL memory leaks.

---

### Task 1: Implement `AstraLiveRig` Shaders and Scene in `GlobalSpatialCanvas.tsx`

**Files:**
- Modify: `src/components/studio/GlobalSpatialCanvas.tsx:1-660`

**Interfaces:**
- Consumes: `SpatialWorldState`, `MODULE_PALETTES`, `SpatialModule` from `./spatial-world-types`
- Produces: `GlobalSpatialCanvas: React.FC<{ worldRef: React.MutableRefObject<SpatialWorldState> }>`

- [ ] **Step 1: Replace silk shaders with Astra GLSL shaders**

In `src/components/studio/GlobalSpatialCanvas.tsx`:
- Keep compact 3D simplex noise (`snoise`) + add `fbm3` helper inside shared GLSL string snippets.
- Implement `ASTRA_SKY_VERTEX_SHADER` & `ASTRA_SKY_FRAGMENT_SHADER` for a screen-aligned full-viewport plane (`PlaneGeometry(2, 2)` rendered in clip space `gl_Position = vec4(position.xy, 0.999, 1.0)`):
  - Evaluates slow-drifting domain-warped FBM aurora/nebula ribbons + soft cursor bloom (`uPointerNdc`).
  - Blends `uBgColor`, `uMidColor`, `uColorPrimary`, and `uColorSecondary`, damped by `uWorkspaceMix` (~55% calmer in tool mode) and scaled for `uIsDark` (`1.0` dark / `0.0` light).
- Implement `ASTRA_CORE_VERTEX_SHADER`, `ASTRA_CORE_FRAGMENT_SHADER`, and `ASTRA_HALO_FRAGMENT_SHADER`:
  - Core sphere (`SphereGeometry(1.75, 96, 96)`) with subtle breathing vertex displacement, internal domain-warped plasma filaments, luminous Fresnel rim, and energy boost on `uDrag` / `uProc` / `uRipple`.
  - Additive outer halo plane (`PlaneGeometry(9.0, 9.0)`) centered with the core for soft atmospheric corona falloff.
  - Both core and halo accept `uCorePresence` (`(1.0 - smoothstep(0.05, 0.42, s.scroll)) * (1.0 - s.workspaceMix)`), smoothly fading opacity and shrinking scale as the user scrolls or opens a tool.
- Implement `ASTRA_STAR_VERTEX_SHADER` & `ASTRA_STAR_FRAGMENT_SHADER` for 180 deterministic multi-depth particles with gentle twinkle, scroll parallax, cursor swirl/repulsion (`uPointerWorld`), and light/workspace alpha attenuation.

- [ ] **Step 2: Implement `AstraLiveRig` and wire `useFrame` + disposal**

In `src/components/studio/GlobalSpatialCanvas.tsx`:
- Create `AstraLiveRig` holding `bgColorNodeRef`, `skyMeshRef`, `coreGroupRef`, `coreMeshRef`, `haloMeshRef`, and `starsRef`.
- Pre-allocate `THREE.Color` scratchpads, `THREE.Vector2` / `THREE.Vector3` / `THREE.Raycaster` / `THREE.Plane` outside `useFrame`.
- Inside `useFrame((state, delta) => ...)`:
  - Damp `ndcX/Y`, `velX/Y`, `scroll`, `ripple`, `workspaceMix`, `drag`, `proc`, and `corePresence`.
  - Lerp `bgColor`, `midColor`, `primaryColor`, `secondaryColor`, `waveSpeed`, and `waveAmp` from `MODULE_PALETTES[activeModule]`.
  - Advance monotonic `s.wavePhase`, update camera subtle parallax + `camLookAt`, project cursor onto `z = 0` plane for `s.pointerWorld`, position `coreGroupRef` gently above center in hero (`y = 0.55 + scroll * 1.9`, `scale = 0.72 + 0.28 * corePresence`), and push all uniforms via `.material.uniforms`.
- Dispose `skyGeo`, `coreGeo`, `haloGeo`, `starGeo` and their 4 `ShaderMaterial`s in `useEffect` cleanup.

- [ ] **Step 3: Typecheck `GlobalSpatialCanvas.tsx`**

Run: `npx tsc --noEmit`
Expected: Exit code 0 with zero TypeScript errors.

---

### Task 2: Align Reduced-Motion / Non-WebGL Fallback in `GlobalSpatialCanvasClient.tsx`

**Files:**
- Modify: `src/components/studio/GlobalSpatialCanvasClient.tsx:33-52`

**Interfaces:**
- Consumes: `GlobalSpatialCanvas` from `@/components/studio/GlobalSpatialCanvas`
- Produces: `GlobalSpatialCanvasClient: React.FC<{ worldRef: React.MutableRefObject<SpatialWorldState> }>`

- [ ] **Step 1: Update `SpatialAtmosphereFallback` for dark and light modes**

In `src/components/studio/GlobalSpatialCanvasClient.tsx`:
- Update `SpatialAtmosphereFallback` container classes from hardcoded `bg-[#060609]` to `bg-[#eceae3] dark:bg-[#060609]` and layer a restrained Astra radial nebula + central core glow that matches both light and dark themes cleanly.

- [ ] **Step 2: Run typecheck, lint, and static build**

Run: `npx tsc --noEmit && npm run lint && npm run build`
Expected: Exit code 0 for all three commands; static export completes cleanly into `out/`.

---

### Task 3: End-to-End Browser Verification (Dark, Light, Scroll, Tool Workspace)

**Files:**
- Verify only (no product edits unless visual/console check catches an issue)

- [ ] **Step 1: Launch local static/dev server and inspect in headless browser**

Run `npm run dev` (or serve `out/`) briefly, open `/` in headless Playwright/Chrome, and capture:
1. Console errors & page errors (must be 0, including zero WebGL shader compilation warnings/errors).
2. Screenshots of `/` hero in dark mode, `/` scrolled to tool catalog, `/` in light mode, and `/tools/merge-pdf` tool workspace.
3. Inspect screenshots via `read_file` to verify the volumetric Astra sky, centered hero plasma core, starlight, scroll fade, and card/text contrast in both themes.

- [ ] **Step 2: Commit verified changes**

```bash
git add docs/superpowers/specs/2026-12-22-astra-live-background-design.md docs/superpowers/plans/2026-12-22-astra-live-background.md src/components/studio/GlobalSpatialCanvas.tsx src/components/studio/GlobalSpatialCanvasClient.tsx
git commit -m "feat(ui): replace liquid silk with hybrid Astra live background"
```
