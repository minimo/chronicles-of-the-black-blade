import {
  Color, DoubleSide, MeshStandardMaterial, ShaderChunk, Vector2, type IUniform, type Texture, type WebGLProgramParametersWithUniforms
} from 'three'
import type { AltarId } from '../../data/balance'
import type { County } from '../../data/county'
import { PALETTE } from '../../data/rendering'
import { WORLD } from '../../data/world'
import type { GameAssets, Surface } from '../rendering/AssetLibrary'
import { PACKED_NORMAL, patch } from '../rendering/shaderPatch'

type Shader = WebGLProgramParametersWithUniforms

/** 決まった模様の、滑らかな乱れ */
export const NOISE = `
  float hash21 (vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  float softNoise (vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x), mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0)), f.x), f.y);
  }`

/** 石積み。地面に近い所と上を向いた面を湿らせ、苔を付ける */
export function createStoneMaterial (surface: Surface, brightness: number): MeshStandardMaterial {
  const material = new MeshStandardMaterial({
    map: surface.color, normalMap: surface.detail, normalScale: new Vector2(0.95, 0.95), roughness: 0.92,
    color: new Color().setScalar(brightness)
  })
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uMoss = { value: new Color(PALETTE.moss) }
    shader.vertexShader = patch(shader.vertexShader, '#include <common>', `#include <common>
      attribute float rise;
      varying float vRise;
      varying vec3 vPlace;
      varying float vUpward;`)
    shader.vertexShader = patch(shader.vertexShader, '#include <begin_vertex>', `#include <begin_vertex>
      vRise = rise;
      vPlace = (modelMatrix * vec4(position, 1.0)).xyz;
      vUpward = normal.y;`)
    shader.fragmentShader = patch(shader.fragmentShader, '#include <common>', `#include <common>
      uniform vec3 uMoss;
      varying float vRise;
      varying vec3 vPlace;
      varying float vUpward;
      ${NOISE}`)
    shader.fragmentShader = patch(shader.fragmentShader, '#include <map_fragment>', `#include <map_fragment>
      vec2 along = vec2(vPlace.x + vPlace.z, vPlace.y);
      float relief = texture2D(normalMap, vNormalMapUv).b;
      // 上面が崩れて切り立った所は、模様が縦に伸びるため横から貼り直す
      vec3 facet = normalize(cross(dFdx(vPlace), dFdy(vPlace)));
      float cliff = smoothstep(0.75, 0.55, abs(facet.y)) * smoothstep(0.3, 0.6, vUpward);
      if (cliff > 0.0) {
        vec4 aside = textureGrad(map, along / 2.6, dFdx(along) / 2.6, dFdy(along) / 2.6);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuse * aside.rgb, cliff);
      }
      float stain = softNoise(along * vec2(0.9, 0.35)) * 0.6 + softNoise(along * vec2(3.1, 0.8)) * 0.4;
      diffuseColor.rgb *= mix(0.62, 1.12, stain) * mix(0.55, 1.0, smoothstep(0.0, 0.9, vRise + stain * 0.6));
      float patches = softNoise(vPlace.xz * 1.3 + vPlace.y * 0.7) * 0.6 + softNoise(vPlace.xz * 5.0 + vPlace.y * 4.0) * 0.4;
      float growth = max(smoothstep(1.3, 0.0, vRise) * 0.75, smoothstep(0.55, 0.95, vUpward) * 0.7);
      float moss = smoothstep(0.62, 0.86, patches + growth * 0.42 - relief * 0.22);
      diffuseColor.rgb = mix(diffuseColor.rgb, uMoss * (0.45 + patches * 0.75), moss * 0.85);`)
    shader.fragmentShader = patch(shader.fragmentShader, '#include <normal_fragment_maps>', PACKED_NORMAL)
    shader.fragmentShader = patch(shader.fragmentShader, '#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      roughnessFactor = clamp(roughnessFactor - relief * 0.16 + moss * 0.1, 0.05, 1.0);`)
  }
  return material
}

const ALTAR_IDS: readonly AltarId[] = ['law', 'chaos']

/** 祭壇の力が、地面を染める範囲。祭壇のない郡では染まらない */
const influenceOf = (altars: County['altars']): string => ALTAR_IDS.map((id) => {
  const altar = altars[id]
  return `
  float ${id}Influence (vec2 place) {
    return ${altar ? `smoothstep(${altar.influence.outer.toFixed(1)}, ${altar.influence.inner.toFixed(1)}, distance(place, vec2(${altar.x.toFixed(1)}, ${altar.z.toFixed(1)})))` : '0.0'};
  }`
}).join('')

