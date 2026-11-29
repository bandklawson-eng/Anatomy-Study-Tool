// Joint movements produced by individual muscles, for the contraction animation.
//
// Each movement is a set of degrees of freedom (DOFs) with a start and end value. The muscle is
// relaxed at the start pose and fully contracted at the end pose. Angles are in degrees (jaw
// protrusion in millimetres), from the anatomical position. Values are typical teaching ranges,
// simplified: each muscle shows its main action, plus a second one where it is a classic exam point
// (biceps supinates, rectus femoris also flexes the hip, gastrocnemius also flexes the knee).
// A DOF whose start and end are equal is held still: rotators are shown with the elbow or knee
// bent to 90 degrees, so that the turning of the arm or thigh can be seen.

export type Dof =
  | 'sh.flex' | 'sh.abd' | 'sh.rot'
  | 'el.flex' | 'fa.pron'
  | 'wr.flex' | 'wr.dev'
  | 'hip.flex' | 'hip.abd' | 'hip.rot'
  | 'kn.flex'
  | 'an.dorsi' | 'st.inv'
  | 'jaw.open' | 'jaw.prot'
  | 'eye.up' | 'eye.abd';

export type Motion = Partial<Record<Dof, [from: number, to: number]>>;

/** Names for each DOF when its value increases and when it decreases. */
export const DOF_NAMES: Record<Dof, [up: string, down: string, unit?: string]> = {
  'sh.flex': ['Shoulder flexion', 'Shoulder extension'],
  'sh.abd': ['Shoulder abduction', 'Shoulder adduction'],
  'sh.rot': ['Medial rotation of the arm', 'Lateral rotation of the arm'],
  'el.flex': ['Elbow flexion', 'Elbow extension'],
  'fa.pron': ['Forearm pronation', 'Forearm supination'],
  'wr.flex': ['Wrist flexion', 'Wrist extension'],
  'wr.dev': ['Radial deviation of the wrist', 'Ulnar deviation of the wrist'],
  'hip.flex': ['Hip flexion', 'Hip extension'],
  'hip.abd': ['Hip abduction', 'Hip adduction'],
  'hip.rot': ['Medial rotation of the thigh', 'Lateral rotation of the thigh'],
  'kn.flex': ['Knee flexion', 'Knee extension'],
  'an.dorsi': ['Dorsiflexion of the ankle', 'Plantarflexion of the ankle'],
  'st.inv': ['Inversion of the foot', 'Eversion of the foot'],
  'jaw.open': ['Opening the jaw (depression of the mandible)', 'Closing the jaw (elevation of the mandible)'],
  'jaw.prot': ['Protrusion of the jaw', 'Retraction of the jaw', 'mm'],
  'eye.up': ['Elevation of the eye', 'Depression of the eye'],
  'eye.abd': ['Abduction of the eye', 'Adduction of the eye'],
};

