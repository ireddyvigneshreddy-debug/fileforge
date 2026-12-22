# FileForge — Kinetic Bento Studio UI & Layout Design

**Date:** 2026-12-22
**Status:** Draft — Pending Approval

## 1. Intent & Why

FileForge already has 44 working client-side engines and a Three.js WebGL silk/particle background, but its homepage reads like a conventional vertical stack of rounded cards. The goal is to transform the interface into an **extreme, flagship-grade studio** that feels alive, interactive, and unmistakably professional from the first viewport:

- **Immediate utility above the fold:** Users see and can drop files directly into an active Drop Dock in the hero without scrolling past marketing copy.
- **Interactive proof over static claims:** Replace static showcase slates with interactive widgets (a draggable compression comparator, clickable forensic ELA scanner, live pipeline flow, and OCR bounding-box preview).
- **Pro workstation navigation:** Give the 44-tool directory a sticky left category rail and live local-RAM telemetry bar on desktop, while preserving clean mobile responsiveness.

## 2. Approaches Considered

1. **Direction 1 — Kinetic Bento Studio (Selected):** Asymmetric split-screen hero with a live Drop Dock, architectural Bento grid of interactive mini-demos, a subtle 3D refractive Forge Core in the persistent WebGL canvas, and a sticky-rail pro directory. Combines flagship visual polish with instant one-click access to every tool.
2. **Direction 2 — Monolithic 3D Exhibition:** Scroll-pinned `100vh` WebGL chapters with a slide-over tool drawer. Rejected as primary layout because it slows down returning users who want immediate file drop and fast tool selection.
3. **Direction 3 — Pro Workstation OS:** Zero-scroll `100dvh` desktop app shell on `/`. Rejected because it sacrifices landing visual impact and product storytelling for first-time visitors.

## 3. Visual & Token System

- **Core Palette:**
  - Deep Obsidian Canvas: `#060609`
  - Elevated Bento Surface: `#0B0C11` (translucent frosted obsidian over WebGL)
  - Architectural Hairline Border: `rgba(243, 242, 238, 0.12)` (hover `rgba(125, 211, 252, 0.42)`)
  - Primary Alabaster Ink: `#F3F2EE`
  - Muted Steel Secondary Ink: `#9395A0`
  - Accents: Cyan `#7DD3FC`, Indigo `#A5B4FC`, Emerald `#6EE7B7`, Rose `#FB7185`, Amber `#FDE68A`
- **Typography:**
  - Display & UI: `Space Grotesk` (`--font-sans`), tight tracking (`-0.04em` hero, `-0.025em` section titles)
  - Telemetry & Micro-Readouts: `JetBrains Mono` (`--font-mono`)
- **Light Mode Parity:** Preserve `html:not(.dark)` overrides in `src/app/globals.css` so toggling light mode keeps crisp contrast across all new Bento and rail surfaces.
- **Motion Principles:** Meaningful, state-driven motion (pointer-tracked comparator, mode toggles, WebGL camera/core reaction, staggered grid transitions). All continuous CSS animations respect `@media (prefers-reduced-motion: reduce)`.

## 4. Architecture & Components

### A. Hero Stage — Asymmetric Split-Screen (`src/app/page.tsx` + `HeroLiveDropzoneCard.tsx`)
- **Desktop (`lg:` 12-column grid):**
  - **Left 7 columns (left-aligned):** Live `44 WASM Engines Online • Zero Uploads` telemetry pill, oversized two-line `MaskedHeading` (`Sculpting Every File.` / `Instantly In-Browser.`), concise 2-line studio description, `MagneticPill` CTAs (`Explore 44 Tools`, `Forensic Tamper Lab`), and the inline `⌘K` Command Search Bar with live autocomplete dropdown.
  - **Right 5 columns:** `HeroLiveDropzoneCard` promoted right into the hero fold as an elevated **Live Drop Dock** (with `variant="dock"` styling, orbital upload halo, format pills, and instant smart tool routing as soon as a file is dropped).
- **WebGL Centerpiece (`src/components/studio/GlobalSpatialCanvas.tsx`):**
  - Keep the dual liquid-silk shader layers and 135 spatial luminescence particles.
  - Add a subtle sculptural **3D Refractive Forge Core** (wireframe + iridescent Fresnel octahedron/icosahedron prism with faint orbital ring) positioned gracefully in the background behind the hero split seam, subtly scaling down/receding (`uWorkspaceMix` / `scrollProgress`) as the user scrolls down or opens a tool workspace so foreground legibility stays sharp.
