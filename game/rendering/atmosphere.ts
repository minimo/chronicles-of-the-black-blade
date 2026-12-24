import { Color, ShaderChunk, Vector3 } from 'three'
import { RENDERING } from '../../data/rendering'
import { patch } from './shaderPatch'

const float = (value: number) => value.toFixed(6)
const vector = (value: Vector3) => `vec3(${float(value.x)}, ${float(value.y)}, ${float(value.z)})`
const color = (hex: number) => {
  const { r, g, b } = new Color(hex)
  return `vec3(${float(r)}, ${float(g)}, ${float(b)})`
}

export const SUN_DIRECTION: Readonly<Vector3> = new Vector3().copy(RENDERING.sun.direction as Vector3).normalize()

/** 高さで薄まり、太陽の方角で色づく霧。標準の材質と空の両方が使う */
export const ATMOSPHERE_GLSL = `
  const vec3 SUN_DIRECTION = ${vector(SUN_DIRECTION as Vector3)};
  const vec3 SUN_COLOR = ${color(RENDERING.sun.color)};
  vec3 atmosphereColor (vec3 direction) {
    float sun = max(dot(direction, SUN_DIRECTION), 0.0);
    return mix(${color(RENDERING.fog.color)}, ${color(RENDERING.fog.sunColor)}, pow(sun, 6.0) * 0.4 + sun * 0.08);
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
      uniform vec3 fogColor;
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
