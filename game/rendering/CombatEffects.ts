import {
  AdditiveBlending, BoxGeometry, BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Group, InstancedMesh, Matrix4,
  Mesh, MeshBasicMaterial, PlaneGeometry, Quaternion, RingGeometry, ShaderMaterial, Vector3, type Camera
} from 'three'
import { ATTACKS } from '../../data/combat'
import { EFFECTS } from '../../data/effects'
import { MARAUDER, type MarauderAttack } from '../../data/marauder'
import { clamp } from '../core/math'
import type { Enemy } from '../entities/Enemy'
import { Marauder } from '../entities/Marauder'
import type { PlayerPose } from '../entities/Player'
import { bladeSegment, type BladeSegment } from '../systems/attackMotion'
import type { CombatEvent } from '../systems/combatEvents'
import type { Vec3 } from '../types'
import type { LightSource } from '../world/fire'
import { disposeObject } from './disposeObject'
import { DustCloud } from './DustCloud'
import { MagicEffects } from './MagicEffects'

interface Spark {
  position: Vector3
  velocity: Vector3
  life: number
  color: Color
}

interface Flash {
  mesh: Mesh<PlaneGeometry, ShaderMaterial>
  age: number
  size: number
}

/** 描画に必要な、この瞬間の戦場の様子 */
export interface EffectScene {
  player: PlayerPose
  foes: readonly Enemy[]
  /** 飛んでいる魔力の塊の位置 */
  orbs: readonly Vec3[]
  /** 選択中の敵の目印を出す位置 */
  marker: Vec3 | null
  camera: Camera
  time: number
}

type Trail = Mesh<BufferGeometry, ShaderMaterial>

/** 同時に残像を描く敵の数 */
const FOE_TRAILS = 2
const FORWARD = new Vector3(0, 0, 1)

/** 火花、命中の閃光、剣の残像、選択中の敵の目印。すべて使い回しの領域に描く */
export class CombatEffects {
  readonly object = new Group()

  private readonly sparks: Spark[] = Array.from({ length: EFFECTS.sparks.pool }, () => ({
    position: new Vector3(), velocity: new Vector3(), life: 0, color: new Color()
  }))
  private nextSpark = 0
  private readonly sparkMesh = new InstancedMesh(
    new BoxGeometry(1, 1, 1),
    new MeshBasicMaterial({ blending: AdditiveBlending, transparent: true, depthWrite: false }),
    EFFECTS.sparks.pool
  )

  private readonly flashes: Flash[] = Array.from({ length: EFFECTS.flash.pool }, () => ({
    mesh: this.createFlash(), age: Infinity, size: 1
  }))
  private nextFlash = 0

  private readonly trail = this.createTrail(EFFECTS.colors.trail)
  private readonly foeTrails = Array.from({ length: FOE_TRAILS }, () => this.createTrail(EFFECTS.colors.foeTrail))
  private readonly dust = new DustCloud()
  private readonly magic = new MagicEffects()
  private readonly marker = this.createMarker()

  private readonly matrix = new Matrix4()
  private readonly rotation = new Quaternion()
  private readonly scale = new Vector3()
  private readonly direction = new Vector3()
  private readonly color = new Color()

  constructor () {
    this.sparkMesh.frustumCulled = false
    this.sparks.forEach((spark, i) => this.sparkMesh.setColorAt(i, spark.color))
    this.object.add(this.sparkMesh, ...this.flashes.map((flash) => flash.mesh), this.trail, ...this.foeTrails, this.dust.object, this.magic.object, this.marker)
  }

  handle (event: CombatEvent): void {
    const { perHit, perGuard } = EFFECTS.sparks
    const { spark, guardSpark } = EFFECTS.colors
    if (event.type === 'hit') {
      this.burst(event.position, event.direction, event.heavy ? perHit * 2 : perHit, spark)
      this.flash(event.position, event.heavy ? 1.7 : 1)
    } else if (event.type === 'guard' || event.type === 'guardBreak') {
      this.burst(event.position, { x: -event.direction.x, y: 0, z: -event.direction.z }, perGuard, guardSpark)
      this.flash(event.position, 1)
    } else if (event.type === 'hurt') {
      this.flash(event.position, 1.2)
    } else if (event.type === 'stomp') {
      this.dust.puff(event.position, event.heavy ? EFFECTS.dust.heavyCount : EFFECTS.dust.count)
    } else if (event.type === 'orbBurst' || event.type === 'shock') {
      this.burst(event.position, { x: 0, y: 0, z: 0 }, EFFECTS.magic.burstSparks, EFFECTS.colors.magic)
      this.magic.handle(event)
    } else if (event.type === 'gather') this.magic.handle(event)
  }

