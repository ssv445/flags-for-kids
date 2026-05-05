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