/**
 * 5種類の地面を、高さの差で噛み合わせて混ぜる。
 * cover を渡すとその画像から、渡さなければ頂点の属性 cover から種類の割合を読む
 */
export function createGroundMaterial (
  assets: GameAssets, altars: County['altars'], cover?: { map: Texture, grass: Texture, size: number }
): MeshStandardMaterial {
  const influence = influenceOf(altars)
  const material = new MeshStandardMaterial({ roughness: 0.96 })
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uGroundColor = { value: assets.groundColor }
    shader.uniforms.uGroundDetail = { value: assets.groundDetail }
    if (cover) {
      shader.uniforms.uCover = { value: cover.map }
      shader.uniforms.uGrass = { value: cover.grass }
    }
    shader.vertexShader = patch(shader.vertexShader, '#include <common>', `#include <common>
      ${cover ? '' : 'attribute vec4 cover; varying vec4 vCover;'}
      varying vec3 vPlace;
      varying vec3 vFacing;`)
    shader.vertexShader = patch(shader.vertexShader, '#include <begin_vertex>', `#include <begin_vertex>
      ${cover ? '' : 'vCover = cover;'}
      vPlace = position;
      vFacing = normal;`)
    shader.fragmentShader = patch(shader.fragmentShader, '#include <common>', `#include <common>
      uniform sampler2DArray uGroundColor;
      uniform sampler2DArray uGroundDetail;
      ${cover ? 'uniform sampler2D uCover; uniform sampler2D uGrass;' : 'varying vec4 vCover;'}
      varying vec3 vPlace;
      varying vec3 vFacing;
      ${NOISE}
      ${influence}
      vec4 groundCover;
      vec3 groundNormal;
      float groundHeight;
      float groundSheen;`)
    shader.fragmentShader = patch(shader.fragmentShader, '#include <map_fragment>', `
      {
        vec3 facing = normalize(vFacing);
        vec2 flat_ = vPlace.xz;
        // 急な岩肌は横から貼り、引き伸ばしを防ぐ
        bool alongX = abs(facing.z) > abs(facing.x);
        vec2 upright = vec2(alongX ? vPlace.x : vPlace.z, -vPlace.y);
        float steep = step(facing.y, 0.72);
        vec2 rock = mix(flat_, upright, steep);
        vec3 rockU = steep > 0.5 && !alongX ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
        vec3 rockV = steep > 0.5 ? vec3(0.0, -1.0, 0.0) : vec3(0.0, 0.0, 1.0);

        // 赤から順に、林の土、踏み固めた土、岩、石畳。残りが草地
        ${cover
          ? `vec2 ragged = vec2(softNoise(flat_ * 0.8), softNoise(flat_ * 0.8 + 17.0)) + vec2(softNoise(flat_ * 2.7 + 5.0), softNoise(flat_ * 2.7 + 31.0)) * 0.5 - 0.75;
        groundCover = texture2D(uCover, (flat_ + ragged * 1.3) / ${cover.size.toFixed(1)} + 0.5);`
          : 'groundCover = vCover;'}
        float weights[5];
        weights[0] = max(0.0, 1.0 - dot(groundCover, vec4(1.0)));
        weights[1] = groundCover.x; weights[2] = groundCover.y; weights[3] = groundCover.z; weights[4] = groundCover.w;
        float scales[5];
        scales[0] = 0.42; scales[1] = 0.36; scales[2] = 0.4; scales[3] = 0.2; scales[4] = 0.34;
        // 草の生える所は暗い緑褐色、道は乾いた土の色へ寄せる
        vec3 tints[5];
        tints[0] = vec3(0.40, 0.43, 0.26); tints[1] = vec3(0.52, 0.45, 0.33); tints[2] = vec3(0.62, 0.555, 0.46);
        tints[3] = vec3(0.74, 0.74, 0.74); tints[4] = vec3(0.86, 0.84, 0.80);
        // 離れるほど細部を弱め、同じ模様が碁盤の目に並んで見えるのを防ぐ
        float spread = length(vPlace.xz - cameraPosition.xz);
        float plain = smoothstep(9.0, 34.0, spread);
        vec3 color = vec3(0.0);
        vec3 bend = vec3(0.0);
        float height = 0.0;
        float total = 0.0;
        vec2 dx = dFdx(flat_);
        vec2 dy = dFdy(flat_);
        vec2 rockDx = dFdx(rock);
        vec2 rockDy = dFdy(rock);
        for (int i = 0; i < 5; i++) {
          if (weights[i] < 0.01) continue;
          bool isRock = i == 3;
          vec2 base = isRock ? rock : flat_;
          vec2 ddx = (isRock ? rockDx : dx) * scales[i];
          vec2 ddy = (isRock ? rockDy : dy) * scales[i];
          vec3 detail = textureGrad(uGroundDetail, vec3(base * scales[i], float(i)), ddx, ddy).xyz;
          vec3 near = textureGrad(uGroundColor, vec3(base * scales[i], float(i)), ddx, ddy).rgb;
          if (!isRock) {
            // 画像1枚に及ぶ大きなうねりと濃淡は、並べると碁盤の目に見える。粗い縮小画像を引いて取り除く
            float coarse = log2(float(textureSize(uGroundColor, 0).x)) - 3.0;
            vec3 swell = textureLod(uGroundDetail, vec3(base * scales[i], float(i)), coarse).xyz;
            vec3 tone = textureLod(uGroundColor, vec3(base * scales[i], float(i)), coarse).rgb;
            vec3 average = textureLod(uGroundColor, vec3(0.5, 0.5, float(i)), 20.0).rgb;
            detail = clamp(detail - swell + 0.5, 0.0, 1.0);
            near *= average / max(tone, vec3(0.02));
            detail = mix(detail, vec3(0.5), plain * 0.85);
          }
          float w = pow(weights[i] * (0.25 + detail.z), 3.5) + 0.00001;
          // 大きさの違う同じ模様を重ね、繰り返しを目立たなくする。岩は細かい模様で近くの粗さを補う
          float zoom = isRock ? 3.7 : 0.23;
          vec2 other = mat2(0.8, 0.6, -0.6, 0.8) * base * scales[i] * zoom;
          vec3 far = textureGrad(uGroundColor, vec3(other, float(i)), ddx * zoom, ddy * zoom).rgb;
          if (!isRock) near = mix(near, vec3(dot(far, vec3(0.333))) * vec3(1.06, 1.0, 0.92), plain * 0.8);
          color += tints[i] * near * mix(vec3(1.0), far / max(dot(far, vec3(0.333)), 0.02), 0.35) * mix(0.75, 1.25, smoothstep(0.05, 0.4, far.g)) * w;
          vec2 tilt = detail.xy * 2.0 - 1.0;
          if (isRock) {
            // 頂点の間隔より細かい岩の割れ目を、大きく引き伸ばした凹凸で補う
            vec2 broken = base * 0.031;
            vec3 slab = textureGrad(uGroundDetail, vec3(broken, 3.0), dFdx(broken), dFdy(broken)).xyz;
            tilt = tilt * 0.8 + (slab.xy * 2.0 - 1.0) * 1.7;
            color -= tints[i] * near * (1.0 - smoothstep(0.15, 0.6, slab.z)) * 0.55 * w;
          }
          bend += (isRock ? tilt.x * rockU - tilt.y * rockV : vec3(tilt.x, 0.0, -tilt.y)) * w;
          height += detail.z * w;
          total += w;
        }
        color /= total;
        groundHeight = height / total;
        float broad = softNoise(vPlace.xz * 0.07) * 0.6 + softNoise(vPlace.xz * 0.31) * 0.4;
        color *= mix(0.6, 1.1, broad) * mix(0.72, 1.08, groundHeight);
        // 緑を枯れた色へ寄せ、荒れた土地の印象にする
        float gray = dot(color, vec3(0.3, 0.6, 0.1));
        color = mix(vec3(gray) * vec3(1.06, 0.98, 0.82), color, 0.62);
        // 切り立った岩肌には、雨水の流れた縦の筋を付ける
        float streak = softNoise(upright * vec2(0.55, 0.07)) * 0.6 + softNoise(upright * vec2(1.7, 0.2) + 9.0) * 0.4;
        color *= mix(1.0, mix(0.42, 1.05, streak), steep);
        // 同じ模様の繰り返しを、大きなまだらと地層の帯で隠す
        float cliff = groundCover.z;
        float strata = softNoise(vec2(vPlace.y * 0.55 + softNoise(flat_ * 0.05) * 6.0, softNoise(flat_ * 0.03) * 3.0));
        float blotch = softNoise(upright * 0.11 + 3.0) * 0.6 + softNoise(flat_ * 0.043 + 9.0) * 0.4;
        color *= mix(1.0, mix(0.5, 1.12, strata * 0.45 + blotch * 0.55), cliff);
        color = mix(color, vec3(0.055, 0.066, 0.03), cliff * smoothstep(0.62, 0.85, facing.y + softNoise(flat_ * 0.6) * 0.3) * 0.7);
        float pale = lawInfluence(flat_ + broad * 9.0);
        float violet = chaosInfluence(flat_ + broad * 14.0);
        float light = dot(color, vec3(0.3, 0.6, 0.1));
        // 草を描かない遠くは、草に覆われた色へ寄せる。近くでも株の間を暗い草の色で埋める
        ${cover
          ? `vec4 sward = texture2D(uGrass, flat_ / ${cover.size.toFixed(1)} + 0.5);
        float tuft = softNoise(flat_ * 1.9) * 0.5 + softNoise(flat_ * 5.3 + 3.0) * 0.5;
        float covered = sward.a * mix(0.45, 0.95, smoothstep(16.0, ${WORLD.plants.viewDistance.toFixed(1)}, spread)) * (1.0 - steep);`
          : `vec4 sward = vec4(0.21, 0.23, 0.105, 0.0);
        float tuft = softNoise(flat_ * 0.9);
        float covered = 0.85 * (1.0 - groundCover.z) * (1.0 - steep);`}
        // 草むらは空を映さない。浅い角度で白く光るのを抑える
        groundSheen = 1.0 - covered;
        color = mix(color, sward.rgb * mix(0.09, 0.22, tuft), covered);
        color = mix(color, vec3(light) * vec3(1.32, 1.26, 1.12), pale * 0.6);
        color = mix(color, vec3(light) * vec3(0.62, 0.46, 0.72), violet * 0.75);
        diffuseColor.rgb = color * 0.95;
        groundNormal = normalize(facing + bend / total * 1.15);
      }`)
    shader.fragmentShader = patch(shader.fragmentShader, '#include <normal_fragment_maps>',
      'normal = normalize((viewMatrix * vec4(groundNormal, 0.0)).xyz);')
    shader.fragmentShader = patch(shader.fragmentShader, '#include <roughnessmap_fragment>', `
      float roughnessFactor = mix(0.62, 1.0, smoothstep(0.1, 0.55, groundHeight + (1.0 - groundCover.y) * 0.35));`)
    shader.fragmentShader = patch(shader.fragmentShader, '#include <lights_physical_fragment>', `#include <lights_physical_fragment>
      material.specularColor *= groundSheen;
      material.specularColorBlended *= groundSheen;
      material.specularF90 *= groundSheen * 0.6;`)
  }
  // 郡の広さと祭壇の位置をシェーダーに直接書き込むため、違えば別のプログラムにする
  material.customProgramCacheKey = () => `ground-${cover?.size ?? 0}-${influence}`
  return material
}

