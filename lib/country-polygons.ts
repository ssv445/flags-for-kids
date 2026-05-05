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
    const fc = feature(topo, topo.objects.countries) as unknown as FeatureCollection<Polygon | MultiPolygon>;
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
  feat: Feature<Polygon | MultiPolygon> | null,
): boolean {
  if (feat && geoContains(feat.geometry as Geometry, guess)) return true;
  if (flag.area !== undefined && flag.area < LOCATE_TINY_COUNTRY_KM2 && flag.repPoint) {
    // d3-geo's geoDistance returns radians; convert to degrees
    const distRad = geoDistance(guess, flag.repPoint);
    const distDeg = (distRad * 180) / Math.PI;
    return distDeg <= LOCATE_TINY_TOLERANCE_DEG;
  }
  return false;
}
