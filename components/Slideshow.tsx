"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { Flag } from "@/lib/types";
import { motion, AnimatePresence } from "framer-motion";
import Link from "next/link";
import {
  SLIDESHOW_GUESS_SECONDS,
  SLIDESHOW_REVEAL_MS,
} from "@/lib/constants";

interface SlideshowProps {
  flags: Flag[];
}

type Phase = "guessing" | "revealed";

export function Slideshow({ flags }: SlideshowProps) {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [direction, setDirection] = useState(1);
  const [phase, setPhase] = useState<Phase>("guessing");
  const [secondsLeft, setSecondsLeft] = useState(SLIDESHOW_GUESS_SECONDS);
  const [muted, setMuted] = useState(false);
  const mutedRef = useRef(muted);

  const currentFlag = flags[currentIndex];

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  const speak = useCallback((name: string) => {
    if (typeof window === "undefined") return;
    if (!("speechSynthesis" in window)) return;
    if (mutedRef.current) return;
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(name);
      u.rate = 0.9;
      u.pitch = 1.1;
      window.speechSynthesis.speak(u);
    } catch {
      // ignore
    }
  }, []);

  const goToNext = useCallback(() => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    setDirection(1);
    setCurrentIndex((prev) => (prev + 1) % flags.length);
    setPhase("guessing");
    setSecondsLeft(SLIDESHOW_GUESS_SECONDS);
  }, [flags.length]);

  const goToPrev = useCallback(() => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    setDirection(-1);
    setCurrentIndex((prev) => (prev - 1 + flags.length) % flags.length);
    setPhase("guessing");
    setSecondsLeft(SLIDESHOW_GUESS_SECONDS);
  }, [flags.length]);

  const reveal = useCallback(() => {
    setPhase("revealed");
  }, []);

  // Guess countdown
  useEffect(() => {
    if (phase !== "guessing") return;
    if (secondsLeft <= 0) {
      setPhase("revealed");
      return;
    }
    const t = setTimeout(() => setSecondsLeft((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [phase, secondsLeft]);

  // On reveal: speak + auto-advance after hold
  useEffect(() => {
    if (phase !== "revealed" || !currentFlag) return;
    speak(currentFlag.name);
    const t = setTimeout(goToNext, SLIDESHOW_REVEAL_MS);
    return () => clearTimeout(t);
  }, [phase, currentFlag, goToNext, speak]);

  // Cleanup speech on unmount
  useEffect(() => {
    return () => {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  // Keyboard navigation
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") {
        e.preventDefault();
        goToNext();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        goToPrev();
      } else if (e.key === " " || e.key === "Enter") {
        e.preventDefault();
        if (phase === "guessing") reveal();
        else goToNext();
      } else if (e.key === "Escape") {
        window.history.back();
      } else if (e.key.toLowerCase() === "m") {
        setMuted((m) => !m);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [goToNext, goToPrev, phase, reveal]);

  // Touch/swipe handling
  const [touchStart, setTouchStart] = useState<number | null>(null);

  const handleTouchStart = (e: React.TouchEvent) => {
    setTouchStart(e.touches[0].clientX);
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStart === null) return;
    const touchEnd = e.changedTouches[0].clientX;
    const diff = touchStart - touchEnd;
    if (Math.abs(diff) > 50) {
      if (diff > 0) goToNext();
      else goToPrev();
    }
    setTouchStart(null);
  };

  const slideVariants = {
    enter: (dir: number) => ({ x: dir > 0 ? 300 : -300, opacity: 0 }),
    center: { x: 0, opacity: 1 },
    exit: (dir: number) => ({ x: dir > 0 ? -300 : 300, opacity: 0 }),
  };

  if (!currentFlag) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <p className="text-xl text-gray-500">No flags to display</p>
      </div>
    );
  }

  const progressPct =
    phase === "guessing"
      ? ((SLIDESHOW_GUESS_SECONDS - secondsLeft) / SLIDESHOW_GUESS_SECONDS) * 100
      : 100;

  return (
    <div
      className="min-h-screen bg-gradient-to-br from-purple via-sky to-coral flex flex-col"
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      {/* Header */}
      <div className="flex items-center justify-between p-4 bg-black/20 backdrop-blur-sm">
        <Link
          href="/"
          className="text-white/90 hover:text-white transition-colors"
        >
          <motion.div
            className="flex items-center gap-2"
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.95 }}
          >
            <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
            </svg>
            <span className="font-semibold">Back</span>
          </motion.div>
        </Link>

        <div className="text-white text-sm font-medium">
          {currentIndex + 1} / {flags.length}
        </div>

        <motion.button
          onClick={() => setMuted((m) => !m)}
          aria-label={muted ? "Unmute voice" : "Mute voice"}
          className={`
            px-4 py-2 rounded-full font-semibold text-sm
            ${muted ? "bg-white/20 text-white" : "bg-white text-coral"}
          `}
          whileHover={{ scale: 1.05 }}
          whileTap={{ scale: 0.95 }}
        >
          {muted ? "🔇 Muted" : "🔊 Voice"}
        </motion.button>
      </div>

      {/* Progress bar */}
      <div className="h-1 bg-white/10">
        <motion.div
          className="h-full bg-white"
          initial={false}
          animate={{ width: `${progressPct}%` }}
          transition={{ duration: 0.4, ease: "linear" }}
        />
      </div>

      {/* Flag Display */}
      <div className="flex-1 flex flex-col items-center justify-center p-4 md:p-8">
        <AnimatePresence mode="wait" custom={direction}>
          <motion.div
            key={currentFlag.code}
            custom={direction}
            variants={slideVariants}
            initial="enter"
            animate="center"
            exit="exit"
            transition={{ duration: 0.3, ease: "easeInOut" }}
            className="w-full max-w-3xl"
          >
            {/* Flag */}
            <div className="bg-white rounded-3xl shadow-2xl overflow-hidden">
              <div
                className={`aspect-[3/2] fi fi-${currentFlag.code.toLowerCase()}`}
                style={{
                  backgroundSize: "cover",
                  backgroundPosition: "center",
                  backgroundRepeat: "no-repeat",
                }}
                role="img"
                aria-label={
                  phase === "revealed"
                    ? `Flag of ${currentFlag.name}`
                    : "Mystery flag"
                }
              />
            </div>

            {/* Guess area */}
            <div className="mt-6 text-center text-white min-h-[180px]">
              {phase === "guessing" ? (
                <motion.div
                  key="guessing"
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="flex flex-col items-center gap-3"
                >
                  <div className="text-2xl md:text-3xl font-bold drop-shadow-lg">
                    Guess the country!
                  </div>
                  <div className="text-6xl md:text-7xl font-extrabold tabular-nums drop-shadow-lg">
                    {secondsLeft}
                  </div>
                  <button
                    onClick={reveal}
                    className="mt-2 px-5 py-2 rounded-full bg-white text-coral font-semibold shadow hover:bg-white/90"
                  >
                    Reveal now
                  </button>
                </motion.div>
              ) : (
                <motion.div
                  key="revealed"
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.3 }}
                >
                  <h2 className="text-3xl md:text-5xl font-bold drop-shadow-lg">
                    {currentFlag.name}
                  </h2>
                  <p className="text-lg md:text-xl mt-2 opacity-90">
                    {currentFlag.continent} • {currentFlag.capital}
                  </p>
                  <div className="flex justify-center gap-2 mt-4">
                    {currentFlag.colors.map((color, i) => (
                      <motion.div
                        key={i}
                        className="w-8 h-8 rounded-full border-2 border-white shadow-lg"
                        style={{ backgroundColor: color }}
                        initial={{ scale: 0 }}
                        animate={{ scale: 1 }}
                        transition={{ delay: 0.1 + i * 0.08 }}
                      />
                    ))}
                  </div>
                </motion.div>
              )}
            </div>
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Navigation */}
      <div className="flex items-center justify-center gap-4 p-6">
        <motion.button
          onClick={goToPrev}
          aria-label="Previous flag"
          className="p-4 bg-white/20 hover:bg-white/30 rounded-full text-white backdrop-blur-sm"
          whileHover={{ scale: 1.1 }}
          whileTap={{ scale: 0.9 }}
        >
          <svg className="w-8 h-8" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
          </svg>
        </motion.button>

        <motion.button
          onClick={goToNext}
          aria-label="Next flag"
          className="p-4 bg-white/20 hover:bg-white/30 rounded-full text-white backdrop-blur-sm"
          whileHover={{ scale: 1.1 }}
          whileTap={{ scale: 0.9 }}
        >
          <svg className="w-8 h-8" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
          </svg>
        </motion.button>
      </div>

      {/* Keyboard Hints */}
      <div className="hidden md:flex justify-center gap-4 pb-6 text-white/60 text-sm">
        <span>← → Navigate</span>
        <span>Space/Enter Reveal</span>
        <span>M Mute</span>
        <span>Esc Exit</span>
      </div>
    </div>
  );
}