  private burst (position: Vec3, direction: Vec3, count: number, color: number): void {
    const { speed, life } = EFFECTS.sparks
    for (let i = 0; i < count; i++) {
      const spark = this.sparks[this.nextSpark]!
      this.nextSpark = (this.nextSpark + 1) % this.sparks.length
      spark.position.set(position.x, position.y, position.z)
      const power = speed * (0.35 + Math.random() * 0.75)
      spark.velocity.set(
        direction.x * 0.6 + (Math.random() - 0.5) * 1.5,
        0.25 + Math.random() * 0.9,
        direction.z * 0.6 + (Math.random() - 0.5) * 1.5
      ).normalize().multiplyScalar(power)
      spark.life = life * (0.55 + Math.random() * 0.45)
      spark.color.set(color)
    }
  }

  private flash (position: Vec3, size: number): void {
    const flash = this.flashes[this.nextFlash]!
    this.nextFlash = (this.nextFlash + 1) % this.flashes.length
    flash.mesh.position.set(position.x, position.y, position.z)
    flash.mesh.rotation.z = Math.random() * Math.PI
    flash.age = 0
    flash.size = size
  }

  /** 魔力の光を、周りを照らす光源として返す */
  lights (orbs: readonly Vec3[]): LightSource[] {
    return this.magic.lights(orbs)
  }

  update (dt: number, { player, foes, orbs, marker, camera, time }: EffectScene): void {
    this.updateSparks(dt)
    for (const flash of this.flashes) {
      flash.age += dt
      const t = flash.age / EFFECTS.flash.life
      flash.mesh.visible = t < 1
      if (t >= 1) continue
      flash.mesh.scale.setScalar(EFFECTS.flash.size * flash.size * (0.6 + t))
      flash.mesh.lookAt(camera.position)
      flash.mesh.material.uniforms.uStrength!.value = (1 - t) ** 1.5
    }
    this.dust.update(dt, camera)
    this.magic.update(dt, orbs, camera, time)
    this.updateTrails(player, foes)

    this.marker.visible = marker !== null
    if (marker) {
      this.marker.position.set(marker.x, marker.y + Math.sin(time * 3) * 0.03, marker.z)
      this.marker.quaternion.copy(camera.quaternion)
    }
  }

  private updateSparks (dt: number): void {
    const { gravity, size, life } = EFFECTS.sparks
    this.sparks.forEach((spark, i) => {
      spark.life -= dt
      if (spark.life <= 0) {
        this.sparkMesh.setMatrixAt(i, this.matrix.makeScale(0, 0, 0))
        return
      }
      spark.velocity.y -= gravity * dt
      spark.position.addScaledVector(spark.velocity, dt)
      const strength = clamp(spark.life / life, 0, 1)
      this.rotation.setFromUnitVectors(FORWARD, this.direction.copy(spark.velocity).normalize())
      this.scale.set(size * strength, size * strength, size + spark.velocity.length() * 0.028)
      this.sparkMesh.setMatrixAt(i, this.matrix.compose(spark.position, this.rotation, this.scale))
      this.sparkMesh.setColorAt(i, this.color.copy(spark.color).multiplyScalar(strength * 2.4))
    })
    this.sparkMesh.instanceMatrix.needsUpdate = true
    if (this.sparkMesh.instanceColor) this.sparkMesh.instanceColor.needsUpdate = true
  }

