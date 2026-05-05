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
