import { Color, DoubleSide, MeshStandardMaterial, Vector2, type IUniform } from 'three'
import type { Surface } from './AssetLibrary'
import { PACKED_NORMAL, patch } from './shaderPatch'

export interface ClothOptions {
  color: number
  roughness?: number
  /** 布の画像を繰り返す長さに対する、裾の位置。ここへ向けて汚れを濃くする */
  hem?: number
  /** 垂れ下がる長さ (m) と時刻。与えると風で揺れる */
  wind?: { time: IUniform<number>, length: number }
}

/** 織り目の画像を使う布や革。画像からは明暗だけを取り、色は材質で決める */
export function createClothMaterial (cloth: Surface, options: ClothOptions): MeshStandardMaterial {
  const { color, roughness = 0.96, hem, wind } = options
  const material = new MeshStandardMaterial({
    map: cloth.color, normalMap: cloth.detail, normalScale: new Vector2(0.8, 0.8), roughness, side: DoubleSide,
    color: new Color(color)
  })
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = patch(shader.fragmentShader, '#include <map_fragment>', `
      float weave = dot(texture2D(map, vMapUv).rgb, vec3(0.333));
      diffuseColor.rgb *= mix(0.5, 1.6, smoothstep(0.1, 0.45, weave));
      ${hem ? `diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.035, 0.027, 0.02), smoothstep(${(hem * 0.55).toFixed(2)}, ${hem.toFixed(2)}, vMapUv.y) * 0.7);` : ''}`)
    shader.fragmentShader = patch(shader.fragmentShader, '#include <normal_fragment_maps>', PACKED_NORMAL)
    if (!wind) return
    shader.uniforms.uTime = wind.time
    shader.vertexShader = patch(shader.vertexShader, '#include <common>', '#include <common>\nuniform float uTime;')
    shader.vertexShader = patch(shader.vertexShader, '#include <begin_vertex>', `#include <begin_vertex>
      float hang = clamp(-position.y / ${wind.length.toFixed(2)}, 0.0, 1.0);
      transformed.z += (sin(uTime * 1.6 + position.y * 2.4 + position.x * 1.5) * 0.09 + 0.07) * hang;`)
  }
  // 設定ごとにシェーダーが変わるため、標準の使い回しと混ざらないようにする
  material.customProgramCacheKey = () => `cloth-${hem ?? 0}-${wind?.length ?? 0}`
  return material
}
