// Contraction animation for a selected muscle.
//
// The muscle is drawn with a material whose vertex shader does two things:
//  1. Contraction: the belly shortens along the muscle's long axis and thickens across it
//     (roughly keeping its volume), with the tendinous ends kept in place.
//  2. Skinning: each vertex follows the bone it lies on, so the muscle stays attached while the
//     joint it crosses moves. Weights come from the distance to each moving bone segment,
//     measured once on the CPU (three-mesh-bvh) and blended smoothly where the muscle crosses
//     the joint.
// Bones are moved by setting their node matrices each frame.

import * as THREE from 'three';
import type { Atlas } from '../data/meta';
import type { Viewer } from '../viewer/Viewer';
import { Squeezer } from '../physio/scene';
import type { Motion } from './motions';
import { measurePivots, movingSegments, poseAt, rigFor, segmentMatrices, type Rig, type Seg, type Side } from './rig';

const MUSCLE_COLOR = 0xb8463c;
const GLOW = new THREE.Color(0xff5a3a);
/** how far (m) from the muscle a bone may be to take part in its weighting */
const NEAR = 0.025;
/** softness (m) of the blend between bones */
const SIGMA = 0.006;
const VOXEL = 0.003;

interface ItemRig {
  id: number;
  side: Side;
  slots: (Seg | null)[]; // slot 0 = fixed skeleton
  uniforms: {
    uSeg0: { value: THREE.Matrix4 };
    uSeg1: { value: THREE.Matrix4 };
    uSeg2: { value: THREE.Matrix4 };
    uSeg3: { value: THREE.Matrix4 };
    uC: { value: THREE.Vector3 };
    uE1: { value: THREE.Vector3 };
    uE2: { value: THREE.Vector3 };
    uE3: { value: THREE.Vector3 };
    uHalf: { value: number };
    uLevel: { value: number };
    uAmp: { value: number };
    uRing: { value: number };
    uGlow: { value: THREE.Color };
  };
  material: THREE.MeshStandardMaterial;
}

/** Right-side (or midline) bounds of an item: left items are mirrored back. */
function rightBounds(atlas: Atlas, id: number): number[] | null {
  const it = atlas.items[id];
  const b = it.b;
  if (!b) return null;
  return it.sd === 'l' ? [-b[3], b[1], b[2], -b[0], b[4], b[5]] : b;
}

function boxGap(a: number[], b: number[]): number {
  let d2 = 0;
  for (let k = 0; k < 3; k++) {
    const g = Math.max(0, a[k] - b[k + 3], b[k] - a[k + 3]);
    d2 += g * g;
  }
  return Math.sqrt(d2);
}

/** World positions of an item's vertices, mirrored to the right side for left items. */
function itemVertices(viewer: Viewer, id: number, mirror: boolean): { mesh: THREE.Mesh; pos: Float32Array }[] {
  const out: { mesh: THREE.Mesh; pos: Float32Array }[] = [];
  const v = new THREE.Vector3();
  for (const mesh of viewer.meshes[id]) {
    mesh.updateMatrixWorld(true);
    const attr = mesh.geometry.getAttribute('position');
    const pos = new Float32Array(attr.count * 3);
    for (let i = 0; i < attr.count; i++) {
      v.fromBufferAttribute(attr, i).applyMatrix4(mesh.matrixWorld);
      pos[i * 3] = mirror ? -v.x : v.x;
      pos[i * 3 + 1] = v.y;
      pos[i * 3 + 2] = v.z;
    }
    out.push({ mesh, pos });
  }
  return out;
}

