# Locate-the-Country Game — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add `/locate`, a touch-first 3D-globe sub-game where kids see a flag and rotate/zoom the globe so the country sits under a fixed crosshair.

**Architecture:** Client-only Next.js route; `react-globe.gl` (three.js) loaded via `next/dynamic({ ssr:false })`; world-atlas 110m TopoJSON fetched once and cached in module singleton; build-time enrichment of `flags.json` with ISO-numeric + locatability + tiny-country representative points; reducer-driven game state machine.

**Tech Stack:** Next.js 15 (static export), TypeScript, Tailwind v4, framer-motion (already in repo), `react-globe.gl`, `three`, `topojson-client`, `d3-geo`.

**Spec:** [docs/superpowers/specs/2026-05-05-locate-country-game-design.md](../specs/2026-05-05-locate-country-game-design.md)

**Mockup:** [docs/superpowers/specs/2026-05-05-locate-country-mockup.html](../specs/2026-05-05-locate-country-mockup.html)

> **Testing note:** This repo has no automated test framework. "Verify" steps mean: run `pnpm build` (catches type + build errors), `pnpm lint`, and a manual browser check at `pnpm dev` URL. Each task ends with a build-clean checkpoint.

---

## File Structure

**New files:**

| File | Responsibility |
|---|---|
| `public/data/countries-110m.json` | Static world polygons (~100KB), served from origin |
| `lib/locate-types.ts` | Game state, action union, reducer types |
| `lib/locate-game.ts` | Pure reducer + helpers: tiered round selection, scoring |
| `lib/country-polygons.ts` | Singleton TopoJSON fetcher + `geoContains` hit-test wrapper + tiny-country tolerance |
| `components/LocateGlobe.tsx` | Wraps `react-globe.gl`, `React.memo`, imperative `globeRef`, raycast hit-test |
| `components/LocateHud.tsx` | Flag chip, timer, mute, Reveal/Locate buttons (memoized) |
| `components/LocateScoreCard.tsx` | End-of-round summary |
| `components/LocateGame.tsx` | Top-level orchestrator: useReducer, dynamic import of globe, dispatches actions |
| `app/locate/layout.tsx` | Locate-only layout that DOES NOT render `<Header>` |
| `app/locate/page.tsx` | Loads flags + polygons, renders `<LocateGame>` |
| `scripts/build-iso-map.ts` | Build-time helper that writes ISO alpha-2 → numeric map and tiny-country reppoints to a JSON sidecar |

**Modified files:**

| File | Change |
|---|---|
| `lib/types.ts` | Extend `Flag` with `isoNumeric?`, `locatable?`, `repPoint?` |
| `lib/constants.ts` | Add `LOCATE_*` constants |
| `lib/flags.ts` | Add `getLocateRound()` |
| `scripts/generate-flags.ts` | Read polygon dataset, join by ISO numeric, emit new fields |
| `components/Header.tsx` | Add "🌍 Locate" link |
| `app/layout.tsx` | Add `<link rel="prefetch" href="/data/countries-110m.json">` |
| `app/globals.css` | Add `.locate-active` body class rules (no scroll, full viewport) |
| `public/sw.js` | Add `/locate` and `/data/countries-110m.json` to `STATIC_ASSETS` |
| `package.json` | Add deps: `react-globe.gl`, `three`, `topojson-client`, `d3-geo`; types: `@types/three`, `@types/d3-geo`, `@types/topojson-client` |

---

## Task 0: Verify clean working tree + branch

**Files:** none

- [ ] **Step 1: Confirm clean state**

```bash
git status
```

Expected: clean working tree on `ssv445/globe-locate-game` (or current branch with the spec/mockup commit).

- [ ] **Step 2: Confirm spec is committed**

```bash
git log --oneline -3
```

Expected: most recent commit titled `Add design spec and HTML mockup for locate-the-country game`.

---

## Task 1: Install dependencies

**Files:**
- Modify: `package.json`

- [ ] **Step 1: Install runtime + type packages**

```bash
pnpm add react-globe.gl three topojson-client d3-geo
pnpm add -D @types/three @types/d3-geo @types/topojson-client
```

- [ ] **Step 2: Verify install succeeded**

```bash
pnpm list react-globe.gl three topojson-client d3-geo | head
```

Expected: each package version listed, no errors.

