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
