import { Color, Mesh, SkinnedMesh, Vector4, type Material, type MeshStandardMaterial, type Object3D } from 'three'
import { BEDDING, EYELIDS } from '../../data/bedding'
import { faceOf, headOf } from '../../data/faces'
import { PEOPLE, type PersonId } from '../../data/people'
import { moveToward, smoothstep } from '../core/math'
import { patch } from '../rendering/shaderPatch'
import { Expression, GRIP, JAW, LIP_COLOR } from './expression'
import type { VillagerPose } from './Villager'

/** 人物の体と服の材質と、頭の材質。手に持つ道具は別の材質で、染めない */
export const BODY_MATERIAL = 'Material_0'
export const HEAD_MATERIAL = 'Head_0'

const partName = (node: Object3D): string | null => node instanceof Mesh ? (node.material as Material).name : null
/** 体か頭か。どちらでもなければ、体に作り付けの道具 */
export const isFlesh = (node: Object3D): boolean => [BODY_MATERIAL, HEAD_MATERIAL].includes(partName(node) ?? '')

/** モデルに付いている頭を外し、その人の頭を同じ骨に付ける。頭の頂点は、体と同じ座標で作ってある */
export function wearHead (figure: Object3D, head: Mesh): void {
  const former: SkinnedMesh[] = []
  figure.traverse((node) => { if (node instanceof SkinnedMesh && partName(node) === HEAD_MATERIAL) former.push(node) })
  const [old] = former
  if (!old) throw new Error('モデルに付け替える頭がありません')
  const worn = new SkinnedMesh(head.geometry, head.material)
  worn.applyMatrix4(old.matrix)
  worn.castShadow = old.castShadow
  worn.receiveShadow = old.receiveShadow
  worn.frustumCulled = old.frustumCulled
  old.parent!.add(worn)
  worn.bind(old.skeleton, old.bindMatrix)
  former.forEach((mesh) => mesh.removeFromParent())
}

/**
 * 服を染め替え、同じモデルから別の人物を作る。
 * 白い布は明るいので残す。残りのうち、赤みの強い所を革、そうでない所を布とみなす。
 * 赤みが強くて明るい所は手の肌なので、顔の色に合わせる
 */
const DYE = `
  {
    float shade = dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1));
    float even = smoothstep(0.62, 0.82, diffuseColor.g / max(diffuseColor.r, 0.001));
    float cloth = even * (1.0 - smoothstep(0.24, 0.42, shade));
    float leather = (1.0 - even) * (1.0 - smoothstep(0.1, 0.19, shade));
    // 織り目と汚れの明暗は残す
    vec3 dyed = mix(diffuseColor.rgb, uCloth * clamp(shade * 7.0 + 0.12, 0.0, 1.5), cloth);
    dyed = mix(dyed, dyed * uSkin, (1.0 - even) * smoothstep(0.1, 0.19, shade));
    diffuseColor.rgb = mix(dyed, uLeather * clamp(shade * 11.0 + 0.1, 0.0, 1.5), leather);
  }`

/** 目は顔の画像に描かれているため、骨を動かす前の位置を頼りに、まぶたを上から塗る */
const LIDS = `
  float lidded = 0.0;
  vec2 bulge = vec2(0.0);
  if (uClosed > 0.0 && vRest.z > uFront) {
    for (int i = 0; i < 2; i++) {
      vec2 p = (vRest.xy - uEyes[i].xy) / uEyes[i].zw;
      float arch = 1.0 - p.x * p.x;
      // 目頭と目尻の角まで覆うよう、楕円より角張らせる
      vec2 q = pow(abs(p) * vec2(0.94, 0.86), vec2(2.6));
      float within = 1.0 - smoothstep(0.92, 1.3, pow(q.x + q.y, 1.0 / 2.6));
      if (within <= 0.0) continue;
      // 上のまぶたは目の下の縁まで降り、下のまぶたは少しだけ上がる
      float seam = mix(1.35, -0.42 * arch - 0.06, uClosed);
      float below = mix(-1.35, seam, smoothstep(0.55, 1.0, uClosed));
      float skin = within * max(smoothstep(seam - 0.08, seam + 0.08, p.y), 1.0 - smoothstep(below - 0.08, below + 0.08, p.y));
      vec3 lid = mix(uLidLower, uLidUpper, smoothstep(-1.1, 0.7, p.y));
      // まぶたの丸みと、眉の下の折り目
      lid *= 1.0 + 0.16 * exp(-pow2((p.y - seam - 0.55) / 0.42)) * max(arch, 0.0);
      lid *= 1.0 - 0.2 * exp(-pow2((p.y - 0.78 * arch - 0.08) / 0.13)) * smoothstep(-0.1, 0.5, arch);
      diffuseColor.rgb = mix(diffuseColor.rgb, lid, skin);
      // まつ毛は目尻へ向けて細くする
      float thick = 0.0011 / uEyes[i].w * smoothstep(-0.08, 0.5, arch);
      float lash = (1.0 - smoothstep(thick * 0.55, thick * 1.5, abs(p.y - seam))) * smoothstep(-0.12, 0.12, arch);
      diffuseColor.rgb = mix(diffuseColor.rgb, uLash, lash * 0.88 * smoothstep(0.0, 0.3, uClosed));
      lidded = max(lidded, skin);
      bulge = p * vec2(0.4, 0.32) + vec2(sign(uEyes[i].x) * 0.22, 0.0);
    }
  }`

