/**
 * TerrainMesh.ts — Phase 5 terrain realism upgrade
 *
 * Changes from Phase 2:
 *   • Realistic multi-scale impact crater field (the defining Mars feature)
 *   • Proper crater morphology: cosine bowl, raised rim, ejecta falloff
 *   • Mars-accurate vertex color palette calibrated to absolute height
 *   • sampleHeight() and displaceVertices() share the same crater math,
 *     so physics/camera always agree with what you see
 *   • Segments increased to 192 so small craters resolve in the mesh
 */
import * as THREE from 'three'
import type { TerrainLoader } from './TerrainLoader'
import { PerlinNoise } from './TerrainNoise'
import { clamp } from '@/utils/MathUtils'

const TERRAIN_SIZE  = 256
const SEGMENTS      = 192   // (192+1)² = 37,249 vertices — handles craters down to r≈1.5
const MAX_ELEVATION = 25    // Scales MOLA data; crater terrain uses its own absolute range
const NOISE_SCALE   = 1.2   // Lower than before → gentler rolling plains between craters

interface CraterDef { x: number; z: number; radius: number; depth: number }

export class TerrainMesh {
  readonly mesh:         THREE.Mesh
  readonly size         = TERRAIN_SIZE
  readonly maxElevation = MAX_ELEVATION

  private noise:   PerlinNoise
  private loader:  TerrainLoader | null
  private craters: CraterDef[]

  constructor(loader: TerrainLoader | null, texture: THREE.Texture | null) {
    this.noise   = new PerlinNoise(42)
    this.loader  = loader
    this.craters = this.buildCraterField()

    const geo = new THREE.PlaneGeometry(TERRAIN_SIZE, TERRAIN_SIZE, SEGMENTS, SEGMENTS)
    geo.rotateX(-Math.PI / 2)
    this.displaceVertices(geo)

    this.mesh = new THREE.Mesh(geo, this.buildMaterial(texture))
    this.mesh.receiveShadow = true
    this.mesh.name = 'terrain'
  }

  // ------------------------------------------------------------------ //
  //  Crater field — deterministic, seeded so terrain never changes      //
  // ------------------------------------------------------------------ //

  /**
   * Generates a three-tier crater field that mimics real Mars surface density.
   * Uses XorShift32 so the layout is always identical across sessions.
   *
   * Tier sizes are chosen to be ≥ 2× the mesh vertex spacing (256/192 ≈ 1.33 u)
   * so every crater actually deforms the geometry visibly.
   */
  private buildCraterField(): CraterDef[] {
    const craters: CraterDef[] = []
    const rng = this.xorshift(0xA4B3C2D1)

    // Deterministic placement with spawn-area exclusion zone
    const add = (minR: number, maxR: number, spread: number, minOriginDist: number) => {
      const r     = minR + rng() * (maxR - minR)
      const depth = r * (0.16 + rng() * 0.08)
      let x = 0, z = 0, attempts = 0
      do {
        x = (rng() - 0.5) * spread
        z = (rng() - 0.5) * spread
      } while (Math.hypot(x, z) < minOriginDist && ++attempts < 12)
      craters.push({ x, z, radius: r, depth })
    }

    // 2 large basins — kept away from spawn so rover has room
    for (let i = 0; i < 2; i++) add(12, 18, 200, 25)

    // 10 medium craters
    for (let i = 0; i < 10; i++) add(4, 10, 225, 15)

    // 30 small craters
    for (let i = 0; i < 30; i++) add(1.5, 4, 245, 0)

    return craters
  }

  /**
   * Crater height offset at `dist` from centre.
   *
   *   dist < r     → cosine bowl from -depth (centre) to +rimH (rim edge)
   *   dist < r*2.2 → exponential ejecta falloff from rimH toward 0
   *   dist ≥ r*2.2 → no contribution (early exit)
   *
   * The cosine profile gives a smooth bowl that matches real simple-crater
   * morphology (depth ≈ 0.2 × diameter for small Martian craters).
   */
  private craterProfile(dist: number, r: number, depth: number): number {
    if (dist >= r * 2.2) return 0
    const rimH = depth * 0.15
    if (dist < r) {
      const t = dist / r
      // Cosine bowl (0 at t=0 = -depth, then cosine curve back up to rimH at t=1)
      return -depth * Math.cos(t * Math.PI * 0.5) + rimH * t * t
    }
    // Ejecta: exponential decay from rim outward
    const t = (dist - r) / (r * 1.2)
    return rimH * Math.exp(-t * 3)
  }

  // ------------------------------------------------------------------ //
  //  Geometry displacement                                               //
  // ------------------------------------------------------------------ //

  private displaceVertices(geo: THREE.BufferGeometry): void {
    const pos    = geo.attributes.position as THREE.BufferAttribute
    const colBuf = new Float32Array(pos.count * 3)
    const col    = new THREE.Color()

    for (let i = 0; i < pos.count; i++) {
      const wx = pos.getX(i)
      const wz = pos.getZ(i)
      const h  = this.sampleHeight(wx, wz)

      pos.setY(i, h)
      this.heightToColor(h, col)
      colBuf[i * 3]     = col.r
      colBuf[i * 3 + 1] = col.g
      colBuf[i * 3 + 2] = col.b
    }

    pos.needsUpdate = true
    geo.setAttribute('color', new THREE.BufferAttribute(colBuf, 3))
    geo.computeVertexNormals()
    geo.computeBoundingSphere()
  }

