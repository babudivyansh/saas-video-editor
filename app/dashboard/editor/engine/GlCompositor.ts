// WebGL2 preview compositor for the main video lane (editor Phase 3, beta).
//
// Draws the active main-lane clip from its <video> element each frame with:
//   - framing (fill + focus, or fit) as the export's fill/fit filters do,
//   - position / scale / rotation / flip / opacity (ClipTransform),
//   - the colour look as GPU ops parsed from the export's own ffmpeg chain
//     (lib/editor/gl-look.ts), so the preview colour follows the export
//     rather than a CSS approximation,
// over the canvas colour. Clips the engine can't draw yet ("fit" with its
// blurred backdrop, clips with a motion effect) stay on the DOM path; see
// canDrawWithGl.
//
// The source is uploaded with texImage2D from the <video> element (the
// WebCodecs decode path from the roadmap is a later step).

import type { VideoClip } from "@/lib/editor/types";
import { clipGlOps, MAX_GL_OPS, type GlOp } from "@/lib/editor/gl-look";

const VERT = `#version 300 es
in vec2 aPos;
in vec2 aUv;
out vec2 vUv;
void main() {
  vUv = aUv;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

const FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uTex;
uniform float uOpacity;
uniform int uCount;
uniform int uType[${MAX_GL_OPS}];
uniform mat3 uParam[${MAX_GL_OPS}];
uniform vec2 uTexel;

float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }

vec3 applyOp(vec3 c, int t, mat3 p) {
  if (t == 1) {
    // ffmpeg eq: contrast about mid-grey, then brightness, then saturation.
    c = (c - 0.5) * p[0][1] + 0.5 + p[0][0];
    float l = luma(c);
    return mix(vec3(l), c, p[0][2]);
  }
  if (t == 2) {
    // ffmpeg colorbalance: per-channel shifts weighted by tone range.
    float l = clamp(luma(c), 0.0, 1.0);
    float ws = clamp(1.0 - l * 3.0, 0.0, 1.0);
    float wh = clamp(l * 3.0 - 2.0, 0.0, 1.0);
    float wm = 1.0 - ws - wh;
    return c + p[0] * ws + p[1] * wm + p[2] * wh;
  }
  if (t == 3) return vec3(luma(c));
  return c;
}

// Sharpen and vignette need the texture coordinate, so they run here.
vec3 applySpatial(vec3 c, int t, mat3 p) {
  if (t == 4) {
    // unsharp: c + amount * (c - blur)
    vec3 blur = (texture(uTex, vUv + vec2(uTexel.x, 0.0)).rgb + texture(uTex, vUv - vec2(uTexel.x, 0.0)).rgb +
                 texture(uTex, vUv + vec2(0.0, uTexel.y)).rgb + texture(uTex, vUv - vec2(0.0, uTexel.y)).rgb) * 0.25;
    return c + p[0][0] * (c - blur);
  }
  if (t == 5) {
    // ffmpeg vignette: cos^4 falloff; a wider angle reaches further in.
    float d = distance(vUv, vec2(0.5)) * 1.4142;
    float f = cos(clamp(d * p[0][0], 0.0, 1.5707));
    return c * f * f * f * f;
  }
  return c;
}

void main() {
  vec3 c = texture(uTex, vUv).rgb;
  for (int i = 0; i < ${MAX_GL_OPS}; i++) {
    if (i >= uCount) break;
    c = uType[i] >= 4 ? applySpatial(c, uType[i], uParam[i]) : applyOp(c, uType[i], uParam[i]);
  }
  outColor = vec4(clamp(c, 0.0, 1.0), uOpacity);
}`;

