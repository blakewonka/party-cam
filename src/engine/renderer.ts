// Draws a cropped, brightness-adjusted video frame with WebGL. The preview and the
// saved photo use the same code, so they always look alike.
import { cropRect } from './logic.ts';

const VERTEX = `
attribute vec2 p; uniform vec4 crop; uniform float mirror; varying vec2 uv;
void main() {
  vec2 t = vec2(p.x * mirror * .5 + .5, .5 - p.y * .5);
  uv = crop.xy + t * crop.zw;
  gl_Position = vec4(p, 0., 1.);
}`;
const FRAGMENT = `
precision mediump float;
uniform sampler2D frame; uniform float gain; varying vec2 uv;
void main() {
  vec3 linear = pow(texture2D(frame, uv).rgb, vec3(2.2)) * gain;
  gl_FragColor = vec4(pow(min(linear, 1.), vec3(1. / 2.2)), 1.);
}`;

/** How a frame is shown; zoom is the crop, ev the brightness in stops. */
export interface Look { aspect: number; zoom: number; ev: number; mirror: boolean }

export class Renderer {
  canvas: HTMLCanvasElement;
  gl: WebGLRenderingContext;
  uniforms!: Record<string, WebGLUniformLocation | null>;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl', { alpha: false, antialias: false, preserveDrawingBuffer: true });
    if (!gl) throw new DOMException('WebGL is unavailable', 'NotSupportedError');
    this.gl = gl;
    canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
    canvas.addEventListener('webglcontextrestored', () => this.#setup());
    this.#setup();
  }

  #setup() {
    const gl = this.gl;
    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const p = gl.getAttribLocation(program, 'p');
    gl.enableVertexAttribArray(p);
    gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]] as const) {
      gl.texParameteri(gl.TEXTURE_2D, k, v);
    }
    this.uniforms = Object.fromEntries(['crop', 'mirror', 'gain'].map((n) => [n, gl.getUniformLocation(program, n)]));
  }

  /** Draws at the given width, or at full source resolution when it is omitted. */
  draw(video: HTMLVideoElement, { aspect, zoom, ev, mirror }: Look, width?: number) {
    const { videoWidth: vw, videoHeight: vh } = video;
    if (!vw || !vh || this.gl.isContextLost()) return false;
    const crop = cropRect(vw, vh, aspect, zoom);
    const w = Math.round(width ?? crop.w);
    const h = width ? Math.round(width / aspect) : crop.h;
    if (this.canvas.width !== w || this.canvas.height !== h) Object.assign(this.canvas, { width: w, height: h });
    const { gl, uniforms: u } = this;
    gl.viewport(0, 0, w, h);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, video);
    gl.uniform4f(u.crop, crop.x / vw, crop.y / vh, crop.w / vw, crop.h / vh);
    gl.uniform1f(u.mirror, mirror ? -1 : 1);
    gl.uniform1f(u.gain, 2 ** ev);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    return true;
  }
}