/** Principal axes of a point cloud (longest first). */
function principalAxes(pts: Float32Array[]): { c: THREE.Vector3; e: THREE.Vector3[]; half: number } {
  const c = new THREE.Vector3();
  let n = 0;
  const stride = Math.max(1, Math.floor(pts.reduce((s, p) => s + p.length / 3, 0) / 6000));
  for (const p of pts) for (let i = 0; i < p.length; i += 3 * stride) { c.x += p[i]; c.y += p[i + 1]; c.z += p[i + 2]; n++; }
  c.divideScalar(Math.max(1, n));
  const C = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (const p of pts) {
    for (let i = 0; i < p.length; i += 3 * stride) {
      const d = [p[i] - c.x, p[i + 1] - c.y, p[i + 2] - c.z];
      for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) C[a * 3 + b] += d[a] * d[b];
    }
  }
  const { vectors } = jacobi3(C);
  const e = vectors.map((v) => new THREE.Vector3(v[0], v[1], v[2]).normalize());
  let half = 0;
  for (const p of pts) {
    for (let i = 0; i < p.length; i += 3 * stride) {
      const s = Math.abs((p[i] - c.x) * e[0].x + (p[i + 1] - c.y) * e[0].y + (p[i + 2] - c.z) * e[0].z);
      if (s > half) half = s;
    }
  }
  return { c, e, half: Math.max(half, 0.004) };
}

/** Eigen-decomposition of a symmetric 3x3 matrix; eigenvectors sorted by descending eigenvalue. */
function jacobi3(m: number[]): { values: number[]; vectors: number[][] } {
  const a = m.slice();
  const v = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  for (let sweep = 0; sweep < 24; sweep++) {
    const off = Math.abs(a[1]) + Math.abs(a[2]) + Math.abs(a[5]);
    if (off < 1e-14) break;
    for (const [p, q] of [[0, 1], [0, 2], [1, 2]]) {
      const apq = a[p * 3 + q];
      if (Math.abs(apq) < 1e-18) continue;
      const theta = (a[q * 3 + q] - a[p * 3 + p]) / (2 * apq);
      const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
      const cs = 1 / Math.sqrt(t * t + 1), sn = t * cs;
      for (let k = 0; k < 3; k++) {
        const akp = a[k * 3 + p], akq = a[k * 3 + q];
        a[k * 3 + p] = cs * akp - sn * akq;
        a[k * 3 + q] = sn * akp + cs * akq;
      }
      for (let k = 0; k < 3; k++) {
        const apk = a[p * 3 + k], aqk = a[q * 3 + k];
        a[p * 3 + k] = cs * apk - sn * aqk;
        a[q * 3 + k] = sn * apk + cs * aqk;
      }
      for (let k = 0; k < 3; k++) {
        const vkp = v[k * 3 + p], vkq = v[k * 3 + q];
        v[k * 3 + p] = cs * vkp - sn * vkq;
        v[k * 3 + q] = sn * vkp + cs * vkq;
      }
    }
  }
  const idx = [0, 1, 2].sort((x, y) => a[y * 4] - a[x * 4]);
  return { values: idx.map((i) => a[i * 4]), vectors: idx.map((i) => [v[i], v[3 + i], v[6 + i]]) };
}

/** Distance from a world point to the surface of a set of (right-side) bone items. */
class BoneDistance {
  private meshes: { inv: THREE.Matrix4; scale: number; bvh: any; box: THREE.Box3 }[] = [];
  private local = new THREE.Vector3();
  private hit = { point: new THREE.Vector3(), distance: 0, faceIndex: 0 };
  constructor(viewer: Viewer, ids: number[]) {
    for (const id of ids) {
      for (const m of viewer.meshes[id]) {
        const g = m.geometry as any;
        if (!g.boundsTree) g.computeBoundsTree({ maxLeafTris: 8 });
        m.updateMatrixWorld(true);
        if (!g.boundingBox) g.computeBoundingBox();
        this.meshes.push({
          inv: m.matrixWorld.clone().invert(),
          scale: Math.cbrt(Math.abs(m.matrixWorld.determinant())) || 1,
          bvh: g.boundsTree,
          box: g.boundingBox.clone().applyMatrix4(m.matrixWorld),
        });
      }
    }
  }
  get empty() {
    return this.meshes.length === 0;
  }
  dist(p: THREE.Vector3, cap: number): number {
    let best = cap;
    for (const m of this.meshes) {
      if (m.box.distanceToPoint(p) >= best) continue;
      this.local.copy(p).applyMatrix4(m.inv);
      const r = m.bvh.closestPointToPoint(this.local, this.hit, 0, best / m.scale);
      if (r) best = Math.min(best, r.distance * m.scale);
    }
    return best;
  }
}