/** Whether the GPU path can draw this clip exactly enough (else DOM). */
export function canDrawWithGl(clip: VideoClip): boolean {
  return clip.fit !== "fit" && (!clip.effect || clip.effect === "none");
}

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.replace("#", ""), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export class GlCompositor {
  private gl: WebGL2RenderingContext;
  private prog: WebGLProgram;
  private tex: WebGLTexture;
  private buf: WebGLBuffer;
  private loc: {
    opacity: WebGLUniformLocation | null;
    count: WebGLUniformLocation | null;
    texel: WebGLUniformLocation | null;
    type: WebGLUniformLocation | null;
    params: (WebGLUniformLocation | null)[];
  };

  /** Throws when WebGL2 is unavailable; callers fall back to the DOM preview. */
  constructor(private canvas: HTMLCanvasElement) {
    // preserveDrawingBuffer keeps the last frame readable after it is shown,
    // so the colour scopes (Phase 9) can sample the graded picture.
    const gl = canvas.getContext("webgl2", { premultipliedAlpha: false, alpha: false, preserveDrawingBuffer: true });
    if (!gl) throw new Error("WebGL2 unavailable");
    this.gl = gl;
    this.prog = this.link(VERT, FRAG);
    this.tex = gl.createTexture()!;
    this.buf = gl.createBuffer()!;
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.loc = {
      opacity: gl.getUniformLocation(this.prog, "uOpacity"),
      count: gl.getUniformLocation(this.prog, "uCount"),
      texel: gl.getUniformLocation(this.prog, "uTexel"),
      type: gl.getUniformLocation(this.prog, "uType"),
      params: Array.from({ length: MAX_GL_OPS }, (_, i) => gl.getUniformLocation(this.prog, `uParam[${i}]`)),
    };
  }

  private link(vs: string, fs: string): WebGLProgram {
    const gl = this.gl;
    const compile = (type: number, src: string) => {
      const sh = gl.createShader(type)!;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh) ?? "shader error");
      return sh;
    };
    const p = gl.createProgram()!;
    gl.attachShader(p, compile(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? "link error");
    return p;
  }

  /** Matches the canvas buffer to its displayed size. */
  private fit() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(2, Math.round(this.canvas.clientWidth * dpr));
    const h = Math.max(2, Math.round(this.canvas.clientHeight * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  }

  clear(background = "#000000") {
    const gl = this.gl;
    this.fit();
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    const [r, g, b] = hexToRgb(background);
    gl.clearColor(r, g, b, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  /**
   * Draws `video` framed and transformed like the export, faded by `opacity`.
   * Returns false when the frame can't be used (not decoded yet, or a
   * cross-origin video without CORS, which WebGL refuses to read): the caller
   * then shows the element itself.
   */
  draw(video: HTMLVideoElement, clip: VideoClip, opacity: number, background = "#000000"): boolean {
    const gl = this.gl;
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    if (!vw || !vh || video.readyState < 2) return false;
    this.clear(background);
    const W = this.canvas.width;
    const H = this.canvas.height;

    // Fill: cover the frame, cropping the overflow around the focus point.
    const scaleCover = Math.max(W / vw, H / vh);
    const cropW = W / (vw * scaleCover);
    const cropH = H / (vh * scaleCover);
    const u0 = (1 - cropW) * (clip.focusX ?? 0.5);
    const v0 = (1 - cropH) * (clip.focusY ?? 0.5);
    const [ua, ub, va, vb] = [u0, u0 + cropW, v0, v0 + cropH];

    // Transform in pixels around the frame centre.
    const s = clip.scale ?? 1;
    const hw = (W * s) / 2;
    const hh = (H * s) / 2;
    const cx = W / 2 + (clip.offsetX ?? 0) * W;
    const cy = H / 2 + (clip.offsetY ?? 0) * H;
    const a = ((clip.rotationDeg ?? 0) * Math.PI) / 180;
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    const fx = clip.flipH ? -1 : 1;
    const fy = clip.flipV ? -1 : 1;
    const corner = (x: number, y: number) => {
      const px = cx + (x * fx * cos - y * fy * sin);
      const py = cy + (x * fx * sin + y * fy * cos);
      return [(px / W) * 2 - 1, 1 - (py / H) * 2];
    };
    // Two triangles: TL, TR, BL, BR (screen y grows down; texture v grows down too).
    const tl = corner(-hw, -hh), tr = corner(hw, -hh), bl = corner(-hw, hh), br = corner(hw, hh);
    const data = new Float32Array([
      ...tl, ua, va, ...tr, ub, va, ...bl, ua, vb,
      ...bl, ua, vb, ...tr, ub, va, ...br, ub, vb,
    ]);

    gl.useProgram(this.prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    const aPos = gl.getAttribLocation(this.prog, "aPos");
    const aUv = gl.getAttribLocation(this.prog, "aUv");
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 16, 0);
    gl.enableVertexAttribArray(aUv);
    gl.vertexAttribPointer(aUv, 2, gl.FLOAT, false, 16, 8);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    try {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);
    } catch {
      return false; // SecurityError: a tainted (no-CORS) video
    }

    const ops = clipGlOps(clip);
    gl.uniform1i(this.loc.count, ops.length);
    gl.uniform2f(this.loc.texel, 1 / vw, 1 / vh);
    gl.uniform1iv(this.loc.type, Int32Array.from({ length: MAX_GL_OPS }, (_, i) => opType(ops[i])));
    ops.forEach((op, i) => gl.uniformMatrix3fv(this.loc.params[i]!, false, opParams(op)));
    // `opacity` already includes the clip's own opacity and fades.
    gl.uniform1f(this.loc.opacity, Math.max(0, Math.min(1, opacity)));

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    return true;
  }

  dispose() {
    const gl = this.gl;
    gl.deleteTexture(this.tex);
    gl.deleteBuffer(this.buf);
    gl.deleteProgram(this.prog);
  }
}

function opType(op: GlOp | undefined): number {
  if (!op) return 0;
  return op.kind === "eq" ? 1 : op.kind === "colorbalance" ? 2 : op.kind === "gray" ? 3 : op.kind === "sharpen" ? 4 : 5;
}

/** Column-major mat3 payload for one op (see applyOp in the shader). */
function opParams(op: GlOp): Float32Array {
  if (op.kind === "eq") return new Float32Array([op.brightness, op.contrast, op.saturation, 0, 0, 0, 0, 0, 0]);
  if (op.kind === "colorbalance") return new Float32Array([...op.shadows, ...op.mids, ...op.highlights]);
  if (op.kind === "sharpen") return new Float32Array([op.amount, 0, 0, 0, 0, 0, 0, 0, 0]);
  if (op.kind === "vignette") return new Float32Array([op.angle, 0, 0, 0, 0, 0, 0, 0, 0]);
  return new Float32Array(9);
}
