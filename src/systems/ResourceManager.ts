/**
 * ResourceManager.ts
 *
 * Tracks battery and signal — the two resources that limit how far the rover
 * can explore and whether it can complete missions.
 *
 * Battery
 *   Drains proportionally to current speed while moving.
 *   Recharges slowly from solar panels while stationary.
 *   When it hits 0 %, Engine stops calling roverController.update() — the rover
 *   is stranded. Signal and solar recharge still run so the player can watch
 *   the battery slowly recover and eventually move again.
 *
 * Signal
 *   Falls off linearly with distance from the lander (world origin).
 *   Below MIN_SIGNAL_PCT, MissionSystem refuses to complete a scan — the rover
 *   can't transmit data back to Earth. This creates a push-pull between
 *   exploring far and staying in communication range.
 *
 * Event bus
 *   Emits 'resource-update' once per frame so the HUD updates without importing
 *   this class. Systems talk through events, not direct imports.
 */
import * as THREE from 'three'

// How fast battery drains at full speed (10 u/s).
// At these rates: ~7 minutes of non-stop driving before dead.
// Solar recharges battery from 0 back to ~30% in one minute of idling.
const DRAIN_AT_FULL_SPEED = 0.22   // % per second
const SOLAR_CHARGE_RATE   = 0.35   // % per second while stationary
const MAX_SPEED_REFERENCE = 10     // must match MOVE_SPEED in RoverController

const SIGNAL_MAX_RANGE = 180       // World units — signal is 0 % at this distance

export const MIN_SIGNAL_PCT = 15   // Minimum signal needed to complete a scan

export class ResourceManager {
  private battery = 100
  private signal  = 100
  private _isDead = false

  /**
   * @param delta        Seconds since last frame
   * @param roverPos     Rover world position (Y ignored for signal)
   * @param currentSpeed Absolute current speed scalar from RoverController
   */
  update(delta: number, roverPos: THREE.Vector3, currentSpeed: number): void {
    this.updateBattery(delta, currentSpeed)
    this.updateSignal(roverPos)

    window.dispatchEvent(new CustomEvent('resource-update', {
      detail: { battery: this.battery, signal: this.signal }
    }))

    if (this.battery === 0 && !this._isDead) {
      this._isDead = true
      window.dispatchEvent(new CustomEvent('battery-dead'))
    }
  }

  private updateBattery(delta: number, speed: number): void {
    if (this._isDead) {
      // Even when dead, solar panels slowly recharge
      this.battery = Math.min(100, this.battery + SOLAR_CHARGE_RATE * 0.2 * delta)
      if (this.battery > 5) this._isDead = false  // revive at 5 % so rover can move again
      return
    }

    if (speed > 0.5) {
      const speedFraction = speed / MAX_SPEED_REFERENCE
      this.battery = Math.max(0, this.battery - DRAIN_AT_FULL_SPEED * speedFraction * delta)
    } else {
      this.battery = Math.min(100, this.battery + SOLAR_CHARGE_RATE * delta)
    }
  }

  private updateSignal(pos: THREE.Vector3): void {
    const dist   = Math.sqrt(pos.x ** 2 + pos.z ** 2)
    this.signal  = Math.max(0, 100 - (dist / SIGNAL_MAX_RANGE) * 100)
  }

  get batteryLevel(): number  { return this.battery }
  get signalLevel():  number  { return this.signal  }
  get isAlive():      boolean { return !this._isDead }
}
