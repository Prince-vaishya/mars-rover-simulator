/**
 * HUD.ts
 *
 * Manages all screen-space UI: telemetry bars, mission panel, scan overlay,
 * and the mini-map canvas. Every element is a regular HTML/CSS node that sits
 * on top of the Three.js canvas.
 *
 * --- Why HTML/CSS, not Three.js sprites or text? ---
 * HTML elements are far simpler to style, animate, and keep accessible.
 * The HUD is always 2D and screen-aligned — HTML is the right layer for that.
 *
 * --- Event bus ---
 * HUD never imports ResourceManager or MissionSystem. It listens for
 * CustomEvents on window and updates the DOM in response. New systems that
 * need HUD space just fire a new event — no changes here.
 *
 * --- Mini-map ---
 * Redrawn each frame in update(). Shows a top-down view of the terrain:
 *   • Orange dot  = lander / spawn
 *   • Green dot   = active mission (with pulse ring)
 *   • Amber dot   = future mission
 *   • Grey dot    = completed mission
 *   • White arrow = rover (heading-aware)
 *   • Faint circle = signal range
 */
import * as THREE from 'three'
import type { Mission } from '@/systems/MissionSystem'

const MM_SIZE  = 160               // Mini-map canvas size in pixels
const MM_SCALE = MM_SIZE / 256     // 1 world unit → this many pixels

export class HUD {
  // Telemetry
  private batteryBar: HTMLElement
  private batteryPct: HTMLElement
  private signalBar:  HTMLElement
  private signalPct:  HTMLElement

  // Mission panel
  private missionProgress: HTMLElement
  private missionName:     HTMLElement
  private missionDesc:     HTMLElement
  private missionDist:     HTMLElement

  // Scan overlay
  private scanOverlay:   HTMLElement
  private scanHeader:    HTMLElement
  private scanMission:   HTMLElement
  private scanPhoto:     HTMLImageElement
  private scanArchive:   HTMLElement
  private scanTitle:     HTMLElement
  private scanInfo:      HTMLElement
  private scanNoSignal:  HTMLElement

  // Mission briefing overlay
  private briefingOverlay: HTMLElement

  // Mission complete overlay
  private completeOverlay:  HTMLElement
  private completeTime:     HTMLElement
  private completeMissions: HTMLElement

  // Mini-map
  private mmCanvas: HTMLCanvasElement
  private mmCtx:    CanvasRenderingContext2D

  // Internal state
  private scanOpen      = false
  private scanReady     = false   // true once photo arrives (or error) — allows F to close
  private dismissCallback: (() => void) | null = null

  // Mini-map pulse animation
  private pulseT = 0

  constructor() {
    // --- Grab DOM elements (all defined in index.html) ---
    this.batteryBar = this.el('battery-bar')
    this.batteryPct = this.el('battery-pct')
    this.signalBar  = this.el('signal-bar')
    this.signalPct  = this.el('signal-pct')

    this.missionProgress = this.el('mission-progress')
    this.missionName     = this.el('mission-name')
    this.missionDesc     = this.el('mission-desc')
    this.missionDist     = this.el('mission-dist')

    this.scanOverlay  = this.el('scan-overlay')
    this.scanHeader   = this.el('scan-header')
    this.scanMission  = this.el('scan-mission')
    this.scanPhoto    = document.getElementById('scan-photo') as HTMLImageElement
    this.scanArchive  = this.el('scan-archive')
    this.scanTitle    = this.el('scan-title')
    this.scanInfo     = this.el('scan-info')
    this.scanNoSignal = this.el('scan-no-signal')

    this.briefingOverlay  = this.el('briefing-overlay')
    this.completeOverlay  = this.el('complete-overlay')
    this.completeTime     = this.el('complete-time')
    this.completeMissions = this.el('complete-missions')

    this.mmCanvas = document.getElementById('minimap') as HTMLCanvasElement
    this.mmCanvas.width  = MM_SIZE
    this.mmCanvas.height = MM_SIZE
    this.mmCtx = this.mmCanvas.getContext('2d')!

    this.bindEvents()
  }

  /** Engine sets this to forward F-key dismissals to MissionSystem.completeCurrent() */
  set onDismiss(fn: () => void) { this.dismissCallback = fn }

  /**
   * Called every frame. Redraws the mini-map and increments the pulse timer.
   */
  update(
    roverPos:  THREE.Vector3,
    heading:   number,
    missions:  Mission[],
    activeIdx: number,
    delta:     number,
  ): void {
    this.pulseT += delta
    this.drawMinimap(roverPos, heading, missions, activeIdx)
  }

  // ------------------------------------------------------------------ //
  //  Private: event binding                                             //
  // ------------------------------------------------------------------ //

