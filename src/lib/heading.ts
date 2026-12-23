/**
 * Compass direction from device-orientation events. Pure (no DOM). Degrees clockwise from north,
 * of the direction the top of the SCREEN points to, so it holds in portrait and landscape.
 */

export type OrientationReading = {
  alpha?: number | null;
  beta?: number | null;
  gamma?: number | null;
  absolute?: boolean;
  /** iOS Safari: degrees clockwise from north of the top of the device. */
  webkitCompassHeading?: number;
  /** iOS Safari: ± degrees; negative when the compass has no valid reading. */
  webkitCompassAccuracy?: number;
};

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
export const normalizeDeg = (deg: number) => ((deg % 360) + 360) % 360;

/**
 * - a number: the direction;
 * - "lost": this is a compass, but it has no direction now — remove the arrow;
 * - null: says nothing about north (a relative reading, or a tilt with no clear "ahead") — ignore.
 *
 * `screenAngle` is screen.orientation.angle. Turning the device 90° counter-clockwise gives angle
 * 90: its right edge is then the top of the screen, 90° clockwise from the device's own top.
 */
export function readHeading(e: OrientationReading, screenAngle: number): number | "lost" | null {
  const angle = finite(screenAngle) ? screenAngle : 0;
  if (e.webkitCompassHeading !== undefined) {
    const bad = !finite(e.webkitCompassHeading) || e.webkitCompassHeading < 0 || (finite(e.webkitCompassAccuracy) && e.webkitCompassAccuracy < 0);
    return bad ? "lost" : normalizeDeg(e.webkitCompassHeading + angle);
  }
  // Without `absolute`, alpha counts from wherever the device was when it started: not a direction.
  if (e.absolute !== true) return null;
  if (!finite(e.alpha) || !finite(e.beta) || !finite(e.gamma)) return "lost";

  // Device → earth (x east, y north) by the spec's Z-X'-Y'' rotation. "Ahead" is the top of the
  // screen when the phone lies flat and the back of the phone when it is upright; their sum covers
  // every angle in between without a jump.
  const rad = Math.PI / 180;
  const [ca, sa] = [Math.cos(e.alpha * rad), Math.sin(e.alpha * rad)];
  const [cb, sb] = [Math.cos(e.beta * rad), Math.sin(e.beta * rad)];
  const [cg, sg] = [Math.cos(e.gamma * rad), Math.sin(e.gamma * rad)];
  const x = Math.sin(angle * rad);
  const y = Math.cos(angle * rad);
  const z = -1;
  const east = (ca * cg - sa * sb * sg) * x - sa * cb * y + (ca * sg + sa * sb * cg) * z;
  const north = (sa * cg + ca * sb * sg) * x + ca * cb * y + (sa * sg - ca * sb * cg) * z;
  if (Math.hypot(east, north) < 0.2) return null;
  return normalizeDeg(Math.atan2(east, north) / rad);
}

/** Signed shortest turn from one direction to another, in (-180, 180]. */
export function turnBetween(from: number, to: number): number {
  const d = normalizeDeg(to - from);
  return d > 180 ? d - 360 : d;
}

const SMOOTH_MS = 120;
/** One animation step toward `target` by the short way round; lands exactly once it is close. */
export function stepHeading(current: number, target: number, dtMs: number): number {
  const turn = turnBetween(current, target);
  if (Math.abs(turn) < 0.5) return normalizeDeg(target);
  return normalizeDeg(current + turn * (1 - Math.exp(-Math.max(0, dtMs) / SMOOTH_MS)));
}