const skinCache = new WeakMap<THREE.BufferGeometry, string>();

/** Compute per-vertex bone weights for one muscle item (stored as the aSkinW attribute). */
async function skinItem(viewer: Viewer, atlas: Atlas, rig: Rig, id: number, moving: Set<Seg>, yieldFn: () => Promise<void>): Promise<(Seg | null)[]> {
  const it = atlas.items[id];
  const rb = rightBounds(atlas, id);
  const slots: (Seg | null)[] = [null];
  const groups: number[][] = [];
  if (rb && moving.size) {
    const cands: { s: Seg; gap: number; ids: number[] }[] = [];
    for (const [s, ids] of rig.items.r) {
      let gap = Infinity;
      for (const b of ids) {
        const bb = rightBounds(atlas, b);
        if (bb) gap = Math.min(gap, boxGap(rb, bb));
      }
      if (gap < NEAR) cands.push({ s, gap, ids });
    }
    // only bother when the muscle lies on a segment that moves
    if (cands.some((c) => moving.has(c.s))) {
      cands.sort((a, b) => a.gap - b.gap);
      for (const c of cands.slice(0, 3)) {
        slots.push(c.s);
        groups.push(c.ids);
      }
    }
  }
  const sig = slots.join(',');
  const meshes = viewer.meshes[id];
  if (meshes.every((m) => skinCache.get(m.geometry) === sig)) return slots;

  if (slots.length === 1) {
    for (const m of meshes) {
      const n = m.geometry.getAttribute('position').count;
      const w = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) w[i * 4] = 1;
      m.geometry.setAttribute('aSkinW', new THREE.BufferAttribute(w, 4));
      skinCache.set(m.geometry, sig);
    }
    return slots;
  }

  const fixedIds = rig.fixed.filter((b) => {
    const bb = rightBounds(atlas, b);
    return bb && atlas.items[b].sd !== 'l' && boxGap(rb!, bb) < NEAR;
  });
  const dists = [new BoneDistance(viewer, fixedIds), ...groups.map((g) => new BoneDistance(viewer, g.filter((b) => atlas.items[b].sd !== 'l')))];
  const cache = new Map<number, Float32Array>();
  const p = new THREE.Vector3();
  let t0 = performance.now();
  for (const { mesh, pos } of itemVertices(viewer, id, it.sd === 'l')) {
    const n = pos.length / 3;
    const w = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
      const key = Math.round(x / VOXEL) + 1000 + 4000 * (Math.round(y / VOXEL) + 1000 + 4000 * (Math.round(z / VOXEL) + 1000));
      let cw = cache.get(key);
      if (!cw) {
        p.set(x, y, z);
        const d = dists.map((bd) => (bd.empty ? Infinity : bd.dist(p, 0.2)));
        const dmin = Math.min(...d);
        cw = new Float32Array(4);
        let sum = 0;
        for (let k = 0; k < d.length; k++) {
          cw[k] = Number.isFinite(d[k]) ? Math.exp(-(d[k] - dmin) / SIGMA) : 0;
          sum += cw[k];
        }
        if (sum > 0) for (let k = 0; k < 4; k++) cw[k] /= sum;
        else cw[0] = 1;
        cache.set(key, cw);
        if (performance.now() - t0 > 24) {
          await yieldFn();
          t0 = performance.now();
        }
      }
      w.set(cw, i * 4);
    }
    mesh.geometry.setAttribute('aSkinW', new THREE.BufferAttribute(w, 4));
    skinCache.set(mesh.geometry, sig);
  }
  return slots;
}

