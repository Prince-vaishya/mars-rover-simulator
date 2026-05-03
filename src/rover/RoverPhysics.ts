/**
 * RoverPhysics.ts
 *
 * Owns the Rapier physics world and manages all physics bodies in the scene.
 *
 * --- What Rapier handles in Phase 3 ---
 *   • The physics world itself (Mars gravity, timestep)
 *   • A kinematic body for the rover (synced from RoverController each frame)
 *   • Fixed collider bodies for every rock (used for collision detection)
 *
 * --- What we handle manually (not Rapier) ---
 *   • Terrain height following — still done via sampleHeight() raycasting
 *   • Airborne vertical physics — handled in RoverController with simple gravity math
 *   • Rock collision response — detected via distance checks in Engine, not Rapier manifolds
 *
 * --- Why not put terrain in Rapier? ---
 *   A Rapier Heightfield collider needs exact coordinate alignment with the Three.js mesh.
 *   Getting that alignment right is error-prone and adds complexity without meaningful benefit
 *   for Phase 3. Our sampleHeight() approach is faster and already accurate.
 *
 * --- Why use Rapier at all then? ---
 *   Phase 4 will add dynamic rock bodies (rocks that roll when hit), joint constraints,
 *   and possibly a suspension simulation. Having the Rapier world set up now means
 *   those features drop in without architectural changes.
 *   In Phase 3 it also demonstrates the Rapier init + body lifecycle, which is a
 *   core skill for any Three.js + physics project.
 */
import Rapier from '@dimforge/rapier3d-compat'

/** Data stored for each rock — used both for physics and for JS collision detection. */
export interface RockData {
  x:      number
  y:      number
  z:      number
  radius: number
}

export class RoverPhysics {
  // Exposed so Engine can step the world each frame
  world!: Rapier.World

  // Rover's kinematic body — position is set from RoverController, not simulated
  private roverBody!: Rapier.RigidBody

  // All rock data — shared with Engine for fast JS distance checks
  readonly rocks: RockData[] = []

  /**
   * Initialises the Rapier WASM module and creates the physics world.
   * Must be awaited before calling any other method.
   *
   * Why async?
   * Rapier is compiled to WebAssembly. `Rapier.init()` fetches and compiles the
   * WASM binary before any physics objects can be created. This happens once per
   * page load — subsequent calls to init() return immediately.
   */
  async init(): Promise<void> {
    await Rapier.init()

    // Mars surface gravity: 3.72 m/s² downward.
    // Earth is 9.81 m/s², so Mars is about 38% of that.
    // This affects how fast the rover falls when airborne.
    this.world = new Rapier.World({ x: 0, y: -3.72, z: 0 })

    // --- Rover kinematic body ---
    // KinematicPositionBased: we set its translation directly each frame.
    // Rapier won't apply forces/gravity to it — but it exists as a collider
    // so Rapier can detect contacts with other bodies (rocks).
    const roverDesc = Rapier.RigidBodyDesc
      .kinematicPositionBased()
      .setTranslation(0, 1, 0)
    this.roverBody = this.world.createRigidBody(roverDesc)

    // Box collider — half-extents match the rover's visual size.
    // Half-extents: width/2=1.0, height/2=0.55, depth/2=1.5
    this.world.createCollider(
      Rapier.ColliderDesc.cuboid(1.0, 0.55, 1.5),
      this.roverBody
    )
  }

  /**
   * Adds a rock to the physics world as a fixed (immovable) sphere collider.
   * Also stores the rock's position + radius for fast JS distance checks.
   *
   * Fixed bodies don't move under gravity — they're static obstacles.
   * Phase 4 can upgrade these to dynamic bodies so they roll when hit.
   */
  addRock(x: number, y: number, z: number, radius: number): void {
    this.rocks.push({ x, y, z, radius })

    const body = this.world.createRigidBody(
      Rapier.RigidBodyDesc.fixed().setTranslation(x, y, z)
    )
    this.world.createCollider(Rapier.ColliderDesc.ball(radius), body)
  }

  /**
   * Syncs the rover's Rapier body to its current Three.js position.
   * Called after RoverController moves the rover, so Rapier always reflects reality.
   */
  syncRoverPosition(x: number, y: number, z: number): void {
    this.roverBody.setNextKinematicTranslation({ x, y, z })
  }

  /**
   * Advances the Rapier simulation by one timestep.
   * Called once per render frame from Engine.update().
   *
   * With only fixed bodies (rocks) and a kinematic rover body, this step
   * doesn't do much visually yet — but it keeps the world state consistent
   * and ready for Phase 4 dynamic bodies.
   */
  step(): void {
    this.world.step()
  }
}
