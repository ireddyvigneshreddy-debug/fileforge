# Design Spec: Hybrid Astra Live Background

**Date:** 2026-12-22
**Size:** Small change (focused on `GlobalSpatialCanvas.tsx` and `GlobalSpatialCanvasClient.tsx`)
**Status:** Proposed for approval

## Intent & Why
Replace the current displaced liquid-silk wave planes in `src/components/studio/GlobalSpatialCanvas.tsx` with a ChatGPT-Astra-inspired live background. The goal is a living, cosmic AI atmosphere—combining a calm volumetric nebula sky and depth starlight across the app with a breathing 3D plasma core centered in the hero—without hurting text or glass-card legibility in either dark or light mode.

## Goals, Non-Goals & Anti-Goals
- **Goals:**
  - Full-viewport volumetric aurora/nebula sky shader driven by `MODULE_PALETTES` and `StudioShell` state (`scrollProgress`, `ndcX/Y`, `velX/Y`, `isDragging`, `isProcessing`, `pulse`, `mode`, `isDark`).
  - Centered 3D swirling plasma core ("Astra orb") in the hero zone that breathes at idle, responds to cursor parallax and file drag/processing, and fades/recedes smoothly on scroll and in `mode === 'tool'`.
  - Depth-layered twinkling starfield/stardust with subtle cursor wake.
  - Restrained contrast in both dark (`#060609`) and light (`#eceae3`) themes, with extra dimming inside tool workspaces (`DualPaneWorkspace`).
- **Non-Goals:**
  - Modifying page layout, HTML hero components, tool cards, or the `StudioShell` context API.
  - Adding new npm dependencies.
- **Anti-Goals:**
  - A bright plasma core sitting behind dense catalog cards or tool workspace panels.
  - Harsh neon bloom in light mode that washes out dark typography.
  - Per-frame heap allocations inside `useFrame` or rendering when `prefers-reduced-motion` is active / tab is hidden.

## Constraints
- Built with Three.js + `@react-three/fiber` inside `GlobalSpatialCanvas.tsx` (`dpr={[1, 2]}`, `frameloop={isTabHidden ? 'demand' : 'always'}`).
- `GlobalSpatialCanvasClient.tsx` continues to guard WebGL availability and `prefers-reduced-motion`, updating `SpatialAtmosphereFallback` to match the restrained Astra palette and theme.
- All uniforms update via refs (React Compiler safe, zero allocations in `useFrame`).

## Approaches Considered
1. **Volumetric Astra Sky Only:** Full-viewport FBM aurora sky + starfield. Cleanest readability everywhere, but lacks the signature floating Astra orb centerpiece.
2. **Centered 3D Plasma Core Only:** Swirling 3D orb + sparse stars. Strongest orb focal point, but edges feel starker and light-mode contrast behind centered hero copy is harder to balance.
3. **Hybrid: Volumetric Sky + Hero Plasma Core (Selected):** Combines a restrained full-viewport volumetric sky and starfield across all routes with a hero-anchored 3D plasma core that smoothly dissolves/recedes on scroll and inside tool pages. Gives both the living Astra atmosphere and the iconic core without cluttering workspaces.

## Architecture & Visual Behavior
1. **Volumetric Astra Sky (`AstraSky`):** Full-screen procedural shader layer using layered 3D simplex/FBM noise to create slow-drifting nebula clouds, subtle iridescent aurora currents, and a soft cursor-following atmospheric bloom. Colors interpolate smoothly from `MODULE_PALETTES`.
2. **Hero 3D Plasma Core (`AstraCore`):** High-subdivision sphere (`SphereGeometry`) plus an additive outer atmospheric halo sprite/billboard centered behind the hero. Uses domain-warped 3D noise filaments and Fresnel rim lighting. Driven by `scrollProgress` and `workspaceMix`: full presence at hero top (`scrollProgress ≈ 0`, `mode === 'home'`), smoothly receding in scale/opacity and drifting upward as the user scrolls into the catalog or enters `mode === 'tool'`.
3. **Depth Starlight (`AstraStars`):** Multi-depth GPU points with subtle astronomical twinkle, gentle cursor swirl/repulsion, and scale/alpha attenuation in light mode and tool mode.
4. **Dark & Light Mode Restraint:**
   - **Dark (`#060609`):** Deep obsidian space, restrained cyan/indigo/module nebula glow, luminous plasma core balanced behind frosted dark glass, ~55% calmer intensity in tool mode.
   - **Light (`#eceae3`):** Warm alabaster atmospheric wash with soft pastel prism diffusion and subtle core rim/particles so dark text and cards remain crisp.

## Left to the Builder
- Tune shader noise frequencies, Fresnel powers, scroll fade curve (`smoothstep`), and light/dark opacity multipliers.
- Verify TypeScript/build checks and visually inspect dark mode, light mode, scroll transitions, and a `/tools/[slug]` workspace in a real browser.
