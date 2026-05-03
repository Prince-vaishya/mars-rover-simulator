/**
 * MissionSystem.ts
 *
 * Places 5 science waypoints across the terrain and manages the scan lifecycle.
 *
 * --- Mission flow ---
 * 1. On init, 5 fixed waypoints are placed at predetermined XZ positions,
 *    each snapped to the actual terrain height.
 * 2. Every frame, distance to the active mission is computed and broadcast
 *    to the HUD via 'mission-update'.
 * 3. When the rover is within SCAN_RANGE units AND signal ≥ MIN_SIGNAL_PCT,
 *    a scan is triggered: NasaApiClient fetches a real Curiosity photo.
 * 4. The scan result is broadcast via 'scan-complete'. HUD shows the photo.
 * 5. Player presses F → Engine calls completeCurrent() → mission advances.
 *
 * --- Signal requirement ---
 * If signal is too low when in range, 'scan-no-signal' fires instead and
 * a warning shows on the HUD. The player must drive back toward the lander
 * to restore signal strength before completing the scan.
 *
 * --- Why no random placement? ---
 * Fixed XZ positions make the game deterministic — missions are always in
 * the same spots so the player can learn the map. They're placed at distances
 * that balance exploration with the battery/signal constraints.
 */
import * as THREE from 'three'
import type { NasaApiClient } from './NasaApiClient'
import type { TerrainMesh } from '@/terrain/TerrainMesh'
import { MIN_SIGNAL_PCT } from './ResourceManager'

const SCAN_RANGE = 8   // World units — scan fires when closer than this

export interface Mission {
  name:        string
  description: string
  position:    THREE.Vector3
  completed:   boolean
}

export class MissionSystem {
  private missions:       Mission[]
  private activeMission = 0
  private scanning      = false   // Guard — prevents re-triggering mid-fetch

  constructor(terrain: TerrainMesh, private readonly nasa: NasaApiClient) {
    this.missions = this.buildMissions(terrain)
  }

  /**
   * Called every frame by Engine.update().
   * Broadcasts mission info to HUD and triggers scans when conditions are met.
   */
  update(_delta: number, roverPos: THREE.Vector3, signalPct: number): void {
    if (this.activeMission >= this.missions.length) return

    const mission = this.missions[this.activeMission]
    const dx      = roverPos.x - mission.position.x
    const dz      = roverPos.z - mission.position.z
    const dist    = Math.sqrt(dx * dx + dz * dz)

    window.dispatchEvent(new CustomEvent('mission-update', {
      detail: {
        name:        mission.name,
        description: mission.description,
        distance:    Math.round(dist),
        completed:   this.activeMission,
        total:       this.missions.length,
      }
    }))

    if (dist < SCAN_RANGE && !this.scanning) {
      if (signalPct >= MIN_SIGNAL_PCT) {
        this.scanning = true
        void this.runScan(mission)
      } else {
        window.dispatchEvent(new CustomEvent('scan-no-signal'))
      }
    }
  }

  /**
   * Engine calls this when the player presses F to dismiss the scan overlay.
   * Marks the current mission complete and moves to the next.
   */
  completeCurrent(): void {
    if (this.activeMission >= this.missions.length) return
    this.missions[this.activeMission].completed = true
    this.activeMission++
    this.scanning = false

    if (this.activeMission >= this.missions.length) {
      window.dispatchEvent(new CustomEvent('all-missions-complete'))
    }
  }

  private async runScan(mission: Mission): Promise<void> {
    window.dispatchEvent(new CustomEvent('scan-start', {
      detail: { name: mission.name }
    }))

    const photo = await this.nasa.fetchPhoto()

    if (photo) {
      window.dispatchEvent(new CustomEvent('scan-complete', {
        detail: { ...photo, missionName: mission.name, missionDesc: mission.description }
      }))
    } else {
      window.dispatchEvent(new CustomEvent('scan-error'))
    }
  }

  private buildMissions(terrain: TerrainMesh): Mission[] {
    // Positions chosen to encourage exploration in all directions.
    // Distances from origin: ~56, ~64, ~76, ~71, ~94 units — spread beyond signal mid-point.
    const defs = [
      { name: 'OLYMPUS SHELF',    desc: 'Scan ancient volcanic basalt formation',    x:  45, z: -35 },
      { name: 'CRATER RIM ALPHA', desc: 'Collect atmospheric pressure readings',     x: -60, z:  25 },
      { name: 'SEDIMENT CANYON',  desc: 'Analyse ancient water-carved channels',     x:  30, z:  70 },
      { name: 'DUST PLAIN ECHO',  desc: 'Sample ferric oxide surface deposits',      x: -40, z: -60 },
      { name: 'FAR REACH POINT',  desc: 'Deep-field magnetic field measurement',     x:  85, z:  40 },
    ]

    return defs.map(d => ({
      name:        d.name,
      description: d.desc,
      position:    new THREE.Vector3(d.x, terrain.sampleHeight(d.x, d.z) + 1.5, d.z),
      completed:   false,
    }))
  }

  get allMissions():   Mission[] { return this.missions      }
  get activeIndex():   number    { return this.activeMission }
  get isAllComplete(): boolean   { return this.activeMission >= this.missions.length }
}
