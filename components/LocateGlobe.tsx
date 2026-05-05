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
      const canvas = g.renderer().domElement;
      const rect = canvas.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      // toGlobeCoords raycasts from camera through the screen pixel
      const coords = g.toGlobeCoords(cx, cy);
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

  // Configure OrbitControls once globe is mounted — kid-friendly touch settings
  useEffect(() => {
    const g = globeRef.current;
    if (!g) return;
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
