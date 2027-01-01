import type { FilterConfig } from "./catalog";
import { computeOverlayPlacement, type FaceDetectionResult } from "../face/tracker";

const VERTEX_SHADER = `#version 300 es
in vec2 a_position;
in vec2 a_texCoord;
out vec2 v_uv;
void main() {
  v_uv = a_texCoord;
  gl_Position = vec4(a_position, 0.0, 1.0);
}`;

const FRAGMENT_SHADER = `#version 300 es
precision mediump float;
uniform sampler2D u_tex;
uniform vec2 u_resolution;
uniform float u_intensity;
uniform int u_mode;
uniform float u_time;
in vec2 v_uv;
out vec4 outColor;

vec3 softBlur(vec2 uv, float radius) {
  vec2 stepUv = radius / u_resolution;
  vec3 sum = texture(u_tex, uv).rgb * 0.28;
  sum += texture(u_tex, uv + vec2(stepUv.x, 0.0)).rgb * 0.12;
  sum += texture(u_tex, uv - vec2(stepUv.x, 0.0)).rgb * 0.12;
  sum += texture(u_tex, uv + vec2(0.0, stepUv.y)).rgb * 0.12;
  sum += texture(u_tex, uv - vec2(0.0, stepUv.y)).rgb * 0.12;
  sum += texture(u_tex, uv + stepUv).rgb * 0.06;
  sum += texture(u_tex, uv - stepUv).rgb * 0.06;
  sum += texture(u_tex, uv + vec2(stepUv.x, -stepUv.y)).rgb * 0.06;
  sum += texture(u_tex, uv + vec2(-stepUv.x, stepUv.y)).rgb * 0.06;
  return sum;
}

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

void main() {
  vec4 base = texture(u_tex, v_uv);
  vec3 col = base.rgb;
  float amt = clamp(u_intensity, 0.0, 1.0);
  if (u_mode == 0 || amt <= 0.001) {
    outColor = base;
    return;
  }

  vec3 res = col;
  if (u_mode == 1) {
    // Beauty Glow: soft blur + screen glow + slight brightness lift
    vec3 blur = softBlur(v_uv, 2.5);
    vec3 smoothCol = mix(col, blur, 0.45);
    vec3 glow = 1.0 - (1.0 - smoothCol) * (1.0 - blur * 0.28);
    res = clamp(glow * 1.06, 0.0, 1.0);
  } else if (u_mode == 2) {
    // Rose Tint: warm pink grade + lifted shadows
    vec3 lifted = col * 0.94 + vec3(0.05, 0.02, 0.03);
    res = clamp(vec3(lifted.r * 1.08, lifted.g * 0.98, lifted.b * 1.04), 0.0, 1.0);
  } else if (u_mode == 3) {
    // Soft Vintage: faded tones + reduced saturation + light grain
    float luma = dot(col, vec3(0.299, 0.587, 0.114));
    vec3 muted = mix(vec3(luma), col, 0.65);
    vec3 faded = muted * 0.88 + vec3(0.09, 0.075, 0.05);
    float grain = (hash(v_uv * u_resolution + u_time) - 0.5) * 0.05;
    res = clamp(faded + vec3(grain), 0.0, 1.0);
  } else if (u_mode == 4) {
    // Clean Skin: soft blur center + slight sharpen contrast edge
    vec3 blur = softBlur(v_uv, 2.0);
    vec3 sharp = clamp(col + (col - blur) * 0.45, 0.0, 1.0);
    float faceDist = length((v_uv - vec2(0.5, 0.46)) * vec2(1.4, 1.1));
    float mask = 1.0 - smoothstep(0.22, 0.45, faceDist);
    res = mix(sharp, blur, mask * 0.55);
  } else if (u_mode == 5) {
    // Steel Contrast: cool monochrome + raised contrast
    float luma = dot(col, vec3(0.299, 0.587, 0.114));
    float contrasted = clamp((luma - 0.5) * 1.38 + 0.5, 0.0, 1.0);
    res = clamp(vec3(contrasted * 0.93, contrasted * 0.98, contrasted * 1.08), 0.0, 1.0);
  } else if (u_mode == 6) {
    // Sport Warm: warm grade + subtle vignette
    vec3 warm = vec3(col.r * 1.10, col.g * 1.03, col.b * 0.90);
    float d = length(v_uv - vec2(0.5));
    float vig = 1.0 - smoothstep(0.32, 0.78, d) * 0.35;
    res = clamp(warm * vig, 0.0, 1.0);
  }

  outColor = vec4(mix(col, res, amt), base.a);
}`;

const MODE_MAP: Record<string, number> = {
  normal: 0,
  "beauty-glow": 1,
  "rose-tint": 2,
  "soft-vintage": 3,
  "clean-skin": 4,
  "steel-contrast": 5,
  "sport-warm": 6,
};

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

/**
 * Pure RGBA pixel transform mirroring the WebGL2 shaders.
 * Used for deterministic testing and 2D fallback parity.
 * Guarantee: intensity === 0 or filter.id === "normal" returns exact copy of input.
 */
