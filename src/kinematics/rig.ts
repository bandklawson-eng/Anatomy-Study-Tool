// A simple skeleton rig for the contraction animation: which bones move with which joint, where
// each joint's centre and axes are, and the bone transforms for a pose.
//
// Joint centres and axes are given for the right side in atlas (world) coordinates, metres:
// +x is the body's left, +y up, +z forward. They were read from the atlas landmarks (heads of the
// humerus and femur, epicondyles, malleoli, radial and ulnar heads). The left side is the mirror
// image (x -> -x), as the atlas itself mirrors left structures from right ones.

import * as THREE from 'three';
import type { Atlas } from '../data/meta';
import type { Dof, Motion } from './motions';

export type Seg = 'arm' | 'ulna' | 'radius' | 'hand' | 'thigh' | 'patella' | 'leg' | 'talus' | 'foot' | 'jaw' | 'globe';
export type Side = 'l' | 'r';

type V = [number, number, number];

interface JointDef {
  parent: Seg | null;
  pivot: V;
  /** rotations applied right to left: the last entry acts first */
  rot: [Dof, V, number?][];
  /** translations in millimetres per unit of the DOF value */
  move?: [Dof, V][];
}

const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mid = (a: V, b: V): V => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];

// landmarks, right side
const LAT_EPI_H: V = [-0.249, 1.113, -0.044];
const MED_EPI_H: V = [-0.184, 1.109, -0.036];
const RAD_HEAD: V = [-0.231, 1.086, -0.031];
const ULNA_HEAD: V = [-0.243, 0.870, 0.016];
const LAT_EPI_F: V = [-0.116, 0.459, -0.029];
const MED_EPI_F: V = [-0.034, 0.452, -0.035];
const LAT_MAL: V = [-0.108, 0.069, -0.050];
const MED_MAL: V = [-0.046, 0.089, -0.037];

/** Joint definitions in parent-before-child order. Jaw and eye pivots are set from the model. */
export const JOINTS: Record<Seg, JointDef> = {
  arm: {
    parent: null,
    pivot: [-0.165, 1.383, -0.024],
    rot: [['sh.flex', [-1, 0, 0]], ['sh.abd', [0, 0, -1]], ['sh.rot', [0.22, 0.975, 0]]],
  },
  ulna: { parent: 'arm', pivot: [-0.228, 1.101, -0.029], rot: [['el.flex', sub(LAT_EPI_H, MED_EPI_H)]] },
  radius: { parent: 'ulna', pivot: RAD_HEAD, rot: [['fa.pron', sub(RAD_HEAD, ULNA_HEAD)]] },
  hand: { parent: 'radius', pivot: [-0.255, 0.857, 0.018], rot: [['wr.flex', [-1, 0, 0]], ['wr.dev', [0, 0, -1]]] },
  thigh: {
    parent: null,
    pivot: [-0.072, 0.873, -0.01],
    rot: [['hip.flex', [-1, 0, 0]], ['hip.abd', [0, 0, -1]], ['hip.rot', [0, 1, 0]]],
  },
  // the patella rides on the femoral condyles, turning through a little over half the knee angle
  patella: { parent: 'thigh', pivot: [-0.076, 0.452, -0.038], rot: [['kn.flex', sub(MED_EPI_F, LAT_EPI_F), 0.6]] },
  leg: { parent: 'thigh', pivot: [-0.076, 0.452, -0.038], rot: [['kn.flex', sub(MED_EPI_F, LAT_EPI_F)]] },
  talus: { parent: 'leg', pivot: mid(LAT_MAL, MED_MAL), rot: [['an.dorsi', sub(LAT_MAL, MED_MAL)]] },
  foot: { parent: 'talus', pivot: [-0.072, 0.062, -0.04], rot: [['st.inv', [0.25, 0.42, 0.87]]] },
  jaw: { parent: null, pivot: [0, 1.57, 0.014], rot: [['jaw.open', [1, 0, 0]]], move: [['jaw.prot', [0, 0, 1]]] },
  globe: { parent: null, pivot: [-0.033, 1.62, 0.05], rot: [['eye.up', [-1, 0, 0]], ['eye.abd', [0, -1, 0]]] },
};

const ORDER = Object.keys(JOINTS) as Seg[];

const HAND = /^(scaphoid|lunate|triquetrum|pisiform|trapezium|trapezoid|capitate|hamate)( bone)?$|metacarpal|of hand$|sesamoid bones of hand/i;
const LOWER_TEETH = /^lower .*(incisor|canine|premolar|molar)/i;

export interface Rig {
  /** segment of each rigged item */
  seg: Map<number, Seg>;
  /** rigged items per segment and side (midline items are listed for both sides) */
  items: Record<Side, Map<Seg, number[]>>;
  /** bone items (and the eyeballs) that never move, used when weighting muscles */
  fixed: number[];
}

const rigCache = new WeakMap<Atlas, Rig>();

