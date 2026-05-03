/**
 * RoverMesh.ts
 *
 * Builds the rover's visual representation as a Three.js Group.
 *
 * Phase 3 upgrade from the Phase 1 placeholder:
 *   ✓ 6 wheels (3 per side, like Curiosity's rocker-bogie suspension)
 *   ✓ Solar panels angled outward from the body
 *   ✓ RTG (Radioisotope Thermoelectric Generator) cylinder at the back
 *   ✓ Suspension arms connecting body to wheel hubs
 *   ✗ Removed the red direction cone (solar panels + mast make orientation obvious)
 *
 * The public interface (this.mesh, getMastWorldPosition, getMastForwardDirection)
 * is unchanged — Engine and RoverController need zero updates for this upgrade.
 */
import * as THREE from 'three'

// Shared materials — created once, reused across all rover parts.
// This saves GPU memory (one material object instead of N identical ones).
const BODY_MAT  = new THREE.MeshStandardMaterial({ color: 0xc8a882, roughness: 0.7, metalness: 0.2 })
const WHEEL_MAT = new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 1.0, metalness: 0.0 })
const METAL_MAT = new THREE.MeshStandardMaterial({ color: 0x888888, roughness: 0.5, metalness: 0.6 })
const SOLAR_MAT = new THREE.MeshStandardMaterial({ color: 0x1a2a6e, roughness: 0.3, metalness: 0.1 }) // Dark blue solar cells
const RTG_MAT   = new THREE.MeshStandardMaterial({ color: 0x444444, roughness: 0.8, metalness: 0.4 })

export class RoverMesh {
  readonly mesh: THREE.Group

  private frontWheels: THREE.Mesh[] = []
  private rearWheels:  THREE.Mesh[] = []

  constructor() {
    this.mesh = new THREE.Group()
    this.buildBody()
    this.buildWheels()
    this.buildSolarPanels()
    this.buildMast()
    this.buildRTG()
  }

  // ------------------------------------------------------------------ //
  //  Part builders                                                       //
  // ------------------------------------------------------------------ //

  private buildBody(): void {
    // Main chassis: wide flat box
    const body = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.5, 3.0), BODY_MAT)
    body.position.y = 0.75
    body.castShadow = true
    this.mesh.add(body)

    // Equipment deck on top (smaller, slightly raised box for visual detail)
    const deck = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.2, 2.0), BODY_MAT)
    deck.position.set(0, 1.1, -0.2)
    deck.castShadow = true
    this.mesh.add(deck)
  }

  private buildWheels(): void {
    const wheelGeo = new THREE.CylinderGeometry(0.45, 0.45, 0.38, 16)
    const armGeo   = new THREE.BoxGeometry(0.12, 0.12, 1.0)

    const zPositions = [-1.25, 0.0, 1.25]  // Front, middle, rear

    for (const side of [-1, 1] as const) {
      for (const zPos of zPositions) {
        const wheel = new THREE.Mesh(wheelGeo, WHEEL_MAT)
        wheel.rotation.z = Math.PI / 2
        wheel.position.set(side * 1.3, 0.45, zPos)
        wheel.castShadow = true
        this.mesh.add(wheel)

        if (zPos === -1.25) this.frontWheels.push(wheel)
        else                this.rearWheels.push(wheel)

        const arm = new THREE.Mesh(armGeo, METAL_MAT)
        arm.position.set(side * 0.9, 0.55, zPos)
        arm.rotation.z = Math.PI / 2
        this.mesh.add(arm)
      }
    }
  }

  /**
   * Animates all 6 wheels each frame.
   * @param rollAngle  Cumulative spin angle (radians) — grows with distance travelled
   * @param steerAngle Steering yaw (radians) applied only to the 2 front wheels
   */
  updateWheels(rollAngle: number, steerAngle: number): void {
    for (const w of this.rearWheels)  w.rotation.set(rollAngle, 0,          Math.PI / 2)
    for (const w of this.frontWheels) w.rotation.set(rollAngle, steerAngle, Math.PI / 2)
  }

  private buildSolarPanels(): void {
    // Two large solar panels, one on each side, angled 25° outward.
    // Real Mars rovers use solar panels or RTGs. We include both for visual variety.
    const panelGeo = new THREE.BoxGeometry(0.06, 1.1, 2.2)

    for (const side of [-1, 1] as const) {
      const panel = new THREE.Mesh(panelGeo, SOLAR_MAT)
      // Position: outboard of body, elevated
      panel.position.set(side * 1.6, 1.35, -0.1)
      // Tilt: angle outward from vertical (Z rotation)
      panel.rotation.z = side * (25 * Math.PI / 180)
      panel.castShadow = true
      this.mesh.add(panel)

      // Panel frame (thin border around the solar cell)
      const frameGeo = new THREE.BoxGeometry(0.08, 1.15, 2.25)
      const frame = new THREE.Mesh(frameGeo, METAL_MAT)
      frame.position.copy(panel.position)
      frame.rotation.copy(panel.rotation)
      this.mesh.add(frame)
    }
  }

  private buildMast(): void {
    // Camera mast — same as Phase 1, just with better proportions.
    // The first-person camera attaches to the top of this.

    // Pole
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.07, 0.07, 1.5, 8),
      METAL_MAT
    )
    pole.position.set(0, 1.7, -0.5)
    this.mesh.add(pole)

    // Camera head box
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.28, 0.28), METAL_MAT)
    head.position.set(0, 2.5, -0.5)
    this.mesh.add(head)

    // Two "eye" boxes on the camera head (stereo cameras, like Curiosity's "ChemCam")
    for (const side of [-0.1, 0.1]) {
      const eye = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.1), RTG_MAT)
      eye.position.set(side, 2.5, -0.64)
      this.mesh.add(eye)
    }
  }

  private buildRTG(): void {
    // RTG: a horizontal cylinder at the back of the rover.
    // Real Curiosity has an RTG (nuclear battery) that provides power continuously.
    const rtg = new THREE.Mesh(
      new THREE.CylinderGeometry(0.22, 0.22, 0.9, 10),
      RTG_MAT
    )
    rtg.rotation.x = Math.PI / 2  // Lay horizontal
    rtg.position.set(0, 0.85, 1.65)
    rtg.castShadow = true
    this.mesh.add(rtg)

    // Small fin-like heat radiator fins (flat boxes around the RTG)
    for (let i = 0; i < 4; i++) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.05, 0.9), RTG_MAT)
      fin.position.set(0, 0.85, 1.65)
      fin.rotation.z = (i / 4) * Math.PI  // Space fins around the cylinder
      this.mesh.add(fin)
    }
  }

  // ------------------------------------------------------------------ //
  //  Public helpers for camera positioning (unchanged from Phase 1)    //
  // ------------------------------------------------------------------ //

  /**
   * World-space position of the first-person camera.
   *
   * y=1.4 — just above the equipment deck top (y≈1.3), so the deck's front edge
   *          appears as a "hood" at the bottom of the FPP view.
   * z=-1.3 — past the solar panel front edge (z≈-1.2), so both panels are
   *          entirely behind the camera and don't block the sides.
   */
  getMastWorldPosition(): THREE.Vector3 {
    const localOffset = new THREE.Vector3(0, 1.4, -1.3)
    localOffset.applyQuaternion(this.mesh.quaternion)
    return this.mesh.position.clone().add(localOffset)
  }

  /** World-space forward direction from the mast. First-person camera looks this way. */
  getMastForwardDirection(): THREE.Vector3 {
    const forward = new THREE.Vector3(0, 0, -1)
    forward.applyQuaternion(this.mesh.quaternion)
    return forward
  }
}
