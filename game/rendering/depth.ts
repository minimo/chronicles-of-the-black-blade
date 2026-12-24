/** 奥行きの画像から、カメラからの距離 (m) と、カメラから見た位置を求める */
export const DEPTH_GLSL = `
  uniform sampler2D tDepth;
  uniform vec2 uClip;
  uniform vec2 uTangent;
  float viewDepth (vec2 uv) {
    float z = texture2D(tDepth, uv).r * 2.0 - 1.0;
    return 2.0 * uClip.x * uClip.y / (uClip.y + uClip.x - z * (uClip.y - uClip.x));
  }
  vec3 viewPosition (vec2 uv) {
    float depth = viewDepth(uv);
    return vec3((uv * 2.0 - 1.0) * uTangent * depth, -depth);
  }`
