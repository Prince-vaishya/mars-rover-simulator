/**
 * Engine.ts
 *
 * The heart of the simulator. Owns the Three.js scene, renderer, cameras,
 * the game loop, and all system references. Everything that runs each frame
 * flows through Engine.update() — other systems never call each other directly.
 *
 * Phase 2: async terrain loading, terrain-following rover, slope detection
 * Phase 3: Rapier physics, momentum, airborne gravity, 50 rocks + collision
 * Phase 4: ResourceManager (battery/signal), MissionSystem (waypoints + NASA
 *           photos), HUD (telemetry/minimap/scan overlay), 3D beacon markers
 */
import * as THREE from 'three'
import { EffectComposer }  from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { RenderPass }      from 'three/examples/jsm/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import { InputManager }    from './InputManager'
import { RoverController } from '@/rover/RoverController'
import { RoverMesh }       from '@/rover/RoverMesh'
import { RoverPhysics }    from '@/rover/RoverPhysics'
import { TerrainMesh }     from '@/terrain/TerrainMesh'
import { TerrainLoader }   from '@/terrain/TerrainLoader'
import { NasaApiClient }   from '@/systems/NasaApiClient'
import { ResourceManager } from '@/systems/ResourceManager'
import { MissionSystem }   from '@/systems/MissionSystem'
import { HUD }             from '@/hud/HUD'
import { DustSystem }      from '@/rover/DustSystem'
import { AudioSystem }     from '@/systems/AudioSystem'
import { VirtualJoystick } from '@/input/VirtualJoystick'

export enum GameState {
  LOADING          = 'LOADING',
  PLAYING          = 'PLAYING',
  PAUSED           = 'PAUSED',
  MISSION_COMPLETE = 'MISSION_COMPLETE',
}

const THIRD_PERSON_OFFSET = new THREE.Vector3(0, 7, 16)
const CAMERA_FOLLOW_SPEED = 5

const ROCK_COUNT     = 50
const MIN_SPAWN_DIST = 8
const ROCK_MIN_R     = 0.3
const ROCK_MAX_R     = 1.2

export class Engine {
  private scene:    THREE.Scene
  private renderer: THREE.WebGLRenderer

  private thirdPersonCamera: THREE.PerspectiveCamera
  private firstPersonCamera: THREE.PerspectiveCamera
  private activeCamera:      THREE.PerspectiveCamera

  private input:           InputManager
  private roverMesh:       RoverMesh
  private roverController: RoverController
  private terrain:         TerrainMesh    | null = null
  private physics:         RoverPhysics   | null = null

  // Phase 4 systems
  private resourceManager: ResourceManager | null = null
  private missionSystem:   MissionSystem   | null = null
  private hud:             HUD             | null = null

  // Phase 6
  private dustSystem:  DustSystem  | null = null
  private audioSystem: AudioSystem
  private composer:    EffectComposer
  private renderPass!: RenderPass   // assigned inside buildComposer(), called from constructor

  // Beacon meshes — one entry per mission waypoint
  private beacons: Array<{
    group:    THREE.Group
    ring:     THREE.Mesh
    ringMat:  THREE.MeshBasicMaterial
  }> = []

  private gameState:     GameState = GameState.LOADING
  private isFirstPerson  = false
  private cWasDown       = false
  private lastFrameTime  = 0
  private elapsedTime    = 0
  private cameraModeLabel: HTMLElement