  private bindEvents(): void {
    window.addEventListener('resource-update', (e) => {
      const { battery, signal } = (e as CustomEvent<{ battery: number; signal: number }>).detail
      this.setBattery(battery)
      this.setSignal(signal)
    })

    window.addEventListener('mission-update', (e) => {
      const d = (e as CustomEvent<{
        name: string; description: string; distance: number; completed: number; total: number
      }>).detail
      this.missionProgress.textContent = `${d.completed + 1} / ${d.total}`
      this.missionName.textContent     = d.name
      this.missionDesc.textContent     = d.description
      this.missionDist.textContent     = `${d.distance} m`
    })

    window.addEventListener('scan-start', (e) => {
      const { name } = (e as CustomEvent<{ name: string }>).detail
      this.openScan()
      this.scanReady                  = false
      this.scanHeader.textContent     = 'SCANNING…'
      this.scanMission.textContent    = name
      this.scanPhoto.style.display    = 'none'
      this.scanArchive.style.display  = 'none'
      this.scanTitle.style.display    = 'none'
      this.scanInfo.textContent       = 'Retrieving data from NASA mission archive…'
    })

    window.addEventListener('scan-complete', (e) => {
      const d = (e as CustomEvent<{
        url: string; title: string; camera: string; sol: number; earth_date: string
        missionName: string; missionDesc: string
      }>).detail
      this.scanReady                  = true
      this.scanHeader.textContent     = 'DATA RECEIVED'
      this.scanMission.textContent    = `${d.missionName}  —  ${d.missionDesc}`
      this.scanPhoto.src              = d.url
      this.scanPhoto.style.display    = 'block'
      this.scanArchive.style.display  = 'block'
      this.scanTitle.style.display    = 'block'
      this.scanTitle.textContent      = d.title
      const solText = d.sol > 0 ? `  ·  Sol ${d.sol}` : ''
      this.scanInfo.textContent       =
        `Photo credit: ${d.camera}${solText}  ·  ${d.earth_date}`
    })

    window.addEventListener('scan-error', () => {
      this.scanReady              = true
      this.scanHeader.textContent = 'TRANSMISSION FAILED'
      this.scanInfo.textContent   = 'Could not reach NASA servers — press F to continue'
    })

    window.addEventListener('scan-no-signal', () => {
      this.scanNoSignal.style.display = 'block'
      setTimeout(() => { this.scanNoSignal.style.display = 'none' }, 3000)
    })

    window.addEventListener('battery-dead', () => {
      this.missionName.textContent = '⚠ POWER FAILURE'
      this.missionDesc.textContent = 'Rover is stranded — solar recharge in progress'
      this.missionDist.textContent = ''
    })

    window.addEventListener('all-missions-complete', () => {
      this.missionProgress.textContent = 'DONE'
      this.missionName.textContent     = 'ALL MISSIONS COMPLETE'
      this.missionDesc.textContent     = 'Return to the lander'
      this.missionDist.textContent     = ''
    })

    window.addEventListener('game-complete', (e) => {
      const { timeSeconds, missions } =
        (e as CustomEvent<{ timeSeconds: number; missions: string[] }>).detail

      const mins = Math.floor(timeSeconds / 60).toString().padStart(2, '0')
      const secs = (timeSeconds % 60).toString().padStart(2, '0')
      this.completeTime.textContent = `${mins}:${secs}`

      this.completeMissions.innerHTML = missions
        .map(name => `<div class="complete-mission-item">&#10003; ${name}</div>`)
        .join('')

      this.completeOverlay.style.display = 'flex'
    })

    // F key dismisses the scan overlay
    window.addEventListener('keydown', (e) => {
      if (e.key.toLowerCase() !== 'f') return
      if (!this.scanOpen || !this.scanReady) return
      this.closeScan()
      this.dismissCallback?.()
    })

    // Click anywhere on the overlay to dismiss (after photo loads)
    this.scanOverlay.addEventListener('click', () => {
      if (!this.scanReady) return
      this.closeScan()
      this.dismissCallback?.()
    })

    // Mission briefing — shown once after terrain/physics finish loading
    window.addEventListener('game-ready', () => {
      this.briefingOverlay.style.display = 'flex'
    }, { once: true })

    const dismissBriefing = (e: KeyboardEvent) => {
      if (e.code !== 'Space' && e.code !== 'Enter') return
      if (this.briefingOverlay.style.display === 'none') return
      this.briefingOverlay.style.display = 'none'
    }
    window.addEventListener('keydown', dismissBriefing)

    this.el('briefing-begin').addEventListener('click', () => {
      this.briefingOverlay.style.display = 'none'
    })
  }

  // ------------------------------------------------------------------ //
  //  Private: telemetry helpers                                         //
  // ------------------------------------------------------------------ //

