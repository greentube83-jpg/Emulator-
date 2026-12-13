import type { BenchmarkStageId } from "./metrics";

// GLSL ES 1.00 defaults vertex ints to highp and fragment ints to mediump.
// Shared uniforms must have identical precision for WebGL and OpenGL ES linking.
export const VERTEX_SHADER = `
precision highp float;
attribute vec3 aPosition;
attribute vec2 aUv;
uniform float uTime;
uniform float uAspect;
uniform float uTouchRotation;
uniform mediump int uMode;
varying vec2 vUv;
void main() {
  vUv = aUv;
  vec3 p = aPosition;
  if (uMode == 2) {
    float angle = uTime * 0.38 + uTouchRotation;
    float x = p.x * cos(angle) + p.z * sin(angle);
    float z = -p.x * sin(angle) + p.z * cos(angle);
    float depth = 2.85 + z;
    gl_Position = vec4(x * 1.46 / uAspect, p.y * 1.7, z * 0.2, depth);
  } else {
    gl_Position = vec4(p.xy, 0.0, 1.0);
  }
}
`;

export const FRAGMENT_SHADER = `
precision highp float;
uniform float uTime;
uniform mediump int uMode;
uniform sampler2D uTexture;
varying vec2 vUv;
void main() {
  if (uMode == 2) {
    vec4 photo = texture2D(uTexture, vUv);
    float key = 0.88 + 0.12 * (1.0 - vUv.y);
    gl_FragColor = vec4(photo.rgb * key, photo.a);
    return;
  }
  vec2 uv = vUv;
  float complexity = 0.0;
  int count = uMode == 0 ? 8 : 4;
  for (int i = 0; i < 8; i++) {
    if (i < count) {
      float fi = float(i);
      vec2 q = uv + vec2(sin(uTime * 0.63 + fi) * 0.003, cos(uTime * 0.31 + fi * 1.9) * 0.003);
      complexity += sin(dot(q, q) * (18.0 + fi) + uTime * (1.4 + fi * 0.025));
    }
  }
  if (uMode == 1) {
    float band = 1.0 - smoothstep(0.0, 0.018, abs(fract(uv.y * 7.0 - uTime * 0.34) - 0.5));
    complexity += band * 2.5;
  }
  float glow = 0.5 + 0.5 * sin(complexity * 0.24 + uTime * 0.7);
  vec3 base = mix(vec3(0.14, 0.28, 0.38), vec3(0.36, 0.70, 0.78), glow);
  float vignette = 1.0 - smoothstep(0.45, 0.9, length(uv - 0.5));
  gl_FragColor = vec4(base * vignette, 1.0);
}
`;

export const AVATAR_VERTICES = new Float32Array([
  -0.61, -0.95, 0, 0, 0,
  0.61, -0.95, 0, 1, 0,
  -0.61, 0.95, 0, 0, 1,
  0.61, 0.95, 0, 1, 1,
]);

export const FILL_VERTICES = new Float32Array([
  -1, -1, 0, 0, 0,
  1, -1, 0, 1, 0,
  -1, 1, 0, 0, 1,
  1, 1, 0, 1, 1,
]);

export function geometryForMode(mode: BenchmarkStageId | null): "avatar" | "fill" {
  return mode === "gpu" || mode === "motion" ? "fill" : "avatar";
}

export const AVATAR_TEXTURE_SIZE = 64;

function insideEllipse(x: number, y: number, cx: number, cy: number, rx: number, ry: number) {
  return ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
}

/** A bundled, deterministic avatar so the 3D pass also works offline. */
export function createAvatarPixels(): Uint8Array {
  const pixels = new Uint8Array(AVATAR_TEXTURE_SIZE * AVATAR_TEXTURE_SIZE * 4);
  for (let row = 0; row < AVATAR_TEXTURE_SIZE; row++) {
    const y = AVATAR_TEXTURE_SIZE - 1 - row;
    for (let x = 0; x < AVATAR_TEXTURE_SIZE; x++) {
      const index = (row * AVATAR_TEXTURE_SIZE + x) * 4;
      const wave = Math.round(5 * Math.sin(x * 0.19) + 4 * Math.cos(y * 0.14));
      let color = [17 + wave, 33 + wave, 48 + wave, 255];
      if (insideEllipse(x, y, 32, 54, 23, 15)) color = [33, 82, 98, 255];
      if (insideEllipse(x, y, 32, 51, 17, 11)) color = [57, 126, 141, 255];
      if (x >= 26 && x <= 37 && y >= 35 && y <= 47) color = [93, 157, 163, 255];
      if (insideEllipse(x, y, 32, 25, 19, 20)) color = [40, 97, 115, 255];
      if (insideEllipse(x, y, 32, 23, 16, 17)) color = [92, 192, 192, 255];
      if (insideEllipse(x, y, 32, 23, 13, 13)) color = [20, 48, 64, 255];
      if (insideEllipse(x, y, 26, 22, 3, 4) || insideEllipse(x, y, 38, 22, 3, 4)) color = [137, 245, 211, 255];
      if (x >= 28 && x <= 35 && y >= 29 && y <= 30) color = [90, 190, 191, 255];
      if (x >= 29 && x <= 34 && y >= 8 && y <= 11) color = [137, 245, 211, 255];
      pixels.set(color, index);
    }
  }
  return pixels;
}
