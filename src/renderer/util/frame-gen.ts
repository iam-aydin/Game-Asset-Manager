// Realtime frame generation (RIFE on WebGPU, via the `framegen` package).
// Draws to a canvas over the <video>; the video keeps doing playback and audio.
// Picture runs one source frame behind.
// @ts-ignore: framegen's package.json "exports" hides its bundled types
import { createRT } from 'framegen';
import { SHARPEN_WGSL, texelsPerPixel } from './sharpen';
import manifest from '../../../node_modules/framegen/weights/rt_v7s.json';

const SHADER = /* wgsl */ `
struct V { @builtin(position) pos: vec4f, @location(0) uv: vec2f };
@vertex fn vs(@builtin(vertex_index) i: u32) -> V {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  return V(vec4f(p * 2.0 - 1.0, 0.0, 1.0), vec2f(p.x, 1.0 - p.y));
}
@group(0) @binding(0) var s: sampler;
@group(0) @binding(1) var video: texture_external;
@group(0) @binding(1) var tex: texture_2d<f32>;
@fragment fn grab(v: V) -> @location(0) vec4f { return textureSampleBaseClampToEdge(video, s, v.uv); }
@group(0) @binding(2) var<uniform> amount: vec4f;
var<private> uv: vec2f;
fn load(o: vec2i) -> vec3f {
  return textureSampleLevel(tex, s, uv + vec2f(o) / vec2f(textureDimensions(tex)), 0.0).rgb;
}
${SHARPEN_WGSL}
@fragment fn show(v: V) -> @location(0) vec4f { uv = v.uv; return vec4f(sharpen(amount), 1.0); }
`;