- [ ] **Step 3: Verify build still works (no usage yet, but install shouldn't break it)**

```bash
pnpm build
```

Expected: build succeeds. (Generates flags + Next.js static export.)

- [ ] **Step 4: Commit**

```bash
git add package.json pnpm-lock.yaml
git commit -m "chore: add globe + geo deps for locate game"
```

---

## Task 2: Download world-atlas TopoJSON to public/

**Files:**
- Create: `public/data/countries-110m.json`

- [ ] **Step 1: Create directory + download**

```bash
mkdir -p public/data
curl -fsSL https://cdn.jsdelivr.net/npm/world-atlas@2/countries-110m.json -o public/data/countries-110m.json
```

- [ ] **Step 2: Sanity-check the file**

```bash
ls -lh public/data/countries-110m.json
node -e "const d = require('./public/data/countries-110m.json'); console.log('type:', d.type, 'objects keys:', Object.keys(d.objects), 'countries:', d.objects.countries.geometries.length);"
```

Expected: file is 90–120 KB, type is `Topology`, has `countries` object, ~177 geometries.

- [ ] **Step 3: Commit**

```bash
git add public/data/countries-110m.json
git commit -m "chore: add world-atlas 110m TopoJSON for locate game"
```

---

## Task 3: Build-time ISO-numeric & rep-point sidecar

**Files:**
- Create: `scripts/build-iso-map.ts`
- Create: `data/iso-locatable.json` (script output, committed)

- [ ] **Step 1: Create the build helper**

Write `scripts/build-iso-map.ts`:

```ts
/**
 * Reads public/data/countries-110m.json and emits data/iso-locatable.json
 * mapping ISO alpha-2 → { isoNumeric, repPoint: [lng, lat] }.
 *
 * The Natural Earth dataset embedded in world-atlas uses ISO numeric IDs.
 * We translate to alpha-2 using a built-in country-list map computed from
 * Natural Earth properties (the geometries carry `properties.name`, but
 * not alpha-2). To stay dep-free, we hand-maintain a numeric → alpha-2
 * lookup for the ~177 entries world-atlas ships.
 *
 * Run: pnpm tsx scripts/build-iso-map.ts
 * Also chained from `pnpm build` via package.json.
 */
import * as fs from "fs";
import * as path from "path";
import { feature } from "topojson-client";
import type { FeatureCollection, Feature, MultiPolygon, Polygon } from "geojson";
import { geoCentroid, geoArea } from "d3-geo";

// ISO numeric (zero-padded 3-digit) → ISO alpha-2.
// Covers every entity world-atlas 110m ships. Generated once; commit with code.
const NUMERIC_TO_ALPHA2: Record<string, string> = {
  "004":"AF","008":"AL","012":"DZ","016":"AS","020":"AD","024":"AO","028":"AG","031":"AZ","032":"AR","036":"AU",
  "040":"AT","044":"BS","048":"BH","050":"BD","051":"AM","052":"BB","056":"BE","060":"BM","064":"BT","068":"BO",
  "070":"BA","072":"BW","076":"BR","084":"BZ","090":"SB","092":"VG","096":"BN","100":"BG","104":"MM","108":"BI",
  "112":"BY","116":"KH","120":"CM","124":"CA","132":"CV","136":"KY","140":"CF","144":"LK","148":"TD","152":"CL",
  "156":"CN","158":"TW","170":"CO","174":"KM","178":"CG","180":"CD","188":"CR","191":"HR","192":"CU","196":"CY",
  "203":"CZ","204":"BJ","208":"DK","212":"DM","214":"DO","218":"EC","222":"SV","226":"GQ","231":"ET","232":"ER",
  "233":"EE","242":"FJ","246":"FI","250":"FR","262":"DJ","266":"GA","268":"GE","270":"GM","275":"PS","276":"DE",
  "288":"GH","292":"GI","296":"KI","300":"GR","304":"GL","308":"GD","320":"GT","324":"GN","328":"GY","332":"HT",
  "340":"HN","344":"HK","348":"HU","352":"IS","356":"IN","360":"ID","364":"IR","368":"IQ","372":"IE","376":"IL",
  "380":"IT","384":"CI","388":"JM","392":"JP","398":"KZ","400":"JO","404":"KE","408":"KP","410":"KR","414":"KW",
  "417":"KG","418":"LA","422":"LB","426":"LS","428":"LV","430":"LR","434":"LY","438":"LI","440":"LT","442":"LU",
  "450":"MG","454":"MW","458":"MY","462":"MV","466":"ML","470":"MT","478":"MR","480":"MU","484":"MX","492":"MC",
  "496":"MN","498":"MD","499":"ME","504":"MA","508":"MZ","512":"OM","516":"NA","520":"NR","524":"NP","528":"NL",
  "540":"NC","548":"VU","554":"NZ","558":"NI","562":"NE","566":"NG","578":"NO","585":"PW","586":"PK","591":"PA",
  "598":"PG","600":"PY","604":"PE","608":"PH","616":"PL","620":"PT","624":"GW","626":"TL","630":"PR","634":"QA",
  "642":"RO","643":"RU","646":"RW","662":"LC","670":"VC","678":"ST","682":"SA","686":"SN","688":"RS","690":"SC",
  "694":"SL","702":"SG","703":"SK","704":"VN","705":"SI","706":"SO","710":"ZA","716":"ZW","724":"ES","728":"SS",
  "729":"SD","740":"SR","748":"SZ","752":"SE","756":"CH","760":"SY","762":"TJ","764":"TH","768":"TG","776":"TO",
  "780":"TT","784":"AE","788":"TN","792":"TR","795":"TM","798":"TV","800":"UG","804":"UA","807":"MK","818":"EG",
  "826":"GB","834":"TZ","840":"US","854":"BF","858":"UY","860":"UZ","862":"VE","882":"WS","887":"YE","894":"ZM",
  // Special sovereignty IDs that world-atlas uses
  "-99":"XK", // Kosovo (Natural Earth uses -99 for unrecognized; treat as XK)
};

interface IsoLocatable {
  isoNumeric: string;
  repPoint: [number, number]; // [lng, lat]
}

async function main() {
  const topoPath = path.join(process.cwd(), "public/data/countries-110m.json");
  const topo = JSON.parse(fs.readFileSync(topoPath, "utf-8"));
  const fc = feature(topo, topo.objects.countries) as FeatureCollection<Polygon | MultiPolygon>;

  const out: Record<string, IsoLocatable> = {};

  for (const f of fc.features) {
    const id = String(f.id ?? "").padStart(3, "0").replace(/^00-/, "-"); // handle "-99"
    const numericKey = id.startsWith("-") ? id : id.padStart(3, "0");
    const alpha2 = NUMERIC_TO_ALPHA2[numericKey];
    if (!alpha2) continue;

    // Representative point: for multi-island countries, geoCentroid can fall in the
    // ocean. Use centroid of the largest polygon by area instead.
    let rep: [number, number];
    if (f.geometry.type === "MultiPolygon") {
      let largest: Feature<Polygon> | null = null;
      let largestArea = -Infinity;
      for (const coords of f.geometry.coordinates) {
        const sub: Feature<Polygon> = { type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: coords } };
        const a = geoArea(sub);
        if (a > largestArea) { largestArea = a; largest = sub; }
      }
      rep = geoCentroid(largest!) as [number, number];
    } else {
      rep = geoCentroid(f) as [number, number];
    }

    out[alpha2] = { isoNumeric: numericKey, repPoint: rep };
  }

  const outPath = path.join(process.cwd(), "data/iso-locatable.json");
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(out, null, 2));
  console.log(`Wrote ${Object.keys(out).length} entries to ${outPath}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
```

- [ ] **Step 2: Run the script**

```bash
pnpm tsx scripts/build-iso-map.ts
```

Expected output: `Wrote 17X entries to .../data/iso-locatable.json`.

- [ ] **Step 3: Inspect output**

```bash
node -e "const d=require('./data/iso-locatable.json'); console.log('count:', Object.keys(d).length); console.log('US:', d.US); console.log('IN:', d.IN); console.log('NR:', d.NR);"
```

Expected: counts ~170+, each entry has `isoNumeric` (string) and `repPoint` ([lng, lat]).

- [ ] **Step 4: Wire it into the build chain**

Modify `package.json` `scripts.build`:

```json
"build": "tsx scripts/build-iso-map.ts && tsx scripts/generate-flags.ts && next build",
```

- [ ] **Step 5: Commit**

```bash
git add scripts/build-iso-map.ts data/iso-locatable.json package.json
git commit -m "chore: build-time ISO numeric + rep-point sidecar"
```

---

## Task 4: Extend `Flag` type with locatability fields

**Files:**
- Modify: `lib/types.ts`

- [ ] **Step 1: Add fields to `Flag` interface**

Open `lib/types.ts` and replace the `Flag` interface:

```ts
export interface Flag {
  code: string;
  name: string;
  continent: string;
  capital: string;
  colors: string[];
  colorCount: number;
  population?: number;
  area?: number;
  languages?: string[];
  // Locate-game additions (build-time enriched):
  isoNumeric?: string;       // ISO 3166-1 numeric, zero-padded (e.g., "356" for India)
  locatable?: boolean;       // true if this country has a polygon in countries-110m.json
  repPoint?: [number, number]; // [lng, lat] of largest-polygon centroid; for tiny-country tolerance
}
```

- [ ] **Step 2: Verify TS compiles**

```bash
pnpm lint
```

Expected: no errors. (Won't fail because the fields are optional.)

- [ ] **Step 3: Commit (no other code uses these fields yet — safe to commit alone)**

```bash
git add lib/types.ts
git commit -m "types: extend Flag with locatable + repPoint fields"
```

---

## Task 5: Enrich `flags.json` at generate time

**Files:**
- Modify: `scripts/generate-flags.ts`

- [ ] **Step 1: Update generate-flags to read iso-locatable.json**

In `scripts/generate-flags.ts`, after the `Flag` interface definition (around line 36), add:

```ts
interface IsoLocatableEntry {
  isoNumeric: string;
  repPoint: [number, number];
}
```

Update the local `Flag` interface to include the new fields:

```ts
interface Flag {
  code: string;
  name: string;
  continent: string;
  capital: string;
  colors: string[];
  colorCount: number;
  population?: number;
  area?: number;
  languages?: string[];
  isoNumeric?: string;
  locatable?: boolean;
  repPoint?: [number, number];
}
```

- [ ] **Step 2: Load iso-locatable.json at the start of `generateFlags()`**

Inside `generateFlags()`, before the API fetch:

```ts
const isoMapPath = path.join(process.cwd(), "data/iso-locatable.json");
let isoMap: Record<string, IsoLocatableEntry> = {};
if (fs.existsSync(isoMapPath)) {
  isoMap = JSON.parse(fs.readFileSync(isoMapPath, "utf-8"));
} else {
  console.warn("[generate-flags] data/iso-locatable.json missing — run scripts/build-iso-map.ts first. Continuing without locatability fields.");
}
```

- [ ] **Step 3: Enrich each flag in the `.map()`**

Replace the `return { ... }` inside the `.map()` callback with:

```ts
const isoEntry = isoMap[code];
return {
  code,
  name: country.name.common,
  continent: normalizeContinent(country.continents),
  capital: country.capital?.[0] || "N/A",
  colors,
  colorCount: colors.length,
  population: country.population,
  area: country.area,
  languages: country.languages ? Object.values(country.languages) : [],
  isoNumeric: isoEntry?.isoNumeric,
  locatable: Boolean(isoEntry),
  repPoint: isoEntry?.repPoint,
};
```

- [ ] **Step 4: Add stat line at end of script**

After the existing statistics block, before the closing brace of `generateFlags`:

```ts
const locatable = flags.filter((f) => f.locatable).length;
console.log(`- Locatable (in 110m world-atlas): ${locatable}`);
```

- [ ] **Step 5: Run the build chain**

```bash
pnpm tsx scripts/build-iso-map.ts && pnpm generate:flags
```

Expected: `Locatable (in 110m world-atlas): 170+`.

- [ ] **Step 6: Spot-check enriched flags.json**

```bash
node -e "const f = require('./data/flags.json'); const us = f.find(x => x.code==='US'); console.log('US:', JSON.stringify(us, null, 2));"
```

Expected: `US` has `isoNumeric: '840'`, `locatable: true`, `repPoint: [...]`.

- [ ] **Step 7: Commit**

```bash
git add scripts/generate-flags.ts data/flags.json
git commit -m "build: enrich flags.json with isoNumeric, locatable, repPoint"
```

---

## Task 6: Add LOCATE_ constants

**Files:**
- Modify: `lib/constants.ts`

- [ ] **Step 1: Append constants**

At the end of `lib/constants.ts`:

```ts
// Locate game settings
export const LOCATE_TIMER_SECONDS = 60;
export const LOCATE_FLAGS_PER_ROUND = 10;
export const LOCATE_TINY_COUNTRY_KM2 = 5000;     // countries below this area get ~111 km tolerance
export const LOCATE_TINY_TOLERANCE_DEG = 1.0;    // ≈ 111 km at the equator
export const LOCATE_REVEAL_HOLD_MS = 2500;       // how long the reveal sticks before advancing
export const LOCATE_REVEAL_HOLD_REDUCED_MOTION_MS = 4000; // longer hold when motion reduced
export const LOCATE_TIER_PICK = { popular: 5, medium: 3, obscure: 2 } as const;
export const LOCATE_TIER_BOUNDS = { popularTopN: 50, mediumNextN: 100 } as const;
```

- [ ] **Step 2: Verify TS compiles**

```bash
pnpm lint
```

Expected: no errors.

- [ ] **Step 3: Commit**

```bash
git add lib/constants.ts
git commit -m "constants: add LOCATE_ settings"
```

---

## Task 7: Add `getLocateRound()` to `lib/flags.ts`

**Files:**
- Modify: `lib/flags.ts`

- [ ] **Step 1: Add tiered round selection**

Append to `lib/flags.ts` (after `getRandomFlags`):

```ts
import { LOCATE_FLAGS_PER_ROUND, LOCATE_TIER_PICK, LOCATE_TIER_BOUNDS } from "./constants";

/**
 * Build a round of LOCATE_FLAGS_PER_ROUND flags, sampled from popularity tiers
 * (5 popular / 3 medium / 2 obscure by population) and sorted population-desc
 * so the most familiar flag is shown first.
 *
 * Pool is restricted to flags with `locatable: true` and a `population` value.
 */
export function getLocateRound(flags: Flag[]): Flag[] {
  const pool = flags.filter((f) => f.locatable && typeof f.population === "number" && f.population > 0);
  const byPop = [...pool].sort((a, b) => (b.population ?? 0) - (a.population ?? 0));

  const popular = byPop.slice(0, LOCATE_TIER_BOUNDS.popularTopN);
  const medium  = byPop.slice(LOCATE_TIER_BOUNDS.popularTopN, LOCATE_TIER_BOUNDS.popularTopN + LOCATE_TIER_BOUNDS.mediumNextN);
  const obscure = byPop.slice(LOCATE_TIER_BOUNDS.popularTopN + LOCATE_TIER_BOUNDS.mediumNextN);

  const pick = (arr: Flag[], n: number): Flag[] => {
    const shuffled = [...arr].sort(() => Math.random() - 0.5);
    return shuffled.slice(0, Math.min(n, arr.length));
  };

  const round: Flag[] = [
    ...pick(popular, LOCATE_TIER_PICK.popular),
    ...pick(medium, LOCATE_TIER_PICK.medium),
    ...pick(obscure, LOCATE_TIER_PICK.obscure),
  ];

  // If a tier was undersized, top up from any remaining pool
  if (round.length < LOCATE_FLAGS_PER_ROUND) {
    const used = new Set(round.map((f) => f.code));
    const fillers = byPop.filter((f) => !used.has(f.code)).slice(0, LOCATE_FLAGS_PER_ROUND - round.length);
    round.push(...fillers);
  }

  // Sort the final round by population descending — familiar first
  return round.slice(0, LOCATE_FLAGS_PER_ROUND).sort((a, b) => (b.population ?? 0) - (a.population ?? 0));
}
```

- [ ] **Step 2: Verify TS compiles**

```bash
pnpm lint
```

Expected: no errors.

- [ ] **Step 3: Quick sanity check via Node REPL**

```bash
node -e "const f = require('./data/flags.json'); const { getLocateRound } = require('./lib/flags.ts'); console.log('skipping — TS file');"
```

Skip this — TS file. Instead do a build:

```bash
pnpm build
```

Expected: build succeeds.

- [ ] **Step 4: Commit**

```bash
git add lib/flags.ts
git commit -m "flags: add tiered getLocateRound() selector"
```

---

## Task 8: Game state types (`lib/locate-types.ts`)

**Files:**
- Create: `lib/locate-types.ts`

- [ ] **Step 1: Write the types file**

```ts
import type { Flag } from "./types";

export type LocatePhase = "idle" | "playing" | "revealing" | "done";

export type LocateOutcome = "correct" | "wrong" | "reveal" | "timeout";

export interface LocateRoundFlag {
  flag: Flag;
  outcome?: LocateOutcome;
  /** lng,lat the user submitted via Locate (undefined when reveal/timeout) */
  guess?: [number, number];
}

export interface LocateState {
  phase: LocatePhase;
  flags: LocateRoundFlag[];
  index: number;            // index into flags
  secondsLeft: number;      // current flag's countdown
  score: number;            // count of "correct"
  muted: boolean;
  paused: boolean;          // true when tab hidden
}

export type LocateAction =
  | { type: "START"; flags: Flag[] }
  | { type: "TICK" }
  | { type: "LOCATE"; guess: [number, number]; correct: boolean }
  | { type: "REVEAL" }
  | { type: "TIMEOUT" }
  | { type: "REVEAL_DONE" }
  | { type: "TOGGLE_MUTE" }
  | { type: "PAUSE" }
  | { type: "RESUME" }
  | { type: "RESET" };
```

- [ ] **Step 2: Verify TS compiles**

```bash
pnpm lint
```

- [ ] **Step 3: Commit**

```bash
git add lib/locate-types.ts
git commit -m "types: locate game state + actions"
```

---

## Task 9: Game reducer (`lib/locate-game.ts`)

**Files:**
- Create: `lib/locate-game.ts`

- [ ] **Step 1: Write the reducer**

```ts
import { LOCATE_FLAGS_PER_ROUND, LOCATE_TIMER_SECONDS } from "./constants";
import type { Flag } from "./types";
import type { LocateAction, LocateState, LocateRoundFlag } from "./locate-types";

export const initialLocateState: LocateState = {
  phase: "idle",
  flags: [],
  index: 0,
  secondsLeft: LOCATE_TIMER_SECONDS,
  score: 0,
  muted: false,
  paused: false,
};

export function locateReducer(state: LocateState, action: LocateAction): LocateState {
  switch (action.type) {
    case "START": {
      const flags: LocateRoundFlag[] = action.flags.slice(0, LOCATE_FLAGS_PER_ROUND).map((f) => ({ flag: f }));
      return {
        ...state,
        phase: "playing",
        flags,
        index: 0,
        secondsLeft: LOCATE_TIMER_SECONDS,
        score: 0,
        paused: false,
      };
    }

    case "TICK": {
      // Only count down while actively playing and not paused
      if (state.phase !== "playing" || state.paused) return state;
      if (state.secondsLeft <= 1) {
        // Timer about to hit 0 → trigger TIMEOUT path next tick
        return { ...state, secondsLeft: 0 };
      }
      return { ...state, secondsLeft: state.secondsLeft - 1 };
    }

    case "LOCATE": {
      if (state.phase !== "playing") return state;
      const updated = [...state.flags];
      updated[state.index] = {
        ...updated[state.index],
        guess: action.guess,
        outcome: action.correct ? "correct" : "wrong",
      };
      return {
        ...state,
        flags: updated,
        phase: "revealing",
        score: state.score + (action.correct ? 1 : 0),
      };
    }

    case "REVEAL": {
      if (state.phase !== "playing") return state;
      const updated = [...state.flags];
      updated[state.index] = { ...updated[state.index], outcome: "reveal" };
      return { ...state, flags: updated, phase: "revealing" };
    }

    case "TIMEOUT": {
      if (state.phase !== "playing") return state;
      const updated = [...state.flags];
      updated[state.index] = { ...updated[state.index], outcome: "timeout" };
      return { ...state, flags: updated, phase: "revealing", secondsLeft: 0 };
    }

    case "REVEAL_DONE": {
      if (state.phase !== "revealing") return state;
      const next = state.index + 1;
      if (next >= state.flags.length) {
        return { ...state, phase: "done" };
      }
      return { ...state, phase: "playing", index: next, secondsLeft: LOCATE_TIMER_SECONDS };
    }

    case "TOGGLE_MUTE":
      return { ...state, muted: !state.muted };

    case "PAUSE":
      return { ...state, paused: true };

    case "RESUME":
      return { ...state, paused: false };

    case "RESET":
      return { ...initialLocateState, muted: state.muted };

    default:
      return state;
  }
}

/** Convenience selector for the current flag in the round. */
export function getCurrentRoundFlag(state: LocateState): LocateRoundFlag | null {
  return state.flags[state.index] ?? null;
}

/** Helper: produce reveal coordinates ([lng, lat]) for the current flag, with fallback. */
export function getRevealCoords(flag: Flag): [number, number] {
  if (flag.repPoint) return flag.repPoint;
  return [0, 0];
}
```

- [ ] **Step 2: Verify TS compiles**

```bash
pnpm lint
```

- [ ] **Step 3: Commit**

```bash
git add lib/locate-game.ts
git commit -m "game: locate reducer + helpers"
```

---

## Task 10: Polygon-loader & hit-test (`lib/country-polygons.ts`)

**Files:**
- Create: `lib/country-polygons.ts`

- [ ] **Step 1: Write the singleton + hit-test**

```ts
import { feature } from "topojson-client";
import { geoContains, geoDistance } from "d3-geo";
import type { Feature, FeatureCollection, Geometry, Polygon, MultiPolygon } from "geojson";
import { LOCATE_TINY_COUNTRY_KM2, LOCATE_TINY_TOLERANCE_DEG } from "./constants";
import type { Flag } from "./types";

let cachedPromise: Promise<FeatureCollection<Polygon | MultiPolygon>> | null = null;
let cachedById: Map<string, Feature<Polygon | MultiPolygon>> | null = null;

/**
 * Fetches and caches the world-atlas 110m TopoJSON.
 * Module-level singleton so the second call (e.g., a remount of LocateGame) is free.
 */
export function loadCountryPolygons(): Promise<FeatureCollection<Polygon | MultiPolygon>> {
  if (cachedPromise) return cachedPromise;
  cachedPromise = (async () => {
    const res = await fetch("/data/countries-110m.json");
    if (!res.ok) throw new Error(`Failed to load polygons: ${res.status}`);
    const topo = await res.json();
    const fc = feature(topo, topo.objects.countries) as FeatureCollection<Polygon | MultiPolygon>;
    cachedById = new Map();
    for (const f of fc.features) {
      const id = String(f.id ?? "").padStart(3, "0");
      cachedById.set(id, f);
    }
    return fc;
  })();
  return cachedPromise;
}

/** Look up a country feature by ISO numeric (zero-padded 3-digit). Returns null if not loaded yet. */
export function getCountryById(isoNumeric: string): Feature<Polygon | MultiPolygon> | null {
  if (!cachedById) return null;
  return cachedById.get(isoNumeric) ?? null;
}

/**
 * True if the [lng, lat] guess is "on" the target country.
 * - Exact polygon hit via geoContains, OR
 * - For countries with `area < LOCATE_TINY_COUNTRY_KM2`, accept guesses within
 *   LOCATE_TINY_TOLERANCE_DEG of the country's repPoint.
 */
export function isHit(
  guess: [number, number],
  flag: Flag,
  feature: Feature<Polygon | MultiPolygon> | null,
): boolean {
  if (feature && geoContains(feature.geometry as Geometry, guess)) return true;
  if (flag.area !== undefined && flag.area < LOCATE_TINY_COUNTRY_KM2 && flag.repPoint) {
    // d3-geo's geoDistance returns radians; convert to degrees
    const distRad = geoDistance(guess, flag.repPoint);
    const distDeg = (distRad * 180) / Math.PI;
    return distDeg <= LOCATE_TINY_TOLERANCE_DEG;
  }
  return false;
}
```

- [ ] **Step 2: Verify TS compiles**

```bash
pnpm lint
```

- [ ] **Step 3: Commit**

```bash
git add lib/country-polygons.ts
git commit -m "polygons: TopoJSON singleton + hit-test with tiny-country tolerance"
```

---

## Task 11: `LocateGlobe` component

**Files:**
- Create: `components/LocateGlobe.tsx`

- [ ] **Step 1: Write the globe wrapper**

```tsx
"use client";

import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import Globe, { GlobeMethods } from "react-globe.gl";
import type { FeatureCollection, Polygon, MultiPolygon } from "geojson";

export interface LocateGlobeHandle {
  /** Returns [lng, lat] under the canvas-center pixel, or null if the ray missed the globe. */
  getCenterCoords: () => [number, number] | null;
  /** Smoothly fly to a target lat/lng with optional zoom altitude. */
  flyTo: (lng: number, lat: number, opts?: { altitude?: number; durationMs?: number }) => void;
  /** Highlight a country (by ISO numeric padded id) for the reveal animation. */
  setHighlight: (isoNumeric: string | null) => void;
}

interface Props {
  polygons: FeatureCollection<Polygon | MultiPolygon> | null;
  width: number;
  height: number;
  reducedMotion: boolean;
}

export const LocateGlobe = forwardRef<LocateGlobeHandle, Props>(function LocateGlobe(
  { polygons, width, height, reducedMotion },
  ref,
) {
  const globeRef = useRef<GlobeMethods | undefined>(undefined);
  const [highlighted, setHighlighted] = useState<string | null>(null);

  useImperativeHandle(ref, () => ({
    getCenterCoords: () => {
      const g = globeRef.current;
      if (!g) return null;
      // Canvas center in client coords
      const canvas = (g as unknown as { renderer: () => { domElement: HTMLCanvasElement } }).renderer().domElement;
      const rect = canvas.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      // toGlobeCoords raycasts from camera through the screen pixel
      const coords = (g as unknown as { toGlobeCoords: (x: number, y: number) => { lat: number; lng: number } | null }).toGlobeCoords(cx, cy);
      if (!coords) return null;
      return [coords.lng, coords.lat];
    },
    flyTo: (lng, lat, opts) => {
      const g = globeRef.current;
      if (!g) return;
      const altitude = opts?.altitude ?? 0.6;
      const ms = reducedMotion ? 0 : (opts?.durationMs ?? 1500);
      g.pointOfView({ lat, lng, altitude }, ms);
    },
    setHighlight: (id) => setHighlighted(id),
  }), [reducedMotion]);

  // Configure OrbitControls once globe is mounted
  useEffect(() => {
    const g = globeRef.current as unknown as { controls?: () => { enablePan: boolean; rotateSpeed: number; zoomSpeed: number; enableDamping: boolean; dampingFactor: number } } | undefined;
    if (!g?.controls) return;
    const c = g.controls();
    c.enablePan = false;
    c.rotateSpeed = 0.6;
    c.zoomSpeed = 1.2;
    c.enableDamping = true;
    c.dampingFactor = 0.15;
  }, []);

  const polygonData = useMemo(() => polygons?.features ?? [], [polygons]);

  return (
    <Globe
      ref={globeRef}
      width={width}
      height={height}
      backgroundColor="rgba(0,0,0,0)"
      globeImageUrl="//unpkg.com/three-globe/example/img/earth-blue-marble.jpg"
      bumpImageUrl="//unpkg.com/three-globe/example/img/earth-topology.png"
      atmosphereColor="#88c"
      atmosphereAltitude={0.18}
      polygonsData={polygonData}
      polygonAltitude={(d: object) => {
        const id = String((d as { id?: string | number }).id ?? "").padStart(3, "0");
        return id === highlighted ? 0.025 : 0.005;
      }}
      polygonCapColor={(d: object) => {
        const id = String((d as { id?: string | number }).id ?? "").padStart(3, "0");
        return id === highlighted ? "rgba(255,159,67,0.85)" : "rgba(0,0,0,0)";
      }}
      polygonSideColor={() => "rgba(255,159,67,0.4)"}
      polygonStrokeColor={() => "rgba(255,255,255,0.15)"}
      rendererConfig={{ antialias: false, alpha: true, precision: "mediump" }}
    />
  );
});
```

- [ ] **Step 2: Verify TS compiles**

```bash
pnpm lint
```

If `react-globe.gl` types complain about the cast, suppress narrowly with `as unknown as` (already used). Do not blanket `any`.

- [ ] **Step 3: Commit**

```bash
git add components/LocateGlobe.tsx
git commit -m "components: LocateGlobe wrapper around react-globe.gl"
```

---

## Task 12: `LocateHud` component

**Files:**
- Create: `components/LocateHud.tsx`

- [ ] **Step 1: Write the HUD**

```tsx
"use client";

import { memo } from "react";
import Link from "next/link";

interface Props {
  flagCode: string;
  flagName: string;
  index: number;        // 0-based
  total: number;
  secondsLeft: number;
  muted: boolean;
  banner: { kind: "correct" | "wrong" | "reveal" | "timeout"; text: string } | null;
  disableActions: boolean;
  onLocate: () => void;
  onReveal: () => void;
  onToggleMute: () => void;
}

export const LocateHud = memo(function LocateHud({
  flagCode, flagName, index, total, secondsLeft, muted, banner, disableActions,
  onLocate, onReveal, onToggleMute,
}: Props) {
  const urgent = secondsLeft <= 10;
  return (
    <>
      <div className="absolute top-0 left-0 right-0 flex items-center justify-between px-3 pt-3 z-10"
           style={{ paddingTop: "calc(env(safe-area-inset-top, 0px) + 12px)" }}>
        <Link href="/" aria-label="Back to flags"
          className="w-12 h-12 rounded-full bg-white/15 text-white flex items-center justify-center text-lg active:scale-95 transition">
          ←
        </Link>
        <div className="flex items-center gap-2 bg-white px-3 py-1.5 rounded-full shadow-lg">
          <div className={`fi fi-${flagCode.toLowerCase()} w-9 h-6 rounded-sm`}
               style={{ backgroundSize: "cover", backgroundPosition: "center" }}
               role="img" aria-label={`Flag of ${flagName}`} />
          <span className="font-display font-extrabold text-dark text-sm">{index + 1} / {total}</span>
        </div>
        <div className={`px-3.5 py-1.5 rounded-full font-display font-bold shadow-lg flex items-center gap-1 ${urgent ? "bg-coral text-white animate-pulse" : "bg-sunny text-dark"}`}
             aria-live="polite" aria-atomic="true">
          ⏱ <span className="tabular-nums">{secondsLeft}</span>
        </div>
      </div>

      <button onClick={onToggleMute}
              aria-label={muted ? "Unmute speech" : "Mute speech"}
              className="absolute right-3 z-10 w-12 h-12 rounded-full bg-white/15 text-white flex items-center justify-center text-base active:scale-95 transition"
              style={{ top: "calc(env(safe-area-inset-top, 0px) + 76px)" }}>
        {muted ? "🔇" : "🔊"}
      </button>

      {banner && (
        <div className={`absolute left-1/2 -translate-x-1/2 z-20 font-display font-bold rounded-full px-5 py-2.5 shadow-xl whitespace-nowrap
          ${banner.kind === "correct" ? "bg-green-500 text-white" : ""}
          ${banner.kind === "wrong" ? "bg-coral text-white" : ""}
          ${banner.kind === "reveal" || banner.kind === "timeout" ? "bg-sunny text-dark" : ""}`}
             style={{ top: "calc(env(safe-area-inset-top, 0px) + 64px)" }}
             role="status" aria-live="assertive">
          {banner.text}
        </div>
      )}

      <div className="absolute bottom-0 left-0 right-0 flex gap-3 px-4 z-10"
           style={{ paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 18px)", paddingTop: "16px",
                    background: "linear-gradient(0deg, rgba(11,16,36,0.65), rgba(11,16,36,0))" }}>
        <button onClick={onReveal} disabled={disableActions}
                className="flex-1 h-16 rounded-2xl border-2 border-white/30 bg-white/10 text-white font-display font-semibold text-lg active:scale-[0.98] disabled:opacity-50 transition">
          👁 Reveal
        </button>
        <button onClick={onLocate} disabled={disableActions}
                className="flex-1 h-16 rounded-2xl bg-coral text-white font-display font-semibold text-lg shadow-[0_6px_0_#d04a4a] active:translate-y-[2px] active:shadow-[0_4px_0_#d04a4a] disabled:opacity-50 transition">
          📍 Locate!
        </button>
      </div>
    </>
  );
});
```

- [ ] **Step 2: Verify lint**

```bash
pnpm lint
```

- [ ] **Step 3: Commit**

```bash
git add components/LocateHud.tsx
git commit -m "components: LocateHud (flag chip, timer, buttons, banner)"
```

---

## Task 13: `LocateScoreCard` component

**Files:**
- Create: `components/LocateScoreCard.tsx`

- [ ] **Step 1: Write the score screen**

```tsx
"use client";

