import { CanvasTexture, Color, DoubleSide, Group, InstancedMesh, MathUtils, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, Quaternion, SphereGeometry, Vector3 } from 'three';

/**
 * Show paint for the title and the character page: glossy paintballs that fly, burst into droplets, and splat on the
 * "glass" between you and the stage. No physics world: these scenes stand on their own, before any map has loaded.
 */
const BALLS = 48;
const DROPS = 220;
const SPLATS = 22;
const HIDE = new Matrix4().makeScale(0, 0, 0);
const tmpM = new Matrix4();
const tmpQ = new Quaternion();
const tmpV = new Vector3();
const tmpS = new Vector3();
const UP = new Vector3(0, 1, 0);

interface Ball {
  on: boolean;
  p: Vector3;
  v: Vector3;
  r: number;
  color: string;
  life: number;
}
interface Drop {
  p: Vector3;
  v: Vector3;
  r: number;
  life: number;
}

let splatTextures: CanvasTexture[] | null = null;
/** A few white splat shapes (tinted by their material), drawn once. */
function splatShapes(): CanvasTexture[] {
  if (splatTextures) return splatTextures;
  splatTextures = [3, 11, 29].map((seed) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const g = canvas.getContext('2d')!;
    let s = seed;
    const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.arc(128, 128, 56, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = '#ffffff';
    g.lineCap = 'round';
    const arms = 11;
    for (let i = 0; i < arms; i++) {
      const a = (i / arms) * Math.PI * 2 + rnd() * 0.4;
      const len = 62 + rnd() * 50;
      g.lineWidth = 12 + rnd() * 18;
      g.beginPath();
      g.moveTo(128 + Math.cos(a) * 40, 128 + Math.sin(a) * 40);
      g.lineTo(128 + Math.cos(a) * len * 0.9, 128 + Math.sin(a) * len * 0.9);
      g.stroke();
      g.beginPath();
      g.arc(128 + Math.cos(a) * len, 128 + Math.sin(a) * len, 8 + rnd() * 10, 0, Math.PI * 2);
      g.fill();
    }
    // A wet highlight and a shaded rim.
    g.globalCompositeOperation = 'source-atop';
    const shade = g.createRadialGradient(112, 104, 10, 128, 128, 118);
    shade.addColorStop(0, 'rgba(255,255,255,1)');
    shade.addColorStop(0.55, 'rgba(232,232,232,1)');
    shade.addColorStop(1, 'rgba(176,176,176,1)');
    g.fillStyle = shade;
    g.fillRect(0, 0, 256, 256);
    return new CanvasTexture(canvas);
  });
  return splatTextures;
}

export class PaintFx {
  readonly root = new Group();
  /** Where paintballs stop: a plane facing the viewer at this z (null: they fly on). */
  glass: number | null = null;
  private balls: Ball[] = Array.from({ length: BALLS }, () => ({ on: false, p: new Vector3(), v: new Vector3(), r: 0.05, color: '#fff', life: 0 }));
  private drops: Drop[] = Array.from({ length: DROPS }, () => ({ p: new Vector3(), v: new Vector3(), r: 0, life: 0 }));
  private splats: { mesh: Mesh<PlaneGeometry, MeshBasicMaterial>; age: number; size: number; y: number }[] = [];
  private ballMesh: InstancedMesh;
  private dropMesh: InstancedMesh;
  private nextDrop = 0;
  private nextSplat = 0;
  private color = new Color();
  private trash: { dispose(): void }[] = [];

  constructor() {
    const ball = new SphereGeometry(1, 14, 10);
    const drop = new SphereGeometry(1, 8, 6);
    const wet = new MeshStandardMaterial({ roughness: 0.12, metalness: 0, emissive: '#ffffff', emissiveIntensity: 0.0 });
    this.ballMesh = new InstancedMesh(ball, wet, BALLS);
    this.dropMesh = new InstancedMesh(drop, wet, DROPS);
    const plane = new PlaneGeometry(1, 1);
    this.trash.push(ball, drop, wet, plane, this.ballMesh, this.dropMesh);
    for (const m of [this.ballMesh, this.dropMesh]) {
      m.frustumCulled = false;
      for (let i = 0; i < m.count; i++) {
        m.setMatrixAt(i, HIDE);
        m.setColorAt(i, this.color.set('#ffffff'));
      }
      this.root.add(m);
    }
    const shapes = splatShapes();
    for (let i = 0; i < SPLATS; i++) {
      const mat = new MeshBasicMaterial({ map: shapes[i % shapes.length], transparent: true, depthWrite: false, side: DoubleSide });
      const mesh = new Mesh(plane, mat);
      mesh.visible = false;
      mesh.renderOrder = 5;
      this.trash.push(mat);
      this.root.add(mesh);
      this.splats.push({ mesh, age: 9, size: 1, y: 0 });
    }
  }

