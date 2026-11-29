import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Atlas } from '../data/meta';
import { isMuscular, kindLabel, muscleNames } from '../data/facts';
import { muscleKeyCandidates } from '../data/muscles';
import { sceneOverride, viewerSig } from '../state';
import { GHOST, NORMAL } from '../viewer/Viewer';
import { Icon } from '../ui/icons';
import { Contraction } from './contraction';
import { describeMotion, isRingMuscle, motionFor, viewFor, type Dof } from './motions';
import * as THREE from 'three';
import { pivotOf, rigFor } from './rig';

const SPEEDS = [0.25, 0.5, 1];
// timeline, seconds at 1x: ease into the start pose once, then contract, hold, relax, rest
const INTRO = 0.7, CONTRACT = 1.5, HOLD = 0.7, RELAX = 1.5, REST = 0.6;
const CYCLE = CONTRACT + HOLD + RELAX + REST;

const ease = (x: number) => (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2);

/** Progress through the contraction (0 relaxed .. 1 fully contracted) at time t into the loop. */
function levelAt(t: number): number {
  const c = t % CYCLE;
  if (c < CONTRACT) return ease(c / CONTRACT);
  if (c < CONTRACT + HOLD) return 1;
  if (c < CONTRACT + HOLD + RELAX) return 1 - ease((c - CONTRACT - HOLD) / RELAX);
  return 0;
}

/** The muscle structures to animate for a selection, or null when the selection is not a muscle. */
export function contractionTargets(atlas: Atlas, id: number): number[] | null {
  if (!isMuscular(atlas, id)) return null;
  const kind = kindLabel(atlas, id);
  if (kind !== 'Muscle' && kind !== 'Muscle group') return null;
  const ids = atlas.structuresUnder(id).filter((s) => isMuscular(atlas, s));
  return ids.length && ids.length <= 24 ? ids : null;
}