export function startFrameGen(
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement,
  factor: number,
  sharpness: () => number,
  algo: () => number,
  onReady: () => void,
  onError: (msg: string) => void
): () => void {
  let alive = true;
  let device: GPUDevice | null = null;
  let vfc = 0;
  let raf = 0;
  let onSeeked: (() => void) | null = null;

  const stop = () => {
    alive = false;
    if (vfc) video.cancelVideoFrameCallback(vfc);
    if (raf) cancelAnimationFrame(raf);
    if (onSeeked) video.removeEventListener('seeked', onSeeked);
    device?.destroy();
  };
  const fail = (msg: string) => {
    if (!alive) return;
    stop();
    onError(msg);
  };

  const init = async () => {
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) throw new Error('no WebGPU adapter');
    // shader-f16 is optional: without it framegen runs f32 kernels (slower).
    const f16 = adapter.features.has('shader-f16');
    console.info('[FrameGen] GPU:', (adapter as any).info?.vendor, (adapter as any).info?.architecture, 'f16:', f16);
    const dev = await adapter.requestDevice({
      requiredFeatures: f16 ? ['shader-f16'] : [],
      requiredLimits: {
        maxBufferSize: adapter.limits.maxBufferSize,
        maxStorageBufferBindingSize: adapter.limits.maxStorageBufferBindingSize,
        maxStorageBuffersPerShaderStage: adapter.limits.maxStorageBuffersPerShaderStage
      }
    });
    if (!alive) return dev.destroy();
    device = dev;
    dev.onuncapturederror = (e) => fail(e.error.message);

    if (!video.videoWidth) {
      await new Promise<void>((res) =>
        video.addEventListener('loadedmetadata', () => res(), { once: true })
      );
    }
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    // Model runs at 720p max, sides divisible by 16.
    const k = Math.min(1, 1280 / vw, 720 / vh);
    const w = Math.max(64, Math.round((vw * k) / 16) * 16);
    const h = Math.max(64, Math.round((vh * k) / 16) * 16);
    canvas.width = vw;
    canvas.height = vh;

    const { default: url } = await import('./frame-gen-weights');
    const weightsBin = await (await fetch(url)).arrayBuffer();
    if (!alive) return;
    const rt = await createRT(dev, {
      w,
      h,
      weightsBin,
      weightsManifest: manifest as never,
      textureInput: true,
      textureOutput: true
    });
    if (!alive) return;

    const ctx = canvas.getContext('webgpu') as GPUCanvasContext;
    const format = navigator.gpu.getPreferredCanvasFormat();
    ctx.configure({ device: dev, format });
    const module = dev.createShaderModule({ code: SHADER });
    const sampler = dev.createSampler({ magFilter: 'linear', minFilter: 'linear' });
    const pipe = (entryPoint: string, target: GPUTextureFormat) =>
      dev.createRenderPipeline({
        layout: 'auto',
        vertex: { module, entryPoint: 'vs' },
        fragment: { module, entryPoint, targets: [{ format: target }] }
      });
    const grabPipe = pipe('grab', 'rgba8unorm');
    const showPipe = pipe('show', format);

    const draw = (
      p: GPURenderPipeline,
      src: GPUExternalTexture | GPUTextureView,
      dst: GPUTextureView,
      extra: GPUBindGroupEntry[] = []
    ) => {
      const enc = dev.createCommandEncoder();
      const pass = enc.beginRenderPass({
        colorAttachments: [{ view: dst, loadOp: 'clear', storeOp: 'store' }]
      });
      pass.setPipeline(p);
      pass.setBindGroup(
        0,
        dev.createBindGroup({
          layout: p.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: sampler },
            { binding: 1, resource: src },
            ...extra
          ]
        })
      );
      pass.draw(3);
      pass.end();
      dev.queue.submit([enc.finish()]);
    };
    const tex = (usage: number) =>
      dev.createTexture({ size: [w, h], format: 'rgba8unorm', usage });
    const inUse = GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT;
    let prev = tex(inUse);
    let cur = tex(inUse);
    const mid = tex(GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING);
    const amount = dev.createBuffer({
      size: 16,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
    });
    const show = (t: GPUTexture) => {
      dev.queue.writeBuffer(amount, 0, new Float32Array([sharpness(), texelsPerPixel(canvas, w, h), algo(), 0]));
      draw(showPipe, t.createView(), ctx.getCurrentTexture().createView(), [
        { binding: 2, resource: { buffer: amount } }
      ]);
    };

    let lastTime = -1;
    let start = 0;
    let span = 0; // ms between source frames; 0 = nothing to interpolate
    let shown = -1;
    let ready = false;

    const grab = (now: number, mediaTime: number) => {
      [prev, cur] = [cur, prev];
      draw(grabPipe, dev.importExternalTexture({ source: video }), cur.createView());
      const dt = mediaTime - lastTime;
      const consecutive = lastTime >= 0 && dt > 0 && dt < 0.2 && !video.paused;
      lastTime = mediaTime;
      span = consecutive ? (dt * 1000) / video.playbackRate : 0;
      start = now;
      shown = -1;
      if (span) rt.prepPair(prev, cur);
      else show(cur);
      if (!ready) {
        ready = true;
        onReady();
      }
    };
    const onFrame: VideoFrameRequestCallback = (now, meta) => {
      if (!alive) return;
      try {
        grab(now, meta.mediaTime);
      } catch (e) {
        return fail(String(e));
      }
      vfc = video.requestVideoFrameCallback(onFrame);
    };
    const tick = (now: number) => {
      if (!alive) return;
      raf = requestAnimationFrame(tick);
      if (!span) return;
      try {
        if (video.paused) {
          span = 0;
          return show(cur);
        }
        const step = Math.min(factor - 1, Math.max(0, Math.floor(((now - start) / span) * factor)));
        if (step === shown) return;
        shown = step;
        if (step === 0) return show(prev);
        rt.runT(step / factor, mid);
        show(mid);
      } catch (e) {
        fail(String(e));
      }
    };

    // A paused seek does not always fire a frame callback.
    onSeeked = () => {
      if (video.paused) grab(performance.now(), video.currentTime);
    };
    video.addEventListener('seeked', onSeeked);
    vfc = video.requestVideoFrameCallback(onFrame);
    raf = requestAnimationFrame(tick);
    if (video.paused && video.readyState >= 2) grab(performance.now(), video.currentTime);
  };

  init().catch((e) => fail(String(e?.message ?? e)));
  return stop;
}