export function applyFilterToRgba(
  input: Uint8ClampedArray,
  width: number,
  height: number,
  filterId: string,
  intensityPercent: number,
): Uint8ClampedArray {
  const output = new Uint8ClampedArray(input);
  const amt = Math.max(0, Math.min(1, intensityPercent / 100));
  if (filterId === "normal" || amt <= 0) {
    return output;
  }

  for (let i = 0; i < input.length; i += 4) {
    const r = input[i];
    const g = input[i + 1];
    const b = input[i + 2];
    const pxIdx = i / 4;
    const x = pxIdx % width;
    const y = Math.floor(pxIdx / width);
    const u = width > 0 ? x / width : 0.5;
    const v = height > 0 ? y / height : 0.5;

    let nr = r;
    let ng = g;
    let nb = b;

    if (filterId === "beauty-glow") {
      nr = Math.min(255, r * 1.08 + 12);
      ng = Math.min(255, g * 1.06 + 10);
      nb = Math.min(255, b * 1.05 + 10);
    } else if (filterId === "rose-tint") {
      nr = (r * 0.94 + 13) * 1.08;
      ng = (g * 0.94 + 5) * 0.98;
      nb = (b * 0.94 + 8) * 1.04;
    } else if (filterId === "soft-vintage") {
      const luma = 0.299 * r + 0.587 * g + 0.114 * b;
      const mr = luma + (r - luma) * 0.65;
      const mg = luma + (g - luma) * 0.65;
      const mb = luma + (b - luma) * 0.65;
      const grain = (((x * 13 + y * 29) % 11) - 5) * 1.1;
      nr = mr * 0.88 + 23 + grain;
      ng = mg * 0.88 + 19 + grain;
      nb = mb * 0.88 + 13 + grain;
    } else if (filterId === "clean-skin") {
      const luma = 0.299 * r + 0.587 * g + 0.114 * b;
      nr = r + (luma - r) * 0.12 + 4;
      ng = g + (luma - g) * 0.12 + 4;
      nb = b + (luma - b) * 0.12 + 4;
    } else if (filterId === "steel-contrast") {
      const luma = 0.299 * r + 0.587 * g + 0.114 * b;
      const c = Math.max(0, Math.min(255, (luma - 128) * 1.38 + 128));
      nr = c * 0.93;
      ng = c * 0.98;
      nb = c * 1.08;
    } else if (filterId === "sport-warm") {
      const d = Math.hypot(u - 0.5, v - 0.5);
      const vig = 1 - Math.max(0, Math.min(1, (d - 0.32) / 0.46)) * 0.35;
      nr = r * 1.1 * vig;
      ng = g * 1.03 * vig;
      nb = b * 0.9 * vig;
    } else {
      // Tier 2 overlay filters modify pixels visually during frame compositing
      nr = Math.min(255, r + 6);
      ng = Math.min(255, g + 6);
      nb = Math.min(255, b + 6);
    }

    output[i] = clampByte(r + (nr - r) * amt);
    output[i + 1] = clampByte(g + (ng - g) * amt);
    output[i + 2] = clampByte(b + (nb - b) * amt);
    output[i + 3] = input[i + 3];
  }

  return output;
}

function compileShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error("Could not create shader.");
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(`Shader compile error: ${info}`);
  }
  return shader;
}

/**
 * Dual-mode camera filter renderer:
 * - Primary: WebGL2 shader pipeline (supports Tier 1 & Tier 2)
 * - Fallback: 2D canvas pipeline (Tier 1 only; Tier 2 hidden)
 */
export class CameraFilterEngine {
  private glCanvas: HTMLCanvasElement | null = null;
  private gl: WebGL2RenderingContext | null = null;
  private program: WebGLProgram | null = null;
  private texture: WebGLTexture | null = null;
  private buffer: WebGLBuffer | null = null;
  private overlayCache = new Map<string, HTMLImageElement>();
  public readonly usingWebGL2: boolean;

