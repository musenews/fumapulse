import { cssRgb, isDark, onTheme } from './theme';

export type Vec3 = [x: number, y: number, z: number];

export interface PageTheme {
  paper: Vec3;
  ink: Vec3;
  sun: Vec3;
  orange: Vec3;
  yellow: Vec3;
  night: boolean;
}

interface BackdropMeshOptions {
  onFrame: (dt: number) => void;
  onResize: (width: number, height: number) => void;
  stretch?: boolean;
  shader: {
    backdrop: string;
    textures?: Record<string, TexImageSource>;
    coverage?: readonly string[];
  };
  theme: (page: PageTheme) => void;
}

const DOT = 2;

const postVertex = `#version 300 es
layout(location = 0) in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }`;

const postFragment = (backdrop: string) => `#version 300 es
precision highp float;
precision highp int;
uniform vec2 uBuf;
uniform float uDot;
out vec4 color;
${backdrop}
void main() {
  vec2 px = vec2(gl_FragCoord.x, uBuf.y - gl_FragCoord.y);
  color = backdrop(px);
}`;

/**
 * Lean WebGL2 fullscreen-raymarcher host ported directly from fumadocs.dev lib/mesh.ts
 * (specialized for parts-free SDF backdrop scenes like the 3D retro CRT terminal).
 */
