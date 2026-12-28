import { CanvasTexture, Color, LinearMipmapLinearFilter, SRGBColorSpace, type Material, type WebGLProgramParametersWithUniforms } from 'three';

/**
 * Material tweaks for the painterly look of the blaster, balloons and buddies (shader patches on three's
 * standard material), and the procedural splat texture.
 */

export interface StylizeOptions {
  /** Glowing fresnel rim (added light at grazing angles), and its strength and tightness. */
  rimColor?: string;
  rimStrength?: number;
  rimPower?: number;
  /**
   * View-model depth: squeeze the object's depth into the nearest `viewDepth` share of the depth range, so it
   * is always drawn in front of the world (never clips into walls) yet still depth-sorts against itself and
   * keeps writing depth for screen effects. Only for objects held right in front of the camera.
   */
  viewDepth?: number;
}

/** Patches a MeshStandardMaterial / MeshPhysicalMaterial in place and returns it. */
export function stylize<M extends Material>(material: M, { rimColor = '#ffd9a0', rimStrength = 0.6, rimPower = 3, viewDepth }: StylizeOptions = {}): M {
  const rim = new Color(rimColor).multiplyScalar(rimStrength);
  const previous = material.onBeforeCompile;
  material.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms, renderer) => {
    previous?.call(material, shader, renderer);
    shader.uniforms.uRimColor = { value: rim };
    shader.uniforms.uRimPower = { value: rimPower };
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', 'uniform vec3 uRimColor;\nuniform float uRimPower;\nvoid main() {')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        {
          float rimF = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), uRimPower);
          totalEmissiveRadiance += uRimColor * rimF;
        }`,
      );
    if (viewDepth !== undefined)
      shader.vertexShader = shader.vertexShader.replace(
        '#include <project_vertex>',
        // NDC depth z/w mapped from [-1, 1] into [-1, -1 + 2k]: z' = -w + (z + w)·k.
        `#include <project_vertex>
        gl_Position.z = -gl_Position.w + (gl_Position.z + gl_Position.w) * ${viewDepth.toFixed(5)};`,
      );
  };
  const key = `stylize:${rimColor}:${rimStrength}:${rimPower}:${viewDepth ?? 'world'}`;
  material.customProgramCacheKey = () => key;
  return material;
}

/** Deterministic random numbers for the splat shapes (same splats every run). */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Number of splat shapes in the atlas (2 × 2). */
export const SPLAT_VARIANTS = 4;

/**
 * A 2 × 2 atlas of splotchy paint splats on a canvas: white-to-grey shading (the instance colour tints it, and
 * the same channel doubles as a bump map so each splat is a slightly domed, glossy blob), with alpha for the
 * shape. Each splat is a wobbly blob plus a few droplets and short streaks flung outwards.
 */
export function makeSplatAtlas(size = 512): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d')!;
  const cell = size / 2;
  for (let v = 0; v < SPLAT_VARIANTS; v++) {
    const rand = rng(1234 + v * 977);
    const cx = (v % 2) * cell + cell / 2;
    const cy = Math.floor(v / 2) * cell + cell / 2;
    const R = cell * 0.24; // leaves room for streaks and droplets inside the cell
    const grad = (x: number, y: number, r: number) => {
      const gr = g.createRadialGradient(x - r * 0.25, y - r * 0.25, r * 0.05, x, y, r * 1.1);
      gr.addColorStop(0, '#ffffff');
      gr.addColorStop(0.7, '#e6e6e6');
      gr.addColorStop(1, '#a8a8a8');
      return gr;
    };
    g.save();
    g.filter = 'blur(1.2px)';
    // Main blob: radius wobbling with a few random harmonics.
    const harmonics = [3, 5, 7, 11].map((k) => ({ k, a: (0.05 + rand() * 0.1) / Math.sqrt(k / 3), p: rand() * Math.PI * 2 }));
    g.beginPath();
    for (let i = 0; i <= 96; i++) {
      const t = (i / 96) * Math.PI * 2;
      let r = R;
      for (const h of harmonics) r += R * h.a * Math.sin(h.k * t + h.p);
      const x = cx + Math.cos(t) * r;
      const y = cy + Math.sin(t) * r;
      if (i === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.closePath();
    g.fillStyle = grad(cx, cy, R);
    g.fill();
    // Streaks: tapered spikes flung out of the blob.
    const streaks = 4 + Math.floor(rand() * 4);
    for (let i = 0; i < streaks; i++) {
      const t = rand() * Math.PI * 2;
      const len = R * (1.25 + rand() * 0.5);
      const w = R * (0.08 + rand() * 0.08);
      const nx = -Math.sin(t);
      const ny = Math.cos(t);
      g.beginPath();
      g.moveTo(cx + Math.cos(t) * R * 0.6 + nx * w, cy + Math.sin(t) * R * 0.6 + ny * w);
      g.lineTo(cx + Math.cos(t) * len, cy + Math.sin(t) * len);
      g.lineTo(cx + Math.cos(t) * R * 0.6 - nx * w, cy + Math.sin(t) * R * 0.6 - ny * w);
      g.closePath();
      g.fillStyle = '#d0d0d0';
      g.fill();
      // A droplet at the end of some streaks.
      if (rand() < 0.7) {
        const dr = w * (0.9 + rand());
        const dx = cx + Math.cos(t) * (len + dr * 0.6);
        const dy = cy + Math.sin(t) * (len + dr * 0.6);
        g.beginPath();
        g.arc(dx, dy, dr, 0, Math.PI * 2);
        g.fillStyle = grad(dx, dy, dr);
        g.fill();
      }
    }
    // Loose droplets around the blob.
    const drops = 5 + Math.floor(rand() * 6);
    for (let i = 0; i < drops; i++) {
      const t = rand() * Math.PI * 2;
      const d = R * (1.15 + rand() * 0.6);
      const dr = R * (0.04 + rand() * 0.09);
      const dx = cx + Math.cos(t) * d;
      const dy = cy + Math.sin(t) * d;
      g.beginPath();
      g.arc(dx, dy, dr, 0, Math.PI * 2);
      g.fillStyle = grad(dx, dy, dr);
      g.fill();
    }
    g.restore();
  }
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.anisotropy = 4;
  return tex;
}
