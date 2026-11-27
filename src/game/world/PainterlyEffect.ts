import { Color, Uniform } from 'three';
import { BlendFunction, Effect, EffectAttribute } from 'postprocessing';

/**
 * Hand-painted look (Arcane-inspired), as one screen effect:
 *
 * 1. Painterly smoothing: a cheap generalized Kuwahara filter. A 5×5 grid of samples, spaced so it spans
 *    `radius` pixels each way, is split into four overlapping quadrants; each quadrant's mean colour is weighted
 *    by how flat (low-variance) it is, so flat areas smear into soft brush dabs while edges stay crisp. The grid
 *    is rotated and stretched along a slowly varying stroke direction, which gives elongated brush marks
 *    (the "anisotropic-lite" part) without the cost of a structure-tensor pass. 25 texture reads per pixel.
 * 2. Brush/canvas texture: a faint canvas weave plus streaky stroke noise along the same direction.
 * 3. Split tone: shadows pulled toward a cool blue, highlights toward a warm gold, brightness kept.
 * 4. Ink: strong edges (from the quadrant means) darkened slightly, like an inked outline.
 *
 * It samples neighbouring pixels, so it must run in its own pass after tone mapping (MapEffects puts it in an
 * EffectGroup): the Kuwahara weights and the colour split assume display-range colours (0..1), not HDR.
 */
const fragmentShader = /* glsl */ `
uniform float uStrength;
uniform float uRadius;
uniform float uTexture;
uniform float uSplit;
uniform float uInk;
uniform vec3 uWarm;
uniform vec3 uCool;

float ptHash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float ptNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(ptHash(i), ptHash(i + vec2(1.0, 0.0)), f.x), mix(ptHash(i + vec2(0.0, 1.0)), ptHash(i + vec2(1.0, 1.0)), f.x), f.y);
}

float ptLuma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec2 px = uv * resolution;
  float scale = max(1.0, resolution.y / 1080.0);

  // Stroke direction: a smooth field of mostly diagonal strokes (within about ±70° of 35°), varying over a few
  // hundred pixels. A full-turn field would swirl into visible rings in flat areas such as the sky.
  float angle = 0.6 + (ptNoise(px / (260.0 * scale)) - 0.5) * 2.4;
  vec2 dirA = vec2(cos(angle), sin(angle));
  vec2 dirB = vec2(-dirA.y, dirA.x);
  // Grid step (radius / 2 per cell), longer along the stroke than across it.
  float stepPx = uRadius * scale * 0.5;
  vec2 stepA = dirA * stepPx * 1.35 * texelSize;
  vec2 stepB = dirB * stepPx * 0.75 * texelSize;

  vec3 m0 = vec3(0.0); vec3 m1 = vec3(0.0); vec3 m2 = vec3(0.0); vec3 m3 = vec3(0.0);
  vec3 s0 = vec3(0.0); vec3 s1 = vec3(0.0); vec3 s2 = vec3(0.0); vec3 s3 = vec3(0.0);
  for (int j = -2; j <= 2; j++) {
    for (int i = -2; i <= 2; i++) {
      vec3 c = texture2D(inputBuffer, uv + float(i) * stepA + float(j) * stepB).rgb;
      vec3 cc = c * c;
      // Quadrant membership (the centre row and column belong to two or four quadrants).
      float l = step(float(i), 0.0), r = step(0.0, float(i));
      float d = step(float(j), 0.0), u = step(0.0, float(j));
      m0 += c * l * d; s0 += cc * l * d;
      m1 += c * r * d; s1 += cc * r * d;
      m2 += c * l * u; s2 += cc * l * u;
      m3 += c * r * u; s3 += cc * r * u;
    }
  }
  // Each quadrant holds 9 samples.
  m0 /= 9.0; m1 /= 9.0; m2 /= 9.0; m3 /= 9.0;
  float v0 = dot(max(s0 / 9.0 - m0 * m0, 0.0), vec3(1.0));
  float v1 = dot(max(s1 / 9.0 - m1 * m1, 0.0), vec3(1.0));
  float v2 = dot(max(s2 / 9.0 - m2 * m2, 0.0), vec3(1.0));
  float v3 = dot(max(s3 / 9.0 - m3 * m3, 0.0), vec3(1.0));
  // Generalized Kuwahara weights: flatter quadrants win, smoothly (no hard switch, so no blocky artefacts).
  float w0 = 1.0 / (1e-4 + v0 * v0 * 1e3);
  float w1 = 1.0 / (1e-4 + v1 * v1 * 1e3);
  float w2 = 1.0 / (1e-4 + v2 * v2 * 1e3);
  float w3 = 1.0 / (1e-4 + v3 * v3 * 1e3);
  vec3 painted = (m0 * w0 + m1 * w1 + m2 * w2 + m3 * w3) / (w0 + w1 + w2 + w3);
  vec3 color = mix(inputColor.rgb, painted, uStrength);

  // Ink: luminance difference between opposite quadrants marks an edge.
  float gx = ptLuma(m1 + m3) - ptLuma(m0 + m2);
  float gy = ptLuma(m2 + m3) - ptLuma(m0 + m1);
  float edge = smoothstep(0.05, 0.35, length(vec2(gx, gy)) / max(0.15, sqrt(ptLuma(color))));
  color *= 1.0 - edge * uInk * 0.45;

  // Brush and canvas: a fine weave and diagonal streaks, wavy from a gentle warp, centred on 1 so brightness
  // holds. (Fixed axes: projecting onto the varying stroke direction above turns far pixels into rings.)
  vec2 q = vec2(dot(px, vec2(0.83, 0.56)), dot(px, vec2(-0.56, 0.83))) / scale;
  q.y += ptNoise(px / (90.0 * scale)) * 14.0;
  float streak = ptNoise(vec2(q.x * 0.02, q.y * 0.16)) + ptNoise(vec2(q.x * 0.05, q.y * 0.4)) * 0.5 - 0.75;
  // About a 9 px canvas weave: well below the pixel grid's limit, so it does not shimmer when the view moves.
  float weave = sin(px.x / scale * 0.7) * sin(px.y / scale * 0.7) * 0.5;
  color *= 1.0 + (streak * 0.16 + weave * 0.03) * uTexture;

  // Split tone on perceptual brightness: cool shadows, warm highlights, both normalised to keep brightness.
  float lum = sqrt(max(ptLuma(color), 0.0));
  vec3 tint = mix(uCool / ptLuma(uCool), uWarm / ptLuma(uWarm), smoothstep(0.2, 0.75, lum));
  color = mix(color, color * tint, uSplit);

  outputColor = vec4(clamp(color, 0.0, 1.0), inputColor.a);
}
`;

