# Locate-the-Country Game — Design Spec

**Date:** 2026-05-05
**Status:** Draft v2 (post multi-agent review)
**Author:** Shyam (via Claude brainstorm)
**Reviewers:** codex (cli), gemini (cli), claude/architecture subagent

## Goal

Add a teaching sub-game to Fun Flags: show one flag at a time and have the kid locate that country on a 3D globe by rotating/zooming so the country sits under a fixed crosshair. Purpose is **geography learning**, not pure scoring.

## Non-goals

- Multiplayer, leaderboards, accounts
- Server-side scoring or persistence
- Difficulty levels in v1
- Hints (no continent reveal)

---

## User-facing decisions (locked during brainstorm)

| # | Decision | Choice |
|---|---|---|
| 1 | Locate mechanic | Fixed crosshair at globe-canvas center; player rotates + zooms globe to put country under pin |
| 2 | Confirm action | Explicit **"Locate!"** button |
| 3 | Globe library | `react-globe.gl` (three.js) |
| 4 | Session structure | Round of 10 flags, score screen at end |
| 5 | Country pool | Curated **locatable** countries; round ordered popular→obscure (sort by population desc) |
| 6 | Hints | None |
| 7 | Per-flag timer | 60 seconds **per country** |
| 8 | Reveal button | Available anytime; teaching animation, no score |
| 9 | Timeout behavior | Same as Reveal — auto-trigger animation |
| 10 | Wrong-answer feedback | Globe rotates/zooms to actual country, highlights polygon, shows name |
| 11 | Placement | New route `/locate`, **full-screen game shell** (no global header) |
| 12 | Speech synthesis | **On by default** — speaks "Find <Country>" at start, "This is <Country>" on reveal. User can mute. |

> **Open taste call (post-review):** codex flagged "60s + all 250 + no hints" as too hard for kids. Defaulting to **locatable subset** (drops countries without polygons in world-atlas: Kosovo nuance, micro-states with sub-pixel polygons). See *Tiny-country tolerance* below for how we keep micros playable.

---

## Architecture

### Route
- `app/locate/page.tsx` — client component, no SSR data, static-export compatible
- Globe component imported via `next/dynamic(..., { ssr: false })` to keep it out of route SSR bundle and lazy-loaded

### Components (new)
```
components/
  LocateGame.tsx        // top-level state machine (useReducer), wraps memoized children
  LocateGlobe.tsx       // wraps react-globe.gl, polygons, imperative globeRef commands; React.memo
  LocateHud.tsx         // flag chip, timer, score, Locate/Reveal buttons; React.memo
  LocateScoreCard.tsx   // end-of-round summary
```

### State machine (useReducer)
```
States: idle → playing → revealing → playing | done

Actions:
  START                      // idle → playing, shuffle 10 flags
  TICK                       // decrement timer (whole seconds)
  LOCATE                     // hit-test under pin, → revealing
  REVEAL                     // give-up, → revealing
  TIMEOUT                    // timer hit 0, → revealing
  REVEAL_DONE                // animation finished, advance or done
  PAUSE / RESUME             // visibility API
  RESET                      // done → idle
```

Single source of truth. No parallel `useState` for pause/score.

### Data flow
- `data/flags.json` — already has alpha-2 codes
- **ISO numeric** mapping: added to `flags.json` at **build time** by `scripts/generate-flags.ts`. Removes `i18n-iso-countries` runtime dep entirely.
- Country polygons: **`world-atlas` 110m TopoJSON copied to `public/data/countries-110m.json`** (~100KB gzipped). Loaded once via `fetch('/data/countries-110m.json')` cached in module-level singleton promise. Prefetched in `app/layout.tsx` via `<link rel="prefetch">`.
- Hit-testing: `d3-geo`'s `geoContains(geometry, [lng, lat])`

### Geometry mapping (codex callout — was understated)
- world-atlas uses ISO numeric IDs from Natural Earth
- Mismatches: Kosovo (XK), Taiwan (TW), Palestine (PS), Western Sahara (EH), French overseas territories, sub-island Caribbean nations
- **Mitigation:** at build time, `scripts/generate-flags.ts` joins each flag with the ISO-numeric polygon list and emits a `locatable: boolean` field. Game pool = `flags.filter(f => f.locatable)`. Non-locatable countries still appear in the main grid/slideshow; just excluded from `/locate`.
- Expected pool size: ~210–230 of 250.