  /** 残像は当たり判定と同じ軌道から作るため、見えた範囲がそのまま届く範囲になる */
  private updateTrails (player: PlayerPose, foes: readonly Enemy[]): void {
    const { attack, actionTime, position, yaw, action } = player
    this.drawTrail(this.trail, action === 'attack' ? ATTACKS[attack] : null, actionTime, (t) => bladeSegment(attack, t, position, yaw))
    const swinging = foes.filter((foe): foe is Marauder => foe instanceof Marauder && foe.attacking)
    this.foeTrails.forEach((trail, i) => {
      const foe = swinging[i]
      const pose = foe?.getPose(1)
      this.drawTrail(trail, pose ? MARAUDER.attacks[pose.move as MarauderAttack] : null, pose?.stateTime ?? 0, (t) => foe!.bladeAt(t))
    })
  }

  private drawTrail (
    trail: Trail, attack: { activeFrom: number, activeTo: number } | null, now: number, bladeAt: (time: number) => BladeSegment
  ): void {
    const { segments, time, opacity } = EFFECTS.trail
    const end = attack ? Math.min(now, attack.activeTo) : 0
    const start = attack ? Math.max(attack.activeFrom - 0.02, now - time) : 0
    trail.visible = end > start
    if (!trail.visible) return
    const position = trail.geometry.attributes.position!
    for (let i = 0; i <= segments; i++) {
      const { base, tip } = bladeAt(start + ((end - start) * i) / segments)
      position.setXYZ(i * 2, base.x + (tip.x - base.x) * 0.35, base.y + (tip.y - base.y) * 0.35, base.z + (tip.z - base.z) * 0.35)
      position.setXYZ(i * 2 + 1, tip.x, tip.y, tip.z)
    }
    position.needsUpdate = true
    trail.material.uniforms.uOpacity!.value = opacity
  }

  private createTrail (color: number): Trail {
    const { segments } = EFFECTS.trail
    const uvs: number[] = []
    const indices: number[] = []
    for (let i = 0; i <= segments; i++) {
      uvs.push(i / segments, 0, i / segments, 1)
      if (i < segments) indices.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2)
    }
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute(new Float32Array((segments + 1) * 6), 3))
    geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2))
    geometry.setIndex(indices)
    const trail = new Mesh(geometry, new ShaderMaterial({
      transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending,
      uniforms: { uColor: { value: new Color(color) }, uOpacity: { value: 0 } },
      vertexShader: `
        varying vec2 vUv;
        void main () {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        uniform vec3 uColor;
        uniform float uOpacity;
        varying vec2 vUv;
        void main () {
          // 輪郭の補正で uv が範囲の外へわずかに出ることがある
          float age = clamp(vUv.x, 0.0, 1.0);
          float alpha = pow(age, 2.2) * smoothstep(0.0, 0.8, vUv.y) * smoothstep(1.0, 0.86, vUv.y) * uOpacity;
          gl_FragColor = vec4(uColor * alpha, alpha);
        }`
    }))
    trail.frustumCulled = false
    trail.visible = false
    return trail
  }

  private createFlash (): Mesh<PlaneGeometry, ShaderMaterial> {
    const mesh = new Mesh(new PlaneGeometry(1, 1), new ShaderMaterial({
      transparent: true, depthWrite: false, blending: AdditiveBlending,
      uniforms: { uColor: { value: new Color(EFFECTS.colors.flash) }, uStrength: { value: 0 } },
      vertexShader: `
        varying vec2 vUv;
        void main () {
          vUv = uv - 0.5;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        uniform vec3 uColor;
        uniform float uStrength;
        varying vec2 vUv;
        void main () {
          float r = length(vUv) * 2.0;
          float rays = 0.55 + 0.45 * pow(abs(cos(atan(vUv.y, vUv.x) * 3.0)), 6.0);
          float glow = pow(max(0.0, 1.0 - r / rays), 2.0);
          gl_FragColor = vec4(uColor * glow * uStrength * 2.0, glow * uStrength);
        }`
    }))
    mesh.visible = false
    return mesh
  }

  private createMarker (): Mesh {
    const marker = new Mesh(
      new RingGeometry(0.07, 0.1, 4),
      new MeshBasicMaterial({ color: EFFECTS.colors.spark, transparent: true, opacity: 0.9, depthTest: false, fog: false })
    )
    marker.renderOrder = 10
    marker.visible = false
    return marker
  }

  dispose (): void {
    disposeObject(this.object)
    this.object.removeFromParent()
  }
}
