/**
 * DustSystem.ts
 *
 * Spawns dust particles at the rear wheels when the rover moves.
 * Uses a fixed-size circular buffer of THREE.Points so there are
 * zero allocations after construction.
 */
import * as THREE from 'three'

const PARTICLE_COUNT = 200
const LIFETIME       = 1.4   // seconds
const WHEEL_RADIUS   = 0.45  // matches RoverMesh cylinder radius

// Rear-wheel contact points in rover local space (used for spawn offset)
const REAR_OFFSETS = [
  new THREE.Vector3(-1.3, 0.05, 1.25),
  new THREE.Vector3( 1.3, 0.05, 1.25),
]
const _UP = new THREE.Vector3(0, 1, 0)

export class DustSystem {
  private positions:  Float32Array
  private velocities: Float32Array
  private lives:      Float32Array
  private maxLife:    Float32Array
  private colors:     Float32Array
  private head = 0

  private geo:    THREE.BufferGeometry
  private points: THREE.Points

  constructor(scene: THREE.Scene) {
    this.positions  = new Float32Array(PARTICLE_COUNT * 3)
    this.velocities = new Float32Array(PARTICLE_COUNT * 3)
    this.lives      = new Float32Array(PARTICLE_COUNT)
    this.maxLife    = new Float32Array(PARTICLE_COUNT)
    this.colors     = new Float32Array(PARTICLE_COUNT * 3)

    this.geo = new THREE.BufferGeometry()
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3))
    this.geo.setAttribute('color',    new THREE.BufferAttribute(this.colors,    3))

    const mat = new THREE.PointsMaterial({
      size:            0.42,
      vertexColors:    true,
      transparent:     true,
      opacity:         1,
      depthWrite:      false,
      sizeAttenuation: true,
    })

    this.points = new THREE.Points(this.geo, mat)
    this.points.frustumCulled = false
    scene.add(this.points)
  }

  update(roverPos: THREE.Vector3, heading: number, speed: number, delta: number): void {
    const absSpeed = Math.abs(speed)

    if (absSpeed > 0.8) {
      const count = Math.min(Math.ceil(absSpeed * 0.6), 4)
      for (let s = 0; s < count; s++) this.emit(roverPos, heading, absSpeed)
    }

    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const ix = i * 3
      if (this.lives[i] <= 0) {
        // Push off-screen so black (0,0,0) color isn't visible as a stuck pixel
        this.positions[ix + 1] = -9999
        this.colors[ix] = this.colors[ix + 1] = this.colors[ix + 2] = 0
        continue
      }

      this.lives[i] -= delta

      // Mars gravity pulls particles down so they arc rather than float
      this.velocities[ix + 1] -= 3.72 * delta

      this.positions[ix]     += this.velocities[ix]     * delta
      this.positions[ix + 1] += this.velocities[ix + 1] * delta
      this.positions[ix + 2] += this.velocities[ix + 2] * delta

      // Fade: warm rust at birth → transparent at death
      const t = Math.max(0, this.lives[i] / this.maxLife[i])
      this.colors[ix]     = 0.58 * t
      this.colors[ix + 1] = 0.27 * t
      this.colors[ix + 2] = 0.14 * t
    }

    ;(this.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true
    ;(this.geo.attributes.color    as THREE.BufferAttribute).needsUpdate = true
  }

  private emit(roverPos: THREE.Vector3, heading: number, speed: number): void {
    const i   = this.head
    this.head = (this.head + 1) % PARTICLE_COUNT

    const offset = REAR_OFFSETS[Math.floor(Math.random() * 2)].clone()
    offset.applyAxisAngle(_UP, heading)

    const ix = i * 3
    this.positions[ix]     = roverPos.x + offset.x + (Math.random() - 0.5) * 0.5
    this.positions[ix + 1] = roverPos.y + offset.y
    this.positions[ix + 2] = roverPos.z + offset.z + (Math.random() - 0.5) * 0.5

    // Backward spray direction in world space
    const back = new THREE.Vector3(0, 0, 1).applyAxisAngle(_UP, heading)
    this.velocities[ix]     = (Math.random() - 0.5) * 1.8 + back.x * speed * 0.12
    this.velocities[ix + 1] = Math.random() * 2.2 + 0.4
    this.velocities[ix + 2] = (Math.random() - 0.5) * 1.8 + back.z * speed * 0.12

    // Scale lifetime with speed so fast movement has longer-lasting puffs
    const life = LIFETIME * (0.6 + Math.random() * 0.8) * (0.5 + speed / (WHEEL_RADIUS * 10))
    this.lives[i]   = life
    this.maxLife[i] = life

    this.colors[ix]     = 0.58
    this.colors[ix + 1] = 0.27
    this.colors[ix + 2] = 0.14
  }
}
