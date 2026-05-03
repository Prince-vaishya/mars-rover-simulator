/**
 * InputManager.ts
 *
 * Tracks which keyboard keys are currently held down.
 *
 * WHY this approach instead of event listeners in RoverController:
 * Event listeners fire once per key-press. Movement needs to happen every
 * frame for as long as the key is held. So we maintain a Set of held keys
 * and let each system poll it every frame with isDown().
 */
export class InputManager {
  private heldKeys = new Set<string>()

  // Virtual joystick axes — set by VirtualJoystick on touch devices
  private virtualX = 0
  private virtualY = 0

  constructor() {
    window.addEventListener('keydown', (e) => {
      // Stop arrow keys and spacebar from scrolling the page
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) {
        e.preventDefault()
      }
      this.heldKeys.add(e.key.toLowerCase())
    })

    window.addEventListener('keyup', (e) => {
      this.heldKeys.delete(e.key.toLowerCase())
    })

    // If the window loses focus (user switches tabs), clear all keys.
    // Without this, keys can get "stuck" — e.g. rover keeps driving after Alt+Tab.
    window.addEventListener('blur', () => {
      this.heldKeys.clear()
    })
  }

  isDown(key: string): boolean {
    return this.heldKeys.has(key.toLowerCase())
  }

  /** Called every frame by VirtualJoystick with normalised -1..1 values. */
  setVirtual(x: number, y: number): void {
    this.virtualX = x
    this.virtualY = y
  }

  get virtualAxis(): { x: number; y: number } {
    return { x: this.virtualX, y: this.virtualY }
  }

  get isMoving(): boolean {
    return (
      this.isDown('w') || this.isDown('s') ||
      this.isDown('arrowup') || this.isDown('arrowdown') ||
      Math.abs(this.virtualY) > 0.2
    )
  }
}
