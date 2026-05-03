/**
 * MathUtils.ts
 * Small collection of math helpers used throughout the project.
 * Keeping them here means we never duplicate these three-liners across files.
 */

/**
 * Linear interpolation.
 * Moves value `a` toward value `b` by factor `t`.
 *   t = 0 → returns a
 *   t = 1 → returns b
 *   t = 0.5 → returns the midpoint
 * Commonly used for smooth camera follow and gradual HUD transitions.
 */
export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

/**
 * Clamps `value` so it never goes below `min` or above `max`.
 * Used by ResourceManager to keep battery in [0, 100].
 */
export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

/** Converts degrees to radians. Three.js works in radians internally. */
export function degToRad(degrees: number): number {
  return degrees * (Math.PI / 180)
}

/** Converts radians to degrees. Useful when displaying slope angle in the HUD. */
export function radToDeg(radians: number): number {
  return radians * (180 / Math.PI)
}
