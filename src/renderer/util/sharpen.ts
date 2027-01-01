// Three sharpeners, all run as the last step (after any upscale):
//  - CAS (AMD FidelityFX): natural.
//  - RCAS (AMD FSR 1): crisper.
//  - NIS (NVIDIA Image Scaling): follows edge direction; runs on any GPU.
// The sample radius follows the on-screen size, so a large picture shrunk into
// a small player does not average the sharpening away.

export const SHARPENERS = ['cas', 'rcas', 'nis'] as const;
export type Sharpener = (typeof SHARPENERS)[number];

// Needs a `load(offset: vec2i) -> vec3f` function in the host shader.
// p = (strength: 0..10; texels per screen pixel, 0 CAS / 1 RCAS / 2 NIS, unused)
export const SHARPEN_WGSL = /* wgsl */ `
fn luma(v: vec3f) -> f32 {
  return dot(v, vec3f(0.2126, 0.7152, 0.0722));
}
fn cas(strength: f32, r: i32) -> vec3f {
  let c = load(vec2i(0, 0));
  let n = load(vec2i(0, -r));
  let s = load(vec2i(0, r));
  let w = load(vec2i(-r, 0));
  let e = load(vec2i(r, 0));
  let mn = min(c, min(min(n, s), min(w, e)));
  let mx = max(c, max(max(n, s), max(w, e)));
  let amp = sqrt(clamp(min(mn, 1.0 - mx) / max(mx, vec3f(0.0001)), vec3f(0.0), vec3f(1.0)));
  let k = amp * (-1.0 / mix(8.0, 4.5, min(strength, 1.0)));
  let sharp = clamp((c + (n + s + w + e) * k) / (1.0 + 4.0 * k), vec3f(0.0), vec3f(1.0));
  return clamp(mix(c, sharp, strength * 2.0), vec3f(0.0), vec3f(1.0));
}
// RCAS, from AMD FidelityFX Super Resolution 1 (MIT). 1x is its maximum
// sharpness; higher values push the same change further.
fn rcas(strength: f32, r: i32) -> vec3f {
  let b = load(vec2i(0, -r));
  let d = load(vec2i(-r, 0));
  let e = load(vec2i(0, 0));
  let f = load(vec2i(r, 0));
  let h = load(vec2i(0, r));
  let mn4 = min(min(b, d), min(f, h));
  let mx4 = max(max(b, d), max(f, h));
  let hit_min = min(mn4, e) / max(4.0 * mx4, vec3f(0.0001));
  let hit_max = (vec3f(1.0) - max(mx4, e)) / min(4.0 * mn4 - vec3f(4.0), vec3f(-0.0001));
  let lobe3 = max(-hit_min, hit_max);
  let lobe = max(-0.1875, min(max(lobe3.r, max(lobe3.g, lobe3.b)), 0.0));
  let sharp = (lobe * (b + d + f + h) + e) / (4.0 * lobe + 1.0);
  return clamp(mix(e, sharp, strength), vec3f(0.0), vec3f(1.0));
}
// NVSharpen, from the NVIDIA Image Scaling SDK 1.0.3 (MIT), SDR settings.
// 1x is its 100% sharpness; higher values push the same change further.
fn nis_usm(p0: f32, p1: f32, p2: f32, p3: f32, p4: f32, amount: f32, lim: f32) -> f32 {
  let usm = clamp((-0.6001 * p1 + 1.2002 * p2 - 0.6001 * p3) * amount, -lim, lim);
  let a_cont = max(max(p0, p1), p2) - min(min(p0, p1), p2);
  let b_cont = max(max(p2, p3), p4) - min(min(p2, p3), p4);
  let ratio = max(a_cont, b_cont) / (min(a_cont, b_cont) + 1.0 / 255.0);
  return usm * (1.0 - clamp((ratio - 2.0) / 8.0, 0.0, 1.0));
}
fn nis(strength: f32, r: i32) -> vec3f {
  var p: array<f32, 25>; // row * 5 + column
  for (var y = 0; y < 5; y++) {
    for (var x = 0; x < 5; x++) {
      p[y * 5 + x] = luma(load(vec2i(x - 2, y - 2) * r));
    }
  }
  let slider = min(strength, 1.0) - 0.5;
  let upper = slider >= 0.0;
  let strength_min = max(0.0, 0.4 + slider * select(1.0, 1.25, upper) * 1.2);
  let strength_max = 1.6 + slider * select(1.75, 1.25, upper) * 1.8;
  let limit_scale = select(1.0, 1.25, upper);
  let limit_min = max(0.1, 0.14 + slider * limit_scale * 0.32);
  let limit_max = 0.5 + slider * limit_scale * 0.6;
  let c = p[12];
  let ramp = 1.0 - clamp((c - 0.45) / 0.45, 0.0, 1.0);
  let amount = ramp * (strength_max - strength_min) + strength_min;
  let lim = (ramp * (limit_max - limit_min) + limit_min) * c;

  let usm = vec4f(
    nis_usm(p[2], p[7], c, p[17], p[22], amount, lim),
    nis_usm(p[10], p[11], c, p[13], p[14], amount, lim),
    nis_usm(p[6], mix(p[11], p[7], 0.5), c, mix(p[17], p[13], 0.5), p[18], amount, lim),
    nis_usm(p[16], mix(p[17], p[11], 0.5), c, mix(p[13], p[7], 0.5), p[8], amount, lim));

  // Edge map over the inner 3x3
  let g0 = abs(p[6] + p[7] + p[8] - p[16] - p[17] - p[18]);
  let g45 = abs(p[11] + p[6] + p[7] - p[17] - p[18] - p[13]);
  let g90 = abs(p[6] + p[11] + p[16] - p[8] - p[13] - p[18]);
  let g135 = abs(p[11] + p[16] + p[17] - p[7] - p[8] - p[13]);
  let max_a = max(g0, g90);
  let min_a = min(g0, g90);
  let max_d = max(g45, g135);
  let min_d = min(g45, g135);
  if (max_a + max_d == 0.0) {
    return load(vec2i(0, 0));
  }
  let share = min(max_a / (max_a + max_d), 1.0);
  let ratio = 2.0 * 1127.0 / 1024.0;
  let thres = 64.0 / 1024.0;
  let on_a = max_a > min_a * ratio && max_a > thres && max_a > min_d;
  let on_d = max_d > min_d * ratio && max_d > thres && max_d > min_a;
  let wa = select(1.0, share, on_a && on_d);
  let wd = select(1.0, 1.0 - share, on_a && on_d);
  var w = vec4f(0.0);
  if (on_a) {
    if (max_a == g0) { w.x = wa; } else { w.y = wa; }
  }
  if (on_d) {
    if (max_d == g45) { w.z = wd; } else { w.w = wd; }
  }
  let delta = dot(usm, w) * max(strength, 1.0);
  return clamp(load(vec2i(0, 0)) + vec3f(delta), vec3f(0.0), vec3f(1.0));
}
fn sharpen(p: vec4f) -> vec3f {
  let r = i32(clamp(round(p.y), 1.0, 4.0));
  if (p.x <= 0.0) {
    return load(vec2i(0, 0));
  }
  if (p.z > 1.5) {
    return nis(p.x, r);
  }
  if (p.z > 0.5) {
    return rcas(p.x, r);
  }
  return cas(p.x, r);
}
`;

