export const SITE_NAME = "Flags for Kids";
export const SITE_DESCRIPTION = "Explore all world flags with fun animations and filters!";
export const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://funflags.app";

// Theme colors
export const THEME = {
  colors: {
    coral: "#FF6B6B",
    sunny: "#FFE66D",
    sky: "#4ECDC4",
    purple: "#A78BFA",
    orange: "#FF9F43",
    cream: "#FFF5E6",
    dark: "#1A1A2E",
    darkCard: "#2D2D44",
  },
} as const;

// Animation settings
export const SLIDESHOW_AUTO_INTERVAL = 3000; // 3 seconds
export const SLIDESHOW_GUESS_SECONDS = 30; // countdown before reveal
export const SLIDESHOW_REVEAL_MS = 5000; // hold after reveal before next
export const SEARCH_DEBOUNCE_MS = 150;

// Grid settings
export const FLAGS_PER_PAGE = 50;

// Color matching threshold (for determining if a flag contains a color)
export const COLOR_MATCH_THRESHOLD = 30; // RGB distance threshold

// Locate game settings
export const LOCATE_TIMER_SECONDS = 60;
export const LOCATE_FLAGS_PER_ROUND = 10;
export const LOCATE_TINY_COUNTRY_KM2 = 5000;     // countries below this area get ~111 km tolerance
export const LOCATE_TINY_TOLERANCE_DEG = 1.0;    // ≈ 111 km at the equator
export const LOCATE_REVEAL_HOLD_MS = 2500;       // how long the reveal sticks before advancing
export const LOCATE_REVEAL_HOLD_REDUCED_MOTION_MS = 4000; // longer hold when motion reduced
export const LOCATE_TIER_PICK = { popular: 5, medium: 3, obscure: 2 } as const;
export const LOCATE_TIER_BOUNDS = { popularTopN: 50, mediumNextN: 100 } as const;
