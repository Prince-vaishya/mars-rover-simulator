/**
 * TerrainLoader.ts
 *
 * Loads a grayscale heightmap PNG and converts it to a fast in-memory
 * lookup table of height values (0..1).
 *
 * Why grayscale?
 * A grayscale image encodes one value per pixel (brightness). We treat that
 * brightness as elevation: white (255) = highest point, black (0) = lowest.
 * MOLA (Mars Orbiter Laser Altimeter) data is distributed as grayscale PNGs.
 *
 * Why Float32Array?
 * JavaScript typed arrays are much faster to access in a tight loop than
 * regular arrays. We call getHeight() thousands of times at startup (one per
 * terrain vertex) and once per frame (rover position query), so speed matters.
 *
 * Why bilinear interpolation?
 * Without it, terrain vertices that fall between pixels would snap to the
 * nearest pixel value, creating a visible grid of plateaus. Bilinear
 * interpolation smoothly blends the 4 surrounding pixels for smooth terrain.
 */
export class TerrainLoader {
  private heights: Float32Array | null = null
  private mapWidth  = 0
  private mapHeight = 0

  /**
   * Loads the PNG at `url` into memory.
   * Returns true if loaded, false if the file is missing or fails to load.
   * The false case is expected — it just means we'll use Perlin noise instead.
   */
  async load(url: string): Promise<boolean> {
    return new Promise((resolve) => {
      const img = new Image()

      img.onload = () => {
        // OffscreenCanvas: a canvas element that doesn't need to be in the DOM.
        // We use it purely to read pixel data via getImageData().
        const canvas = new OffscreenCanvas(img.width, img.height)
        const ctx = canvas.getContext('2d')
        if (!ctx) { resolve(false); return }

        ctx.drawImage(img, 0, 0)

        // getImageData returns a flat Uint8ClampedArray: [R,G,B,A, R,G,B,A, ...]
        // 4 values per pixel. For a grayscale PNG, R = G = B, so we only need R (index 0).
        const { data } = ctx.getImageData(0, 0, img.width, img.height)

        this.mapWidth  = img.width
        this.mapHeight = img.height
        this.heights   = new Float32Array(img.width * img.height)

        for (let i = 0; i < this.heights.length; i++) {
          this.heights[i] = data[i * 4] / 255  // Red channel, normalized to 0..1
        }

        console.log(`[TerrainLoader] Loaded ${img.width}×${img.height} heightmap`)
        resolve(true)
      }

      img.onerror = () => {
        // File not found — this is fine, we fall back to Perlin noise
        console.log('[TerrainLoader] No heightmap found — using Perlin noise terrain')
        resolve(false)
      }

      // Trigger the load. Public folder assets in Vite are served from root.
      img.src = url
    })
  }

  get isLoaded(): boolean {
    return this.heights !== null
  }

  /**
   * Returns the height at UV coordinate (u, v) — both in range [0, 1].
   *
   * UV (0,0) = top-left corner of the heightmap
   * UV (1,1) = bottom-right corner of the heightmap
   *
   * Uses bilinear interpolation across the 4 surrounding pixels.
   */
  getHeight(u: number, v: number): number {
    if (!this.heights) return 0

    // Map UV to pixel-space coordinates (floating point)
    const px = u * (this.mapWidth  - 1)
    const py = v * (this.mapHeight - 1)

    // Integer pixel indices of the 4 surrounding pixels
    const x0 = Math.floor(px)
    const x1 = Math.min(x0 + 1, this.mapWidth  - 1)  // Clamp to avoid out-of-bounds
    const y0 = Math.floor(py)
    const y1 = Math.min(y0 + 1, this.mapHeight - 1)

    // Fractional position within the pixel cell (0..1)
    const fx = px - x0
    const fy = py - y0

    // Sample the 4 surrounding pixels
    const h00 = this.heights[y0 * this.mapWidth + x0]  // Top-left
    const h10 = this.heights[y0 * this.mapWidth + x1]  // Top-right
    const h01 = this.heights[y1 * this.mapWidth + x0]  // Bottom-left
    const h11 = this.heights[y1 * this.mapWidth + x1]  // Bottom-right

    // Bilinear interpolation: lerp horizontally across top and bottom rows, then lerp vertically
    const hTop    = h00 + (h10 - h00) * fx
    const hBottom = h01 + (h11 - h01) * fx
    return hTop + (hBottom - hTop) * fy
  }
}
