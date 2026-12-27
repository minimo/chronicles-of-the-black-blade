import { Vector2, Vector4 } from 'three'
import { EXPRESSION, LIPS } from '../../data/expression'
import { faceOf } from '../../data/faces'
import type { PersonId } from '../../data/people'
import { moveToward, smoothstep } from '../core/math'
import type { VillagerPose } from './Villager'

/** 骨で動かす前に、下顎と下唇を下げ、話すときにわずかに眉を上げる */
export const JAW = `
  if (position.z > uFront) {
    vec2 p = position.xy - uLips.xy;
    float side = p.x / uLips.z;
    float seam = p.y - uLips.w * min(1.0, side * side);
    float jaw = (1.0 - smoothstep(-0.012, 0.004, seam)) * smoothstep(-0.098, -0.04, p.y);
    jaw *= 1.0 - smoothstep(0.65, 1.85, abs(side));
    float face = smoothstep(uFront, uFront + 0.018, position.z);
    float drop = uSpeech * jaw * face;
    transformed.y -= drop * 0.011;
    transformed.z -= drop * 0.003;
    transformed.y += face * uSpeech * 0.0025 * (1.0 - smoothstep(0.0, 0.029, abs(p.y - uBrow)));
    transformed.y -= uRelax * face * uLips.w * min(1.0, side * side)
        * (1.0 - smoothstep(0.75, 1.7, abs(side))) * (1.0 - smoothstep(0.0, 0.041, abs(p.y)));
  }`

/** 口の奥に赤みを残し、両端は唇に隠す。眠ると口角を戻し、見えていた歯を隠す */
export const LIP_COLOR = `
  if (vRest.z > uFront && (uSpeech > 0.0 || uRelax > 0.0)) {
    float side = (vRest.x - uLips.x) / uLips.z;
    float arc = min(1.0, side * side);
    float y = vRest.y - uLips.y - uLips.w * arc;
    float edge = (1.0 - smoothstep(0.75, 1.0, abs(side))) * smoothstep(uFront, uFront + 0.018, vRest.z);
    float gap = (1.0 - arc) * uSpeech * 0.0045;
    float inside = 1.0 - smoothstep(gap, gap + 0.0018, abs(y + 0.001));
    vec3 throat = mix(vec3(0.021, 0.005, 0.004), vec3(0.12, 0.024, 0.016), 1.0 - smoothstep(-0.006, 0.0, y));
    diffuseColor.rgb = mix(diffuseColor.rgb, throat, inside * edge * smoothstep(0.0, 0.28, uSpeech));
    float rest = edge * uRelax * (1.0 - smoothstep(0.008, 0.016, abs(y)));
    // 笑顔で歯を見せている人は、歯の上端も肌で覆う
    float smile = smoothstep(0.010, 0.014, uLips.w);
    float cover = edge * uRelax * smile * (1.0 - smoothstep(0.014, 0.023, abs(y - 0.006)));
    diffuseColor.rgb = mix(diffuseColor.rgb, uLidLower, cover);
    vec3 lip = uLidLower * vec3(0.83, 0.52, 0.59) * mix(0.27, 1.0, smoothstep(0.0, 0.002, abs(y)));
    diffuseColor.rgb = mix(diffuseColor.rgb, lip, rest);
  }`

/** 指骨のない商人型。柄に沿う軸を残し、指先を掌へ巻き込む */
export const GRIP = `
  if (abs(position.x) > 0.45 && position.y < 0.12) {
    float side = sign(position.x);
    vec3 p = position * vec3(side, 1.0, 1.0);
    vec3 center = vec3(0.578, 0.006, 0.082);
    vec3 axis = normalize(vec3(-0.117, 0.251, 0.961));
    vec3 finger = normalize(vec3(0.429, -0.903, 0.283));
    vec3 across = normalize(cross(axis, finger));
    vec3 d = p - center;
    float along = dot(d, finger);
    float width = dot(d, axis);
    float depth = dot(d, across);
    float bend = 23.0 * (along - 0.015);
    // 元の指先はすでに少し曲がっている。断面の厚みを保ったまま柄を囲む
    float thick = depth - mix(0.012, -0.045, smoothstep(0.075, 0.18, along));
    vec3 closed = center + width * axis +
        (0.044 + thick * 0.65) * (cos(bend) * across + sin(bend) * finger);
    // 親指は逆から抱え、ほかの指と一緒に巻き込まない
    float thumb = smoothstep(0.018, 0.037, width) * (1.0 - smoothstep(-0.034, -0.013, depth))
        * (1.0 - smoothstep(0.116, 0.128, along));
    vec3 opposed = center + axis * (width - 0.015) + finger * (along * 0.42 - 0.015) + across * (depth * 0.7);
    closed = mix(closed, opposed, thumb);
    float amount = (side > 0.0 ? uGrip.x : uGrip.y) * smoothstep(-0.055, 0.025, along);
    transformed = mix(transformed, closed * vec3(side, 1.0, 1.0), amount);
  }`

export class Expression {
  readonly speech = { value: 0 }
  readonly relax = { value: 0 }
  readonly grip = { value: new Vector2() }
  readonly lips: Vector4
  readonly brow: number
  private phase = 0
  private time = 0
  private blinkAt: number
  private readonly interval: number

  constructor (id: PersonId) {
    const [x, drop, half, curve] = LIPS[id]
    const [a, b] = faceOf(id).eyes
    this.lips = new Vector4(x / 1000, (a.at[1] + b.at[1]) / 2 - drop / 1000, half / 1000, curve / 1000)
    this.brow = drop / 1000 + 0.025
    const { first, spread } = EXPRESSION.blink
    this.interval = first + spread * (Object.keys(LIPS).indexOf(id) * 0.618 % 1)
    this.blinkAt = this.interval
  }

  /** 台詞の表示が止まる句読点と選択待ちでは口を閉じる。戻り値は瞬きの深さ */
  update (dt: number, { activity, tool, bedside }: VillagerPose, speaking: boolean, sleep: number): number {
    const { speech, blink, gripTime } = EXPRESSION
    this.relax.value = sleep
    const talking = speaking && !sleep
    this.phase = talking ? this.phase + dt * speech.rate * Math.PI * 2 : 0
    const open = talking ? (0.55 + 0.39 * Math.sin(this.phase)) * (0.86 + 0.14 * Math.cos(this.phase * 0.63)) : 0
    this.speech.value = moveToward(this.speech.value, open, dt / (open > this.speech.value ? speech.open : speech.close))
    const working = activity === 'till' || activity === 'chop' || activity === 'draw'
    const grip = this.grip.value
    grip.x = moveToward(grip.x, !bedside && (working || tool === 'basket' || tool === 'hay') ? 1 : 0, dt / gripTime)
    grip.y = moveToward(grip.y, !bedside && (working || tool === 'hoe' || tool === 'axe' || tool === 'hay' || tool === 'pail') ? 1 : 0, dt / gripTime)
    if (activity === 'sleep' || dt > 1) {
      this.time = 0
      this.blinkAt = this.interval
      return 0
    }
    this.time += dt
    const t = (this.time - this.blinkAt) / blink.duration
    if (t >= 1) this.blinkAt = this.time + this.interval + 0.6 * Math.sin(this.time * 2.3)
    return smoothstep(0, 0.38, t) * (1 - smoothstep(0.38, 1, t))
  }
}