  constructor() {
    // ---------------------------------------------------------- //
    //  Renderer                                                   //
    // ---------------------------------------------------------- //
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
    this.renderer.setSize(window.innerWidth, window.innerHeight)
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    this.renderer.shadowMap.enabled  = true
    this.renderer.shadowMap.type     = THREE.PCFSoftShadowMap
    this.renderer.toneMapping        = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.1
    this.renderer.setClearColor(0x120608)
    document.body.appendChild(this.renderer.domElement)

    // ---------------------------------------------------------- //
    //  Scene + fog                                               //
    // ---------------------------------------------------------- //
    this.scene = new THREE.Scene()
    // Fog color matches the sky horizon so distant terrain blends in
    this.scene.fog = new THREE.Fog(0xb05e38, 110, 300)
    this.buildSky()

    // ---------------------------------------------------------- //
    //  Cameras                                                   //
    // ---------------------------------------------------------- //
    const aspect = window.innerWidth / window.innerHeight
    this.thirdPersonCamera = new THREE.PerspectiveCamera(60, aspect, 0.1,  1000)
    this.firstPersonCamera = new THREE.PerspectiveCamera(75, aspect, 0.05, 1000)
    this.thirdPersonCamera.position.set(0, 8, 16)
    this.activeCamera = this.thirdPersonCamera

    // ---------------------------------------------------------- //
    //  Input + Rover                                            //
    // ---------------------------------------------------------- //
    this.input      = new InputManager()
    new VirtualJoystick(this.input)   // no-op on desktop, adds joystick on touch devices
    this.roverMesh  = new RoverMesh()
    this.scene.add(this.roverMesh.mesh)
    this.roverController = new RoverController(this.roverMesh, this.input)

    // ---------------------------------------------------------- //
    //  Lighting                                                  //
    // ---------------------------------------------------------- //
    this.scene.add(new THREE.AmbientLight(0xff9966, 0.35))
    this.scene.add(new THREE.HemisphereLight(0xff7744, 0x442211, 0.3))

    const sun = new THREE.DirectionalLight(0xffd080, 1.4)
    sun.position.set(60, 80, 40)
    sun.castShadow = true
    sun.shadow.mapSize.setScalar(2048)
    sun.shadow.camera.near   = 1
    sun.shadow.camera.far    = 500
    sun.shadow.camera.left   = -150
    sun.shadow.camera.right  =  150
    sun.shadow.camera.top    =  150
    sun.shadow.camera.bottom = -150
    this.scene.add(sun)

    // ---------------------------------------------------------- //
    //  Audio (lazy-init on first keydown/click)                 //
    // ---------------------------------------------------------- //
    this.audioSystem = new AudioSystem()

    // ---------------------------------------------------------- //
    //  Post-processing: bloom + tone mapping                    //
    // ---------------------------------------------------------- //
    this.composer = this.buildComposer()

    // ---------------------------------------------------------- //
    //  HUD label + resize                                        //
    // ---------------------------------------------------------- //
    this.cameraModeLabel = document.getElementById('camera-mode')!
    window.addEventListener('resize', this.onResize)
  }

  // ------------------------------------------------------------------ //
  //  Public API                                                         //
  // ------------------------------------------------------------------ //

  async start(): Promise<void> {
    await this.initTerrain()
    await this.initPhysics()
    await this.initSystems()     // Phase 4

    this.gameState     = GameState.PLAYING
    this.lastFrameTime = performance.now()
    window.dispatchEvent(new CustomEvent('game-ready'))
    requestAnimationFrame(this.loop)
  }

  // ------------------------------------------------------------------ //
  //  Init: terrain                                                       //
  // ------------------------------------------------------------------ //

  private async initTerrain(): Promise<void> {
    const loader = new TerrainLoader()
    await loader.load('/assets/heightmaps/mola_region.png')

    // 1. Try local file  2. Try NASA Mars Trek WMTS  3. Fall back to vertex colors
    const texture = await this.loadTexture('/assets/textures/mars_surface.jpg')
                 ?? await this.fetchMarsTrekTexture()

    this.terrain = new TerrainMesh(loader.isLoaded ? loader : null, texture)
    this.scene.add(this.terrain.mesh)
    this.roverController.setTerrain(this.terrain)

    console.log('[Engine] Terrain ready —', loader.isLoaded ? 'MOLA data' : 'crater terrain')
  }

