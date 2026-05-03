/**
 * RoverController.ts
 *
 * Handles all rover movement logic. Reads input every frame, applies
 * rotation and translation to the rover mesh.
 *
 * --- Phase 1 (done) ---
 * Kinematic movement on a flat Y=0 plane using Euler angles.
 *
 * --- Phase 2 (done) ---
 * • terrain.getTerrainInfo() → rover Y tracks terrain height
 * • Surface normal → rover tilts to match slope (quaternion math)
 * • Slope > MAX_SLOPE_DEG → forward movement blocked
 * • heading stored separately from mesh.rotation (we now drive mesh.quaternion directly)
 *
 * --- Phase 3 (now) ---
 * • Speed with momentum: acceleration + friction instead of instant movement
 * • Airborne physics: Mars gravity (-3.72 m/s²) when rover leaves terrain
 * • Hard stop at impassable slopes (not a speed kill, a ceiling clamp to 0)
 *
 * --- Why quaternions instead of Euler angles? ---
 * In Phase 1, we set mesh.rotation.y for heading and that was enough.
 * In Phase 2, we also need to tilt the rover to match the slope. That
 * requires combining two rotations: heading (Y axis) and tilt (arbitrary axis).
 * Euler angles have "gimbal lock" — combining them in the wrong order produces
 * wrong results. Quaternions compose rotations cleanly without that issue.
 */
import * as THREE from 'three'
import { InputManager } from '@/engine/InputManager'
import { radToDeg } from '@/utils/MathUtils'
import type { RoverMesh } from './RoverMesh'
import type { TerrainMesh } from '@/terrain/TerrainMesh'

const MOVE_SPEED   = 10   // Max speed in world units/second
const ACCELERATION = 14   // How fast speed builds up (units/s²)
const FRICTION     = 9    // How fast speed bleeds off when no key held (units/s²)
const TURN_SPEED   = 1.8  // Radians per second

// Airborne physics
const MARS_GRAVITY = -3.72  // m/s² — Mars surface gravity (38% of Earth's)
const GROUND_SKIN  = 0.2    // Distance above terrain considered "on the ground"

export const MAX_SLOPE_DEG = 30  // Slopes steeper than this block forward movement

// Reusable static vectors — avoids allocating new THREE.Vector3 every frame
const WORLD_UP = new THREE.Vector3(0, 1, 0)

export class RoverController {
  private roverMesh: RoverMesh
  private input:     InputManager
  private terrain:   TerrainMesh | null = null

  // Heading: the rover's steering angle around the world Y axis (in radians).
  // Stored separately from mesh.rotation because we write mesh.quaternion directly —
  // mixing direct quaternion writes with mesh.rotation.y reads causes drift.
  private _heading = 0

  // Terrain tilt quaternion — the rotation that aligns rover's "up" with the terrain normal.
  // Smoothly interpolated each frame so the rover tilts gradually, not instantly.
  private tiltQuat = new THREE.Quaternion()  // Starts as identity (no tilt)

  // Cached forward vector — recomputed each frame, exposed for cameras / ResourceManager
  private _forward = new THREE.Vector3(0, 0, -1)

  // Phase 3: momentum + airborne
  private speed            = 0
  private verticalVelocity = 0

  // Phase 6: wheel animation
  private rollAngle  = 0   // Cumulative wheel spin (radians)
  private steerAngle = 0   // Current front-wheel steer angle (radians)

  constructor(roverMesh: RoverMesh, input: InputManager) {
    this.roverMesh = roverMesh
    this.input     = input
  }

  /**
   * Called by Engine once terrain is ready (terrain loads asynchronously).
   * Immediately snaps the rover to the correct terrain height at its spawn position.
   */
  setTerrain(terrain: TerrainMesh): void {
    this.terrain = terrain
    const mesh = this.roverMesh.mesh
    const { height } = terrain.getTerrainInfo(mesh.position.x, mesh.position.z)
    mesh.position.y = height
  }

