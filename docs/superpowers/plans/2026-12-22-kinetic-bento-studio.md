# Kinetic Bento Studio Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Transform FileForge's homepage and workspace chrome into an asymmetric Split-Hero + Interactive Bento Showcase + Sticky-Rail Pro Directory powered by a 3D Refractive Forge Core.

**Architecture:** We keep all 44 client-side tool engines in `src/lib/*` and `ToolRunner.tsx` intact, and overhaul the presentation layer in 4 cohesive units: (1) Three.js Refractive Forge Core + Bento/rail CSS utilities, (2) HeroLiveDropzoneCard dock variant + new `KineticBentoShowcase` with 4 interactive widgets, (3) `src/app/page.tsx` asymmetric Split-Hero and Sticky-Rail Pro Directory, and (4) `DualPaneWorkspace.tsx` architectural polish + `public/sw.js` cache bump and full Playwright/build verification.

**Tech Stack:** Next.js 16.4.6 (`output: 'export'`), React 19.3, TypeScript 5, Tailwind CSS v4, Three.js / `@react-three/fiber`, GSAP + Lenis, Lucide icons.

**Spec:** [docs/superpowers/specs/2026-12-22-kinetic-bento-studio-design.md](../specs/2026-12-22-kinetic-bento-studio-design.md)

## Global Constraints

- Preserve all 44 client-side tool engines in `src/lib/*` and `ToolRunner.tsx` without altering processing behavior.
- Maintain Next.js static export compatibility (`output: 'export'` in `next.config.ts`).
- Preserve `html:not(.dark)` light-mode contrast overrides in `src/app/globals.css`.
- Respect `@media (prefers-reduced-motion: reduce)` on all continuous animations and rAF loops.
- Dispose all newly allocated Three.js geometries and materials on unmount.
- Ensure keyboard accessibility (buttons/range inputs/ARIA attributes) on all interactive Bento widgets.

## Review Focus

- **Split-Hero Drop Dock file drop & tool routing:** Dropping or selecting a file inside `HeroLiveDropzoneCard` (`variant="dock"`) must transition smoothly to recommendations without overflowing the 5-column hero container.
- **Compression comparator pointer & keyboard clamping:** Dragging the split divider outside container bounds (`< 0%` or `> 100%`) or using keyboard arrow keys must clamp cleanly to `[4%, 96%]` without triggering text selection.
- **Forensic ELA mode switcher:** Switching between `Original`, `ELA Heatmap`, and `%%EOF Trail` must update visual state and ARIA pressed/selected states cleanly on both desktop and mobile.
- **Sticky left category rail + search interaction:** Filtering by category in the sticky rail must synchronize with URL hash events (`#pdf`, `#ai`, etc.), and typing in the hero search box must override category filtering to show live results cleanly.
- **Light-mode toggle (`html:not(.dark)`):** All newly added Bento cells, pipeline nodes, and sticky-rail telemetry cards must remain legible when dark mode is toggled off.

---

## File Structure

- Modify: `src/components/studio/GlobalSpatialCanvas.tsx` — Add subtle 3D Refractive Forge Core (`ForgeCoreMesh` icosahedron wireframe + Fresnel core + orbital ring) that reacts to scroll, drag, and `workspaceMix`.
- Modify: `src/app/globals.css` — Add `.bento-cell`, `.bento-hairline-grid`, and `.animate-signal-flow` utilities plus light-mode overrides and reduced-motion rules.
- Modify: `src/components/common/HeroLiveDropzoneCard.tsx` — Add `variant?: 'standalone' | 'dock'` prop so it renders compactly inside the 5-column split-hero dock without outer `max-w-3xl` padding.
- Create: `src/components/studio/KineticBentoShowcase.tsx` — New 12-column Bento grid with 4 interactive widgets (Compression Comparator, Forensic ELA Lab, Batch Pipeline Flow, OCR & Camera Preview).
- Modify: `src/app/page.tsx` — Replace centered hero + `Hero3DStage` + standalone Forensic Spotlight with Split-Screen Hero + `KineticBentoShowcase` + Sticky-Rail Pro Directory.
- Modify: `src/components/workspace/DualPaneWorkspace.tsx` — Align sidebar/header hairlines, active tool indicator bar, and tab switcher styling with the Bento studio aesthetic.
- Modify: `public/sw.js` — Bump `CACHE_NAME` to `'fileforge-v17'` for clean PWA refresh.