import Link from "next/link";

interface Props {
  score: number;
  total: number;
  onPlayAgain: () => void;
}

export function LocateScoreCard({ score, total, onPlayAgain }: Props) {
  const message =
    score === total ? "Geography genius!" :
    score >= Math.ceil(total * 0.7) ? "Nice work!" :
    score >= Math.ceil(total * 0.4) ? "Keep exploring!" :
    "Tap Reveal to learn the ones you missed.";

  return (
    <div className="absolute inset-0 z-30 flex flex-col items-center justify-center text-center px-7
                    bg-gradient-to-br from-coral to-orange text-white"
         style={{ paddingTop: "calc(env(safe-area-inset-top, 0px) + 40px)",
                  paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 40px)" }}>
      <div>
        <span className="font-display font-bold text-[96px] leading-none">{score}</span>
        <span className="font-display text-[28px] opacity-90"> / {total}</span>
      </div>
      <h2 className="font-display text-2xl mt-3">{message}</h2>
      <p className="opacity-90 mt-3 max-w-xs">You found {score} {score === 1 ? "country" : "countries"}.</p>

      <div className="flex flex-col gap-2.5 w-full max-w-[260px] mt-7">
        <button onClick={onPlayAgain}
                className="h-14 rounded-full bg-white text-coral font-display font-bold text-lg shadow-[0_6px_0_rgba(0,0,0,0.15)] active:translate-y-[2px] transition">
          Play Again ▶
        </button>
        <Link href="/"
              className="h-12 rounded-full border-2 border-white text-white font-display font-semibold flex items-center justify-center active:scale-[0.98] transition">
          Back to Flags
        </Link>
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Verify lint**

```bash
pnpm lint
```

- [ ] **Step 3: Commit**

```bash
git add components/LocateScoreCard.tsx
git commit -m "components: LocateScoreCard end-of-round summary"
```

---

## Task 14: `LocateGame` orchestrator component

**Files:**
- Create: `components/LocateGame.tsx`

- [ ] **Step 1: Write the orchestrator**

```tsx
"use client";

import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import dynamic from "next/dynamic";
import type { Flag } from "@/lib/types";
import { initialLocateState, locateReducer, getCurrentRoundFlag, getRevealCoords } from "@/lib/locate-game";
import { getLocateRound } from "@/lib/flags";
import { loadCountryPolygons, getCountryById, isHit } from "@/lib/country-polygons";
import { LOCATE_REVEAL_HOLD_MS, LOCATE_REVEAL_HOLD_REDUCED_MOTION_MS } from "@/lib/constants";
import { LocateHud } from "./LocateHud";
import { LocateScoreCard } from "./LocateScoreCard";
import type { LocateGlobeHandle } from "./LocateGlobe";
import type { FeatureCollection, Polygon, MultiPolygon } from "geojson";

// Lazy-load globe (three.js bundle) — keeps it out of route SSR + initial chunk
const LocateGlobe = dynamic(() => import("./LocateGlobe").then((m) => m.LocateGlobe), {
  ssr: false,
  loading: () => <div className="absolute inset-0 flex items-center justify-center text-white/70 text-sm">Loading globe…</div>,
});

interface Props {
  flags: Flag[];
}

export function LocateGame({ flags }: Props) {
  const [state, dispatch] = useReducer(locateReducer, initialLocateState);
  const [polygons, setPolygons] = useState<FeatureCollection<Polygon | MultiPolygon> | null>(null);
  const [polygonError, setPolygonError] = useState<string | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [reducedMotion, setReducedMotion] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const globeRef = useRef<LocateGlobeHandle | null>(null);

  const currentRoundFlag = getCurrentRoundFlag(state);

  // Load polygons once
  useEffect(() => {
    loadCountryPolygons().then(setPolygons).catch((e) => setPolygonError(String(e)));
  }, []);

  // Detect reduced motion
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReducedMotion(mq.matches);
    const handler = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }, []);

  // Resize observer
  useEffect(() => {
    if (!containerRef.current) return;
    const el = containerRef.current;
    const update = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    window.addEventListener("orientationchange", update);
    return () => {
      ro.disconnect();
      window.removeEventListener("orientationchange", update);
    };
  }, []);

  // Lock body scroll while playing
  useEffect(() => {
    document.body.classList.add("locate-active");
    return () => document.body.classList.remove("locate-active");
  }, []);

  // Visibility pause
  useEffect(() => {
    const handler = () => {
      if (document.hidden) dispatch({ type: "PAUSE" });
      else dispatch({ type: "RESUME" });
    };
    document.addEventListener("visibilitychange", handler);
    return () => document.removeEventListener("visibilitychange", handler);
  }, []);

  // Timer (recursive setTimeout, matches Slideshow.tsx pattern)
  useEffect(() => {
    if (state.phase !== "playing" || state.paused) return;
    if (state.secondsLeft <= 0) {
      dispatch({ type: "TIMEOUT" });
      return;
    }
    const t = setTimeout(() => dispatch({ type: "TICK" }), 1000);
    return () => clearTimeout(t);
  }, [state.phase, state.paused, state.secondsLeft]);

  // Speech helper
  const speak = useCallback((text: string) => {
    if (state.muted) return;
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.rate = 0.9;
      u.pitch = 1.1;
      window.speechSynthesis.speak(u);
    } catch { /* ignore */ }
  }, [state.muted]);

  // Speak prompt at start of each playing flag
  useEffect(() => {
    if (state.phase !== "playing") return;
    if (!currentRoundFlag) return;
    speak(`Find ${currentRoundFlag.flag.name}`);
    return () => {
      if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
    };
  }, [state.phase, state.index, currentRoundFlag, speak]);

  // Reveal animation: fly + highlight + speak + advance after hold
  useEffect(() => {
    if (state.phase !== "revealing" || !currentRoundFlag) return;
    const flag = currentRoundFlag.flag;
    const [lng, lat] = getRevealCoords(flag);
    globeRef.current?.flyTo(lng, lat, { altitude: 0.6, durationMs: reducedMotion ? 0 : 1500 });
    if (flag.isoNumeric) globeRef.current?.setHighlight(flag.isoNumeric);
    speak(`This is ${flag.name}`);
    const hold = reducedMotion ? LOCATE_REVEAL_HOLD_REDUCED_MOTION_MS : LOCATE_REVEAL_HOLD_MS;
    const t = setTimeout(() => {
      globeRef.current?.setHighlight(null);
      dispatch({ type: "REVEAL_DONE" });
    }, hold);
    return () => clearTimeout(t);
  }, [state.phase, state.index, currentRoundFlag, reducedMotion, speak]);

  // Cleanup speech on unmount
  useEffect(() => () => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
  }, []);

  const handleStart = useCallback(() => {
    dispatch({ type: "START", flags: getLocateRound(flags) });
  }, [flags]);

  const handleLocate = useCallback(() => {
    if (!globeRef.current || !currentRoundFlag) return;
    const guess = globeRef.current.getCenterCoords();
    if (!guess) return; // ray missed globe — silent no-op
    const flag = currentRoundFlag.flag;
    const feature = flag.isoNumeric ? getCountryById(flag.isoNumeric) : null;
    const correct = isHit(guess, flag, feature);
    dispatch({ type: "LOCATE", guess, correct });
  }, [currentRoundFlag]);

  const handleReveal = useCallback(() => dispatch({ type: "REVEAL" }), []);
  const handleToggleMute = useCallback(() => dispatch({ type: "TOGGLE_MUTE" }), []);
  const handlePlayAgain = useCallback(() => {
    dispatch({ type: "RESET" });
    handleStart();
  }, [handleStart]);

  // Banner derivation
  const banner = (() => {
    if (state.phase !== "revealing" || !currentRoundFlag) return null;
    const o = currentRoundFlag.outcome;
    const name = currentRoundFlag.flag.name;
    if (o === "correct") return { kind: "correct" as const, text: `✓ Yes! This is ${name}` };
    if (o === "wrong")   return { kind: "wrong" as const,   text: `Not quite — this is ${name}` };
    if (o === "reveal" || o === "timeout") return { kind: o, text: `This is ${name}` };
    return null;
  })();

  // Idle / rules screen
  if (state.phase === "idle") {
    return (
      <div ref={containerRef} className="relative w-full h-[100dvh] overflow-hidden bg-gradient-to-b from-[#1A1A2E] to-[#2a2660] text-white"
           style={{ touchAction: "manipulation" }}>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-7 gap-5"
             style={{ paddingTop: "env(safe-area-inset-top, 0px)", paddingBottom: "env(safe-area-inset-bottom, 0px)" }}>
          <div className="text-6xl">🌍</div>
          <h2 className="font-display text-3xl">Find the Country!</h2>
          <p className="opacity-80 max-w-xs">Spin the globe and put the country under the red pin.</p>
          <ul className="text-left space-y-2 max-w-xs opacity-90">
            <li>🚩 10 flags per round</li>
            <li>⏱ 60 seconds each</li>
            <li>👁 Tap Reveal to learn its location</li>
          </ul>
          <button onClick={handleStart}
                  className="mt-2 h-16 px-9 rounded-full bg-coral text-white font-display font-bold text-lg shadow-[0_6px_0_#d04a4a] active:translate-y-[2px] transition min-w-[220px]">
            Start ▶
          </button>
        </div>
      </div>
    );
  }

  // Done / score screen
  if (state.phase === "done") {
    return (
      <div ref={containerRef} className="relative w-full h-[100dvh] overflow-hidden bg-[#0b1024]" style={{ touchAction: "manipulation" }}>
        <LocateScoreCard score={state.score} total={state.flags.length} onPlayAgain={handlePlayAgain} />
      </div>
    );
  }

  // Playing or revealing
  return (
    <div ref={containerRef}
         className="relative w-full h-[100dvh] overflow-hidden bg-gradient-radial from-[#1c2a55] to-[#0b1024]"
         style={{ touchAction: "none", overscrollBehavior: "contain" }}
         onContextMenu={(e) => e.preventDefault()}>
      {polygonError ? (
        <div className="absolute inset-0 flex items-center justify-center text-white/80 text-center px-6">
          Couldn't load globe data.<br/>{polygonError}
        </div>
      ) : (
        <LocateGlobe ref={globeRef} polygons={polygons} width={size.w} height={size.h} reducedMotion={reducedMotion} />
      )}

      {/* Crosshair — fixed at globe canvas center */}
      <div aria-hidden className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-[5] w-14 h-14"
           style={{ filter: "drop-shadow(0 2px 6px rgba(0,0,0,0.5))" }}>
        <div className="absolute inset-0 rounded-full border-[3px] border-coral"
             style={{ boxShadow: "0 0 0 1px rgba(255,255,255,0.7), inset 0 0 0 1px rgba(255,255,255,0.7)" }} />
        <div className="absolute left-1/2 top-1/2 w-0.5 h-14 bg-white -translate-x-1/2 -translate-y-1/2" />
        <div className="absolute left-1/2 top-1/2 w-14 h-0.5 bg-white -translate-x-1/2 -translate-y-1/2" />
        <div className="absolute left-1/2 top-1/2 w-2 h-2 rounded-full bg-coral border-2 border-white -translate-x-1/2 -translate-y-1/2" />
      </div>

      {currentRoundFlag && (
        <LocateHud
          flagCode={currentRoundFlag.flag.code}
          flagName={currentRoundFlag.flag.name}
          index={state.index}
          total={state.flags.length}
          secondsLeft={state.secondsLeft}
          muted={state.muted}
          banner={banner}
          disableActions={state.phase !== "playing"}
          onLocate={handleLocate}
          onReveal={handleReveal}
          onToggleMute={handleToggleMute}
        />
      )}
    </div>
  );
}
```

- [ ] **Step 2: Verify lint**

```bash
pnpm lint
```

- [ ] **Step 3: Commit**

```bash
git add components/LocateGame.tsx
git commit -m "components: LocateGame orchestrator with reducer + lazy globe"
```

---

## Task 15: `/locate` route + locate-only layout (no header)

**Files:**
- Create: `app/locate/layout.tsx`
- Create: `app/locate/page.tsx`

- [ ] **Step 1: Locate-only layout (no global Header)**

`app/locate/layout.tsx`:

```tsx
export default function LocateLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
```

> Note: `app/layout.tsx` renders `<Header>` inside `<body>`. We want `/locate` to be full-bleed. Approach: keep Header in root layout but hide it via the `.locate-active` body class set by `LocateGame` (Task 14 already adds it). Add the CSS rule in Task 17.

- [ ] **Step 2: Page**

`app/locate/page.tsx`:

```tsx
import { LocateGame } from "@/components/LocateGame";
import { loadFlags } from "@/lib/flags";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Locate the Country",
  description: "Find each country on the globe — a kid-friendly geography game.",
};

export default async function LocatePage() {
  const flags = await loadFlags();
  return <LocateGame flags={flags} />;
}
```

- [ ] **Step 3: Verify lint**

```bash
pnpm lint
```

- [ ] **Step 4: Commit**

```bash
git add app/locate/layout.tsx app/locate/page.tsx
git commit -m "route: add /locate page with LocateGame"
```

---

## Task 16: Header link + global layout polish

**Files:**
- Modify: `components/Header.tsx`
- Modify: `app/layout.tsx`

- [ ] **Step 1: Add Locate link to desktop nav**

In `components/Header.tsx`, in the desktop `<nav>` (around line 50-60), add a `NavLink` for Locate after Slideshow:

```tsx
<NavLink href="/slideshow" active={pathname === "/slideshow"}>
  🎬 Slideshow
</NavLink>
<NavLink href="/locate" active={pathname === "/locate"}>
  🌍 Locate
</NavLink>
<NavLink href="/about" active={pathname === "/about"}>
  👋 About
</NavLink>
```

- [ ] **Step 2: Add Locate link to mobile menu**

In the same file, in the mobile menu block (around line 110-120), add after Slideshow's `MobileNavLink`:

```tsx
<MobileNavLink href="/slideshow" active={pathname === "/slideshow"}>
  🎬 Slideshow
</MobileNavLink>
<MobileNavLink href="/locate" active={pathname === "/locate"}>
  🌍 Locate
</MobileNavLink>
<MobileNavLink href="/about" active={pathname === "/about"}>
  👋 About
</MobileNavLink>
```

- [ ] **Step 3: Add prefetch in root layout**

In `app/layout.tsx`, inside the `<head>` block (around line 65-68), add the prefetch link:

```tsx
<head>
  <link rel="icon" href="/favicon.ico" sizes="any" />
  <link rel="apple-touch-icon" href="/icons/icon-192.png" />
  <link rel="prefetch" href="/data/countries-110m.json" as="fetch" crossOrigin="anonymous" />
</head>
```

- [ ] **Step 4: Verify lint + build**

```bash
pnpm lint && pnpm build
```

Expected: clean build.

- [ ] **Step 5: Commit**

```bash
git add components/Header.tsx app/layout.tsx
git commit -m "nav: add Locate link + prefetch polygon JSON"
```

---

## Task 17: Body-class CSS + globe CSS polish

**Files:**
- Modify: `app/globals.css`

- [ ] **Step 1: Add locate-active rules**

Append to `app/globals.css`:

```css
/* Locate game — full-viewport, hide site header, lock scroll */
body.locate-active {
  overflow: hidden;
  height: 100dvh;
}
body.locate-active > header {
  display: none;
}
body.locate-active > main {
  margin: 0;
  padding: 0;
}

/* Custom radial gradient class used by LocateGame */
.bg-gradient-radial {
  background-image: radial-gradient(circle at 50% 40%, var(--tw-gradient-from), var(--tw-gradient-to));
}
```

- [ ] **Step 2: Verify build still clean**

```bash
pnpm build
```

- [ ] **Step 3: Commit**

```bash
git add app/globals.css
git commit -m "css: locate-active body class hides header + locks scroll"
```

---

## Task 18: Service worker — cache /locate + polygons

**Files:**
- Modify: `public/sw.js`

- [ ] **Step 1: Inspect current STATIC_ASSETS**

```bash
grep -n "STATIC_ASSETS\|locate\|countries-110m" public/sw.js | head -30
```

- [ ] **Step 2: Add the new assets**

Open `public/sw.js`, find the `STATIC_ASSETS` (or equivalent) array and add:
- `'/locate'`
- `'/data/countries-110m.json'`

If the SW uses runtime caching for everything under `/`, you may instead need to bump the cache version to force re-cache. Choose the minimal change that works.

If the SW file uses a `CACHE_VERSION` constant, bump it (e.g., `v2` → `v3`).

- [ ] **Step 3: Verify build**

```bash
pnpm build
```

- [ ] **Step 4: Commit**

```bash
git add public/sw.js
git commit -m "pwa: cache /locate route + countries-110m polygons"
```

---

## Task 19: Manual functional test — happy path

**Files:** none (testing only)

- [ ] **Step 1: Start dev server**

```bash
pnpm dev
```

- [ ] **Step 2: Open `http://localhost:3000/locate`**

Verify:
- Rules screen shows "Find the Country!" + 10 flags / 60s / Reveal hint + Start button
- Site header is hidden (full-bleed)

- [ ] **Step 3: Press Start**

Verify:
- Globe loads (may take a moment first time — "Loading globe…" text shows)
- 3D Earth visible, polygons drawn over countries
- Red crosshair pinned at canvas center
- Top: back arrow, flag chip ("1 / 10"), timer "60"
- Mute button (🔊) on right
- Bottom: Reveal + Locate! buttons, ≥64px tall
- Speech says "Find <country>"

- [ ] **Step 4: Drag globe**

- One-finger drag rotates smoothly
- Two-finger pinch / scroll zooms
- Page does NOT scroll while dragging
- No context menu on long-press

- [ ] **Step 5: Press Locate! while crosshair is over correct country**

Verify:
- Green banner "✓ Yes! This is <name>"
- Globe flies to country, country polygon highlights orange
- Speech says "This is <name>"
- After ~2.5s, advances to next flag (counter goes to "2 / 10")

- [ ] **Step 6: Press Reveal! mid-flag**

Verify:
- Yellow banner "This is <name>"
- Same fly-to + highlight + speech
- No score increment

- [ ] **Step 7: Let timer run to 0**

Verify:
- Timer turns coral + pulses for last 10s
- At 0, auto-triggers reveal animation, no score

- [ ] **Step 8: Complete a full round of 10**

Verify:
- Round-end shows score screen with X / 10
- Play Again button starts a fresh round
- Back to Flags returns to /

- [ ] **Step 9: No commit (test-only step)**

---

## Task 20: Manual functional test — robustness

**Files:** none (testing only)

- [ ] **Step 1: Mute test**

Press 🔊 → becomes 🔇. Speech stops. New flag arrives → silent. Press again → 🔊, speech resumes on next flag.

- [ ] **Step 2: Tab-background pause**

Start a round. Switch to a different tab for 10s. Return.
Verify: timer paused while tab hidden, resumes from where it left off.

- [ ] **Step 3: Reduced-motion test**

In OS settings, enable Reduce Motion. Reload `/locate`. Trigger a reveal.
Verify: globe snaps to country instantly (no fly tween) and holds for 4s instead of 2.5s.

- [ ] **Step 4: Tiny-country test**

Wait until a small country shows (Tuvalu, Nauru, Vatican, Singapore — all in pool because `locatable: true`). Or hit "Reveal" repeatedly until one comes up.
Position crosshair within ~1° of country.
Verify: counted as correct (green banner) even without exact polygon hit.

- [ ] **Step 5: Pin-misses-globe test**

Zoom way out so canvas center is in space (off the globe).
Press Locate!.
Verify: button does nothing (no error, no advance).

- [ ] **Step 6: Mobile viewport test**

Open Chrome DevTools → device toolbar → iPhone SE (375×667). Reload `/locate`.
Verify:
- Layout fits without horizontal scroll
- Buttons ≥64px tall (use ruler in devtools)
- ≥12px gap between Reveal and Locate!
- Bottom buttons clear safe-area on iPhone simulators

- [ ] **Step 7: WebGL unsupported (optional, may skip)**

In Chrome, disable WebGL via `chrome://flags`. Reload.
Verify: globe area shows fallback message (loading text persists or error displayed) — game shell remains usable.

- [ ] **Step 8: No commit (test-only step)**

---

## Task 21: Final build check + push

**Files:** none

- [ ] **Step 1: Clean build**

```bash
pnpm build
```

Expected: succeeds; produces `/out` directory.

- [ ] **Step 2: Inspect bundle size for /locate**

```bash
ls -lh out/locate*.html .next/static/chunks/ 2>/dev/null | head -20
```

Expected: a chunk specific to the globe (look for `three`-ish names) is in `_next/static/chunks/`. Confirm it's NOT in the main entry chunk.

If the globe code leaked into the main bundle, recheck `dynamic(() => import("./LocateGlobe"), { ssr: false })` is correctly applied.

- [ ] **Step 3: Lint**

```bash
pnpm lint
```

Expected: no errors.

- [ ] **Step 4: Push branch**

```bash
git push -u origin "$(git branch --show-current)"
```

- [ ] **Step 5: Open PR (do NOT merge — leave for human review)**

```bash
gh pr create --base main --title "Locate-the-country game (/locate)" --body "$(cat <<'EOF'
## Summary

Adds `/locate` — a touch-first 3D-globe sub-game where kids see a flag and rotate/zoom the globe to put the country under a fixed crosshair.

- Round of 10 flags, popular→obscure, 60s each
- Reveal button + timeout teach by flying to the country and announcing the name
- `react-globe.gl` lazy-loaded via `next/dynamic({ ssr: false })`
- Build-time ISO-numeric + tiny-country representative-point sidecar
- Service worker caches polygon JSON + route for offline

Spec: `docs/superpowers/specs/2026-05-05-locate-country-game-design.md`
Mockup: `docs/superpowers/specs/2026-05-05-locate-country-mockup.html`

## Test plan

- [ ] Open `/locate`, complete a 10-flag round
- [ ] Verify Reveal + Timeout both fly to country with speech
- [ ] Verify Tuvalu/Vatican/Nauru can be hit via tolerance
- [ ] Verify mobile (iPhone SE) layout — no scroll while dragging
- [ ] Verify reduced-motion mode skips fly tween
- [ ] Build succeeds; globe is in a separate chunk

🤖 Generated with [Claude Code](https://claude.com/claude-code)
EOF
)"
```

---

## Plan self-review

**Spec coverage:**
- Crosshair raycast hit-test — Task 11 (`getCenterCoords` via `toGlobeCoords`)
- Tiny-country tolerance — Task 10 (`isHit` with `geoDistance`)
- Build-time ISO mapping — Tasks 3, 5
- Lazy-load globe — Task 14 (`next/dynamic({ ssr: false })`)
- Service worker — Task 18
- Touch (≥64px buttons, no page scroll, no double-tap zoom, no context menu, safe-area) — Tasks 12, 14, 17
- Reduced motion — Tasks 11, 14, 17
- Speech on by default with mute — Task 14, 12
- Round of 10 popular→obscure — Task 7
- Score X/10 — Tasks 9, 13
- Reveal animation + highlight — Tasks 11, 14
- Visibility pause — Task 14
- Header hidden on /locate — Task 17 (`body.locate-active > header { display: none }`)

**Placeholder scan:** none — every code step is complete.

**Type consistency:**
- `LocateGlobeHandle.getCenterCoords()` returns `[lng, lat] | null` (Task 11) — used as `[number, number] | null` in Task 14 ✓
- `isHit(guess, flag, feature)` signature in Task 10 matches usage in Task 14 ✓
- `LocateAction` union (Task 8) matches `dispatch({ type: ... })` calls in Task 14 ✓
- `LocateRoundFlag.outcome` enum (`correct | wrong | reveal | timeout`) matches reducer in Task 9 + banner in Task 14 ✓
