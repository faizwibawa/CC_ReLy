import type { Phase } from "../types";

/**
 * GLOSA — Green Light Optimal Speed Advisory.
 *
 * Given the distance to the next signal and how many seconds remain in its
 * current phase, suggest a speed that lets the driver arrive while the light is
 * green. The advice is ALWAYS clamped to the posted speed limit; if no legal
 * speed works, the driver is told to prepare to stop.
 */
export type AdviceState = "Maintain" | "SlowDown" | "Stop" | "NoData";

export interface Advice {
  state: AdviceState;
  /** Suggested speed in km/h (absent for Stop / NoData). */
  speedKmh?: number;
  /** Short reason line shown under the headline. */
  reason: string;
}

export const SPEED_LIMIT_KMH = 50;
export const MIN_ADVICE_KMH = 20;
const KMH = 3.6;

export function speedAdvice(opts: {
  distanceM: number;
  phase: Phase;
  secondsLeft: number;
  location: string;
  stale?: boolean;
}): Advice {
  const { distanceM, phase, secondsLeft, location, stale } = opts;
  if (stale || !Number.isFinite(distanceM) || distanceM <= 0) {
    return { state: "NoData", reason: "Data sinyal di depan belum tersedia atau sudah usang" };
  }
  const dist = `${Math.round(distanceM)} m`;

  if (phase === "GREEN") {
    if (secondsLeft <= 0) return { state: "Stop", reason: `Hijau hampir habis · ${dist}` };
    // Slowest speed that still arrives before the green ends.
    const needed = (distanceM / secondsLeft) * KMH;
    if (needed > SPEED_LIMIT_KMH) {
      return { state: "Stop", reason: `Hijau habis ${secondsLeft} dtk lagi · tidak terkejar tanpa ngebut` };
    }
    const speed = Math.min(SPEED_LIMIT_KMH, Math.max(MIN_ADVICE_KMH, Math.ceil(needed / 2) * 2 + 2));
    return { state: "Maintain", speedKmh: speed, reason: `Dapat HIJAU di ${location} · ${dist}` };
  }

  if (phase === "YELLOW") {
    return { state: "Stop", reason: `KUNING ${secondsLeft} dtk · ${dist}` };
  }

  // RED: the fastest speed that does not arrive before the light turns green.
  if (secondsLeft <= 0) return { state: "Maintain", speedKmh: SPEED_LIMIT_KMH, reason: `Segera HIJAU · ${dist}` };
  const maxSpeed = (distanceM / secondsLeft) * KMH;
  if (maxSpeed >= SPEED_LIMIT_KMH) {
    return { state: "Maintain", speedKmh: SPEED_LIMIT_KMH, reason: `Lampu sudah hijau saat kamu tiba · ${dist}` };
  }
  if (maxSpeed >= MIN_ADVICE_KMH) {
    return { state: "SlowDown", speedKmh: Math.floor(maxSpeed), reason: `HIJAU berikutnya tiba saat kamu sampai · ${dist}` };
  }
  return { state: "Stop", reason: `MERAH ${secondsLeft} dtk lagi · ${dist}` };
}

/** Great-circle distance in metres. */
export function haversineM(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6_371_000;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
