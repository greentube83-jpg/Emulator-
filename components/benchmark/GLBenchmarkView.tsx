import { Asset } from "expo-asset";
import { GLView, type ExpoWebGLRenderingContext } from "expo-gl";
import { useCallback, useEffect, useRef, useState } from "react";
import { Platform, StyleSheet, Text, View } from "react-native";

import type { BenchmarkStageId } from "@/lib/benchmark/metrics";

const AVATAR_STORAGE_PATH = "/manus-storage/public/async-images/MBeFtw3tOmyjsQabi4Lvu6/image-1.webp";
const API_ORIGIN = process.env.EXPO_PUBLIC_API_BASE_URL;
const AVATAR_TEXTURE_URI = API_ORIGIN ? new URL(AVATAR_STORAGE_PATH, API_ORIGIN).toString() : null;

type Props = {
  mode: BenchmarkStageId | null;
  onFrame: (timestampMs: number) => void;
  onRendererInfo: (renderer: string, version: string) => void;
};

type GLProgramInfo = {
  program: WebGLProgram;
  position: number;
  uv: number;
  time: WebGLUniformLocation | null;
  mode: WebGLUniformLocation | null;
  texture: WebGLUniformLocation | null;
  aspect: WebGLUniformLocation | null;
  rotation: WebGLUniformLocation | null;
};