  /**
   * Called every frame by Engine.update().
   * @param delta Seconds since last frame — multiply all speeds by this for frame-rate independence.
   */
  update(delta: number): void {
    const mesh = this.roverMesh.mesh

    // --- TURNING ---
    const v = this.input.virtualAxis
    if (this.input.isDown('a') || this.input.isDown('arrowleft')  || v.x < -0.2) this._heading += TURN_SPEED * delta
    if (this.input.isDown('d') || this.input.isDown('arrowright') || v.x >  0.2) this._heading -= TURN_SPEED * delta

    // --- FORWARD VECTOR ---
    // Use heading-only (not tilt) for movement direction.
    // This keeps XZ movement clean — the rover doesn't "slide" down slopes.
    this._forward.set(0, 0, -1).applyAxisAngle(WORLD_UP, this._heading)

    // --- TERRAIN FOLLOWING + AIRBORNE PHYSICS ---
    if (this.terrain) {
      const { height: terrainH, normal } = this.terrain.getTerrainInfo(mesh.position.x, mesh.position.z)

      const distAbove   = mesh.position.y - terrainH
      const isAirborne  = distAbove > GROUND_SKIN

      if (isAirborne) {
        // Apply Mars gravity while in the air
        this.verticalVelocity    += MARS_GRAVITY * delta
        mesh.position.y          += this.verticalVelocity * delta

        // Clamp to terrain on landing
        if (mesh.position.y < terrainH) {
          mesh.position.y       = terrainH
          this.verticalVelocity = 0
        }
      } else {
        // On the ground: snap smoothly to terrain height and update tilt
        mesh.position.y      += (terrainH - mesh.position.y) * Math.min(10 * delta, 1)
        this.verticalVelocity = 0

        // Compute the slopeAngle for future HUD display (unused here for now)
        const _slopeAngle = radToDeg(normal.angleTo(WORLD_UP)) // eslint-disable-line @typescript-eslint/no-unused-vars

        // --- Tilt to match terrain ---
        // Step 1: compute the quaternion that rotates worldUp → terrainNormal
        const targetTilt = new THREE.Quaternion().setFromUnitVectors(WORLD_UP, normal)

        // Step 2: slerp (spherical lerp) our current tilt toward the target.
        // slerp on quaternions is the correct way to interpolate rotations —
        // it moves along the shortest arc between two orientations.
        this.tiltQuat.slerp(targetTilt, Math.min(6 * delta, 1))
      }

      // --- Quaternion composition (always, not just when on ground) ---
      // headingQuat = rotation of `heading` radians around world Y axis
      const headingQuat = new THREE.Quaternion().setFromAxisAngle(WORLD_UP, this._heading)

      // multiplyQuaternions(A, B) = A * B = "apply B first, then apply A"
      // So: apply heading rotation first, then tilt on top.
      mesh.quaternion.multiplyQuaternions(this.tiltQuat, headingQuat)

    } else {
      // Phase 1 fallback path (no terrain assigned yet)
      mesh.rotation.y = this._heading
      mesh.position.y = 0
    }

    // --- MOVEMENT WITH MOMENTUM ---
    const wKey = this.input.isDown('w') || this.input.isDown('arrowup')   || v.y < -0.2
    const sKey = this.input.isDown('s') || this.input.isDown('arrowdown') || v.y >  0.2

    if (wKey && this.canMoveForward()) {
      // Accelerate toward MOVE_SPEED
      this.speed = Math.min(this.speed + ACCELERATION * delta, MOVE_SPEED)
    } else if (wKey) {
      // Slope too steep — hard stop so the rover doesn't creep into a wall
      this.speed = 0
    } else if (sKey) {
      // Reverse: 60% of max forward speed (reversing feels slower and more deliberate)
      this.speed = Math.max(this.speed - ACCELERATION * delta, -MOVE_SPEED * 0.6)
    } else {
      // No input — apply friction to bleed speed back to zero
      if (this.speed > 0) {
        this.speed = Math.max(0, this.speed - FRICTION * delta)
      } else {
        this.speed = Math.min(0, this.speed + FRICTION * delta)
      }
    }

    mesh.position.addScaledVector(this._forward, this.speed * delta)

    // --- WHEEL ANIMATION ---
    const WHEEL_RADIUS = 0.45
    this.rollAngle += this.speed * delta / WHEEL_RADIUS

    const leftDown  = this.input.isDown('a') || this.input.isDown('arrowleft')  || v.x < -0.2
    const rightDown = this.input.isDown('d') || this.input.isDown('arrowright') || v.x >  0.2
    const targetSteer = (leftDown ? 1 : 0) - (rightDown ? 1 : 0)
    this.steerAngle += (targetSteer * 0.4 - this.steerAngle) * Math.min(8 * delta, 1)

    this.roverMesh.updateWheels(this.rollAngle, this.steerAngle)
  }

  /**
   * Checks whether forward movement should be allowed.
   *
   * How it works:
   *   Sample terrain height at current position and LOOK_DIST units ahead.
   *   Compute the slope angle in the forward direction.
   *   Only block if the rover is going UPHILL and the angle exceeds MAX_SLOPE_DEG.
   *
   * Why directional (not based on the surface normal at current pos):
   *   The current-normal approach blocked ALL movement when standing on any steep surface,
   *   including downhill — the rover got stuck in craters with no way out.
   *   Checking ahead in the movement direction only blocks truly un-climbable slopes.
   */
  private canMoveForward(): boolean {
    if (!this.terrain) return true

    const mesh      = this.roverMesh.mesh
    const LOOK_DIST = 2.0  // World units ahead to sample

    const curH = this.terrain.sampleHeight(mesh.position.x, mesh.position.z)
    const fwdH = this.terrain.sampleHeight(
      mesh.position.x + this._forward.x * LOOK_DIST,
      mesh.position.z + this._forward.z * LOOK_DIST
    )

    const rise = fwdH - curH
    if (rise <= 0) return true  // Flat or downhill — always allowed

    // Slope angle = arctan(rise / run), in degrees
    const slopeAngle = radToDeg(Math.atan2(rise, LOOK_DIST))
    return slopeAngle <= MAX_SLOPE_DEG
  }

  get position(): THREE.Vector3   { return this.roverMesh.mesh.position }
  get forward():  THREE.Vector3   { return this._forward.clone() }
  get isMoving(): boolean         { return this.input.isMoving }

  // The raw heading angle (radians). Used by Engine's third-person camera to stay
  // directly behind the rover's facing direction, unaffected by terrain tilt.
  get heading(): number           { return this._heading }

  // Current scalar speed (positive = forward). Used by Phase 4 ResourceManager
  // to drain battery proportional to movement.
  get currentSpeed(): number      { return Math.abs(this.speed) }
}