  // ------------------------------------------------------------------ //
  //  Material                                                            //
  // ------------------------------------------------------------------ //

  private buildMaterial(texture: THREE.Texture | null): THREE.Material {
    if (texture) {
      texture.wrapS = THREE.RepeatWrapping
      texture.wrapT = THREE.RepeatWrapping
      texture.repeat.set(8, 8)
      return new THREE.MeshStandardMaterial({ map: texture, roughness: 0.9, metalness: 0.0 })
    }
    return new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0.0 })
  }

  // ------------------------------------------------------------------ //
  //  Height color — calibrated to absolute world-unit heights           //
  // ------------------------------------------------------------------ //

  /**
   * Maps absolute height (world units, can be negative inside craters) to
   * a Mars-accurate color. Calibrated for the crater terrain's ≈ -5 to +6 range.
   *
   * Palette derived from HiRISE / Viking MDIM imagery analysis:
   *   Deep crater floors → dark iron-rich dust
   *   Plains            → classic brick-red oxidised iron
   *   Rims / highlands  → lighter wind-deposited dust
   */
  private heightToColor(h: number, out: THREE.Color): void {
    // Map h from [-5, +7] to [0, 1]
    const t = clamp((h + 5) / 12, 0, 1)

    if (t < 0.2) {
      out.lerpColors(new THREE.Color(0x4a1a0a), new THREE.Color(0x7a2e18), t / 0.2)
    } else if (t < 0.45) {
      out.lerpColors(new THREE.Color(0x7a2e18), new THREE.Color(0xb04828), (t - 0.2) / 0.25)
    } else if (t < 0.65) {
      out.lerpColors(new THREE.Color(0xb04828), new THREE.Color(0xcc6035), (t - 0.45) / 0.2)
    } else if (t < 0.82) {
      out.lerpColors(new THREE.Color(0xcc6035), new THREE.Color(0xd88048), (t - 0.65) / 0.17)
    } else {
      out.lerpColors(new THREE.Color(0xd88048), new THREE.Color(0xe8a870), (t - 0.82) / 0.18)
    }
  }

  // ------------------------------------------------------------------ //
  //  Public: height + normal queries — called every frame by rover      //
  // ------------------------------------------------------------------ //

  /**
   * Returns terrain height at any world XZ.
   * Matches displaceVertices() exactly so rover physics stay on the mesh surface.
   *
   * Base terrain: MOLA blend (if loaded) or gentle Perlin rolling plains.
   * Craters are always added on top of the base.
   */
  sampleHeight(worldX: number, worldZ: number): number {
    const u = worldX / TERRAIN_SIZE + 0.5
    const v = worldZ / TERRAIN_SIZE + 0.5

    // --- Base terrain ---
    let base: number
    if (this.loader?.isLoaded) {
      const molaH  = this.loader.getHeight(clamp(u, 0, 1), clamp(v, 0, 1))
      const noiseH = this.noise.fbm(u * NOISE_SCALE, v * NOISE_SCALE)
      const dist   = 1 - Math.max(Math.abs(u - 0.5), Math.abs(v - 0.5)) * 2
      const blend  = smoothstep(0.25, 0.75, dist)
      base = (noiseH * (1 - blend) + molaH * blend) * MAX_ELEVATION
    } else {
      // Flatter base so craters stand out clearly
      base = this.noise.fbm(u * NOISE_SCALE, v * NOISE_SCALE) * 5 - 1.5
    }

    // --- Add crater displacement ---
    for (const c of this.craters) {
      const d = Math.hypot(worldX - c.x, worldZ - c.z)
      base   += this.craterProfile(d, c.radius, c.depth)
    }

    return base
  }

  /** Returns height + surface normal at worldX/Z. Called by RoverController every frame. */
  getTerrainInfo(worldX: number, worldZ: number): { height: number; normal: THREE.Vector3 } {
    const height = this.sampleHeight(worldX, worldZ)
    const eps    = 0.8
    const hL     = this.sampleHeight(worldX - eps, worldZ)
    const hR     = this.sampleHeight(worldX + eps, worldZ)
    const hB     = this.sampleHeight(worldX,       worldZ - eps)
    const hF     = this.sampleHeight(worldX,       worldZ + eps)
    return { height, normal: new THREE.Vector3(hL - hR, 2 * eps, hB - hF).normalize() }
  }

  // ------------------------------------------------------------------ //
  //  Helpers                                                             //
  // ------------------------------------------------------------------ //

  /** XorShift32 PRNG — fast, deterministic, good distribution. */
  private xorshift(seed: number): () => number {
    let s = seed >>> 0
    return () => {
      s ^= s << 13; s ^= s >>> 17; s ^= s << 5
      return (s >>> 0) / 0xFFFFFFFF
    }
  }
}

function smoothstep(edge0: number, edge1: number, t: number): number {
  const x = clamp((t - edge0) / (edge1 - edge0), 0, 1)
  return x * x * (3 - 2 * x)
}