const VERTEX_SHADER = `
attribute vec3 aPosition;
attribute vec2 aUv;
uniform float uTime;
uniform float uAspect;
uniform float uTouchRotation;
uniform int uMode;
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

const FRAGMENT_SHADER = `
precision highp float;
uniform float uTime;
uniform int uMode;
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
    float band = smoothstep(0.018, 0.0, abs(fract(uv.y * 7.0 - uTime * 0.34) - 0.5));
    complexity += band * 2.5;
  }
  float glow = 0.5 + 0.5 * sin(complexity * 0.24 + uTime * 0.7);
  vec3 base = mix(vec3(0.14, 0.28, 0.38), vec3(0.36, 0.70, 0.78), glow);
  float vignette = 1.0 - smoothstep(0.45, 0.9, length(uv - 0.5));
  gl_FragColor = vec4(base * vignette, 1.0);
}
`;

function compileShader(gl: ExpoWebGLRenderingContext, type: number, source: string) {
  const shader = gl.createShader(type);
  if (!shader) throw new Error("OpenGL could not allocate a shader");
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const message = gl.getShaderInfoLog(shader) || "Shader compilation failed";
    gl.deleteShader(shader);
    throw new Error(message);
  }
  return shader;
}

function createProgram(gl: ExpoWebGLRenderingContext): GLProgramInfo {
  const vertex = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
  const fragment = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
  const program = gl.createProgram();
  if (!program) throw new Error("OpenGL could not allocate a program");
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const message = gl.getProgramInfoLog(program) || "Shader link failed";
    gl.deleteProgram(program);
    throw new Error(message);
  }
  return {
    program,
    position: gl.getAttribLocation(program, "aPosition"),
    uv: gl.getAttribLocation(program, "aUv"),
    time: gl.getUniformLocation(program, "uTime"),
    mode: gl.getUniformLocation(program, "uMode"),
    texture: gl.getUniformLocation(program, "uTexture"),
    aspect: gl.getUniformLocation(program, "uAspect"),
    rotation: gl.getUniformLocation(program, "uTouchRotation"),
  };
}

function createQuad(gl: ExpoWebGLRenderingContext, info: GLProgramInfo) {
  const avatarVertices = new Float32Array([
    -0.61, -0.95, 0.0, 0.0, 1.0,
    0.61, -0.95, 0.0, 1.0, 1.0,
    -0.61, 0.95, 0.0, 0.0, 0.0,
    0.61, 0.95, 0.0, 1.0, 0.0,
  ]);
  const fillVertices = new Float32Array([
    -1.0, -1.0, 0.0, 0.0, 1.0,
    1.0, -1.0, 0.0, 1.0, 1.0,
    -1.0, 1.0, 0.0, 0.0, 0.0,
    1.0, 1.0, 0.0, 1.0, 0.0,
  ]);
  const buffer = gl.createBuffer();
  if (!buffer) throw new Error("OpenGL could not allocate a vertex buffer");
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, avatarVertices, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(info.position);
  gl.vertexAttribPointer(info.position, 3, gl.FLOAT, false, 20, 0);
  gl.enableVertexAttribArray(info.uv);
  gl.vertexAttribPointer(info.uv, 2, gl.FLOAT, false, 20, 12);
  return () => gl.bufferData(gl.ARRAY_BUFFER, fillVertices, gl.STATIC_DRAW);
}

async function loadAvatarTexture(gl: ExpoWebGLRenderingContext) {
  const texture = gl.createTexture();
  if (!texture) return null;
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([108, 139, 154, 255]));
  if (!AVATAR_TEXTURE_URI) return texture;
  try {
    const asset = Asset.fromURI(AVATAR_TEXTURE_URI);
    await asset.downloadAsync();
    if (asset.localUri) {
      gl.bindTexture(gl.TEXTURE_2D, texture);
      // Expo GL supports a localUri texture source; the SDK declaration omits that Expo extension.
      const localImage = { localUri: asset.localUri } as unknown as TexImageSource;
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, localImage);
    }
  } catch (error) {
    console.warn("FrameCheck avatar texture unavailable; using the procedural fallback.", error);
  }
  return texture;
}

export function GLBenchmarkView({ mode, onFrame, onRendererInfo }: Props) {
  const modeRef = useRef(mode);
  const onFrameRef = useRef(onFrame);
  const onInfoRef = useRef(onRendererInfo);
  const [webglError, setWebglError] = useState<string | null>(null);
  const loopTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const rebindFillRef = useRef<(() => void) | null>(null);
  const programRef = useRef<GLProgramInfo | null>(null);
  const textureRef = useRef<WebGLTexture | null>(null);
  const contextRef = useRef<ExpoWebGLRenderingContext | null>(null);
  const rotationRef = useRef(0);
  const lastTouchXRef = useRef<number | null>(null);

  useEffect(() => { modeRef.current = mode; }, [mode]);
  useEffect(() => { onFrameRef.current = onFrame; }, [onFrame]);
  useEffect(() => { onInfoRef.current = onRendererInfo; }, [onRendererInfo]);

  const drawFrame = useCallback((gl: ExpoWebGLRenderingContext, timestamp: number) => {
    const info = programRef.current;
    if (!info) return;
    const active = modeRef.current;
    const modeIndex = active === "gpu" ? 0 : active === "motion" ? 1 : 2;
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.clearColor(0.06, 0.10, 0.14, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(info.program);
    gl.uniform1f(info.time, timestamp * 0.001);
    gl.uniform1i(info.mode, modeIndex);
    gl.uniform1f(info.aspect, Math.max(1, gl.drawingBufferWidth / Math.max(1, gl.drawingBufferHeight)));
    gl.uniform1f(info.rotation, rotationRef.current);
    if (info.texture) gl.uniform1i(info.texture, 0);
    gl.activeTexture(gl.TEXTURE0);
    if (textureRef.current) gl.bindTexture(gl.TEXTURE_2D, textureRef.current);
    if (active === "gpu" || active === "motion") rebindFillRef.current?.();
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.flush();
    gl.endFrameEXP();
  }, []);

  const startLoop = useCallback((gl: ExpoWebGLRenderingContext) => {
    if (loopTimerRef.current != null) return;
    const tick = (timestamp: number) => {
      if (!modeRef.current) {
        drawFrame(gl, timestamp);
        return;
      }
      onFrameRef.current(timestamp);
      drawFrame(gl, timestamp);
    };
    // Expo GL's requestAnimationFrame can be suppressed by headless Android
    // emulator runners even though the GL context itself is valid. Keep the
    // render loop alive with a timer so the app-level sample report is useful;
    // native frame pacing is captured separately with adb gfxinfo in CI.
    tick(performance.now());
    loopTimerRef.current = setInterval(() => tick(performance.now()), 16);
  }, [drawFrame]);

  const onContextCreate = useCallback(async (gl: ExpoWebGLRenderingContext) => {
    contextRef.current = gl;
    try {
      const info = createProgram(gl);
      programRef.current = info;
      rebindFillRef.current = createQuad(gl, info);
      textureRef.current = await loadAvatarTexture(gl);
      const renderer = String(gl.getParameter(gl.RENDERER) ?? "Unknown renderer");
      const version = String(gl.getParameter(gl.VERSION) ?? "Unknown OpenGL version");
      onInfoRef.current(renderer, version);
      drawFrame(gl, performance.now());
      if (modeRef.current) startLoop(gl);
    } catch (error) {
      setWebglError(error instanceof Error ? error.message : "OpenGL initialization failed");
      console.error("FrameCheck GL setup failed", error);
    }
  }, [drawFrame, startLoop]);

  useEffect(() => {
    const gl = contextRef.current;
    if (!gl || !programRef.current) return;
    if (mode) startLoop(gl);
    else {
      if (loopTimerRef.current != null) clearInterval(loopTimerRef.current);
      loopTimerRef.current = null;
      drawFrame(gl, performance.now());
    }
  }, [mode, drawFrame, startLoop]);

  useEffect(() => () => {
    if (loopTimerRef.current != null) clearInterval(loopTimerRef.current);
    const gl = contextRef.current;
    if (gl) {
      if (textureRef.current) gl.deleteTexture(textureRef.current);
      if (programRef.current) gl.deleteProgram(programRef.current.program);
    }
  }, []);

  return (
    <View
      style={styles.root}
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      onResponderGrant={(event) => { lastTouchXRef.current = event.nativeEvent.pageX; }}
      onResponderMove={(event) => {
        const previousX = lastTouchXRef.current;
        const nextX = event.nativeEvent.pageX;
        if (previousX != null) rotationRef.current += (nextX - previousX) * 0.009;
        lastTouchXRef.current = nextX;
        const gl = contextRef.current;
        if (gl && !modeRef.current) drawFrame(gl, performance.now());
      }}
      onResponderRelease={() => { lastTouchXRef.current = null; }}
    >
      <GLView style={styles.gl} onContextCreate={onContextCreate} />
      {webglError ? (
        <View style={styles.errorPanel} pointerEvents="none">
          <Text style={styles.errorTitle}>Graphics context unavailable</Text>
          <Text style={styles.errorText}>{webglError}</Text>
        </View>
      ) : null}
      <View style={styles.hudTop} pointerEvents="none">
        <Text style={styles.kicker}>{mode ? "LIVE RENDER PASS" : "REFERENCE SCENE · DRAG TO ROTATE"}</Text>
        <View style={styles.liveDot} />
      </View>
      <View style={styles.hudBottom} pointerEvents="none">
        <Text style={styles.hudText}>{mode === "gpu" ? "FILL / SHADER" : mode === "motion" ? "MOTION / FRAME PACING" : mode === "avatar3d" ? "TEXTURE / PERSPECTIVE" : "OPENGL · REFERENCE"}</Text>
        <Text style={styles.hudText}>120 Hz TARGET</Text>
      </View>
      {Platform.OS === "web" ? <Text style={styles.webNote}>Web Preview · not a phone measurement</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { height: 248, overflow: "hidden", borderRadius: 22, backgroundColor: "#101923" },
  gl: { flex: 1 },
  hudTop: { position: "absolute", top: 14, left: 16, right: 16, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  kicker: { color: "#DCE8F0", fontSize: 9, letterSpacing: 1.5, fontWeight: "800" },
  liveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: "#7EE6C9" },
  hudBottom: { position: "absolute", bottom: 12, left: 14, right: 14, flexDirection: "row", justifyContent: "space-between" },
  hudText: { color: "#BCD0D8", fontSize: 8, fontWeight: "700", letterSpacing: 1.0 },
  webNote: { position: "absolute", right: 12, top: 34, color: "#97B6C3", fontSize: 9 },
  errorPanel: { position: "absolute", left: 10, right: 10, top: 64, padding: 12, borderRadius: 12, backgroundColor: "#18232C" },
  errorTitle: { color: "#FFFFFF", fontSize: 12, fontWeight: "700" },
  errorText: { color: "#C5D3D8", fontSize: 10, marginTop: 4 },
});
