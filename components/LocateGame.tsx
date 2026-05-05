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
    const feat = flag.isoNumeric ? getCountryById(flag.isoNumeric) : null;
    const correct = isHit(guess, flag, feat);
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
          Couldn&apos;t load globe data.<br/>{polygonError}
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