---

### Task 1: 3D Refractive Forge Core & Bento CSS Tokens

**Files:**
- Modify: `src/components/studio/GlobalSpatialCanvas.tsx`
- Modify: `src/app/globals.css`

**Interfaces:**
- Produces: `.bento-cell`, `.bento-rail`, `.animate-signal-flow` CSS classes in `src/app/globals.css`; `ForgeCoreMesh` internal Three.js group inside `SilkWaveRig` in `GlobalSpatialCanvas.tsx`.

- [ ] **Step 1: Add Bento surface & signal flow utilities in `src/app/globals.css`**
  Add `.bento-cell` (frosted `#0b0c11/82` surface with `1px` `rgba(243,242,238,0.12)` border and hover `#7dd3fc/42` accent border), `.animate-signal-flow` horizontal pulse keyframe, light-mode `html:not(.dark) .bento-cell` override, and add `.animate-signal-flow` to the `@media (prefers-reduced-motion: reduce)` rule.
- [ ] **Step 2: Add `ForgeCoreMesh` to `SilkWaveRig` in `src/components/studio/GlobalSpatialCanvas.tsx`**
  Add a `forgeGroupRef` containing:
  - Inner `IcosahedronGeometry(1.55, 0)` with translucent iridescent `MeshBasicMaterial` / custom Fresnel opacity or `MeshStandardMaterial` (`wireframe: false`, low opacity `0.08`, additive tint from `primaryColor`).
  - Outer `IcosahedronGeometry(1.72, 1)` wireframe (`wireframe: true`, `transparent: true`, `opacity: 0.22`).
  - Thin `TorusGeometry(2.35, 0.012, 8, 96)` orbital ring tilted on X/Z.
  Animate rotation in `useFrame` synced to `s.wavePhase`, `s.ndcX`/`s.ndcY`, `s.drag`, and `s.proc`, and smoothly scale/fade down when `s.workspaceMix` or `s.scroll` increases (`scale = lerp(1.0, 0.55, s.workspaceMix)`). Dispose all added geometries/materials in `useEffect` cleanup.
- [ ] **Step 3: Verify TypeScript & Lint**
  Run: `npx tsc --noEmit && npm run lint`
  Expected: Exit code 0 with zero errors.
- [ ] **Step 4: Commit**
  ```bash
  git add src/app/globals.css src/components/studio/GlobalSpatialCanvas.tsx
  git commit -m "feat(ui): add 3D refractive forge core and bento surface utilities"
  ```

---

### Task 2: Split-Hero Drop Dock & Interactive Bento Showcase

**Files:**
- Modify: `src/components/common/HeroLiveDropzoneCard.tsx`
- Create: `src/components/studio/KineticBentoShowcase.tsx`

**Interfaces:**
- Consumes: `setPendingFiles` from `@/lib/pending-file-store`, `emitSpatialActivity` from `@/components/studio/spatial-world-types`, `CrosshairCorners` from `@/components/studio/EditorialPrimitives`, `.bento-cell` from `src/app/globals.css`.
- Produces:
  - `HeroLiveDropzoneCard({ variant?: 'standalone' | 'dock' })`
  - `KineticBentoShowcase(): React.ReactElement`

- [ ] **Step 1: Add `variant?: 'standalone' | 'dock'` prop to `HeroLiveDropzoneCard` in `src/components/common/HeroLiveDropzoneCard.tsx`**
  Default `variant = 'standalone'` preserves `'max-w-3xl mx-auto px-4'` wrapper; `variant === 'dock'` renders `'w-full'` with compact dock header (`LIVE DROP DOCK • 0 KB UPLOADED`) and slightly tighter vertical padding (`p-5 sm:p-6`) so it fits cleanly inside the desktop 5-column hero dock.