  private setBattery(pct: number): void {
    this.batteryBar.style.width = `${pct}%`
    this.batteryPct.textContent = `${Math.round(pct)}%`
    // Green → amber → red as battery falls
    const hue = pct > 50 ? 120 : pct > 20 ? 38 : 0
    this.batteryBar.style.background = `hsl(${hue}, 75%, 42%)`
  }

  private setSignal(pct: number): void {
    this.signalBar.style.width = `${pct}%`
    this.signalPct.textContent = `${Math.round(pct)}%`
  }

  // ------------------------------------------------------------------ //
  //  Private: scan overlay                                              //
  // ------------------------------------------------------------------ //

  private openScan(): void {
    this.scanOpen = true
    this.scanOverlay.style.display = 'flex'
    this.scanPhoto.src = ''
  }

  private closeScan(): void {
    this.scanOpen = false
    this.scanOverlay.style.display = 'none'
  }

  // ------------------------------------------------------------------ //
  //  Private: mini-map                                                  //
  // ------------------------------------------------------------------ //

  private drawMinimap(
    roverPos:  THREE.Vector3,
    heading:   number,
    missions:  Mission[],
    activeIdx: number,
  ): void {
    const ctx  = this.mmCtx
    const half = MM_SIZE / 2

    // Background
    ctx.fillStyle = 'rgba(8, 3, 1, 0.9)'
    ctx.fillRect(0, 0, MM_SIZE, MM_SIZE)

    // Signal range circle (faint)
    const signalPx = (180 / 256) * MM_SIZE
    ctx.strokeStyle = 'rgba(255, 107, 53, 0.18)'
    ctx.lineWidth   = 1
    ctx.beginPath()
    ctx.arc(half, half, signalPx * 0.5, 0, Math.PI * 2)
    ctx.stroke()

    // Lander at world origin
    ctx.fillStyle = '#ff6b35'
    ctx.beginPath()
    ctx.arc(half, half, 3, 0, Math.PI * 2)
    ctx.fill()

    // Mission dots
    for (let i = 0; i < missions.length; i++) {
      const m  = missions[i]
      const mx = half + m.position.x * MM_SCALE
      const my = half + m.position.z * MM_SCALE

      if (m.completed) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.25)'
        ctx.beginPath()
        ctx.arc(mx, my, 3, 0, Math.PI * 2)
        ctx.fill()
      } else if (i === activeIdx) {
        // Active — green with animated pulse ring
        ctx.fillStyle = '#44ff88'
        ctx.beginPath()
        ctx.arc(mx, my, 4, 0, Math.PI * 2)
        ctx.fill()

        const pulse = (Math.sin(this.pulseT * 3) + 1) / 2  // 0–1
        ctx.strokeStyle = `rgba(68, 255, 136, ${0.2 + pulse * 0.6})`
        ctx.lineWidth   = 1
        ctx.beginPath()
        ctx.arc(mx, my, 5 + pulse * 5, 0, Math.PI * 2)
        ctx.stroke()
      } else {
        ctx.fillStyle = 'rgba(255, 180, 80, 0.7)'
        ctx.beginPath()
        ctx.arc(mx, my, 3, 0, Math.PI * 2)
        ctx.fill()
      }
    }

    // Rover arrow (heading-aware)
    const rx = half + roverPos.x * MM_SCALE
    const ry = half + roverPos.z * MM_SCALE

    ctx.save()
    ctx.translate(rx, ry)
    // heading=0 → rover faces -Z world → should point UP on map (canvas -Y).
    // ctx.rotate(-heading) maps Three.js CCW heading to canvas CW rotation correctly.
    ctx.rotate(-heading)
    ctx.fillStyle = '#ffffff'
    ctx.beginPath()
    ctx.moveTo(0, -7)   // Nose (forward)
    ctx.lineTo(-4, 5)   // Left rear
    ctx.lineTo( 4, 5)   // Right rear
    ctx.closePath()
    ctx.fill()
    ctx.restore()

    // "MAP" label
    ctx.fillStyle = 'rgba(255, 107, 53, 0.5)'
    ctx.font      = '8px "Courier New", monospace'
    ctx.fillText('MAP', 5, 12)

    // Border drawn last so it's on top
    ctx.strokeStyle = 'rgba(255, 107, 53, 0.5)'
    ctx.lineWidth   = 1
    ctx.strokeRect(0.5, 0.5, MM_SIZE - 1, MM_SIZE - 1)
  }

  // ------------------------------------------------------------------ //
  //  Utility                                                            //
  // ------------------------------------------------------------------ //

  private el(id: string): HTMLElement {
    const el = document.getElementById(id)
    if (!el) throw new Error(`HUD: missing element #${id}`)
    return el
  }
}