export interface PainterlyOptions {
  strength?: number;
  radius?: number;
  brush?: number;
  splitTone?: number;
  ink?: number;
  warm?: string;
  cool?: string;
}

export class PainterlyEffect extends Effect {
  constructor({ strength = 0.85, radius = 3.5, brush = 0.5, splitTone = 0.35, ink = 0.5, warm = '#ffd3a1', cool = '#9fb8ff' }: PainterlyOptions = {}) {
    super('PainterlyEffect', fragmentShader, {
      blendFunction: BlendFunction.NORMAL,
      attributes: EffectAttribute.CONVOLUTION,
      uniforms: new Map<string, Uniform>([
        ['uStrength', new Uniform(strength)],
        ['uRadius', new Uniform(radius)],
        ['uTexture', new Uniform(brush)],
        ['uSplit', new Uniform(splitTone)],
        ['uInk', new Uniform(ink)],
        ['uWarm', new Uniform(new Color(warm))],
        ['uCool', new Uniform(new Color(cool))],
      ]),
    });
  }

  private setUniform(name: string, v: number) {
    this.uniforms.get(name)!.value = v;
  }
  get strength() {
    return this.uniforms.get('uStrength')!.value as number;
  }
  set strength(v: number) {
    this.setUniform('uStrength', v);
  }
  get radius() {
    return this.uniforms.get('uRadius')!.value as number;
  }
  set radius(v: number) {
    this.setUniform('uRadius', v);
  }
  get brush() {
    return this.uniforms.get('uTexture')!.value as number;
  }
  set brush(v: number) {
    this.setUniform('uTexture', v);
  }
  get splitTone() {
    return this.uniforms.get('uSplit')!.value as number;
  }
  set splitTone(v: number) {
    this.setUniform('uSplit', v);
  }
  get ink() {
    return this.uniforms.get('uInk')!.value as number;
  }
  set ink(v: number) {
    this.setUniform('uInk', v);
  }
}