export function createBackdropMesh(
  canvas: HTMLCanvasElement,
  { onFrame, onResize, stretch = true, shader, theme }: BackdropMeshOptions,
) {
  const gl = canvas.getContext('webgl2', {
    antialias: false,
    depth: false,
    powerPreference: 'low-power',
  });
  if (!gl) return null;

  const parallel = gl.getExtension('KHR_parallel_shader_compile');

  const vsRaw = gl.createShader(gl.VERTEX_SHADER);
  const fsRaw = gl.createShader(gl.FRAGMENT_SHADER);
  const progRaw = gl.createProgram();
  if (!vsRaw || !fsRaw || !progRaw) return null;
  const vs: WebGLShader = vsRaw;
  const fs: WebGLShader = fsRaw;
  const prog: WebGLProgram = progRaw;

  gl.shaderSource(vs, postVertex);
  gl.compileShader(vs);
  gl.shaderSource(fs, postFragment(shader.backdrop));
  gl.compileShader(fs);
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.flush();

  const triangleVao = gl.createVertexArray();
  const triangleBuf = gl.createBuffer();
  gl.bindVertexArray(triangleVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, triangleBuf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 8, 0);
  gl.bindVertexArray(null);

  const textures = Object.keys(shader.textures ?? {}).map((name) => ({
    name,
    texture: gl.createTexture(),
    coverage: shader.coverage?.includes(name) ?? false,
  }));

  function upload(k: number, source: TexImageSource) {
    if (!gl || k < 0 || k >= textures.length) return;
    gl.activeTexture(gl.TEXTURE0 + k);
    gl.bindTexture(gl.TEXTURE_2D, textures[k].texture);
    const [format, layout] = textures[k].coverage ? [gl.R8, gl.RED] : [gl.RGBA8, gl.RGBA];
    gl.texImage2D(gl.TEXTURE_2D, 0, format, layout, gl.UNSIGNED_BYTE, source);
    if (textures[k].coverage) gl.generateMipmap(gl.TEXTURE_2D);
  }

  for (const [k, source] of Object.values(shader.textures ?? {}).entries()) {
    upload(k, source);
    const min = textures[k].coverage ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, min);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  const custom = new Map<string, number | readonly number[]>();
  const locations = new Map<string, WebGLUniformLocation | null>();
  function loc(name: string): WebGLUniformLocation | null {
    if (!gl) return null;
    if (!locations.has(name)) locations.set(name, gl.getUniformLocation(prog!, name));
    return locations.get(name) ?? null;
  }

  let linked: boolean | null = null;
  let changed = true;
  let stale = true;
  let themed = false;

  function link() {
    if (!gl || !prog) return;
    linked = Boolean(gl.getProgramParameter(prog, gl.LINK_STATUS));
    if (!linked) {
      console.error('CRT program link error:', gl.getProgramInfoLog(prog));
      console.error('CRT fragment log:', gl.getShaderInfoLog(fs));
    }
    gl.detachShader(prog, vs);
    gl.detachShader(prog, fs);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!linked) return;
    gl.useProgram(prog);
    for (const [k, { name }] of textures.entries()) {
      gl.uniform1i(loc(name), k);
    }
  }

  let dot = 1;
  let pitch = 1;
  let most = DOT;
  let fence: WebGLSync | null = null;
  let strain = 0;
  let since = Number.POSITIVE_INFINITY;
  let calm = 0;
  let wait = 8000;

  function adapt(dt: number) {
    if (!gl) return;
    const late = fence !== null && gl.getSyncParameter(fence, gl.SYNC_STATUS) === gl.UNSIGNALED;
    strain = late ? strain + 1 : Math.max(0, strain - 1);
    calm = late ? 0 : calm + dt;
    since += dt;
    const next = most > 1 && strain > 10 ? 1 : most === 1 && calm > wait ? DOT : most;
    if (next === most) return;
    if (next === 1 && since < 3000) wait *= 2;
    most = next;
    strain = since = calm = 0;
    fit();
  }

  function render() {
    if (!gl || !prog) return;
    const width = canvas.width;
    const height = canvas.height;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, width, height);
    gl.useProgram(prog);
    if (stale) {
      for (const [name, value] of custom) {
        const at = loc(name);
        if (at === null) continue;
        if (typeof value === 'number') gl.uniform1f(at, value);
        else if (value.length === 2) gl.uniform2fv(at, value);
        else if (value.length === 3) gl.uniform3fv(at, value);
        else gl.uniform4fv(at, value);
      }
      gl.uniform2f(loc('uBuf'), width, height);
      gl.uniform1f(loc('uDot'), dot);
      stale = false;
    }
    gl.bindVertexArray(triangleVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
    if (fence) gl.deleteSync(fence);
    fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  }

  function readTheme() {
    const style = getComputedStyle(canvas);
    const rawPaper = style.getPropertyValue('--lp-paper').trim();
    if (!rawPaper) return;
    const token = (name: string) => cssRgb(style.getPropertyValue(`--lp-${name}`));
    const [paper, ink, sun, orange, yellow] = ['paper', 'ink', 'sun', 'orange', 'yellow'].map(
      token,
    );
    theme({ paper, ink, sun, orange, yellow, night: isDark() });
    themed = changed = stale = true;
  }

  let raf = 0;
  let onScreen = false;
  let before = Number.NaN;

  function invalidate() {
    if (raf === 0 && onScreen) raf = window.requestAnimationFrame(frame);
  }

  const stopTheme = onTheme(() => {
    readTheme();
    invalidate();
  });

  function frame(now: number) {
    raf = 0;
    if (!gl) return;
    if (linked === null) {
      if (parallel && !gl.getProgramParameter(prog!, parallel.COMPLETION_STATUS_KHR)) {
        raf = window.requestAnimationFrame(frame);
        return;
      }
      link();
    }
    if (!themed) readTheme();
    onFrame(Number.isNaN(before) ? 0 : Math.min(now - before, 50));
    if (linked && changed && canvas.width > 1) {
      changed = false;
      if (!Number.isNaN(before)) adapt(now - before);
      render();
    }
    before = now;
    if (raf !== 0) return;
    before = Number.NaN;
  }

  function draw() {
    if (!onScreen) return;
    window.cancelAnimationFrame(raf);
    raf = 0;
    changed = true;
    frame(performance.now());
  }

  function pause() {
    window.cancelAnimationFrame(raf);
    raf = 0;
  }

  function fit() {
    const parent = canvas.parentElement;
    if (!parent) return;
    const box = parent.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const device = Math.max(1, Math.round(dpr));
    dot = Math.min(device, most);
    pitch = device / (dot * dpr);
    const width = Math.max(1, Math.round(box.width / pitch));
    const height = Math.max(1, Math.round(box.height / pitch));
    if (!stretch) {
      canvas.style.width = `${width * pitch}px`;
      canvas.style.height = `${height * pitch}px`;
    }
    changed = stale = true;
    if (canvas.width === width && canvas.height === height) return;
    canvas.width = width;
    canvas.height = height;
    onResize(width * pitch, height * pitch);
  }

  const resize = new ResizeObserver(() => {
    fit();
    draw();
  });
  const visibility = new IntersectionObserver((entries) => {
    const visible = Boolean(entries[entries.length - 1]?.isIntersecting);
    if (visible === onScreen) return;
    onScreen = visible;
    if (!onScreen) {
      pause();
      return;
    }
    fit();
    draw();
  });

  canvas.style.imageRendering = 'pixelated';
  if (canvas.parentElement) resize.observe(canvas.parentElement);
  visibility.observe(canvas);

  return {
    uniform(name: string, value: number | readonly number[]) {
      const known = custom.get(name);
      const same =
        typeof value === 'number'
          ? known === value
          : typeof known === 'object' &&
            known.length === value.length &&
            known.every((v, k) => v === value[k]);
      if (same) return;
      custom.set(name, typeof value === 'number' ? value : [...value]);
      changed = stale = true;
    },
    texture(name: string, source: TexImageSource) {
      upload(
        textures.findIndex((t) => t.name === name),
        source,
      );
      changed = true;
    },
    invalidate,
    destroy() {
      pause();
      stopTheme();
      onScreen = false;
      resize.disconnect();
      visibility.disconnect();
      if (linked !== null) gl.deleteProgram(prog);
      if (triangleBuf) gl.deleteBuffer(triangleBuf);
      if (triangleVao) gl.deleteVertexArray(triangleVao);
      for (const t of textures) {
        if (t.texture) gl.deleteTexture(t.texture);
      }
      if (fence) gl.deleteSync(fence);
      canvas.width = 1;
      canvas.height = 1;
    },
  };
}