function contractionMaterial(u: ItemRig['uniforms']): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ color: MUSCLE_COLOR, roughness: 0.5, metalness: 0.02, side: THREE.DoubleSide });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
uniform mat4 uSeg0; uniform mat4 uSeg1; uniform mat4 uSeg2; uniform mat4 uSeg3;
uniform vec3 uC; uniform vec3 uE1; uniform vec3 uE2; uniform vec3 uE3;
uniform float uHalf; uniform float uLevel; uniform float uAmp; uniform float uRing;
attribute vec4 aSkinW;
varying float vAct;
vec3 kContract(vec3 p) {
  vec3 d = p - uC;
  float a1 = dot(d, uE1), a2 = dot(d, uE2), a3 = dot(d, uE3);
  float s = clamp(a1 / uHalf, -1.0, 1.0);
  float t = 0.5 * (s + 1.0);
  vAct = uLevel * (0.35 + 0.65 * sin(3.14159265 * t));
  if (uRing > 0.5) {
    float k = 1.0 - uAmp * uLevel;
    return uC + uE1 * (a1 * k) + uE2 * (a2 * k) + uE3 * a3;
  }
  float A = uAmp * uLevel;
  float f = t - A * sin(6.2831853 * t) / 6.2831853;
  float der = 1.0 - A * cos(6.2831853 * t);
  float r = clamp(inversesqrt(max(der, 0.3)), 0.94, 1.6);
  float axial = (2.0 * f - 1.0) * uHalf + (a1 - s * uHalf);
  return uC + uE1 * axial + uE2 * (a2 * (1.0 + (r - 1.0) * 0.6)) + uE3 * (a3 * r);
}`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vec4 kW = modelMatrix * vec4(transformed, 1.0);
vec3 kP = kContract(kW.xyz);
mat4 kB = uSeg0 * aSkinW.x + uSeg1 * aSkinW.y + uSeg2 * aSkinW.z + uSeg3 * aSkinW.w;
vec4 kFinal = kB * vec4(kP, 1.0);
#ifndef FLAT_SHADED
vNormal = normalize(mat3(viewMatrix) * (mat3(kB) * (mat3(modelMatrix) * objectNormal)));
#endif`,
      )
      .replace('#include <project_vertex>', 'vec4 mvPosition = viewMatrix * kFinal;\ngl_Position = projectionMatrix * mvPosition;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uGlow;\nvarying float vAct;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += uGlow * vAct;');
  };
  mat.customProgramCacheKey = () => 'contract';
  return mat;
}

export interface ContractionSetup {
  muscles: number[];
  motion: Motion | null;
  ring: boolean;
}

/** Runs one muscle's contraction in the viewer. Create with prepare(), then call setLevel() per frame. */
export class Contraction {
  private items: ItemRig[] = [];
  private squeezer: Squeezer;
  private sides = new Set<Side>();
  private moving = new Set<Seg>();
  private rig: Rig;
  private culled: THREE.Mesh[] = [];
  private disposed = false;

  constructor(private viewer: Viewer, private atlas: Atlas, private setup: ContractionSetup) {
    this.squeezer = new Squeezer(viewer);
    this.rig = rigFor(atlas);
    measurePivots(atlas, this.rig);
    if (setup.motion) this.moving = movingSegments(setup.motion);
    for (const id of setup.muscles) this.sides.add(atlas.items[id].sd === 'l' ? 'l' : 'r');
  }

  /** Bones and eyeball parts that move with this motion, on the animated sides. */
  movingItems(): number[] {
    const out = new Set<number>();
    for (const side of this.sides) {
      for (const s of this.moving) for (const id of this.rig.items[side].get(s) || []) out.add(id);
    }
    return [...out];
  }

  /** Everything the weighting needs loaded: the muscles and the right-side skeleton near them. */
  neededItems(): number[] {
    const out = new Set<number>(this.setup.muscles);
    for (const id of this.setup.muscles) {
      const rb = rightBounds(this.atlas, id);
      if (!rb) continue;
      const add = (b: number) => {
        const bb = rightBounds(this.atlas, b);
        if (bb && boxGap(rb, bb) < NEAR) out.add(b);
      };
      this.rig.fixed.forEach(add);
      for (const ids of this.rig.items.r.values()) ids.forEach(add);
    }
    this.movingItems().forEach((i) => out.add(i));
    return [...out];
  }