- [ ] **Step 2: Create `src/components/studio/KineticBentoShowcase.tsx` with 4 interactive cells**
  Implement `'use client'` component exporting `KineticBentoShowcase`:
  1. **Compression Comparator (7 cols):** State `splitPos` (default `56`, clamped `4..96`), pointer drag + `<input type="range" aria-label="Compression comparison slider" min={4} max={96} ... />` keyboard accessibility, showing Left (`RAW PDF • 4.82 MB • 300 DPI`) vs Right (`FORGED • 612 KB • -87%`), plus `Link` to `/tools/compress-pdf`.
  2. **Forensic ELA Lab (5 cols):** State `forensicMode` (`'original' | 'ela' | 'eof'`), 3 accessible toggle buttons updating the live document inspection canvas (clean preview vs glowing amber/rose ELA splice grid vs `%%EOF` revision markers) with sweeping laser beam, plus `Link` to `/tools/fraud-detector`.
  3. **Batch Pipeline Flow (5 cols):** State `activeStage` (`0..3`) for 4 clickable stage nodes (`Drop Mixed`, `PDF Compile`, `Watermark`, `AES-256 Lock`) connected by animated `.animate-signal-flow` lines, displaying the active stage description and `Link` to `/tools/batch-pipeline`.
  4. **OCR & Camera Scan Preview (7 cols):** Animated document card with live highlighted text bounding boxes and extracted mono text preview (`INV-2026-8841 • TOTAL $1,420.00 • VERIFIED`), plus `Link` buttons to `/tools/ocr-extract-text` and `/tools/scan-to-pdf`.
- [ ] **Step 3: Verify TypeScript & Lint**
  Run: `npx tsc --noEmit && npm run lint`
  Expected: Exit code 0 with zero errors.
- [ ] **Step 4: Commit**
  ```bash
  git add src/components/common/HeroLiveDropzoneCard.tsx src/components/studio/KineticBentoShowcase.tsx
  git commit -m "feat(ui): build hero drop dock variant and interactive bento showcase"
  ```

---

### Task 3: Split-Screen Hero & Sticky-Rail Pro Directory (`src/app/page.tsx`)

**Files:**
- Modify: `src/app/page.tsx`

**Interfaces:**
- Consumes: `HeroLiveDropzoneCard` (`variant="dock"`), `KineticBentoShowcase`, `InteractiveToolCard`, `ModuleSectionHeader`, `MaskedHeading`, `MagneticPill`, `CrosshairDivider`, `ScrollReveal3D`.

- [ ] **Step 1: Convert Hero Section in `src/app/page.tsx` to asymmetric 12-column Split-Screen**
  Remove unused `Hero3DStage` import and standalone `#drop-router` section and standalone Forensic Spotlight section.
  In the hero `<section data-spatial-section="hero">`:
  - Render `max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center`:
    - **Left 7 cols (`text-center lg:text-left`):** Live engine telemetry pill, two-line `MaskedHeading`, concise subcopy, `MagneticPill` CTAs, and inline `⌘K` Command Search Bar (with live autocomplete flyout).
    - **Right 5 cols:** `<HeroLiveDropzoneCard variant="dock" />`.
  - Keep the full-width bottom kinetic capability marquee ribbon.
- [ ] **Step 2: Render `KineticBentoShowcase` as section `01 // Interactive Studio Engines`**
  Below the hero (when `searchQuery.trim()` is empty), render `CrosshairDivider` (`01 //`, `Interactive Studio Engines`, `LIVE DEMOS • DRAG & INSPECT`) wrapping `<KineticBentoShowcase />`.