/** 法線を実際の面と変えた葉では、反射の式が破綻して白く光る。拡散光だけで照らす */
export function withoutSpecular (fragmentShader: string): string {
  return patch(fragmentShader, '#include <lights_physical_fragment>', `#include <lights_physical_fragment>
    material.specularColor = vec3(0.0);
    material.specularColorBlended = vec3(0.0);
    material.specularF90 = 0.0;`)
}

/** 根元の位置ごとにずれた、風の強まりと弱まり。立体の木と遠景の1枚絵で同じ揺れにする */
export const GUST_GLSL = `
  float gustAt (vec2 root, float time) {
    return sin(time * 1.1 + root.x * 0.21 + root.y * 0.17) * 0.6 + sin(time * 2.7 + root.x * 0.9) * 0.25;
  }`

export interface FoliageOptions {
  map: Texture
  normalMap?: Texture
  wind: IUniform<number>
  /** 揺れの大きさ (m) と、揺れ始める高さの範囲 */
  sway: number
  swayHeight: number
  alphaTest?: number
  color?: number
  /** 逆光で葉が透ける強さ */
  translucency?: number
  /** 根元を暗くし、切れ目を散らす高さ (m)。0 なら使わない */
  rootShade?: number
  vertexColors?: boolean
  /** この距離 (m) に向けて縮め、生え始めを目立たなくする。0 なら縮めない */
  fadeAt?: number
  /** 画像を縦に分けた数。株の位置ごとに違う段を使う */
  atlasRows?: number
}