const M: Record<string, Motion> = {
  // ------------------------------------------------------------ shoulder
  'deltoid': { 'sh.abd': [0, 90] },
  'acromial part of deltoid': { 'sh.abd': [0, 90] },
  'clavicular part of deltoid': { 'sh.flex': [0, 80], 'sh.rot': [0, 20] },
  'scapular spinal part of deltoid': { 'sh.flex': [0, -40], 'sh.rot': [0, -20] },
  'supraspinatus': { 'sh.abd': [0, 60] },
  'infraspinatus': { 'sh.rot': [0, -60], 'el.flex': [90, 90] },
  'teres minor': { 'sh.rot': [0, -60], 'el.flex': [90, 90] },
  'subscapularis': { 'sh.rot': [0, 70], 'el.flex': [90, 90] },
  'teres major': { 'sh.abd': [70, 0], 'sh.rot': [0, 30] },
  'latissimus dorsi': { 'sh.flex': [100, -10], 'sh.rot': [0, 25] },
  'pectoralis major': { 'sh.abd': [70, 0], 'sh.rot': [0, 35] },
  'clavicular head of pectoralis major': { 'sh.flex': [0, 70], 'sh.rot': [0, 25] },
  'sternocostal head of pectoralis major': { 'sh.abd': [70, 0], 'sh.rot': [0, 35] },
  'abdominal part of pectoralis major': { 'sh.abd': [70, 0], 'sh.rot': [0, 30] },
  'coracobrachialis': { 'sh.flex': [0, 45] },
  // ------------------------------------------------------------ elbow and forearm
  'biceps brachii': { 'el.flex': [0, 110], 'fa.pron': [70, 0], 'sh.flex': [0, 15] },
  'long head of biceps brachii': { 'el.flex': [0, 110], 'fa.pron': [70, 0], 'sh.flex': [0, 15] },
  'short head of biceps brachii': { 'el.flex': [0, 110], 'fa.pron': [70, 0], 'sh.flex': [0, 15] },
  'brachialis': { 'el.flex': [0, 120] },
  'brachioradialis': { 'el.flex': [0, 100], 'fa.pron': [30, 0] },
  'triceps brachii': { 'el.flex': [110, 0] },
  'long head of triceps brachii': { 'el.flex': [110, 0], 'sh.flex': [30, -15] },
  'medial head of triceps brachii': { 'el.flex': [110, 0] },
  'lateral head of triceps brachii': { 'el.flex': [110, 0] },
  'anconeus': { 'el.flex': [60, 0] },
  'pronator teres': { 'fa.pron': [0, 80], 'el.flex': [0, 20] },
  'superficial head of pronator teres': { 'fa.pron': [0, 80], 'el.flex': [0, 20] },
  'deep head of pronator teres': { 'fa.pron': [0, 80], 'el.flex': [0, 20] },
  'pronator quadratus': { 'fa.pron': [0, 80] },
  'supinator': { 'fa.pron': [80, 0] },
  // ------------------------------------------------------------ wrist
  'flexor carpi radialis': { 'wr.flex': [0, 60], 'wr.dev': [0, 15] },
  'flexor carpi ulnaris': { 'wr.flex': [0, 60], 'wr.dev': [0, -20] },
  'palmaris longus': { 'wr.flex': [0, 50] },
  'flexor digitorum superficialis': { 'wr.flex': [0, 50] },
  'flexor digitorum profundus': { 'wr.flex': [0, 50] },
  'extensor carpi radialis longus': { 'wr.flex': [0, -50], 'wr.dev': [0, 15] },
  'extensor carpi radialis brevis': { 'wr.flex': [0, -50], 'wr.dev': [0, 8] },
  'extensor carpi ulnaris': { 'wr.flex': [0, -40], 'wr.dev': [0, -20] },
  'extensor digitorum': { 'wr.flex': [0, -45] },
  // ------------------------------------------------------------ hip
  'iliopsoas': { 'hip.flex': [0, 90] },
  'iliacus': { 'hip.flex': [0, 90] },
  'psoas major': { 'hip.flex': [0, 90] },
  'gluteus maximus': { 'hip.flex': [80, -10] },
  'gluteus medius': { 'hip.abd': [0, 35] },
  'gluteus minimus': { 'hip.abd': [0, 35], 'hip.rot': [0, 15] },
  'tensor fasciae latae': { 'hip.abd': [0, 25], 'hip.flex': [0, 25] },
  'adductor longus': { 'hip.abd': [40, -5] },
  'adductor brevis': { 'hip.abd': [40, -5] },
  'adductor magnus': { 'hip.abd': [40, -5], 'hip.flex': [20, 0] },
  'adductor minimus': { 'hip.abd': [40, -5] },
  'pectineus': { 'hip.abd': [30, 0], 'hip.flex': [0, 30] },
  'gracilis': { 'hip.abd': [35, 0], 'kn.flex': [0, 40] },
  'piriformis': { 'hip.rot': [0, -45], 'kn.flex': [90, 90] },
  'obturator internus': { 'hip.rot': [0, -45], 'kn.flex': [90, 90] },
  'obturator externus': { 'hip.rot': [0, -45], 'kn.flex': [90, 90] },
  'superior gemellus': { 'hip.rot': [0, -40], 'kn.flex': [90, 90] },
  'inferior gemellus': { 'hip.rot': [0, -40], 'kn.flex': [90, 90] },
  'quadratus femoris': { 'hip.rot': [0, -45], 'kn.flex': [90, 90] },
  'sartorius': { 'hip.flex': [0, 45], 'hip.abd': [0, 25], 'hip.rot': [0, -30], 'kn.flex': [0, 60] },
  // ------------------------------------------------------------ knee
  'quadriceps femoris': { 'kn.flex': [90, 0] },
  'rectus femoris': { 'kn.flex': [70, 0], 'hip.flex': [0, 40] },
  'vastus lateralis': { 'kn.flex': [90, 0] },
  'vastus medialis': { 'kn.flex': [90, 0] },
  'vastus intermedius': { 'kn.flex': [90, 0] },
  'biceps femoris': { 'kn.flex': [0, 90], 'hip.flex': [30, -10] },
  'long head of biceps femoris': { 'kn.flex': [0, 90], 'hip.flex': [30, -10] },
  'short head of biceps femoris': { 'kn.flex': [0, 90] },
  'semitendinosus': { 'kn.flex': [0, 90], 'hip.flex': [30, -10] },
  'semimembranosus': { 'kn.flex': [0, 90], 'hip.flex': [30, -10] },
  'popliteus': { 'kn.flex': [0, 30] },
  // ------------------------------------------------------------ ankle and foot
  'triceps surae': { 'an.dorsi': [0, -40] },
  'gastrocnemius': { 'an.dorsi': [0, -40], 'kn.flex': [0, 25] },
  'lateral head of gastrocnemius': { 'an.dorsi': [0, -40], 'kn.flex': [0, 25] },
  'medial head of gastrocnemius': { 'an.dorsi': [0, -40], 'kn.flex': [0, 25] },
  'soleus': { 'an.dorsi': [0, -40] },
  'plantaris': { 'an.dorsi': [0, -30], 'kn.flex': [0, 15] },
  'tibialis anterior': { 'an.dorsi': [0, 20], 'st.inv': [0, 20] },
  'extensor digitorum longus': { 'an.dorsi': [0, 20], 'st.inv': [0, -10] },
  'extensor hallucis longus': { 'an.dorsi': [0, 15] },
  'fibularis tertius': { 'an.dorsi': [0, 15], 'st.inv': [0, -15] },
  'fibularis longus': { 'st.inv': [0, -25], 'an.dorsi': [0, -15] },
  'fibularis brevis': { 'st.inv': [0, -25], 'an.dorsi': [0, -10] },
  'tibialis posterior': { 'st.inv': [0, 25], 'an.dorsi': [0, -15] },
  'flexor digitorum longus': { 'an.dorsi': [0, -20], 'st.inv': [0, 10] },
  'flexor hallucis longus': { 'an.dorsi': [0, -20] },
  // ------------------------------------------------------------ jaw
  'masseter': { 'jaw.open': [25, 0] },
  'superficial part of masseter': { 'jaw.open': [25, 0], 'jaw.prot': [0, 2] },
  'deep part of masseter': { 'jaw.open': [25, 0], 'jaw.prot': [2, 0] },
  'temporalis': { 'jaw.open': [25, 0], 'jaw.prot': [4, 0] },
  'medial pterygoid': { 'jaw.open': [25, 0], 'jaw.prot': [0, 3] },
  'lateral pterygoid': { 'jaw.prot': [0, 6], 'jaw.open': [0, 12] },
  'inferior head of lateral pterygoid': { 'jaw.prot': [0, 6], 'jaw.open': [0, 12] },
  'superior head of lateral pterygoid': { 'jaw.prot': [0, 3] },
  'digastric': { 'jaw.open': [0, 25] },
  'anterior belly of digastric': { 'jaw.open': [0, 25] },
  'posterior belly of digastric': { 'jaw.open': [0, 20] },
  'geniohyoid': { 'jaw.open': [0, 20] },
  'mylohyoid': { 'jaw.open': [0, 15] },
  // ------------------------------------------------------------ eye
  'lateral rectus': { 'eye.abd': [0, 35] },
  'medial rectus': { 'eye.abd': [0, -35] },
  'superior rectus': { 'eye.up': [0, 30], 'eye.abd': [0, -8] },
  'inferior rectus': { 'eye.up': [0, -30], 'eye.abd': [0, -8] },
  'superior oblique': { 'eye.up': [0, -25], 'eye.abd': [0, 15] },
  'inferior oblique': { 'eye.up': [0, 25], 'eye.abd': [0, 15] },
};