  /**
   * Fetches a real Mars surface color tile from NASA's Mars Trek WMTS.
   * Viking MDIM 2.1 — global color mosaic from the Viking orbiters (1976–1980).
   * Each tile is a 256×256 JPEG covering ~22° × 22° of Mars surface.
   * Tries two tiles from different regions in case one is unavailable.
   */
  private async fetchMarsTrekTexture(): Promise<THREE.Texture | null> {
    const base = 'https://trek.nasa.gov/tiles/Mars/EQ/Mars_Viking_MDIM21_ClrMosaic_global_232m/1.0.0/default/default028mm'
    // Tile (z=4, y=4, x=14): Gale Crater / Elysium region — Curiosity's neighbourhood
    // Tile (z=4, y=4, x=8):  Arabia Terra — varied plains + ancient craters
    const candidates = [`${base}/4/4/14.jpg`, `${base}/4/4/8.jpg`]

    for (const url of candidates) {
      const tex = await this.loadTexture(url)
      if (tex) {
        console.log('[Engine] NASA Mars Trek texture loaded')
        return tex
      }
    }
    console.log('[Engine] NASA texture unavailable — using vertex colors')
    return null
  }

  // ------------------------------------------------------------------ //
  //  Init: physics + rocks                                               //
  // ------------------------------------------------------------------ //

  private async initPhysics(): Promise<void> {
    this.physics = new RoverPhysics()
    await this.physics.init()
    this.scatterRocks(ROCK_COUNT)
    console.log(`[Engine] Physics ready — ${ROCK_COUNT} rocks`)
  }

