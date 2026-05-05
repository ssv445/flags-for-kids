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