export function motionFor(keys: string[]): { key: string; motion: Motion } | null {
  for (const k of keys) if (M[k]) return { key: k, motion: M[k] };
  return null;
}

export function describeMotion(m: Motion): { name: string; range: string }[] {
  return (Object.keys(m) as Dof[]).map((d) => {
    const [a, b] = m[d]!;
    const [up, down, unit] = DOF_NAMES[d];
    const u = unit ? ' ' + unit : '°';
    if (a === b) return { name: `${up.split(' ')[0]} held bent`, range: `${a}${u}` };
    return { name: b >= a ? up : down, range: `${a}${u} → ${b}${u}` };
  });
}

/**
 * A good direction to watch a motion from (right side; mirror x for the left): side-on for
 * movements in the sagittal plane, from the front for the others.
 */
export function viewFor(m: Motion): [number, number, number] {
  const d = Object.keys(m)[0] as Dof;
  if (/^(sh|hip)\.rot$/.test(d)) return [-0.25, 0.55, 0.8];
  // the eye muscles lie in the orbit: watch side-to-side gaze from above, up-and-down from the side
  if (d === 'eye.abd') return [-0.25, 1, 0.45];
  if (/^(sh\.abd|hip\.abd|wr\.dev|fa\.pron|st\.inv)$/.test(d)) return [-0.15, 0.1, 1];
  return [-0.85, 0.15, 0.5];
}

/** Muscles that close an opening rather than pull along a line: they shrink toward their centre. */
export function isRingMuscle(key: string): boolean {
  return /orbicularis|sphincter|constrictor|bucinator/.test(key);
}