/** Texels of a tw x th picture that land on one screen pixel of the canvas. */
export function texelsPerPixel(canvas: HTMLCanvasElement, tw: number, th: number): number {
  const box = canvas.getBoundingClientRect();
  const fit = Math.min(box.width / tw, box.height / th) * window.devicePixelRatio;
  return fit > 0 ? 1 / fit : 1;
}

// Extra stage for anime4k-webgpu's render() chain.
export class SharpenPipeline {
  private out: GPUTexture;
  private buf: GPUBuffer;
  private pipe: GPUComputePipeline;
  private bind: GPUBindGroup;

  constructor(
    private device: GPUDevice,
    input: GPUTexture,
    private params: () => [number, number, number]
  ) {
    this.out = device.createTexture({
      size: [input.width, input.height],
      format: 'rgba16float',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING
    });
    this.buf = device.createBuffer({
      size: 16,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
    });
    const module = device.createShaderModule({
      code: /* wgsl */ `
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var dst: texture_storage_2d<rgba16float, write>;
@group(0) @binding(2) var<uniform> amount: vec4f;
var<private> at: vec2i;
fn load(o: vec2i) -> vec3f {
  let max_xy = vec2i(textureDimensions(src)) - 1;
  return textureLoad(src, clamp(at + o, vec2i(0), max_xy), 0).rgb;
}
${SHARPEN_WGSL}
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  at = vec2i(id.xy);
  textureStore(dst, at, vec4f(sharpen(amount), 1.0));
}`
    });
    this.pipe = device.createComputePipeline({
      layout: 'auto',
      compute: { module, entryPoint: 'main' }
    });
    this.bind = device.createBindGroup({
      layout: this.pipe.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: input.createView() },
        { binding: 1, resource: this.out.createView() },
        { binding: 2, resource: { buffer: this.buf } }
      ]
    });
  }

  updateParam() {}

  pass(enc: GPUCommandEncoder) {
    this.device.queue.writeBuffer(this.buf, 0, new Float32Array([...this.params(), 0]));
    const p = enc.beginComputePass();
    p.setPipeline(this.pipe);
    p.setBindGroup(0, this.bind);
    p.dispatchWorkgroups(Math.ceil(this.out.width / 8), Math.ceil(this.out.height / 8));
    p.end();
  }

  getOutputTexture() {
    return this.out;
  }
}