  private scatterRocks(count: number): void {
    if (!this.terrain || !this.physics) return

    const HALF = 120
    const mat  = new THREE.MeshStandardMaterial({ color: 0x8B6355, roughness: 0.9, metalness: 0.05 })
    let placed = 0, attempts = 0

    while (placed < count && attempts < count * 10) {
      attempts++
      const x = (Math.random() * 2 - 1) * HALF
      const z = (Math.random() * 2 - 1) * HALF
      if (Math.sqrt(x * x + z * z) < MIN_SPAWN_DIST) continue

      const r    = ROCK_MIN_R + Math.random() * (ROCK_MAX_R - ROCK_MIN_R)
      const y    = this.terrain.sampleHeight(x, z) + r * 0.5
      const mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), mat)
      mesh.rotation.set(Math.random() * Math.PI, Math.random() * Math.PI, Math.random() * Math.PI)
      mesh.position.set(x, y, z)
      mesh.castShadow = mesh.receiveShadow = true
      this.scene.add(mesh)
      this.physics.addRock(x, y, z, r)
      placed++
    }
  }

  private resolveRockCollisions(): void {
    if (!this.physics) return
    const pos      = this.roverController.position
    const ROVER_XZ = 1.1

    for (const rock of this.physics.rocks) {
      const dx   = pos.x - rock.x
      const dz   = pos.z - rock.z
      const dist = Math.sqrt(dx * dx + dz * dz)
      const minD = ROVER_XZ + rock.radius
      if (dist < minD && dist > 0.001) {
        const overlap = minD - dist
        pos.x += (dx / dist) * overlap
        pos.z += (dz / dist) * overlap
      }
    }
  }

  // ------------------------------------------------------------------ //
  //  Init: Phase 4 systems                                              //
  // ------------------------------------------------------------------ //

  private async initSystems(): Promise<void> {
    if (!this.terrain) return

    const nasa           = new NasaApiClient()
    this.resourceManager = new ResourceManager()
    this.missionSystem   = new MissionSystem(this.terrain, nasa)
    this.hud             = new HUD()
    this.dustSystem      = new DustSystem(this.scene)

    // Wire F-key dismiss → mission advancement
    this.hud.onDismiss = () => this.missionSystem?.completeCurrent()

    // When all missions complete, fire game-complete with elapsed time + mission list
    window.addEventListener('all-missions-complete', () => {
      window.dispatchEvent(new CustomEvent('game-complete', {
        detail: {
          timeSeconds: Math.round(this.elapsedTime),
          missions:    this.missionSystem!.allMissions.map(m => m.name),
        }
      }))
    }, { once: true })

    this.addBeacons()

    console.log('[Engine] Phase 4 systems ready')
  }

  /**
   * Creates a visible 3D beacon marker above each mission waypoint.
   *
   * Each beacon:
   *   • A thin vertical pole (white cylinder)
   *   • A torus ring at the top that spins each frame
   * The ring colour depends on mission state: green = active, amber = upcoming.
   * Completed missions have their beacon hidden.
   */
  private addBeacons(): void {
    if (!this.missionSystem) return

    const poleMat = new THREE.MeshBasicMaterial({ color: 0xdddddd, transparent: true, opacity: 0.85 })

    for (const mission of this.missionSystem.allMissions) {
      const group = new THREE.Group()
      group.position.copy(mission.position)

      // Pole
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 7, 6), poleMat)
      pole.position.y = 3.5
      group.add(pole)

      // Spinning torus ring (each beacon gets its own material so we can change colour)
      const ringMat = new THREE.MeshBasicMaterial({
        color:     0x44ff88,
        transparent: true,
        opacity:   0.8,
        blending:  THREE.AdditiveBlending,
        depthWrite: false,
      })
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.7, 0.07, 6, 20), ringMat)
      ring.position.y = 7.5
      group.add(ring)

      this.scene.add(group)
      this.beacons.push({ group, ring, ringMat })
    }
  }

  private animateBeacons(delta: number): void {
    if (!this.missionSystem) return
    const missions = this.missionSystem.allMissions

    for (let i = 0; i < this.beacons.length; i++) {
      const { group, ring, ringMat } = this.beacons[i]

      if (missions[i].completed) {
        group.visible = false
        continue
      }

      ring.rotation.y += delta * 1.8

      const isActive    = i === this.missionSystem.activeIndex
      ringMat.color.setHex(isActive ? 0x44ff88 : 0xffaa44)
      ringMat.opacity = isActive ? 0.8 : 0.45
    }
  }

  // ------------------------------------------------------------------ //
  //  Game loop                                                           //
  // ------------------------------------------------------------------ //

  private loop = (time: number): void => {
    requestAnimationFrame(this.loop)
    const delta = Math.min((time - this.lastFrameTime) / 1000, 0.1)
    this.lastFrameTime = time

    if (this.gameState === GameState.PLAYING) this.update(delta)
    this.composer.render()
  }

  private update(delta: number): void {
    this.elapsedTime += delta

    // Rover movement — skipped when battery is dead
    const batteryAlive = this.resourceManager?.isAlive ?? true
    if (batteryAlive) {
      this.roverController.update(delta)
      this.resolveRockCollisions()
    }

    // Keep Rapier body in sync
    if (this.physics) {
      const p = this.roverController.position
      this.physics.syncRoverPosition(p.x, p.y, p.z)
      this.physics.step()
    }

    // Phase 4 systems
    if (this.resourceManager) {
      this.resourceManager.update(
        delta,
        this.roverController.position,
        this.roverController.currentSpeed,
      )
    }

    if (this.missionSystem) {
      this.missionSystem.update(
        delta,
        this.roverController.position,
        this.resourceManager?.signalLevel ?? 100,
      )
    }

    if (this.hud && this.missionSystem) {
      this.hud.update(
        this.roverController.position,
        this.roverController.heading,
        this.missionSystem.allMissions,
        this.missionSystem.activeIndex,
        delta,
      )
    }

    this.audioSystem.update(this.roverController.currentSpeed)

    this.dustSystem?.update(
      this.roverController.position,
      this.roverController.heading,
      this.roverController.currentSpeed,
      delta,
    )

    this.animateBeacons(delta)
    this.handleCameraToggle()

    if (this.isFirstPerson) this.updateFirstPersonCamera()
    else                     this.updateThirdPersonCamera(delta)
  }

  // ------------------------------------------------------------------ //
  //  Cameras                                                             //
  // ------------------------------------------------------------------ //

  private updateThirdPersonCamera(delta: number): void {
    const rover = this.roverMesh.mesh
    const rotatedOffset = THIRD_PERSON_OFFSET.clone().applyEuler(
      new THREE.Euler(0, this.roverController.heading, 0)
    )
    const desired    = rover.position.clone().add(rotatedOffset)
    const lerpFactor = 1 - Math.exp(-CAMERA_FOLLOW_SPEED * delta)
    this.thirdPersonCamera.position.lerp(desired, lerpFactor)
    this.thirdPersonCamera.lookAt(rover.position.clone().add(new THREE.Vector3(0, 1.2, 0)))
  }

  private updateFirstPersonCamera(): void {
    const pos = this.roverMesh.getMastWorldPosition()
    const fwd = this.roverMesh.getMastForwardDirection()
    this.firstPersonCamera.position.copy(pos)
    this.firstPersonCamera.lookAt(pos.clone().add(fwd))
  }

  private handleCameraToggle(): void {
    const cIsDown     = this.input.isDown('c')
    const justPressed = cIsDown && !this.cWasDown
    this.cWasDown     = cIsDown
    if (!justPressed) return

    this.isFirstPerson       = !this.isFirstPerson
    this.activeCamera        = this.isFirstPerson ? this.firstPersonCamera : this.thirdPersonCamera
    this.renderPass.camera   = this.activeCamera
    this.cameraModeLabel.textContent = this.isFirstPerson
      ? 'Camera: First Person'
      : 'Camera: Third Person'
  }

  // ------------------------------------------------------------------ //
  //  Helpers                                                             //
  // ------------------------------------------------------------------ //

  private loadTexture(url: string): Promise<THREE.Texture | null> {
    return new Promise(resolve => {
      new THREE.TextureLoader().load(url, t => resolve(t), undefined, () => resolve(null))
    })
  }

  private onResize = (): void => {
    const w = window.innerWidth, h = window.innerHeight
    const aspect = w / h
    this.renderer.setSize(w, h)
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    this.composer.setSize(w, h)
    this.thirdPersonCamera.aspect = aspect
    this.thirdPersonCamera.updateProjectionMatrix()
    this.firstPersonCamera.aspect = aspect
    this.firstPersonCamera.updateProjectionMatrix()
  }

  // ------------------------------------------------------------------ //
  //  Visual polish builders                                              //
  // ------------------------------------------------------------------ //

  /**
   * Large sky sphere rendered from the inside.
   * Gradient shader: dusty salmon at the horizon → deep reddish-black at zenith.
   * Matches Mars's dust-laden CO₂ atmosphere seen in HiRISE imagery.
   */
  private buildSky(): void {
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        horizonColor: { value: new THREE.Color(0xb85c30) },
        zenithColor:  { value: new THREE.Color(0x120608) },
      },
      vertexShader: /* glsl */`
        varying float vY;
        void main() {
          vY = normalize(position).y;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */`
        uniform vec3 horizonColor;
        uniform vec3 zenithColor;
        varying float vY;
        void main() {
          float t = clamp(vY, 0.0, 1.0);
          gl_FragColor = vec4(mix(horizonColor, zenithColor, t * t), 1.0);
        }
      `,
    })
    const sky = new THREE.Mesh(new THREE.SphereGeometry(480, 16, 8), mat)
    sky.renderOrder = -1
    this.scene.add(sky)
  }

  /** EffectComposer: render pass → selective bloom. */
  private buildComposer(): EffectComposer {
    const composer = new EffectComposer(this.renderer)
    this.renderPass = new RenderPass(this.scene, this.activeCamera)
    composer.addPass(this.renderPass)

    const bloom = new UnrealBloomPass(
      new THREE.Vector2(window.innerWidth, window.innerHeight),
      0.65,   // strength
      0.5,    // radius
      0.30,   // threshold — only pixels brighter than this glow
    )
    composer.addPass(bloom)
    return composer
  }
}