### Hit-test (corrected — original spec was wrong)
**Original (wrong):** read `globe.pointOfView().lat / .lng`. Treated as 2D equirectangular. Three reviewers flagged this.

**Correct:** screen-to-world raycast.
1. Crosshair is positioned at the center of the **globe canvas's bounding rect** (not viewport, not page) so HUD overlays don't shift it.
2. On Locate press, call `globeRef.current.toGlobeCoords(canvasCenterX, canvasCenterY)` — react-globe.gl's built-in helper raycasts from camera through that pixel to the globe sphere and returns `{ lat, lng }`.
3. If the ray misses the globe (canvas center over space), treat as no-guess (button does nothing, optional shake).
4. Run `geoContains(targetCountryGeometry, [lng, lat])`.
5. Disable OrbitControls panning so camera stays aimed at globe origin.

### Tiny-country tolerance (codex + gemini)
- For country area < ~5,000 km² (Vatican, Monaco, Singapore, Nauru, Tuvalu, etc.):
  - Hit also counts if guess is within **~1.0° (≈111 km)** of the country's representative point (precomputed `polylabel` or bbox-clamped centroid, **not** raw `geoCentroid` — multi-island countries fall in ocean otherwise).
  - Optionally render a small `pointsData` marker for these countries during play so they're visible at all zooms.
- Score-wise treated identically to a polygon hit.

### Reveal animation
- `globeRef.current.pointOfView({ lat, lng, altitude: 0.6 }, 1500)` smooth tween to representative point
- Highlight target polygon (orange fill via `polygonCapColor`)
- Country name banner above globe with `aria-live="assertive"`
- Optional `speechSynthesis.speak("This is Brazil")` (gemini suggestion — gated by user pref toggle, off by default)
- Hold 2.5s, then `REVEAL_DONE`
- Respect `prefers-reduced-motion` — skip tween, snap to country, hold longer (4s) so they read it

### Scoring (minimal)
- Correct: +1
- Wrong / Reveal / Timeout: 0
- Round total displayed as `X / 10`. No stars, no time bonus.
- Constants in `lib/constants.ts` (alongside `SLIDESHOW_*` constants):
  ```ts
  export const LOCATE_TIMER_SECONDS = 60;
  export const LOCATE_FLAGS_PER_ROUND = 10;
  export const LOCATE_TINY_COUNTRY_KM2 = 5000;
  export const LOCATE_TINY_TOLERANCE_DEG = 1.0;
  ```

### Timer (matches existing Slideshow pattern)
- Recursive `setTimeout` decrementing whole seconds (matches `components/Slideshow.tsx:71-79`)
- Pauses during `revealing` and on `visibilitychange` → hidden
- No 100ms ticks — fewer state dispatches, no globe re-renders

### Round selection & ordering (popular → obscure)
- Pool = `flags.filter(f => f.locatable && f.population)`
- Selection: weighted random across **3 tiers** so each round mixes familiar + stretch:
  - Tier A (top 50 by population, e.g. India, USA, China, Indonesia, Brazil…) → pick 5
  - Tier B (next 100 by population) → pick 3
  - Tier C (remainder, smaller / less famous) → pick 2
- After selection, **sort the 10 by population descending** so the round opens with the most familiar flag and gets harder. Builds confidence early.
- `population` already in `flags.json`. Tiers computed at runtime in `lib/flags.ts`.

### Reuse from existing code
- `lib/flags.ts` — `loadFlags()`, `getRandomFlags()` exist; add `getLocateRound()` that does the tiered selection
- `lib/constants.ts` — colocate game constants
- `components/Header.tsx` — add nav item
- Slideshow timer pattern as reference

---

## UX details

### Layout (mobile-first, full-viewport game shell)
- `/locate` does **not** render the global Header (full-bleed game). Has its own minimal back-arrow.
- Container: 100dvh, `touch-action: none` on the globe wrapper to prevent page-scroll while dragging.
```
┌──────────────────────────────┐
│ ←  [🇮🇳]  5/10        ⏱ 47s │  ← HUD top
│                              │
│           ⊕                  │  ← crosshair at globe-canvas center
│         [3D globe]           │
│                              │
│   [ Reveal ]   [ Locate! ]   │  ← bottom (≥64px tap target)
└──────────────────────────────┘
```

