import { Color, ShaderChunk, ShaderLib, Vector3 } from 'three'
import { RENDERING } from '../../data/rendering'
import { patch } from './shaderPatch'

const float = (value: number) => value.toFixed(6)

/** 光の来る方向と、その側の霧の色。時刻に合わせて書き換えると、すべての材質に伝わる */
export interface Atmosphere {
  /** 霧が明るむ方向 */
  glowDirection: { x: number, y: number, z: number }
  glowColor: { x: number, y: number, z: number }
  /** 自分で光らず、日差しの計算もしない煙や土煙の明るさ */
  shade: { value: number }
}

const { x, y, z } = new Vector3().copy(RENDERING.sun.direction as Vector3).normalize()
const { r, g, b } = new Color(RENDERING.fog.sunColor)
/**
 * three.js は材質ごとに uniform の値を複製するが、Vector3 や Color でない、ただの物はそのまま共有する。
 * それを使い、1か所の書き換えで全体を変える
 */
export const ATMOSPHERE: Atmosphere = { glowDirection: { x, y, z }, glowColor: { x: r, y: g, z: b }, shade: { value: 1 } }
export const ATMOSPHERE_UNIFORMS = { uGlowDirection: { value: ATMOSPHERE.glowDirection }, uGlowColor: { value: ATMOSPHERE.glowColor } }

/** 高さで薄まり、光の来る方角で色づく霧。標準の材質と空の両方が使う */
export const ATMOSPHERE_GLSL = `
  uniform vec3 fogColor;
  uniform vec3 uGlowDirection;
  uniform vec3 uGlowColor;
  vec3 atmosphereColor (vec3 direction) {
    float toward = max(dot(direction, uGlowDirection), 0.0);
    return mix(fogColor, uGlowColor, pow(toward, 6.0) * 0.4 + toward * 0.08);
  }
  float atmosphereAmount (vec3 offset, float eyeHeight) {
    float travel = length(offset);
    float slope = ${float(RENDERING.fog.falloff)} * offset.y;
    float spread = abs(slope) > 0.0001 ? (1.0 - exp(-slope)) / slope : 1.0;
    float start = ${float(RENDERING.fog.density)} * exp(-${float(RENDERING.fog.falloff)} * max(eyeHeight - ${float(RENDERING.fog.base)}, 0.0));
    return 1.0 - exp(-start * spread * travel);
  }`

const POINT_LIGHT = 'getPointLightInfo( pointLight, geometryPosition, directLight );'
let isInstalled = false

/** three.js 標準の霧と点光源の計算を差し替える。材質の生成より前に呼ぶ */
export function installAtmosphere (): void {
  if (isInstalled) return
  isInstalled = true
  for (const { uniforms } of Object.values(ShaderLib)) if ('fogColor' in uniforms) Object.assign(uniforms, ATMOSPHERE_UNIFORMS)
  // 松明の光が届かない所では、反射の計算をまるごと省く
  const [before, after] = ShaderChunk.lights_fragment_begin.split(POINT_LIGHT) as [string, string]
  ShaderChunk.lights_fragment_begin = before + POINT_LIGHT + patch(
    after, 'RE_Direct( directLight,', 'if ( directLight.visible ) RE_Direct( directLight,'
  )
  ShaderChunk.fog_pars_vertex = `
    #ifdef USE_FOG
      varying vec3 vFogOffset;
    #endif`
  ShaderChunk.fog_vertex = `
    #ifdef USE_FOG
      vFogOffset = mvPosition.xyz * mat3(viewMatrix);
    #endif`
  ShaderChunk.fog_pars_fragment = `
    #ifdef USE_FOG
      varying vec3 vFogOffset;
      ${ATMOSPHERE_GLSL}
    #endif`
  ShaderChunk.fog_fragment = `
    #ifdef USE_FOG
      gl_FragColor.rgb = mix(
        gl_FragColor.rgb, atmosphereColor(normalize(vFogOffset)), atmosphereAmount(vFogOffset, cameraPosition.y)
      );
    #endif`
}