export function ContractionSection({ atlas, id }: { atlas: Atlas; id: number }) {
  const viewer = viewerSig.value;
  const targets = useMemo(() => contractionTargets(atlas, id), [atlas, id]);
  const found = useMemo(() => motionFor(muscleKeyCandidates(muscleNames(atlas, id))), [atlas, id]);
  const motion = found?.motion ?? null;
  const ring = useMemo(() => isRingMuscle(muscleKeyCandidates(muscleNames(atlas, id))[0] || ''), [atlas, id]);
  const [state, setState] = useState<'off' | 'loading' | 'on'>('off');
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(1);
  const [seeThrough, setSeeThrough] = useState(false);
  const live = useRef({ playing: true, speed: 1, t: 0, level: 0, intro: 0 });
  live.current.playing = playing;
  live.current.speed = speed;
  const sliderRef = useRef<HTMLInputElement>(null);
  const readoutRef = useRef<HTMLSpanElement>(null);
  const anim = useRef<Contraction | null>(null);

  const isEye = !!motion && ('eye.up' in motion || 'eye.abd' in motion);
  const steps = motion ? describeMotion(motion) : [];
  const firstDof = motion ? (Object.keys(motion)[0] as Dof) : null;

  // scene while playing: the skeleton and this muscle (the eye also needs its eyeball)
  useEffect(() => {
    // (the card may already be stopping for a newly chosen structure)
    if (state === 'off' || !targets || !anim.current) return;
    const want = new Uint8Array(atlas.items.length);
    const boneLg = atlas.lg('bones');
    const ghostBones = seeThrough || isEye;
    atlas.items.forEach((it, i) => {
      if (it.y === 's' && it.g === boneLg) want[i] = ghostBones ? GHOST : NORMAL;
    });
    if (isEye) {
      const rig = rigFor(atlas);
      for (const side of ['l', 'r'] as const) for (const i of rig.items[side].get('globe') || []) want[i] = NORMAL;
    }
    for (const t of targets) want[t] = NORMAL;
    sceneOverride.value = { want, selected: new Set() };
  }, [state, seeThrough, targets, atlas]);

  // leave the scene as it was when the card closes or another structure is chosen
  useEffect(() => () => stop(), [atlas, id]);

  const stop = () => {
    anim.current?.dispose();
    anim.current = null;
    if (frameOff.current) frameOff.current();
    frameOff.current = null;
    if (sceneOverride.value) sceneOverride.value = null;
    setState('off');
  };
  const frameOff = useRef<(() => void) | null>(null);

  const start = async () => {
    if (!viewer || !targets) return;
    setState('loading');
    setPlaying(true);
    const c = new Contraction(viewer, atlas, { muscles: targets, motion, ring });
    anim.current = c;
    await c.prepare();
    if (anim.current !== c) {
      c.dispose();
      return;
    }
    setState('on');
    const b = c.sweptBounds();
    if (b) {
      let dir: THREE.Vector3 | undefined;
      const mb = atlas.bounds(targets);
      const sideX = targets.every((t) => atlas.items[t].sd === 'l') ? 1 : targets.every((t) => atlas.items[t].sd === 'r') ? -1 : 0;
      if (!motion && mb) {
        // no joint movement: face the muscle, from behind for the back of the body
        const back = (mb[0][2] + mb[1][2]) / 2 < -0.04;
        dir = new THREE.Vector3(sideX * 0.35, 0.1, back ? -1 : 1);
      }
      if (motion) {
        const v = viewFor(motion);
        // look at the side being moved; a midline muscle (jaw) is seen from its right
        const left = targets.every((t) => atlas.items[t].sd === 'l');
        // a muscle on the back of the limb is watched from behind
        const back = !isEye && !!mb && (mb[0][2] + mb[1][2]) / 2 < pivotOf(firstDof!)[2] - 0.008;
        dir = new THREE.Vector3(left ? -v[0] : v[0], v[1], back ? -v[2] : v[2]);
      }
      viewer.focusBounds(b[0], b[1], { pad: isEye ? 2.2 : 1.15, dir });
    }
    const L = live.current;
    L.t = 0;
    L.intro = motion ? 0 : 1;
    L.level = 0;
    frameOff.current = viewer.addFrame((_t, dt) => {
      if (L.playing) {
        if (L.intro < 1) L.intro = Math.min(1, L.intro + (dt * L.speed) / INTRO);
        else L.t += dt * L.speed;
        L.level = levelAt(L.t);
        if (sliderRef.current) sliderRef.current.value = String(Math.round(L.level * 100));
      }
      c.set(L.level, L.level, ease(L.intro));
      if (readoutRef.current && motion && firstDof) {
        const [a, b2] = motion[firstDof]!;
        const v = (a + (b2 - a) * L.level) * ease(L.intro);
        readoutRef.current.textContent = `${Math.round(v)}${firstDof === 'jaw.prot' ? ' mm' : '°'}`;
      }
    });
  };

  if (!targets) return null;

  return (
    <div class="sect contraction">
      <h3>Contraction</h3>
      {motion ? (
        <div class="motion-list">
          {steps.map((s, i) => (
            <div key={i} class="motion-row">
              <span>{s.name}</span>
              <span class="small muted">{s.range}</span>
            </div>
          ))}
        </div>
      ) : (
        <p class="small muted">
          {ring
            ? 'Shows the muscle tightening around the opening it closes.'
            : 'Shows the muscle belly shortening and thickening. Joint movement is animated for the main limb, jaw and eye muscles.'}
        </p>
      )}
      {state === 'off' && (
        <button class="btn small primary" onClick={() => void start()}><Icon name="play" /> Play contraction</button>
      )}
      {state === 'loading' && <button class="btn small" disabled>Preparing…</button>}
      {state === 'on' && (
        <>
          <div class="contraction-controls">
            <button class="btn small primary" onClick={() => setPlaying(!playing)} aria-label={playing ? 'Pause' : 'Play'}>
              <Icon name={playing ? 'pause' : 'play'} /> {playing ? 'Pause' : 'Play'}
            </button>
            <button class="btn small" onClick={stop}><Icon name="close" /> Stop</button>
            {motion && <span class="readout" ref={readoutRef} aria-live="off" />}
          </div>
          <label class="contraction-slider">
            <span class="small muted">Relaxed</span>
            <input ref={sliderRef} type="range" min={0} max={100} defaultValue="0" aria-label="Contraction"
              onInput={(e) => {
                setPlaying(false);
                const L = live.current;
                L.intro = 1;
                L.level = +(e.target as HTMLInputElement).value / 100;
              }} />
            <span class="small muted">Contracted</span>
          </label>
          <div class="chips" style="margin-top:6px">
            {SPEEDS.map((s) => (
              <button key={s} class={'chip' + (speed === s ? ' on' : '')} onClick={() => setSpeed(s)}>{s === 1 ? '1×' : `${s}×`}</button>
            ))}
            {!isEye && <button class={'chip' + (seeThrough ? ' on' : '')} onClick={() => setSeeThrough(!seeThrough)}>See-through bones</button>}
          </div>
          <p class="small muted" style="margin-top:6px">
            The muscle glows as it contracts; the bones it moves turn at the joint. Simplified for teaching
            {motion && Object.keys(motion).some((d) => d.startsWith('wr') || d.startsWith('an') || d.startsWith('st')) ? '; finger and toe joints are not animated' : ''}.
          </p>
        </>
      )}
    </div>
  );
}
