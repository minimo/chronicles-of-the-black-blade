import { ShaderChunk } from 'three'

/** 標準のシェーダーの一部を差し替える。対象が見つからなければ、版の違いとして知らせる */
export function patch (source: string, target: string, replacement: string): string {
  if (!source.includes(target)) throw new Error(`シェーダーの差し替え先がありません: ${target}`)
  return source.replace(target, replacement)
}

/** 法線の画像の青には高さが入っているため、奥行きの成分を計算で戻す */
export const PACKED_NORMAL = patch(
  ShaderChunk.normal_fragment_maps,
  'vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;',
  `vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;
   mapN.z = sqrt(max(0.05, 1.0 - dot(mapN.xy, mapN.xy)));`
)