  async prepare(): Promise<void> {
    const yieldFn = () => new Promise<void>((r) => setTimeout(r, 0));
    await this.viewer.ensureItems(this.neededItems());
    for (const id of this.setup.muscles) {
      if (this.disposed) return;
      if (!this.viewer.meshes[id].length) continue;
      const side: Side = this.atlas.items[id].sd === 'l' ? 'l' : 'r';
      const slots = await skinItem(this.viewer, this.atlas, this.rig, id, this.moving, yieldFn);
      const pts = itemVertices(this.viewer, id, false).map((x) => x.pos);
      const ax = principalAxes(pts);
      const I = () => ({ value: new THREE.Matrix4() });
      const uniforms = {
        uSeg0: I(), uSeg1: I(), uSeg2: I(), uSeg3: I(),
        uC: { value: ax.c }, uE1: { value: ax.e[0] }, uE2: { value: ax.e[1] }, uE3: { value: ax.e[2] },
        uHalf: { value: ax.half },
        uLevel: { value: 0 },
        uAmp: { value: this.setup.ring ? 0.12 : this.setup.motion ? 0.2 : 0.3 },
        uRing: { value: this.setup.ring ? 1 : 0 },
        uGlow: { value: GLOW.clone().multiplyScalar(0.55) },
      };
      this.items.push({ id, side, slots, uniforms, material: contractionMaterial(uniforms) });
    }
    if (this.disposed) return;
    for (const it of this.items) {
      this.viewer.overrides.set(it.id, it.material);
      for (const m of this.viewer.meshes[it.id]) {
        if (m.frustumCulled) {
          m.frustumCulled = false;
          this.culled.push(m);
        }
      }
    }
    this.viewer.refreshItems(this.items.map((i) => i.id));
  }

  /** Bounds covering the muscle and the moving bones over the whole movement, for the camera. */
  sweptBounds(): [number[], number[]] | null {
    const ids = [...this.setup.muscles, ...this.movingItems()];
    const b = this.atlas.bounds(this.setup.muscles);
    if (!b) return null;
    const box = new THREE.Box3(new THREE.Vector3(...b[0]), new THREE.Vector3(...b[1]));
    const m = this.setup.motion;
    const poses = m ? [poseAt(m, 0), poseAt(m, 1)] : [];
    const v = new THREE.Vector3();
    for (const side of this.sides) {
      const mats = poses.map((p) => segmentMatrices(p, side));
      for (const id of ids) {
        const s = this.rig.seg.get(id);
        const ib = this.atlas.items[id].b;
        if (!ib || !s || !this.moving.has(s) || (this.atlas.items[id].sd && this.atlas.items[id].sd !== side)) continue;
        for (const mm of mats) {
          for (let c = 0; c < 8; c++) {
            v.set(ib[c & 1 ? 3 : 0], ib[c & 2 ? 4 : 1], ib[c & 4 ? 5 : 2]).applyMatrix4(mm.get(s)!);
            box.expandByPoint(v);
          }
        }
      }
    }
    return [box.min.toArray(), box.max.toArray()];
  }

  /**
   * Show the movement at progress `k` along the motion (0 = start pose, 1 = end pose) with the
   * muscle contracted by `level` (0..1). `intro` (0..1) blends from the anatomical position into
   * the start pose.
   */
  set(k: number, level: number, intro = 1) {
    const m = this.setup.motion;
    const pose = m ? poseAt(m, k) : {};
    if (intro < 1) for (const d of Object.keys(pose) as (keyof typeof pose)[]) pose[d]! *= intro;
    for (const side of this.sides) {
      const mats = segmentMatrices(pose, side);
      for (const s of this.moving) {
        for (const id of this.rig.items[side].get(s) || []) this.squeezer.setMatrix(id, mats.get(s)!);
      }
      for (const it of this.items) {
        if (it.side !== side) continue;
        const u = it.uniforms;
        const segs = [u.uSeg0, u.uSeg1, u.uSeg2, u.uSeg3];
        it.slots.forEach((s, i) => {
          if (s) segs[i].value.copy(mats.get(s)!);
        });
      }
    }
    for (const it of this.items) it.uniforms.uLevel.value = level;
    this.viewer.invalidate();
  }

  dispose() {
    this.disposed = true;
    this.squeezer.restore();
    for (const it of this.items) {
      this.viewer.overrides.delete(it.id);
      it.material.dispose();
    }
    for (const m of this.culled) m.frustumCulled = true;
    this.viewer.refreshItems(this.items.map((i) => i.id));
    this.items = [];
  }
}