- **Hero Bottom Edge:** Full-width seamless kinetic marquee ribbon of engine capabilities.

### B. Interactive Bento Showcase (`src/components/studio/KineticBentoShowcase.tsx`)
Replaces the passive `Hero3DStage` + standalone static Forensic Spotlight with a cohesive architectural Bento grid (`max-w-7xl`, 12-column desktop grid, crisp `1px` hairline frames):
1. **Cell 1 (7 cols) — Interactive Compression Comparator (`/tools/compress-pdf`):**
   - Pointer/touch-draggable vertical comparison divider (`0%`–`100%`) comparing a simulated `4.82 MB` high-res document side vs. `612 KB` Target-KB output (`-87%`).
   - Live dynamic clarity/size readout pill + direct `Open Compress Studio` CTA.
2. **Cell 2 (5 cols) — Interactive Forensic ELA Lab (`/tools/fraud-detector`):**
   - Interactive 3-mode selector (`Original` | `ELA Heatmap` | `%%EOF Trail`) that visibly transforms the preview canvas (clean doc vs. glowing tamper hotspot grid vs. PDF revision log) with a sweeping laser beam.
   - Direct `Launch Forensic Lab` CTA.
3. **Cell 3 (5 cols) — Live Batch Pipeline Flow (`/tools/batch-pipeline`):**
   - Animated 4-node connected pipeline (`Drop Mixed` → `PDF Compile` → `Watermark` → `AES-256 Lock`) with flowing signal pulse along connector lines.
   - Clicking any node highlights its stage description; includes `Open Pipeline Studio` link.
4. **Cell 4 (7 cols) — WASM OCR & Camera Scan Preview (`/tools/ocr-extract-text` & `/tools/scan-to-pdf`):**
   - Animated document scan frame with bounding-box highlights and live structured text extraction preview alongside quick-launch pills for `OCR Extractor` and `Camera Scan to PDF`.

### C. Pro Command-Center Tool Directory (`src/app/page.tsx`)
- **Desktop (`lg:`):** Two-column sticky command layout (`lg:grid-cols-[260px_1fr] gap-8 items-start`):
  - **Sticky Left Rail:** Search input trigger (`⌘K`), vertical category selector (`All`, `AI & OCR`, `PDF Studio`, `Image Lab`, `Office`, `Security`) with active alabaster pill, category icons, live tool counts, `Pinned Favorites` quick count, and a compact **Local RAM Telemetry** footer (`0 KB Network • Offline Ready`).
  - **Right Grid Stage:** Popular Tools strip (when `All` is active and no search query) + grouped or filtered `InteractiveToolCard` grids (`grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4`) with `ModuleSectionHeader`.
- **Mobile / Tablet (`< lg`):** Sticky horizontal category pill bar remains accessible above the grid.
- **Search Active:** When `searchQuery` is non-empty, renders the dedicated live search results grid seamlessly.

### D. Workspace Cohesion (`src/components/workspace/DualPaneWorkspace.tsx`)
- Refine sidebar & top telemetry bar hairlines, active tool pill glow, and tab switcher (`Active Workspace` / `Batch Pipeline Studio` / `Client-Side OCR`) to visually match the upgraded Bento studio aesthetic without altering tool behavior.

## 5. Non-Goals & Constraints

- **No changes to client-side processing engines** in `src/lib/*` or `ToolRunner.tsx` tool execution logic.
- **Static export compatibility:** Must build cleanly with Next.js `output: 'export'` (`next.config.ts`) — no server-only runtime routes or dynamic API endpoints.
- **Performance & Accessibility:** Zero layout thrash on scroll, clean disposal of Three.js geometries/materials, keyboard-accessible interactive widgets (ARIA/button controls on comparator & forensic tabs), and `prefers-reduced-motion` support.

## 6. Verification Plan

1. `npx tsc --noEmit && npm run lint && npm run build` passes cleanly (`0` errors, all static routes exported).
2. Inspect desktop (`1440×900`) and mobile (`390×844`) views in headless Chrome over the exported `out/` bundle: verify `0` console/page errors, test interactive Bento widgets (compression slider, forensic mode buttons), test sticky rail category filtering, and inspect screenshots visually.
3. Bump `public/sw.js` cache version, commit & push to `origin/main`, and deploy to Vercel production (`https://fileforge-pro.vercel.app`).
