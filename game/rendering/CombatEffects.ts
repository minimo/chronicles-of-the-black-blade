import {
  AdditiveBlending, BoxGeometry, BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Group, InstancedMesh, Matrix4,
  Mesh, MeshBasicMaterial, PlaneGeometry, Quaternion, RingGeometry, ShaderMaterial, Vector3, type Camera
} from 'three'
import { ATTACKS } from '../../data/combat'
import { EFFECTS } from '../../data/effects'
import { clamp } from '../core/math'
import type { PlayerPose } from '../entities/Player'
import { bladeSegment } from '../systems/attackMotion'
import type { CombatEvent } from '../systems/combatEvents'
import type { Vec3 } from '../types'
import { disposeObject } from './disposeObject'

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

  private readonly trail = this.createTrail()
  private readonly marker = this.createMarker()

  private readonly matrix = new Matrix4()
  private readonly rotation = new Quaternion()
  private readonly scale = new Vector3()
  private readonly direction = new Vector3()
  private readonly color = new Color()

  constructor () {
    this.sparkMesh.frustumCulled = false
    this.sparks.forEach((spark, i) => this.sparkMesh.setColorAt(i, spark.color))
    this.object.add(this.sparkMesh, ...this.flashes.map((flash) => flash.mesh), this.trail, this.marker)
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
    }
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

  update (dt: number, player: PlayerPose, target: Vec3 | null, camera: Camera, time: number): void {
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
    this.updateTrail(player)

    this.marker.visible = target !== null
    if (target) {
      this.marker.position.set(target.x, target.y + 1.25 + Math.sin(time * 3) * 0.03, target.z)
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
  private updateTrail (player: PlayerPose): void {
    const { segments, time, opacity } = EFFECTS.trail
    const attack = ATTACKS[player.attack]
    const end = Math.min(player.actionTime, attack.activeTo)
    const start = Math.max(attack.activeFrom - 0.02, player.actionTime - time)
    this.trail.visible = player.action === 'attack' && end > start
    if (!this.trail.visible) return
    const position = this.trail.geometry.attributes.position!
    for (let i = 0; i <= segments; i++) {
      const t = start + ((end - start) * i) / segments
      const { base, tip } = bladeSegment(player.attack, t, player.position, player.yaw)
      position.setXYZ(i * 2, base.x + (tip.x - base.x) * 0.35, base.y + (tip.y - base.y) * 0.35, base.z + (tip.z - base.z) * 0.35)
      position.setXYZ(i * 2 + 1, tip.x, tip.y, tip.z)
    }
    position.needsUpdate = true
    this.trail.material.uniforms.uOpacity!.value = opacity
  }

  private createTrail (): Mesh<BufferGeometry, ShaderMaterial> {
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
      uniforms: { uColor: { value: new Color(EFFECTS.colors.trail) }, uOpacity: { value: 0 } },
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