/** 1人の住人の体の材質。服の色、閉じるまぶた、布団の下に隠れる体を受け持つ */
export class VillagerSkin {
  private readonly materials: Material[] = []
  private readonly meshes: Mesh[] = []
  private readonly closed = { value: 0 }
  private readonly expression: Expression
  /** 足の向く方向 (x, z)、布団の縁までの距離、寝る面の高さ。縁より先の体は、寝る面まで平らにする */
  private readonly tuck = { value: new Vector4(0, 0, 1, 0) }
  /** 寝台の中央から見た、縁までの距離の基準 */
  private middle = 0
  private resting = 0
  private lids = 0

  /** 元の材質はほかの住人と共用しているため、複製して使う */
  constructor (body: Object3D, id: PersonId, outfit?: Mesh) {
    const { eyes, front, upper, lower } = faceOf(id)
    const { dye } = PEOPLE[id]
    const head = headOf(id)
    const expression = this.expression = new Expression(id)
    const uniforms = {
      uSpeech: expression.speech, uRelax: expression.relax, uGrip: expression.grip,
      uLips: { value: expression.lips }, uBrow: { value: expression.brow },
      uClosed: this.closed, uTuck: this.tuck, uFront: { value: front }, uLash: { value: new Color(EYELIDS.lash) },
      uEyes: { value: eyes.map(({ at, half }) => new Vector4(...at, ...half)) },
      uLidUpper: { value: new Color(upper) }, uLidLower: { value: new Color(lower) },
      ...(dye && { uCloth: { value: new Color(dye.cloth) }, uLeather: { value: new Color(dye.leather) }, uSkin: { value: new Color(...head?.skin ?? [1, 1, 1]) } })
    }
    body.traverse((node) => {
      if (!(node instanceof Mesh) || !isFlesh(node)) return
      const lidded = partName(node) === HEAD_MATERIAL
      const grasp = !lidded && PEOPLE[id].model === 'merchant'
      // 仕事着には手と靴も含まれる。既存の骨、影と布団の処理をそのまま使う
      if (!lidded && outfit) {
        node.geometry = outfit.geometry
        node.material = outfit.material
      }
      const dyed = Boolean(dye) && !(lidded ? head : outfit)
      const material = (node.material as MeshStandardMaterial).clone()
      material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, uniforms)
        shader.vertexShader = patch(shader.vertexShader, '#include <common>', `#include <common>
          varying vec3 vRest;
          varying vec3 vAhead;
          varying vec3 vAside;
          uniform vec4 uTuck;
          uniform vec2 uGrip;
          uniform float uFront;
          uniform vec4 uLips;
          uniform float uSpeech;
          uniform float uBrow;
          uniform float uRelax;`)
        shader.vertexShader = patch(shader.vertexShader, '#include <begin_vertex>', `#include <begin_vertex>
          vRest = position;
          ${lidded ? JAW : grasp ? GRIP : ''}`)
        // 顔の正面と横の向き。頭の骨と一緒に動く
        shader.vertexShader = patch(shader.vertexShader, '#include <skinnormal_vertex>', `#include <skinnormal_vertex>
          #ifdef USE_SKINNING
            vAhead = normalMatrix * (skinMatrix * vec4(0.0, 0.0, 1.0, 0.0)).xyz;
            vAside = normalMatrix * (skinMatrix * vec4(1.0, 0.0, 0.0, 0.0)).xyz;
          #endif`)
        shader.vertexShader = patch(shader.vertexShader, '#include <skinning_vertex>', `#include <skinning_vertex>
          {
            vec3 lying = (modelMatrix * vec4(transformed, 1.0)).xyz;
            float under = smoothstep(0.0, ${BEDDING.tuck}, dot(lying.xz, uTuck.xy) - uTuck.z);
            vec3 sunk = vec3(0.0, (uTuck.w - lying.y) * under, 0.0);
            // 回転と一様な拡大だけの行列なので、転置で逆に戻せる
            transformed += transpose(mat3(modelMatrix)) * sunk / dot(modelMatrix[0].xyz, modelMatrix[0].xyz);
          }`)
        shader.fragmentShader = patch(shader.fragmentShader, '#include <common>', `#include <common>
          varying vec3 vRest;
          varying vec3 vAhead;
          varying vec3 vAside;
          uniform float uClosed;
          uniform float uFront;
          uniform vec4 uLips;
          uniform float uSpeech;
          uniform float uRelax;
          uniform vec4 uEyes[2];
          uniform vec3 uLidUpper;
          uniform vec3 uLidLower;
          uniform vec3 uLash;
          ${dyed ? 'uniform vec3 uCloth;\nuniform vec3 uLeather;\nuniform vec3 uSkin;' : ''}`)
        shader.fragmentShader = patch(shader.fragmentShader, '#include <map_fragment>', `#include <map_fragment>\n${dyed ? DYE : ''}\n${lidded ? LIDS + LIP_COLOR : ''}`)
        if (!lidded) return
        // 画像の凹凸と艶は、開いた目のもの。面の向きも目元で乱れているため、まぶたの丸みに置き換える
        shader.fragmentShader = patch(shader.fragmentShader, '#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          if (lidded > 0.0) {
            vec3 ahead = normalize(vAhead);
            vec3 aside = normalize(vAside);
            normal = normalize(mix(normal, normalize(ahead + aside * bulge.x + cross(ahead, aside) * bulge.y), lidded));
          }`)
        shader.fragmentShader = patch(shader.fragmentShader, '#include <roughnessmap_fragment>',
          '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.72, lidded);')
        shader.fragmentShader = patch(shader.fragmentShader, '#include <metalnessmap_fragment>',
          '#include <metalnessmap_fragment>\nmetalnessFactor *= 1.0 - lidded;')
      }
      material.customProgramCacheKey = () => `villager-${dyed}-${lidded}-${grasp}`
      node.material = material
      this.materials.push(material)
      this.meshes.push(node)
    })
  }

  /** edge は布団の襟元の位置。寝台の中央から足のほうへ測る */
  update (dt: number, pose: VillagerPose, edge: number, speaking = false): void {
    const { activity, position: { x, y, z }, yaw } = pose
    const sleeping = activity === 'sleep'
    this.resting = sleeping ? this.resting + dt : 0
    if (!sleeping) this.lids = moveToward(this.lids, 0, dt / EYELIDS.open)
    else if (this.resting > EYELIDS.delay) this.lids = moveToward(this.lids, 1, dt / EYELIDS.close)
    const sleep = smoothstep(0, 1, this.lids)
    this.closed.value = Math.max(sleep, this.expression.update(dt, pose, speaking, sleep))
    const { value: tuck } = this.tuck
    if (sleeping) {
      this.middle = Math.sin(yaw) * x + Math.cos(yaw) * z
      tuck.set(Math.sin(yaw), Math.cos(yaw), 0, y)
    }
    // 起き上がるときも、布団が足元へ下がりきるまでは、その下の体を出さない
    if (edge < BEDDING.foot) tuck.z = this.middle + edge
    else tuck.set(0, 0, 1, 0)
    // 影は平らにする前の体の形で落ちる。屋根の下で要らないので、布団に映らないよう消す
    for (const mesh of this.meshes) mesh.castShadow = !sleeping && edge >= BEDDING.foot
  }

  /** 画像は元の材質と共用しているため、解放しない */
  dispose (): void {
    this.materials.forEach((material) => material.dispose())
  }
}
