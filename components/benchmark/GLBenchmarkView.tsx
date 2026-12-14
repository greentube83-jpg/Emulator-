import { GLView, type ExpoWebGLRenderingContext } from "expo-gl";
import { Component, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Platform, StyleSheet, Text, View } from "react-native";

import type { BenchmarkStageId } from "@/lib/benchmark/metrics";
import {
  AVATAR_TEXTURE_SIZE,
  AVATAR_VERTICES,
  FILL_VERTICES,
  FRAGMENT_SHADER,
  VERTEX_SHADER,
  createAvatarPixels,
  geometryForMode,
} from "@/lib/benchmark/graphics";

type Props = {
  mode: BenchmarkStageId | null;
  onFrame: (timestampMs: number) => void;
  onRendererInfo: (renderer: string, version: string) => void;
  onError: (message: string) => void;
};

class GraphicsBoundary extends Component<{ children: ReactNode; onError: (message: string) => void }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error) {
    this.props.onError(error.message);
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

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
  const buffer = gl.createBuffer();
  if (!buffer) throw new Error("OpenGL could not allocate a vertex buffer");
  let current: "avatar" | "fill" | null = null;
  const setGeometry = (geometry: "avatar" | "fill") => {
    if (current === geometry) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, geometry === "avatar" ? AVATAR_VERTICES : FILL_VERTICES, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(info.position);
    gl.vertexAttribPointer(info.position, 3, gl.FLOAT, false, 20, 0);
    gl.enableVertexAttribArray(info.uv);
    gl.vertexAttribPointer(info.uv, 2, gl.FLOAT, false, 20, 12);
    current = geometry;
  };
  setGeometry("avatar");
  return { buffer, setGeometry };
}

function createAvatarTexture(gl: ExpoWebGLRenderingContext) {
  const texture = gl.createTexture();
  if (!texture) throw new Error("OpenGL could not allocate a texture");
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, AVATAR_TEXTURE_SIZE, AVATAR_TEXTURE_SIZE, 0, gl.RGBA, gl.UNSIGNED_BYTE, createAvatarPixels());
  return texture;
}

export function GLBenchmarkView({ mode, onFrame, onRendererInfo, onError }: Props) {
  const modeRef = useRef(mode);
  const onFrameRef = useRef(onFrame);
  const onInfoRef = useRef(onRendererInfo);
  const onErrorRef = useRef(onError);
  const [webglError, setWebglError] = useState<string | null>(null);
  const frameRef = useRef<number | null>(null);
  const geometryRef = useRef<ReturnType<typeof createQuad> | null>(null);
  const programRef = useRef<GLProgramInfo | null>(null);
  const textureRef = useRef<WebGLTexture | null>(null);
  const contextRef = useRef<ExpoWebGLRenderingContext | null>(null);
  const failedRef = useRef(false);
  const rotationRef = useRef(0);
  const lastTouchXRef = useRef<number | null>(null);

  useEffect(() => { modeRef.current = mode; }, [mode]);
  useEffect(() => { onFrameRef.current = onFrame; }, [onFrame]);
  useEffect(() => { onInfoRef.current = onRendererInfo; }, [onRendererInfo]);
  useEffect(() => { onErrorRef.current = onError; }, [onError]);

  const reportError = useCallback((error: unknown) => {
    if (failedRef.current) return;
    failedRef.current = true;
    if (frameRef.current != null) cancelAnimationFrame(frameRef.current);
    frameRef.current = null;
    const message = error instanceof Error ? error.message : "OpenGL initialization failed";
    setWebglError(message);
    onErrorRef.current(message);
    console.error("FrameCheck GL failed", error);
  }, []);

  const drawFrame = useCallback((gl: ExpoWebGLRenderingContext, timestamp: number) => {
    const info = programRef.current;
    if (!info || failedRef.current) return false;
    const active = modeRef.current;
    try {
      const modeIndex = active === "gpu" ? 0 : active === "motion" ? 1 : 2;
      gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
      gl.clearColor(0.06, 0.10, 0.14, 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.useProgram(info.program);
      gl.uniform1f(info.time, timestamp * 0.001);
      gl.uniform1i(info.mode, modeIndex);
      gl.uniform1f(info.aspect, Math.max(1, gl.drawingBufferWidth / Math.max(1, gl.drawingBufferHeight)));
      gl.uniform1f(info.rotation, rotationRef.current);
      if (info.texture !== null) gl.uniform1i(info.texture, 0);
      gl.activeTexture(gl.TEXTURE0);
      if (textureRef.current) gl.bindTexture(gl.TEXTURE_2D, textureRef.current);
      geometryRef.current?.setGeometry(geometryForMode(active));
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.flush();
      gl.endFrameEXP();
      return true;
    } catch (error) {
      reportError(error);
      return false;
    }
  }, [reportError]);

  const startLoop = useCallback((gl: ExpoWebGLRenderingContext) => {
    if (frameRef.current != null || failedRef.current) return;
    const tick = (timestamp: number) => {
      frameRef.current = null;
      if (!modeRef.current) {
        drawFrame(gl, timestamp);
        return;
      }
      if (drawFrame(gl, timestamp)) {
        onFrameRef.current(timestamp);
        frameRef.current = requestAnimationFrame(tick);
      }
    };
    frameRef.current = requestAnimationFrame(tick);
  }, [drawFrame]);

  const onContextCreate = useCallback((gl: ExpoWebGLRenderingContext) => {
    contextRef.current = gl;
    try {
      const info = createProgram(gl);
      programRef.current = info;
      geometryRef.current = createQuad(gl, info);
      textureRef.current = createAvatarTexture(gl);
      const renderer = String(gl.getParameter(gl.RENDERER) ?? "Unknown renderer");
      const version = String(gl.getParameter(gl.VERSION) ?? "Unknown OpenGL version");
      onInfoRef.current(renderer, version);
      drawFrame(gl, performance.now());
      if (modeRef.current) startLoop(gl);
    } catch (error) {
      reportError(error);
    }
  }, [drawFrame, reportError, startLoop]);

  useEffect(() => {
    const gl = contextRef.current;
    if (!gl || !programRef.current || failedRef.current) return;
    if (mode) startLoop(gl);
    else {
      if (frameRef.current != null) cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
      drawFrame(gl, performance.now());
    }
  }, [mode, drawFrame, startLoop]);

  useEffect(() => () => {
    if (frameRef.current != null) cancelAnimationFrame(frameRef.current);
    const gl = contextRef.current;
    if (gl) {
      if (textureRef.current) gl.deleteTexture(textureRef.current);
      if (geometryRef.current) gl.deleteBuffer(geometryRef.current.buffer);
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
      <GraphicsBoundary onError={(message) => reportError(new Error(message))}>
        <GLView
          style={styles.gl}
          onContextCreate={onContextCreate}
          {...(Platform.OS === "web" ? { onContextLost: () => reportError(new Error("The graphics context was lost; restart the benchmark.")) } : {})}
        />
      </GraphicsBoundary>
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