/** 風に揺れ、逆光で透ける葉や草 */
export function createFoliageMaterial (options: FoliageOptions): MeshStandardMaterial {
  const { map, normalMap, wind, sway, swayHeight, alphaTest = 0.4, translucency = 0.6, rootShade = 0, fadeAt = 0, atlasRows = 1 } = options
  const material = new MeshStandardMaterial({
    map, normalMap: normalMap ?? null, alphaTest, alphaToCoverage: true, side: DoubleSide, roughness: 0.82,
    color: options.color ?? 0xffffff, vertexColors: options.vertexColors ?? false, envMapIntensity: 0.8
  })
  material.onBeforeCompile = (shader: Shader) => {
    shader.uniforms.uTime = wind
    shader.vertexShader = patch(shader.vertexShader, '#include <common>', `#include <common>
      uniform float uTime;
      varying float vTall;
      ${GUST_GLSL}`)
    shader.vertexShader = patch(shader.vertexShader, '#include <begin_vertex>', `#include <begin_vertex>
      vTall = position.y;
      #ifdef USE_INSTANCING
      {
        vec2 root = vec2(instanceMatrix[3][0], instanceMatrix[3][2]);
        float bendAmount = pow(clamp(position.y / ${swayHeight.toFixed(2)}, 0.0, 1.0), 1.6) * ${sway.toFixed(3)};
        float gust = gustAt(root, uTime);
        float flutter = sin(uTime * 5.3 + position.x * 3.0 + position.z * 4.0 + root.y) * 0.15;
        transformed.x += (gust + flutter) * bendAmount;
        transformed.z += (gust * 0.4 + flutter) * bendAmount;
        ${fadeAt > 0 ? `transformed *= smoothstep(${fadeAt.toFixed(1)}, ${(fadeAt * 0.78).toFixed(1)}, distance(cameraPosition.xz, root));` : ''}
        ${atlasRows > 1 ? `vMapUv.y = (vMapUv.y + floor(fract(sin(dot(floor(root * 50.0), vec2(12.99, 78.23))) * 437.58) * ${atlasRows.toFixed(1)})) / ${atlasRows.toFixed(1)};` : ''}
      }
      #endif`)
    shader.fragmentShader = patch(shader.fragmentShader, '#include <common>', '#include <common>\nvarying float vTall;')
    // 裏面でも法線を反転させず、葉の塊として滑らかに照らす
    shader.fragmentShader = patch(shader.fragmentShader, '#include <normal_fragment_begin>',
      ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', ''))
    shader.fragmentShader = withoutSpecular(shader.fragmentShader)
    if (rootShade > 0) {
      shader.fragmentShader = patch(shader.fragmentShader, '#include <map_fragment>', `#include <map_fragment>
        diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1))), diffuseColor.rgb, 0.72);
        diffuseColor.rgb *= mix(0.68, 1.0, smoothstep(0.0, ${rootShade.toFixed(2)}, vTall));
        // 板の下端が直線に見えないよう、葉の幅ほどの細かさで根元を欠けさせる
        float ragged = fract(sin(floor(vMapUv.x * 260.0) * 12.9898) * 43758.5453);
        diffuseColor.a *= smoothstep(ragged * ${(rootShade * 0.6).toFixed(3)}, ragged * ${(rootShade * 0.6).toFixed(3)} + 0.02, vTall);`)
    }
    shader.fragmentShader = patch(shader.fragmentShader, '#include <lights_fragment_end>', `#include <lights_fragment_end>
      #if NUM_DIR_LIGHTS > 0
      {
        float through = pow(clamp(dot(-geometryViewDir, directionalLights[0].direction), 0.0, 1.0), 3.0) + 0.18;
        float lit = 1.0;
        #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
          lit = getShadow(directionalShadowMap[0], directionalLightShadows[0].shadowMapSize, directionalLightShadows[0].shadowIntensity,
            directionalLightShadows[0].shadowBias, directionalLightShadows[0].shadowRadius, vDirectionalShadowCoord[0]);
        #endif
        reflectedLight.directDiffuse += diffuseColor.rgb * directionalLights[0].color * through * lit * ${(translucency * 0.32).toFixed(3)};
      }
      #endif`)
  }
  // 設定をシェーダーに直接書き込むため、設定が違えば別のプログラムにする
  material.customProgramCacheKey = () => ['foliage', sway, swayHeight, rootShade, translucency, fadeAt, atlasRows].join('-')
  return material
}