  shoot(from: Vector3, dir: Vector3, speed: number, color: string, r = 0.05): void {
    const b = this.balls.find((x) => !x.on) ?? this.balls[0];
    b.on = true;
    b.p.copy(from);
    b.v.copy(dir).setLength(speed);
    b.r = r;
    b.color = color;
    b.life = 2;
  }

  /** Droplets flying off from a point, mostly along `dir`. */
  burst(at: Vector3, color: string, n = 14, power = 2.2, dir?: Vector3): void {
    this.color.set(color);
    for (let k = 0; k < n; k++) {
      const i = this.nextDrop++ % DROPS;
      const d = this.drops[i];
      d.p.copy(at);
      d.v.set(Math.random() * 2 - 1, Math.random() * 1.6 - 0.3, Math.random() * 2 - 1).setLength(power * (0.4 + Math.random() * 0.8));
      if (dir) d.v.addScaledVector(dir, power * 0.6);
      d.r = 0.012 + Math.random() * 0.03;
      d.life = 0.5 + Math.random() * 0.5;
      this.dropMesh.setColorAt(i, this.color);
    }
    if (this.dropMesh.instanceColor) this.dropMesh.instanceColor.needsUpdate = true;
  }

  /** A splat on the glass. */
  splat(x: number, y: number, z: number, color: string, size = 0.42): void {
    const s = this.splats[this.nextSplat++ % SPLATS];
    s.age = 0;
    s.size = size * (0.8 + Math.random() * 0.5);
    s.y = y;
    s.mesh.position.set(x, y, z);
    s.mesh.rotation.z = Math.random() * Math.PI * 2;
    s.mesh.material.color.set(color);
    s.mesh.visible = true;
  }

  /** Paintballs reaching a bubble bounce off it, back the way they came. */
  bounceOff(center: Vector3, radius: number): void {
    for (const b of this.balls) {
      if (!b.on || b.p.distanceToSquared(center) > radius * radius) continue;
      const n = tmpV.subVectors(b.p, center).normalize();
      const into = b.v.dot(n);
      if (into >= 0) continue;
      b.v.addScaledVector(n, -2 * into).multiplyScalar(0.8);
      b.v.y += 1.2;
      this.burst(b.p, b.color, 7, 1.6, n);
    }
  }

  step(dt: number): void {
    this.balls.forEach((b, i) => {
      if (b.on) {
        b.life -= dt;
        b.v.y -= 1.5 * dt;
        b.p.addScaledVector(b.v, dt);
        if (this.glass !== null && b.v.z > 0 && b.p.z >= this.glass) {
          b.on = false;
          // (None right in the middle: it would hide the face.)
          if (Math.abs(b.p.x) > 0.42) this.splat(b.p.x, b.p.y, this.glass, b.color, b.r * 7);
          this.burst(b.p, b.color, 6, 1.4);
        } else if (b.life <= 0) b.on = false;
      }
      if (b.on) {
        // Stretched along its flight.
        const fast = Math.min(1.6, b.v.length() * 0.09);
        tmpQ.setFromUnitVectors(UP, tmpV.copy(b.v).normalize());
        this.ballMesh.setMatrixAt(i, tmpM.compose(b.p, tmpQ, tmpS.set(b.r, b.r * (1 + fast), b.r)));
        this.ballMesh.setColorAt(i, this.color.set(b.color));
      } else this.ballMesh.setMatrixAt(i, HIDE);
    });
    this.ballMesh.instanceMatrix.needsUpdate = true;
    if (this.ballMesh.instanceColor) this.ballMesh.instanceColor.needsUpdate = true;
    this.drops.forEach((d, i) => {
      if (d.life > 0) {
        d.life -= dt;
        d.v.y -= 6 * dt;
        d.p.addScaledVector(d.v, dt);
      }
      const r = d.life > 0 ? d.r * Math.min(1, d.life * 5) : 0;
      this.dropMesh.setMatrixAt(i, r ? tmpM.compose(d.p, tmpQ.identity(), tmpS.setScalar(r)) : HIDE);
    });
    this.dropMesh.instanceMatrix.needsUpdate = true;
    for (const s of this.splats) {
      if (!s.mesh.visible) continue;
      s.age += dt;
      // Pops out, hangs, then runs down and fades.
      const pop = s.age < 0.12 ? MathUtils.smoothstep(s.age / 0.12, 0, 1) * 1.15 : 1;
      const run = Math.max(0, s.age - 0.5);
      s.mesh.scale.set(s.size * pop, s.size * pop, 1);
      s.mesh.position.y = s.y - run * run * 0.35;
      s.mesh.material.opacity = Math.max(0, 0.95 - run * 0.9);
      if (s.age > 1.6) s.mesh.visible = false;
    }
  }

  clear(): void {
    for (const b of this.balls) b.on = false;
    for (const d of this.drops) d.life = 0;
    for (const s of this.splats) s.mesh.visible = false;
  }

  dispose(): void {
    this.trash.forEach((t) => t.dispose());
  }
}
