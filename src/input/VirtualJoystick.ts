/**
 * VirtualJoystick.ts
 *
 * On-screen joystick for touch devices. Only activates when the browser
 * reports touch support — desktop players see nothing.
 *
 * Layout:
 *   Bottom-left  — movement joystick (Y = forward/back, X = turn)
 *   Bottom-right — CAM button (triggers the C key camera toggle)
 *
 * All DOM and styles are created here so index.html stays clean.
 */
import type { InputManager } from '@/engine/InputManager'

const BASE_SIZE  = 120
const THUMB_SIZE = 46

export class VirtualJoystick {
  private base!:    HTMLElement
  private thumb!:   HTMLElement
  private touchId: number | null = null
  private cx = 0
  private cy = 0
  private readonly maxR: number = (BASE_SIZE - THUMB_SIZE) / 2

  constructor(private input: InputManager) {
    if (!('ontouchstart' in window) && navigator.maxTouchPoints === 0) return

    this.base  = this.el('vj-base')
    this.thumb = this.el('vj-thumb')
    this.base.appendChild(this.thumb)

    const camBtn = this.el('vj-cam')
    camBtn.textContent = 'CAM'

    this.injectStyles()
    document.body.appendChild(this.base)
    document.body.appendChild(camBtn)

    this.bindJoystick()
    this.bindCam(camBtn)
  }

  // ------------------------------------------------------------------ //
  //  Touch handlers                                                      //
  // ------------------------------------------------------------------ //

  private bindJoystick(): void {
    this.base.addEventListener('touchstart', (e) => {
      e.preventDefault()
      if (this.touchId !== null) return
      const t = e.changedTouches[0]
      this.touchId = t.identifier
      const r = this.base.getBoundingClientRect()
      this.cx = r.left + r.width  / 2
      this.cy = r.top  + r.height / 2
      this.applyTouch(t.clientX, t.clientY)
    }, { passive: false })

    document.addEventListener('touchmove', (e) => {
      if (this.touchId === null) return
      const t = Array.from(e.changedTouches).find(t => t.identifier === this.touchId)
      if (!t) return
      e.preventDefault()
      this.applyTouch(t.clientX, t.clientY)
    }, { passive: false })

    const release = (e: TouchEvent) => {
      if (this.touchId === null) return
      const t = Array.from(e.changedTouches).find(t => t.identifier === this.touchId)
      if (!t) return
      this.touchId = null
      this.thumb.style.transform = 'translate(-50%, -50%)'
      this.input.setVirtual(0, 0)
    }
    document.addEventListener('touchend',    release)
    document.addEventListener('touchcancel', release)
  }

  private bindCam(btn: HTMLElement): void {
    btn.addEventListener('touchstart', (e) => {
      e.preventDefault()
      // Simulate a C keydown + keyup so InputManager's cWasDown toggle fires
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', bubbles: true }))
      setTimeout(() => window.dispatchEvent(new KeyboardEvent('keyup', { key: 'c', bubbles: true })), 80)
    }, { passive: false })
  }

  private applyTouch(clientX: number, clientY: number): void {
    const dx   = clientX - this.cx
    const dy   = clientY - this.cy
    const dist = Math.sqrt(dx * dx + dy * dy)
    const r    = Math.min(dist, this.maxR)
    const ang  = Math.atan2(dy, dx)
    const nx   = Math.cos(ang) * r
    const ny   = Math.sin(ang) * r

    this.thumb.style.transform = `translate(calc(-50% + ${nx}px), calc(-50% + ${ny}px))`

    // Normalize to -1..1. Joystick up (negative ny) = forward (negative virtualY).
    this.input.setVirtual(nx / this.maxR, ny / this.maxR)
  }

  // ------------------------------------------------------------------ //
  //  DOM helpers                                                         //
  // ------------------------------------------------------------------ //

  private el(id: string): HTMLElement {
    const e = document.createElement('div')
    e.id = id
    return e
  }

  private injectStyles(): void {
    const s = document.createElement('style')
    s.textContent = `
      #vj-base {
        position: fixed;
        bottom: 110px;
        left:   44px;
        width:  ${BASE_SIZE}px;
        height: ${BASE_SIZE}px;
        border-radius: 50%;
        background: rgba(255,107,53,0.10);
        border: 2px solid rgba(255,107,53,0.45);
        z-index: 300;
        pointer-events: all;
        touch-action: none;
        user-select: none;
      }

      #vj-thumb {
        position: absolute;
        top: 50%; left: 50%;
        width:  ${THUMB_SIZE}px;
        height: ${THUMB_SIZE}px;
        border-radius: 50%;
        background: rgba(255,107,53,0.55);
        border: 2px solid rgba(255,107,53,0.9);
        transform: translate(-50%, -50%);
        pointer-events: none;
      }

      #vj-cam {
        position: fixed;
        bottom: 230px;
        right:  36px;
        width:  64px;
        height: 64px;
        border-radius: 50%;
        background: rgba(8,3,1,0.80);
        border: 1px solid rgba(255,107,53,0.5);
        color: #ff6b35;
        font-family: 'Courier New', monospace;
        font-size: 9px;
        letter-spacing: 1px;
        display: flex;
        align-items: center;
        justify-content: center;
        z-index: 300;
        pointer-events: all;
        touch-action: none;
        user-select: none;
      }
    `
    document.head.appendChild(s)
  }
}
