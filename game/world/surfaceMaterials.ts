import {
  Color, DoubleSide, MeshStandardMaterial, ShaderChunk, Vector2, type IUniform, type Texture, type WebGLProgramParametersWithUniforms
} from 'three'
import { PALETTE } from '../../data/rendering'
import type { GameAssets, Surface } from '../rendering/AssetLibrary'
import { SUN_DIRECTION } from '../rendering/atmosphere'
import { PACKED_NORMAL, patch } from '../rendering/shaderPatch'

type Shader = WebGLProgramParametersWithUniforms

const NOISE = `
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

/** 5種類の地面を、高さの差で噛み合わせて混ぜる */
export function createGroundMaterial (assets: GameAssets): MeshStandardMaterial {
  const material = new MeshStandardMaterial({ roughness: 0.96 })
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uGroundColor = { value: assets.groundColor }
    shader.uniforms.uGroundDetail = { value: assets.groundDetail }
    shader.vertexShader = patch(shader.vertexShader, '#include <common>', `#include <common>
      attribute vec4 layers;
      attribute float paving;
      varying vec4 vLayers;
      varying float vPaving;
      varying vec3 vPlace;
      varying vec3 vFacing;`)
    shader.vertexShader = patch(shader.vertexShader, '#include <begin_vertex>', `#include <begin_vertex>
      vLayers = layers;
      vPaving = paving;
      vPlace = position;
      vFacing = normal;`)
    shader.fragmentShader = patch(shader.fragmentShader, '#include <common>', `#include <common>
      uniform sampler2DArray uGroundColor;
      uniform sampler2DArray uGroundDetail;
      varying vec4 vLayers;
      varying float vPaving;
      varying vec3 vPlace;
      varying vec3 vFacing;
      ${NOISE}
      vec3 groundNormal;
      float groundHeight;`)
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

        float weights[5];
        weights[0] = vLayers.x; weights[1] = vLayers.y; weights[2] = vLayers.z; weights[3] = vLayers.w; weights[4] = vPaving;
        float scales[5];
        scales[0] = 0.42; scales[1] = 0.36; scales[2] = 0.4; scales[3] = 0.2; scales[4] = 0.34;
        // 草の生える所は暗い緑褐色、道は乾いた土の色へ寄せる
        vec3 tints[5];
        tints[0] = vec3(0.40, 0.43, 0.26); tints[1] = vec3(0.52, 0.45, 0.33); tints[2] = vec3(0.80, 0.72, 0.62);
        tints[3] = vec3(0.92, 0.92, 0.90); tints[4] = vec3(0.86, 0.84, 0.80);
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
          float w = pow(weights[i] * (0.25 + detail.z), 3.5) + 0.00001;
          vec3 near = textureGrad(uGroundColor, vec3(base * scales[i], float(i)), ddx, ddy).rgb;
          // 大きさの違う同じ模様を重ね、繰り返しを目立たなくする。岩は細かい模様で近くの粗さを補う
          float zoom = isRock ? 3.7 : 0.23;
          vec2 other = mat2(0.8, 0.6, -0.6, 0.8) * base * scales[i] * zoom;
          vec3 far = textureGrad(uGroundColor, vec3(other, float(i)), ddx * zoom, ddy * zoom).rgb;
          color += tints[i] * near * mix(vec3(1.0), far / max(dot(far, vec3(0.333)), 0.02), 0.35) * mix(0.75, 1.25, smoothstep(0.05, 0.4, far.g)) * w;
          vec2 tilt = detail.xy * 2.0 - 1.0;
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
        diffuseColor.rgb = color * 0.95;
        groundNormal = normalize(facing + bend / total * 1.15);
      }`)
    shader.fragmentShader = patch(shader.fragmentShader, '#include <normal_fragment_maps>',
      'normal = normalize((viewMatrix * vec4(groundNormal, 0.0)).xyz);')
    shader.fragmentShader = patch(shader.fragmentShader, '#include <roughnessmap_fragment>', `
      float roughnessFactor = mix(0.62, 1.0, smoothstep(0.1, 0.55, groundHeight + (1.0 - vLayers.z) * 0.35));`)
  }
  return material
}

/** 法線を実際の面と変えた葉では、反射の式が破綻して白く光る。拡散光だけで照らす */
export function withoutSpecular (fragmentShader: string): string {
  return patch(fragmentShader, '#include <lights_physical_fragment>', `#include <lights_physical_fragment>
    material.specularColor = vec3(0.0);
    material.specularColorBlended = vec3(0.0);
    material.specularF90 = 0.0;`)
}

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
}

/** 風に揺れ、逆光で透ける葉や草 */
export function createFoliageMaterial (options: FoliageOptions): MeshStandardMaterial {
  const { map, normalMap, wind, sway, swayHeight, alphaTest = 0.4, translucency = 0.6, rootShade = 0 } = options
  const material = new MeshStandardMaterial({
    map, normalMap: normalMap ?? null, alphaTest, alphaToCoverage: true, side: DoubleSide, roughness: 0.82,
    color: options.color ?? 0xffffff, vertexColors: options.vertexColors ?? false, envMapIntensity: 0.8
  })
  material.onBeforeCompile = (shader: Shader) => {
    shader.uniforms.uTime = wind
    shader.vertexShader = patch(shader.vertexShader, '#include <common>', `#include <common>
      uniform float uTime;
      varying float vTall;`)
    shader.vertexShader = patch(shader.vertexShader, '#include <begin_vertex>', `#include <begin_vertex>
      vTall = position.y;
      #ifdef USE_INSTANCING
      {
        vec2 root = vec2(instanceMatrix[3][0], instanceMatrix[3][2]);
        float bendAmount = pow(clamp(position.y / ${swayHeight.toFixed(2)}, 0.0, 1.0), 1.6) * ${sway.toFixed(3)};
        float gust = sin(uTime * 1.1 + root.x * 0.21 + root.y * 0.17) * 0.6 + sin(uTime * 2.7 + root.x * 0.9) * 0.25;
        float flutter = sin(uTime * 5.3 + position.x * 3.0 + position.z * 4.0 + root.y) * 0.15;
        transformed.x += (gust + flutter) * bendAmount;
        transformed.z += (gust * 0.4 + flutter) * bendAmount;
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
        vec3 sunView = normalize((viewMatrix * vec4(${SUN_DIRECTION.x.toFixed(4)}, ${SUN_DIRECTION.y.toFixed(4)}, ${SUN_DIRECTION.z.toFixed(4)}, 0.0)).xyz);
        float through = pow(clamp(dot(-geometryViewDir, sunView), 0.0, 1.0), 3.0) + 0.18;
        float lit = 1.0;
        #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
          lit = getShadow(directionalShadowMap[0], directionalLightShadows[0].shadowMapSize, directionalLightShadows[0].shadowIntensity,
            directionalLightShadows[0].shadowBias, directionalLightShadows[0].shadowRadius, vDirectionalShadowCoord[0]);
        #endif
        reflectedLight.directDiffuse += diffuseColor.rgb * directionalLights[0].color * through * lit * ${(translucency * 0.32).toFixed(3)};
      }
      #endif`)
  }
  return material
}
