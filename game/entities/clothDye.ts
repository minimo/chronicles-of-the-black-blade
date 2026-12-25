import { Color, Mesh, type Material, type MeshStandardMaterial, type Object3D } from 'three'
import { patch } from '../rendering/shaderPatch'

/** 人物の体と服の材質。手に持つ道具は別の材質で、染めない */
export const BODY_MATERIAL = 'Material_0'

/**
 * 服と髪を染め替え、同じモデルから別の人物を作る。
 * 肌、目、白い布は明るいので残す。残りのうち、赤みの強い所を革と髪、そうでない所を布とみなす。
 * 元の材質はほかの人物と共用しているため、複製して使う。複製した材質を返す
 */
export function dyeCloth (body: Object3D, { cloth, leather }: { cloth: number, leather: number }): Material[] {
  const uniforms = { uCloth: { value: new Color(cloth) }, uLeather: { value: new Color(leather) } }
  const dyed: Material[] = []
  body.traverse((node) => {
    if (!(node instanceof Mesh) || (node.material as Material).name !== BODY_MATERIAL) return
    const material = (node.material as MeshStandardMaterial).clone()
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms)
      shader.fragmentShader = patch(shader.fragmentShader, '#include <common>', '#include <common>\nuniform vec3 uCloth;\nuniform vec3 uLeather;')
      shader.fragmentShader = patch(shader.fragmentShader, '#include <map_fragment>', `#include <map_fragment>
        {
          float shade = dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1));
          float even = smoothstep(0.62, 0.82, diffuseColor.g / max(diffuseColor.r, 0.001));
          float cloth = even * (1.0 - smoothstep(0.24, 0.42, shade));
          float leather = (1.0 - even) * (1.0 - smoothstep(0.1, 0.19, shade));
          // 織り目と汚れの明暗は残す
          vec3 dyed = mix(diffuseColor.rgb, uCloth * clamp(shade * 7.0 + 0.12, 0.0, 1.5), cloth);
          diffuseColor.rgb = mix(dyed, uLeather * clamp(shade * 11.0 + 0.1, 0.0, 1.5), leather);
        }`)
    }
    material.customProgramCacheKey = () => 'dyed-cloth'
    node.material = material
    dyed.push(material)
  })
  return dyed
}