### Mobile gestures
- One-finger drag → rotate
- Pinch → zoom (OrbitControls; pan disabled)
- Buttons ≥64px (gemini)

### iOS Safari WebGL guardrails (gemini)
- `rendererConfig={{ antialias: false, alpha: false, precision: 'mediump' }}`
- `pixelRatio={Math.min(window.devicePixelRatio, 1.5)}`
- Page Visibility: pause render loop when backgrounded
- Resize handler on `orientationchange` and `resize` (debounced)
- WebGL context-loss listener → fallback "Tap to retry" message

### Accessibility (codex + gemini)
- `Tab` reaches Reveal / Locate buttons
- Crosshair: red **+** ring with white outline (contrast on any globe color), not red-only
- Timer announces only at 30s / 10s / 5s / 0s (`aria-live="polite"` toggled at thresholds), not continuously
- Country name `aria-live="assertive"` on reveal
- `prefers-reduced-motion`: skip globe fly tween
- `speechSynthesis` **on by default**: speaks "Find <Country>" at flag start; "This is <Country>" on reveal. Mute toggle in HUD persists in localStorage.
- Non-WebGL fallback: detect `WebGLRenderingContext` unavailable → show "This game needs a graphics-capable browser" with link to slideshow

### Touch-friendly (mandatory — primary input mode)
- **Tap targets**: every button ≥ 64×64 CSS px (Reveal, Locate!, Back, Mute, Play Again, Start). No icon-only controls under 44px.
- **Spacing**: ≥ 12px gap between any two tappable elements to prevent fat-finger mis-taps.
- **Globe gestures** (must feel like the native Maps/Globe app on iOS):
  - One-finger drag → rotate (use react-globe.gl's built-in OrbitControls, but tune `rotateSpeed` for finger-on-glass — default 1.0 feels twitchy on phones; spec `rotateSpeed: 0.6`)
  - Two-finger pinch → zoom (`zoomSpeed: 1.2`, `enableDamping: true`, `dampingFactor: 0.15`)
  - **Pan disabled** — keeps camera centered so crosshair = surface point.
  - **Inertia/momentum**: enabled (OrbitControls damping) so a flick keeps spinning briefly — feels more alive.
- **Scroll trapping**: globe wrapper has `touch-action: none` + `overscroll-behavior: contain`. iOS Safari rubber-band on the page is disabled while playing (`<body class="locate-active">` adds `overflow: hidden` + fixed height = `100dvh`).
- **No hover states relied on for affordance** — every tap target has a clear default visual.
- **Active-press feedback**: every button uses `:active` transform/shadow change (≥80ms) so the tap registers visually. iOS removes the 300ms tap delay automatically with `viewport meta` already set; verify on physical device.
- **Safe-area insets**: bottom buttons use `padding-bottom: calc(20px + env(safe-area-inset-bottom))` so they clear the iPhone home indicator. Top HUD uses `env(safe-area-inset-top)`.
- **Long-press / right-click**: prevent context menu on the globe canvas (`oncontextmenu={e => e.preventDefault()}`) — kids long-press by accident.
- **Double-tap zoom**: prevented on the game shell (`touch-action: manipulation` on root + `user-scalable=no` already in viewport).
- **Tested on**: iPhone SE (375×667 — smallest supported), iPad Mini portrait, generic Android 360×640.

### End screen
- Score `X / 10`
- "Play Again" / "Back to Flags"
- (No leaderboard, no localStorage in v1)

---

## File-level changes

**New:**
- `app/locate/page.tsx`
- `components/LocateGame.tsx`
- `components/LocateGlobe.tsx`
- `components/LocateHud.tsx`
- `components/LocateScoreCard.tsx`
- `lib/locate-types.ts`
- `lib/locate-game.ts` (reducer, scoring helpers)
- `lib/country-polygons.ts` (singleton fetch + ISO-numeric → flag join)
- `public/data/countries-110m.json` (committed, ~100KB)

**Modified:**
- `scripts/generate-flags.ts` — add `isoNumeric`, `area`, `locatable` fields; precompute representative point for tiny countries
- `components/Header.tsx` — "Locate" link
- `lib/constants.ts` — `LOCATE_*` constants
- `lib/types.ts` — extend `Flag` interface with optional `isoNumeric`, `locatable`, `repPoint`
- `app/layout.tsx` — `<link rel="prefetch" href="/data/countries-110m.json">`
- `public/sw.js` — add `/locate` and `/data/countries-110m.json` to STATIC_ASSETS (codex)
- `package.json` — add `react-globe.gl`, `three`, `topojson-client`, `d3-geo` (no `i18n-iso-countries`, no `world-atlas`-as-runtime-dep)

---

## Edge cases (codex)

- Double-click Locate/Reveal during transition → reducer ignores actions outside `playing` state
- Timer fires during `revealing` → ignored (state guard)
- Component unmount during animation → cleanup `setTimeout`s + globe ref
- Background tab: `visibilitychange` → PAUSE; on focus, RESUME (do not auto-fail)
- WebGL context loss → show retry banner
- TopoJSON fetch failure → "Couldn't load globe data — Retry" + link home
- Locate pressed when ray misses globe (camera over empty space) → no-op + button shake
- Antimeridian-spanning countries (Russia, Fiji, US-Aleutians) — geoContains handles natively when geometry is correctly normalized; verify in tests

---

## Risk

| # | Risk | Mitigation |
|---|---|---|
| 1 | Bundle bloat | `next/dynamic` for globe; check `next build` output; per-route chunk analysis |
| 2 | Polygon mismatch with flags.json | Build-time join; emit `locatable` flag; ~210 country pool |
| 3 | Tiny-country usability | 1° tolerance + visible point markers |
| 4 | iOS battery / perf | Guardrails above; visibility pause |
| 5 | Difficulty for kids | Reveal is first-class teaching path; score is encouragement, not gate |
| 6 | First-paint latency | Prefetch + lazy load + loading spinner |

---

## Acceptance criteria

- [ ] `/locate` route loads, shows rules screen, "Start" begins round
- [ ] Globe renders, drag rotates, pinch/scroll zooms, panning disabled
- [ ] Crosshair fixed at center of **globe canvas rect** (verified after layout/resize)
- [ ] 10 flags per round drawn 5/3/2 from popularity tiers A/B/C, sorted by population desc (most familiar first)
- [ ] No repeats within a round
- [ ] Speech synthesis speaks "Find <Country>" on flag start and "This is <Country>" on reveal; mute toggle persists
- [ ] 60s timer per flag, decrements in whole seconds, pauses on tab hidden
- [ ] Locate button uses `toGlobeCoords()` raycast (not `pointOfView()`)
- [ ] Hit-test correct on 20+ manually tested countries including: USA, Russia (antimeridian), Fiji (antimeridian), Singapore, Nauru, Tuvalu, Vatican, Indonesia (multi-island), Kiribati
- [ ] Tiny-country tolerance: guesses within 1° of representative point count for `area < 5000 km²`
- [ ] Reveal button + timeout both trigger fly-to animation
- [ ] Animation respects `prefers-reduced-motion`
- [ ] Score screen at end, Play Again resets state cleanly
- [ ] Mobile usable on 375×667 (iPhone SE)
- [ ] **Touch**: every button ≥64×64 CSS px with ≥12px gap between them
- [ ] **Touch**: one-finger drag rotates globe smoothly; two-finger pinch zooms; momentum/inertia on flick
- [ ] **Touch**: page does not scroll while dragging globe (iOS Safari rubber-band disabled during play)
- [ ] **Touch**: long-press on globe does not open context menu / image-save dialog
- [ ] **Touch**: double-tap on globe does not zoom the page
- [ ] **Touch**: bottom buttons clear iPhone home indicator (safe-area insets)
- [ ] **Touch**: `:active` press feedback visible on every tappable element
- [ ] iOS Safari (latest): no WebGL context loss in 5min playthrough
- [ ] Static export works (`pnpm build`); globe code is in a separate chunk
- [ ] Service worker caches `/locate` and `/data/countries-110m.json`
- [ ] Header link to `/locate`
- [ ] Reduced-motion mode tested

---

## Out of scope (future)

- Quiz mode (multiple-choice)
- Continent-specific rounds
- Difficulty levels
- Streak / progress save (localStorage)
- Sound effects / confetti
- Non-WebGL 2D-map fallback game
