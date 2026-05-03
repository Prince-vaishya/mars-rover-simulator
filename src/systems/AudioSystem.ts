/**
 * AudioSystem.ts
 *
 * Web Audio API sound engine. Two layers:
 *   • Wind  — filtered white noise looping at low volume (ambient atmosphere)
 *   • Motor — sawtooth oscillator whose pitch and volume track rover speed
 *
 * AudioContext is created lazily on the first user keydown/click to satisfy
 * browser autoplay policy (context must originate from a user gesture).
 */

const MOTOR_FREQ_IDLE = 38    // Hz at standstill
const MOTOR_FREQ_MAX  = 130   // Hz at full speed
const MOTOR_VOL_MAX   = 0.14
const WIND_VOL        = 0.045

export class AudioSystem {
  private ctx:        AudioContext       | null = null
  private motorOsc:   OscillatorNode     | null = null
  private motorGain:  GainNode           | null = null

  constructor() {
    // Called on every gesture so a suspended context (common on iOS) gets resumed.
    const unlock = () => {
      if (!this.ctx) {
        this.ctx = new AudioContext()
        this.buildWind()
        this.buildMotor()
      }
      // iOS suspends AudioContext even when created inside a gesture handler —
      // explicitly resume on every touch/click until it's running.
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume()
      }
    }
    window.addEventListener('keydown',    unlock)
    window.addEventListener('pointerdown', unlock)
    window.addEventListener('touchstart',  unlock, { passive: true })
  }

  /** Called every frame. `speed` is 0–10 (always positive). */
  update(speed: number): void {
    if (!this.ctx || !this.motorOsc || !this.motorGain) return
    const t   = Math.min(speed / 10, 1)   // normalise 0..1
    const now = this.ctx.currentTime

    this.motorOsc.frequency.setTargetAtTime(
      MOTOR_FREQ_IDLE + t * (MOTOR_FREQ_MAX - MOTOR_FREQ_IDLE),
      now, 0.08,
    )
    this.motorGain.gain.setTargetAtTime(t * MOTOR_VOL_MAX, now, 0.12)
  }

  // ------------------------------------------------------------------ //
  //  Private builders                                                    //
  // ------------------------------------------------------------------ //

  private buildWind(): void {
    const ctx = this.ctx!

    // Two-second white-noise buffer, looped
    const len  = ctx.sampleRate * 2
    const buf  = ctx.createBuffer(1, len, ctx.sampleRate)
    const data = buf.getChannelData(0)
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1

    const src = ctx.createBufferSource()
    src.buffer = buf
    src.loop   = true

    // Lowpass at 380 Hz keeps only the deep rumble
    const lpf = ctx.createBiquadFilter()
    lpf.type            = 'lowpass'
    lpf.frequency.value = 380
    lpf.Q.value         = 0.7

    const gain = ctx.createGain()
    gain.gain.value = WIND_VOL

    src.connect(lpf)
    lpf.connect(gain)
    gain.connect(ctx.destination)
    src.start()
  }

  private buildMotor(): void {
    const ctx = this.ctx!

    this.motorOsc       = ctx.createOscillator()
    this.motorOsc.type  = 'sawtooth'
    this.motorOsc.frequency.value = MOTOR_FREQ_IDLE

    // Lowpass rounds off the harsh sawtooth into a mechanical drone
    const lpf = ctx.createBiquadFilter()
    lpf.type            = 'lowpass'
    lpf.frequency.value = 220
    lpf.Q.value         = 1.2

    this.motorGain             = ctx.createGain()
    this.motorGain.gain.value  = 0   // Silent until rover moves

    this.motorOsc.connect(lpf)
    lpf.connect(this.motorGain)
    this.motorGain.connect(ctx.destination)
    this.motorOsc.start()
  }
}
