import { useEffect, useRef } from "react";

/** Canvas pixels are this many CSS pixels wide. The coarse grid is the dither, and keeps the GPU idle. */
const CELL = 3;
const FRAME_MS = 1000 / 24;

const VERTEX = "attribute vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }";
const FRAGMENT = `
precision mediump float;
uniform vec2 size;
uniform float time;
uniform float heat;

float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float flow(vec2 p) { return noise(p) * 0.6 + noise(p * 2.1 + 7.0) * 0.28 + noise(p * 4.3 + 3.0) * 0.12; }
float bayer2(vec2 a) { a = floor(a); return fract(a.x / 2.0 + a.y * a.y * 0.75); }
float bayer8(vec2 a) { return bayer2(a * 0.25) * 0.0625 + bayer2(a * 0.5) * 0.25 + bayer2(a); }

vec3 ramp(float t, vec3 a, vec3 b, vec3 c, vec3 d) {
  return t < 0.33 ? mix(a, b, t / 0.33) : t < 0.7 ? mix(b, c, (t - 0.33) / 0.37) : mix(c, d, (t - 0.7) / 0.3);
}

void main() {
  vec2 uv = gl_FragCoord.xy / size;
  vec2 p = vec2(uv.x * size.x / size.y, uv.y) * 1.5;
  float t = time * 0.07;
  vec2 warp = vec2(flow(p + vec2(0.0, -t)), flow(p + vec2(5.2, t * 0.6)));
  float field = flow(p * 0.9 + warp * 1.9 + vec2(t * 0.4, -t));
  // Bright on the right, dark behind the words on the left.
  float place = smoothstep(0.15, 1.0, uv.x * 0.9 + 0.12 * uv.y);
  float level = smoothstep(0.32, 0.78, field) * (0.25 + 0.95 * place);
  // Sixteen steps, dithered, so the gradient breaks into a weave instead of bands.
  level = clamp(floor(level * 15.0 + bayer8(gl_FragCoord.xy)) / 15.0, 0.0, 1.0);
  vec3 molten = ramp(level, vec3(0.04, 0.027, 0.023), vec3(0.36, 0.08, 0.01), vec3(1.0, 0.38, 0.06), vec3(1.0, 0.8, 0.45));
  vec3 steel = ramp(level, vec3(0.025, 0.035, 0.05), vec3(0.04, 0.14, 0.24), vec3(0.18, 0.46, 0.7), vec3(0.72, 0.87, 0.97));
  gl_FragColor = vec4(mix(steel, molten, heat), 1.0);
}`;

function compile(gl: WebGLRenderingContext): WebGLProgram | null {
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  return gl.getProgramParameter(program, gl.LINK_STATUS) ? program : null;
}

/** Some browsers do not report software rendering through the context flag, but name it here. */
function isSoftware(gl: WebGLRenderingContext): boolean {
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  const name: unknown = gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
  return /swiftshader|llvmpipe|software/i.test(String(name));
}

/** Slow molten metal. `heat` runs from 0 (cooled steel) to 1 (molten). Purely decorative. */
export function HeatCanvas({ heat, className = "" }: { heat: number; className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const target = useRef(heat);
  const wake = useRef(() => {});
  useEffect(() => {
    target.current = heat;
    wake.current();
  }, [heat]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let stop = () => {};
    const begin = () => {
      // Without a GPU the browser would draw this on the main thread. The CSS glow underneath stays instead.
      const gl = canvas.getContext("webgl", {
        antialias: false,
        alpha: false,
        powerPreference: "low-power",
        failIfMajorPerformanceCaveat: true,
      });
      if (!gl || isSoftware(gl)) return;
      const program = compile(gl);
      if (!program) return;
      gl.useProgram(program);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      const at = gl.getAttribLocation(program, "p");
      gl.enableVertexAttribArray(at);
      gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
      const size = gl.getUniformLocation(program, "size");
      const time = gl.getUniformLocation(program, "time");
      const heatAt = gl.getUniformLocation(program, "heat");

      let frame = 0;
      let last = 0;
      let elapsed = 40;
      let current = target.current;
      let visible = true;
      // On a weak GPU, keep a still image after a few slow frames.
      let slow = 0;
      let frozen = still;

      const draw = () => {
        gl.uniform2f(size, canvas.width, canvas.height);
        gl.uniform1f(time, elapsed);
        gl.uniform1f(heatAt, current);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      };
      const tick = (now: number) => {
        frame = 0;
        if (!visible) return;
        if (now - last >= FRAME_MS) {
          const gap = last ? Math.min(now - last, 100) : FRAME_MS;
          last = now;
          if (!frozen) elapsed += gap / 1000;
          current = still ? target.current : current + (target.current - current) * 0.05;
          const before = performance.now();
          draw();
          if (elapsed < 42) gl.finish();
          if (performance.now() - before > 14 && ++slow > 3) frozen = true;
        }
        if (!frozen || Math.abs(target.current - current) > 0.01) frame = requestAnimationFrame(tick);
      };
      const start = () => {
        if (!frame && visible) frame = requestAnimationFrame(tick);
      };
      wake.current = start;
      const resize = new ResizeObserver(([entry]) => {
        const box = entry!.contentRect;
        canvas.width = Math.max(1, Math.round(box.width / CELL));
        canvas.height = Math.max(1, Math.round(box.height / CELL));
        gl.viewport(0, 0, canvas.width, canvas.height);
        draw();
      });
      resize.observe(canvas);
      const watch = new IntersectionObserver(([entry]) => {
        visible = entry!.isIntersecting;
        start();
      });
      watch.observe(canvas);
      start();
      canvas.style.opacity = "1";
      stop = () => {
        cancelAnimationFrame(frame);
        resize.disconnect();
        watch.disconnect();
        wake.current = () => {};
        gl.getExtension("WEBGL_lose_context")?.loseContext();
      };
    };
    // Shader compilation waits until the page is usable.
    const idle = window.requestIdleCallback?.(begin, { timeout: 1500 }) ?? window.setTimeout(begin, 200);
    return () => {
      window.cancelIdleCallback?.(idle);
      clearTimeout(idle);
      stop();
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 size-full opacity-0 transition-opacity duration-700 [image-rendering:pixelated] ${className}`}
    />
  );
}
