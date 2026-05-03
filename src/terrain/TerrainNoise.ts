/**
 * TerrainNoise.ts
 *
 * Perlin noise implementation used for two purposes:
 *   1. Standalone procedural terrain when no MOLA heightmap is available
 *   2. Edge blending — MOLA data fades into Perlin noise at terrain boundaries
 *      so the world looks seamless beyond the real data region
 *
 * What is Perlin noise?
 * Imagine a grid overlaid on the terrain. At each grid intersection, we
 * assign a random "gradient" (a direction vector). The noise value at any
 * point is the blended influence of the four surrounding grid gradients.
 * Nearby points get similar values → smooth, organic-looking terrain.
 *
 * What is FBM (Fractal Brownian Motion)?
 * We layer multiple Perlin noise calls at different scales ("octaves"):
 *   Octave 1: large bumps (mountains/valleys)
 *   Octave 2: medium bumps (hills)
 *   Octave 3: smaller bumps (ridges)
 *   ...
 * Each octave is half as strong as the previous. The sum creates terrain
 * with both large-scale structure AND fine surface detail.
 */
export class PerlinNoise {
  // Gradient vectors: each grid point has a unit vector at a random angle.
  // The dot product of this vector with the position-within-cell gives the "influence".
  private gradX: Float32Array
  private gradY: Float32Array

  // Permutation table: maps grid coordinates to gradient indices pseudo-randomly.
  // 512 entries = 256 indices repeated twice, avoids out-of-bounds wrapping in hash().
  private perm: Uint8Array

  constructor(seed = 42) {
    this.gradX = new Float32Array(256)
    this.gradY = new Float32Array(256)
    this.perm  = new Uint8Array(512)

    // Seeded LCG (linear congruential generator) — simple, fast, reproducible
    let s = seed >>> 0
    const rand = (): number => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0
      return s / 0xffffffff
    }

    // Fill gradients with unit vectors pointing in random directions
    for (let i = 0; i < 256; i++) {
      const angle = rand() * Math.PI * 2
      this.gradX[i] = Math.cos(angle)
      this.gradY[i] = Math.sin(angle)
    }

    // Build a shuffled permutation table using Fisher-Yates shuffle
    const p = new Uint8Array(256)
    for (let i = 0; i < 256; i++) p[i] = i
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [p[i], p[j]] = [p[j], p[i]]
    }
    for (let i = 0; i < 512; i++) this.perm[i] = p[i & 255]
  }

  /**
   * Ken Perlin's "improved" fade function: 6t^5 - 15t^4 + 10t^3
   * Ensures smooth first AND second derivatives at cell boundaries.
   * (A plain linear t would create visible "grid lines" in the terrain.)
   */
  private fade(t: number): number {
    return t * t * t * (t * (t * 6 - 15) + 10)
  }

  /** Dot product of the gradient at grid point [hash] with offset vector (x, y). */
  private dot(hash: number, x: number, y: number): number {
    return this.gradX[hash & 255] * x + this.gradY[hash & 255] * y
  }

  private mix(a: number, b: number, t: number): number {
    return a + (b - a) * t
  }

  /**
   * Raw Perlin noise at (x, y). Returns roughly -0.7 to 0.7.
   * The non-±1 range is because gradient dot products rarely hit their extremes.
   */
  noise(x: number, y: number): number {
    // Integer grid cell
    const X = Math.floor(x) & 255
    const Y = Math.floor(y) & 255

    // Position within cell (0..1)
    const xf = x - Math.floor(x)
    const yf = y - Math.floor(y)

    // Smooth the position (removes interpolation artifacts)
    const u = this.fade(xf)
    const v = this.fade(yf)

    // Hash the 4 corners of the cell to get their gradient indices
    const aa = this.perm[this.perm[X    ] + Y    ]
    const ab = this.perm[this.perm[X    ] + Y + 1]
    const ba = this.perm[this.perm[X + 1] + Y    ]
    const bb = this.perm[this.perm[X + 1] + Y + 1]

    // Bilinear interpolation of the 4 corner dot products
    const x1 = this.mix(this.dot(aa, xf,     yf    ), this.dot(ba, xf - 1, yf    ), u)
    const x2 = this.mix(this.dot(ab, xf,     yf - 1), this.dot(bb, xf - 1, yf - 1), u)
    return this.mix(x1, x2, v)
  }

  /**
   * Fractal Brownian Motion — stacks `octaves` layers of noise.
   *
   * Each octave:
   *   - Doubles the frequency  (lacunarity = 2) → finer detail
   *   - Halves the amplitude   (persistence = 0.5) → less influence
   *
   * Returns a value normalized to roughly 0..1.
   */
  fbm(x: number, y: number, octaves = 6): number {
    let value     = 0
    let amplitude = 1.0
    let frequency = 1.0
    let maxValue  = 0

    for (let i = 0; i < octaves; i++) {
      value    += this.noise(x * frequency, y * frequency) * amplitude
      maxValue += amplitude
      amplitude *= 0.5
      frequency *= 2.0
    }

    // noise() returns ≈ ±0.7, not ±1.0, so we divide by 1.4 to normalize before remapping
    return (value / maxValue) / 1.4 * 0.5 + 0.5
  }
}