- [ ] **Step 3: Upgrade `#catalog` to Sticky-Rail Pro Command-Center Directory**
  Inside `#catalog`, render `lg:grid lg:grid-cols-[260px_1fr] lg:gap-8 items-start`:
  - **Desktop Sticky Left Rail (`hidden lg:flex flex-col gap-4 sticky top-22`):**
    - Category filter list (`All` + `MODULE_ORDER`) with icons, active alabaster highlight, and right-aligned `font-mono-studio` counts.
    - Quick `Pinned Tools` indicator if `favorites.length > 0`.
    - Compact **Local RAM Telemetry** bento panel (`0 KB Uploaded`, `44 Engines`, `Offline Ready`).
  - **Mobile/Tablet Sticky Bar (`lg:hidden sticky top-18 z-30`):** Horizontal scrollable pill bar matching existing mobile UX.
  - **Right Stage:** `Popular Tools` grid (when `selectedCategory === 'all'`) + grouped or filtered `InteractiveToolCard` grid (`grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4`) with `ModuleSectionHeader`.
- [ ] **Step 4: Verify TypeScript, Lint & Build**
  Run: `npx tsc --noEmit && npm run lint && npm run build`
  Expected: Exit code 0 and `51/51` static pages generated.
- [ ] **Step 5: Commit**
  ```bash
  git add src/app/page.tsx
  git commit -m "feat(ui): implement split-screen hero, bento showcase, and sticky-rail directory"
  ```

---

### Task 4: Workspace Cohesion, PWA Cache Bump & End-to-End Verification

**Files:**
- Modify: `src/components/workspace/DualPaneWorkspace.tsx`
- Modify: `public/sw.js`

**Interfaces:**
- Consumes: `.bento-cell` from `src/app/globals.css`.

- [ ] **Step 1: Refine `DualPaneWorkspace.tsx` hairlines & active-state polish**
  Add a crisp left accent indicator bar on the active sidebar tool item and align the top telemetry strip and mode switcher pill borders with the `rgba(243,242,238,0.12)` Bento hairline style.
- [ ] **Step 2: Bump `CACHE_NAME` in `public/sw.js`**
  Update `const CACHE_NAME = 'fileforge-v16';` to `'fileforge-v17'`.
- [ ] **Step 3: Full Typecheck, Lint & Production Build**
  Run: `npx tsc --noEmit && npm run lint && npm run build`
  Expected: Exit code 0, zero TypeScript/ESLint errors, all 51 static routes exported.
- [ ] **Step 4: Headless Chrome Verification (Desktop + Mobile + Interactive Widgets)**
  Serve `out/` and run a Playwright verification script testing:
  - `/` at `1440×900` and `390×844` with `ERROR_COUNT=0` and `CANVAS_COUNT=1`
  - Dragging/updating the compression comparator range slider updates readout percentage
  - Clicking `ELA Heatmap` and `%%EOF Trail` buttons updates active forensic mode
  - Clicking `PDF Studio` in the sticky left rail filters the directory
  - Visiting `/tools/compress-pdf.html` loads cleanly with `ERROR_COUNT=0`
  - Visually inspect captured screenshots via `read_file` to confirm layout polish, contrast, and zero clipping.
- [ ] **Step 5: Commit, Push & Deploy**
  ```bash
  git add src/components/workspace/DualPaneWorkspace.tsx public/sw.js
  git commit -m "feat(ui): polish workspace chrome and bump service worker cache"
  git push origin main
  vercel --prod --yes
  ```

---

## Self-Review

- **Spec coverage:** Split-Screen Hero + Live Drop Dock (Task 2 & 3), 3D Refractive Forge Core (Task 1), 4-widget `KineticBentoShowcase` (Task 2 & 3), Sticky-Rail Pro Directory (Task 3), `DualPaneWorkspace` cohesion (Task 4), `sw.js` bump & Playwright/build/Vercel verification (Task 4). Zero gaps.
- **Type consistency:** `HeroLiveDropzoneCard` `variant?: 'standalone' | 'dock'`, `KineticBentoShowcase` export, `.bento-cell` and `.animate-signal-flow` class names all match across tasks.
- **Review Focus coverage:** Drop Dock sizing, comparator `[4%, 96%]` clamping + keyboard range, Forensic ELA button states, sticky rail + search override, and light-mode overrides are all explicitly covered in Tasks 1–4.