export function rigFor(atlas: Atlas): Rig {
  let rig = rigCache.get(atlas);
  if (rig) return rig;
  const boneLg = atlas.lg('bones');
  const eyeball = new Set<number>();
  for (const g of atlas.byName.get('eyeball') || []) atlas.structuresUnder(g).forEach((i) => eyeball.add(i));
  const seg = new Map<number, Seg>();
  const items: Record<Side, Map<Seg, number[]>> = { l: new Map(), r: new Map() };
  const fixed: number[] = [];
  atlas.items.forEach((it, id) => {
    if (it.y !== 's') return;
    const isEye = eyeball.has(id);
    if (it.g !== boneLg && !isEye) return;
    let s: Seg | null = null;
    const n = it.n;
    if (isEye) s = 'globe';
    else if (n === 'Humerus') s = 'arm';
    else if (n === 'Ulna') s = 'ulna';
    else if (n === 'Radius') s = 'radius';
    else if (HAND.test(n)) s = 'hand';
    else if (n === 'Femur') s = 'thigh';
    else if (n === 'Patella') s = 'patella';
    else if (n === 'Tibia' || n === 'Fibula') s = 'leg';
    else if (n === 'Talus') s = 'talus';
    else if (/sesamoid bones of foot/i.test(n) || atlas.path(id).some((p) => atlas.items[p].n === 'Bones of foot')) s = 'foot';
    else if (n === 'Mandible' || LOWER_TEETH.test(n)) s = 'jaw';
    if (!s) {
      fixed.push(id);
      return;
    }
    seg.set(id, s);
    for (const side of ['l', 'r'] as Side[]) {
      if (it.sd && it.sd !== side) continue;
      const list = items[side].get(s);
      if (list) list.push(id);
      else items[side].set(s, [id]);
    }
  });
  rig = { seg, items, fixed };
  rigCache.set(atlas, rig);
  return rig;
}

/** Set the jaw and eye pivots from the loaded model (both are easy to measure from bounds). */
export function measurePivots(atlas: Atlas, rig: Rig) {
  const jaw = (rig.items.r.get('jaw') || []).filter((i) => atlas.items[i].n === 'Mandible');
  const jb = atlas.bounds(jaw);
  // the condylar heads: top and back of the mandible
  if (jb) JOINTS.jaw.pivot = [0, jb[1][1] - 0.009, jb[0][2] + 0.012];
  const sclera = (rig.items.r.get('globe') || []).filter((i) => atlas.items[i].n === 'Sclera' && atlas.items[i].sd === 'r');
  const eb = atlas.bounds(sclera);
  if (eb) JOINTS.globe.pivot = [(eb[0][0] + eb[1][0]) / 2, (eb[0][1] + eb[1][1]) / 2, (eb[0][2] + eb[1][2]) / 2];
}

export type Pose = Partial<Record<Dof, number>>;

const MIRROR = new THREE.Matrix4().makeScale(-1, 1, 1);

/** World transforms of every segment for a pose, on one side of the body. */
export function segmentMatrices(pose: Pose, side: Side): Map<Seg, THREE.Matrix4> {
  const out = new Map<Seg, THREE.Matrix4>();
  const r = new THREE.Matrix4();
  const axis = new THREE.Vector3();
  for (const s of ORDER) {
    const j = JOINTS[s];
    const local = new THREE.Matrix4().makeTranslation(j.pivot[0], j.pivot[1], j.pivot[2]);
    for (const [dof, ax, scale] of j.rot) {
      const v = pose[dof];
      if (!v) continue;
      axis.set(ax[0], ax[1], ax[2]).normalize();
      local.multiply(r.makeRotationAxis(axis, THREE.MathUtils.degToRad(v * (scale ?? 1))));
    }
    local.multiply(r.makeTranslation(-j.pivot[0], -j.pivot[1], -j.pivot[2]));
    for (const [dof, dir] of j.move || []) {
      const v = pose[dof];
      if (v) local.premultiply(r.makeTranslation(dir[0] * v * 0.001, dir[1] * v * 0.001, dir[2] * v * 0.001));
    }
    const world = j.parent ? out.get(j.parent)!.clone().multiply(local) : local;
    out.set(s, world);
  }
  if (side === 'l') for (const m of out.values()) m.premultiply(MIRROR).multiply(MIRROR);
  return out;
}

/** The pose a motion reaches at progress k (0 = relaxed start, 1 = fully contracted). */
export function poseAt(m: Motion, k: number): Pose {
  const p: Pose = {};
  for (const d of Object.keys(m) as Dof[]) {
    const [a, b] = m[d]!;
    p[d] = a + (b - a) * k;
  }
  return p;
}

/** Centre of the joint that a DOF turns. */
export function pivotOf(dof: Dof): V {
  for (const s of ORDER) if (JOINTS[s].rot.some(([d]) => d === dof) || (JOINTS[s].move || []).some(([d]) => d === dof)) return JOINTS[s].pivot;
  return [0, 0, 0];
}

/** The segments a motion actually moves (with their descendants). */
export function movingSegments(m: Motion): Set<Seg> {
  const dofs = new Set((Object.keys(m) as Dof[]).filter((d) => m[d]![0] !== 0 || m[d]![1] !== 0));
  const out = new Set<Seg>();
  for (const s of ORDER) {
    const j = JOINTS[s];
    if ((j.parent && out.has(j.parent)) || j.rot.some(([d]) => dofs.has(d)) || (j.move || []).some(([d]) => dofs.has(d))) out.add(s);
  }
  return out;
}