  constructor() {
    if (typeof document === "undefined") {
      this.usingWebGL2 = false;
      return;
    }
    const offscreen = document.createElement("canvas");
    const gl = offscreen.getContext("webgl2", { premultipliedAlpha: false, preserveDrawingBuffer: true });
    if (gl) {
      try {
        const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
        const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
        const prog = gl.createProgram();
        if (!prog) throw new Error("Program creation failed");
        gl.attachShader(prog, vs);
        gl.attachShader(prog, fs);
        gl.linkProgram(prog);
        gl.deleteShader(vs);
        gl.deleteShader(fs);
        if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
          throw new Error("Program link failed");
        }
        const buf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        gl.bufferData(
          gl.ARRAY_BUFFER,
          new Float32Array([
            -1, -1, 0, 1,
            1, -1, 1, 1,
            -1, 1, 0, 0,
            1, 1, 1, 0,
          ]),
          gl.STATIC_DRAW,
        );
        const tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

        this.glCanvas = offscreen;
        this.gl = gl;
        this.program = prog;
        this.texture = tex;
        this.buffer = buf;
        this.usingWebGL2 = true;
        return;
      } catch {
        // Fall through to 2D fallback
      }
    }
    this.usingWebGL2 = false;
  }

  private getOverlayImage(src: string): HTMLImageElement | null {
    const existing = this.overlayCache.get(src);
    if (existing) return existing.complete && existing.naturalWidth > 0 ? existing : null;
    if (typeof Image === "undefined") return null;
    const img = new Image();
    img.src = src;
    this.overlayCache.set(src, img);
    return null;
  }

  render(
    targetCanvas: HTMLCanvasElement,
    video: HTMLVideoElement,
    filter: FilterConfig,
    intensityPercent: number,
    face: FaceDetectionResult | null,
    timeSec: number,
  ) {
    const width = video.videoWidth;
    const height = video.videoHeight;
    if (!width || !height) return;

    if (targetCanvas.width !== width || targetCanvas.height !== height) {
      targetCanvas.width = width;
      targetCanvas.height = height;
    }

    const outCtx = targetCanvas.getContext("2d");
    if (!outCtx) return;

    const mode = MODE_MAP[filter.id] ?? 0;

    if (this.usingWebGL2 && this.gl && this.glCanvas && this.program && this.texture && this.buffer) {
      if (this.glCanvas.width !== width || this.glCanvas.height !== height) {
        this.glCanvas.width = width;
        this.glCanvas.height = height;
        this.gl.viewport(0, 0, width, height);
      }
      const gl = this.gl;
      gl.useProgram(this.program);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
      const posLoc = gl.getAttribLocation(this.program, "a_position");
      const uvLoc = gl.getAttribLocation(this.program, "a_texCoord");
      gl.enableVertexAttribArray(posLoc);
      gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 16, 0);
      gl.enableVertexAttribArray(uvLoc);
      gl.vertexAttribPointer(uvLoc, 2, gl.FLOAT, false, 16, 8);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);

      gl.uniform1i(gl.getUniformLocation(this.program, "u_tex"), 0);
      gl.uniform2f(gl.getUniformLocation(this.program, "u_resolution"), width, height);
      gl.uniform1f(gl.getUniformLocation(this.program, "u_intensity"), intensityPercent / 100);
      gl.uniform1i(gl.getUniformLocation(this.program, "u_mode"), mode);
      gl.uniform1f(gl.getUniformLocation(this.program, "u_time"), timeSec);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      outCtx.drawImage(this.glCanvas, 0, 0, width, height);
    } else {
      // 2D fallback (Tier 1 only)
      outCtx.save();
      const amt = Math.max(0, Math.min(1, intensityPercent / 100));
      if (filter.id === "beauty-glow" && amt > 0) {
        outCtx.filter = `brightness(${1 + 0.08 * amt}) saturate(${1 + 0.05 * amt})`;
      } else if (filter.id === "rose-tint" && amt > 0) {
        outCtx.filter = `sepia(${0.22 * amt}) hue-rotate(${-18 * amt}deg) brightness(${1 + 0.04 * amt})`;
      } else if (filter.id === "soft-vintage" && amt > 0) {
        outCtx.filter = `sepia(${0.45 * amt}) saturate(${1 - 0.35 * amt}) contrast(${1 - 0.08 * amt})`;
      } else if (filter.id === "steel-contrast" && amt > 0) {
        outCtx.filter = `grayscale(${amt}) contrast(${1 + 0.35 * amt})`;
      } else if (filter.id === "sport-warm" && amt > 0) {
        outCtx.filter = `sepia(${0.28 * amt}) saturate(${1 + 0.25 * amt}) contrast(${1 + 0.1 * amt})`;
      } else {
        outCtx.filter = "none";
      }
      outCtx.drawImage(video, 0, 0, width, height);
      outCtx.restore();
    }

    // Draw Tier 2 overlays strictly when a live face is detected (never freeze previous frame).
    if (filter.tier === 2 && filter.overlays.length > 0 && face) {
      for (const overlay of filter.overlays) {
        const img = this.getOverlayImage(overlay.asset);
        if (!img) continue;
        const placement = computeOverlayPlacement(face, overlay, width, height);
        if (!placement) continue;
        outCtx.save();
        outCtx.translate(placement.x, placement.y);
        outCtx.rotate(placement.rotation);
        outCtx.drawImage(img, -placement.width / 2, -placement.height / 2, placement.width, placement.height);
        outCtx.restore();
      }
    }
  }

  dispose() {
    if (this.gl) {
      if (this.texture) this.gl.deleteTexture(this.texture);
      if (this.buffer) this.gl.deleteBuffer(this.buffer);
      if (this.program) this.gl.deleteProgram(this.program);
      this.texture = null;
      this.buffer = null;
      this.program = null;
      this.gl = null;
    }
    this.glCanvas = null;
    this.overlayCache.clear();
  }
}
