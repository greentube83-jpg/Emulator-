import { describe, expect, it } from "vitest";

import {
  AVATAR_TEXTURE_SIZE,
  AVATAR_VERTICES,
  FILL_VERTICES,
  FRAGMENT_SHADER,
  VERTEX_SHADER,
  createAvatarPixels,
  geometryForMode,
} from "../lib/benchmark/graphics";

function precision(shader: string, name: string) {
  return shader.match(new RegExp(`uniform\\s+(lowp|mediump|highp)?\\s*int\\s+${name}\\b`))?.[1] ?? "default";
}

describe("benchmark graphics", () => {
  it("declares matching shared integer precision for WebGL and GLES", () => {
    expect(precision(VERTEX_SHADER, "uMode")).toBe("mediump");
    expect(precision(FRAGMENT_SHADER, "uMode")).toBe(precision(VERTEX_SHADER, "uMode"));
  });

  it("uses ascending smoothstep edges on GLES drivers", () => {
    expect(FRAGMENT_SHADER).toContain("1.0 - smoothstep(0.0, 0.018,");
    expect(FRAGMENT_SHADER).not.toContain("smoothstep(0.018, 0.0,");
  });

  it("switches back to avatar geometry after full-screen stages", () => {
    expect(geometryForMode("gpu")).toBe("fill");
    expect(geometryForMode("motion")).toBe("fill");
    expect(geometryForMode("avatar3d")).toBe("avatar");
    expect(geometryForMode(null)).toBe("avatar");
    expect(AVATAR_VERTICES.length).toBe(20);
    expect(FILL_VERTICES.length).toBe(20);
    expect(AVATAR_VERTICES[0]).toBeGreaterThan(FILL_VERTICES[0]);
    expect(AVATAR_VERTICES[4]).toBe(0);
    expect(AVATAR_VERTICES[19]).toBe(1);
  });

  it("produces an opaque deterministic offline avatar texture", () => {
    const pixels = createAvatarPixels();
    expect(pixels).toHaveLength(AVATAR_TEXTURE_SIZE * AVATAR_TEXTURE_SIZE * 4);
    expect(pixels).toEqual(createAvatarPixels());
    expect(new Set(pixels.filter((_, index) => index % 4 === 3))).toEqual(new Set([255]));
    expect(new Set(pixels.filter((_, index) => index % 4 === 0)).size).toBeGreaterThan(8);
  });
});
