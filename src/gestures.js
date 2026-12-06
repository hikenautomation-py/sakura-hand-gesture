/**
 * Gesture recognition from MediaPipe's 21 hand landmarks.
 *
 * Pure math, no three.js / DOM, importable from Node for tests.
 *
 * MediaPipe landmark indices:
 *   0 wrist
 *   1..4   thumb  (CMC, MCP, IP, TIP)
 *   5..8   index  (MCP, PIP, DIP, TIP)
 *   9..12  middle
 *   13..16 ring
 *   17..20 pinky
 *
 * Landmark x/y are normalized to the video frame. x must be scaled by the
 * frame aspect ratio, otherwise "distance" is anisotropic and thresholds
 * behave differently in portrait vs landscape.
 */

export const G = {
  IDLE: 'idle',
  ORBIT: 'orbit',     // open palm        -> petals orbit the hand
  COMET: 'comet',     // two fingers held together -> comet trail
  HEART: 'heart',     // thumb + index pinch (micro love) -> heart
  BEAM: 'beam',       // index pointing   -> light beam
  CORE: 'core',       // fist             -> dense glowing core
  RING: 'ring',       // ok sign          -> torus halo
  VORTEX: 'vortex',   // two fingers apart -> petal vortex
};

export const GESTURE_INFO = {
  [G.IDLE]: {
    jp: '待機',
    name: 'Menunggu Tangan',
    desc: 'Angkat tangan ke kamera. Selagi menunggu, kelopak standby jadi planet Saturnus.',
    key: '0',
  },
  [G.ORBIT]: {
    jp: '満開',
    name: 'Sakura Menyebar',
    desc: 'Lima jari terbuka: kelopak meledak dan menyebar ke seluruh layar.',
    key: '1',
  },
  [G.COMET]: {
    jp: '花吹雪',
    name: 'Komet Sakura',
    desc: 'Telunjuk & jari tengah rapat, kelopak mengekor seperti komet.',
    key: '2',
  },
  [G.HEART]: {
    jp: '恋心',
    name: 'Hati Kecil',
    desc: 'Ujung telunjuk menyilang melewati ibu jari, kelopak membentuk hati yang berdenyut.',
    key: '3',
  },
  [G.BEAM]: {
    jp: '光条',
    name: 'Berkas Cahaya',
    desc: 'Telunjuk menunjuk: kelopak memancar mengikuti arah jari.',
    key: '4',
  },
  [G.CORE]: {
    jp: '花芯',
    name: 'Inti Kelopak',
    desc: 'Genggam tangan: kelopak memadat jadi inti yang bernapas, mengembang lalu mengempis.',
    key: '5',
  },
  [G.RING]: {
    jp: '輪',
    name: 'Cincin Cahaya',
    desc: 'Gestur OK: kelopak membentuk cincin mengambang.',
    key: '6',
  },
  [G.VORTEX]: {
    jp: '渦',
    name: 'Pusaran',
    desc: 'Dua jari terbuka, kelopak berpusar dalam pusaran.',
    key: '7',
  },
};

/**
 * Tunable thresholds for the rule-based classifier.
 *
 * `indexReach` is the feature that separates a pinch (love) from a fist: in a
 * clenched hand the index tip is tucked against the palm, while in a pinch it
 * reaches out well past it. Measured in palm-width units, so it does not care
 * about how close the hand is to the camera.
 *
 * Swept against synthetic poses (scratch heart_probe.mjs): a closed fist scores
 * 1.54 even when its thumb tip rests on the index tip, a finger heart with a
 * half-curled index scores 1.74-2.07. 1.65 sits in that gap. Hands vary, so
 * unpredictable poses are what the teaching panel (src/teach.js) is for.
 */
export const T = {
  pinch: 0.34,
  // Real finger hearts are not the near-zero pinch of the synthetic poses:
  // measured on photos of an actual hand (tools/refs/landmarks.json), the tips
  // sit 0.30-0.46 palm widths apart, mostly because MediaPipe's z for two
  // crossing fingers is noisy. A loose pinch is only accepted when the index
  // tip visibly crosses over the thumb tip (see `crossOver`), which is what a
  // thumbs-up whose folded index gets read as extended does not have.
  deepPinch: 0.5,
  twoFingerGap: 0.55,
  indexReach: 1.65,
  thumbStraight: 0.66,
  fingerStraight: 0.8,
  thumbOut: 1.0,
  // A pointing index points away from the wrist, roughly along the palm's long
  // axis. A fist whose knuckles face the camera can fool the straightness test
  // into calling the folded index "extended"; that fake index sticks out
  // sideways from the palm, 80-90 degrees off the metacarpal.
  indexAlongPalm: 55,
};

const TIP = [4, 8, 12, 16, 20];
const PIP = [2, 6, 10, 14, 18];
const MCP = [2, 5, 9, 13, 17];

function d(a, b, aspect) {
  const dx = (a.x - b.x) * aspect;
  const dy = a.y - b.y;
  const dz = (a.z - b.z) * aspect;
  return Math.hypot(dx, dy, dz);
}

/** Landmark difference (b - a) in the same units d() uses. */
function sub(a, b, aspect) {
  return { x: (b.x - a.x) * aspect, y: b.y - a.y, z: (b.z - a.z) * aspect };
}

function dot(a, b) {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function unit(v) {
  const len = Math.hypot(v.x, v.y, v.z);
  if (len < 1e-6) return null;
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

/** Angle between two vectors, in degrees. */
function angleBetween(a, b) {
  const ua = unit(a);
  const ub = unit(b);
  if (!ua || !ub) return 0;
  return (Math.acos(Math.max(-1, Math.min(1, dot(ua, ub)))) * 180) / Math.PI;
}

function chainLength(lm, indices, aspect) {
  let sum = 0;
  for (let i = 0; i < indices.length - 1; i++) {
    sum += d(lm[indices[i]], lm[indices[i + 1]], aspect);
  }
  return sum;
}

/**
 * Straightness = straight-line distance / along-the-chain length.
 * ~1.0 for a fully extended finger, ~0.4-0.6 for a curled one.
 */
function straightness(lm, path, aspect) {
  const len = chainLength(lm, path, aspect);
  if (len < 1e-6) return 0;
  return d(lm[path[0]], lm[path[path.length - 1]], aspect) / len;
}

/**
 * Optional taught model (src/teach.js): the last word on ambiguous poses.
 */
let refine = null;

/** Teach the classifier your own poses. Pass null to go back to pure rules. */
export function setGestureModel(model) {
  refine = model && typeof model.refine === 'function' ? model : null;
}

export function getGestureModel() {
  return refine;
}

/**
 * How close a pose sits to the love ⇄ genggam line, 0 = nowhere near it,
 * 1 = exactly on the threshold where the two labels swap.
 *
 * A fist and a finger heart differ by one thing only: whether the index tip
 * reaches out past the palm (`indexReach` vs `T.indexReach`). Sweeps against
 * synthetic poses put a closed fist at 1.54 and a finger heart at 1.74+, so
 * anything inside ±5% of the line is genuinely undecidable by rules alone,
 * that is where `src/teach.js` should take over.
 *
 * @param {{pinch:number, indexReach:number, ext:boolean[]}} metrics
 * @returns {number} 0..1
 */
export function heartCoreMargin(metrics) {
  const { pinch, indexReach, ext } = metrics || {};
  if (!ext || !Array.isArray(ext)) return 0;
  // Only a closed hand can be mistaken for the other one.
  if (ext[2] || ext[3] || ext[4]) return 0;
  const rel = Math.abs(indexReach - T.indexReach) / T.indexReach;
  const onLine = Math.max(0, 1 - rel / 0.05);
  // ...and only if the thumb is plausibly tucked against the index (a fist
  // with the thumb parked far away is never read as a pinch).
  const grip = Math.max(0, Math.min(1, 1 - pinch / 0.6));
  return Math.max(0, Math.min(1, onLine * grip));
}

/**
 * Classify one hand pose.
 *
 * @param {Array<{x:number,y:number,z:number}>} lm 21 landmarks
 * @param {number} aspect videoWidth / videoHeight
 * @returns {{id:string, score:number, metrics:object}}
 */
export function classify(lm, aspect = 1) {
  const wrist = lm[0];
  const palmSize = (d(lm[5], lm[17], aspect) + d(lm[0], lm[9], aspect)) * 0.5 || 1e-6;

  const paths = [
    [2, 3, 4],       // thumb
    [5, 6, 7, 8],    // index
    [9, 10, 11, 12],
    [13, 14, 15, 16],
    [17, 18, 19, 20],
  ];
  const ext = [false, false, false, false, false];
  const straight = [0, 0, 0, 0, 0];

  for (let f = 0; f < 5; f++) {
    straight[f] = straightness(lm, paths[f], aspect);
    const tip = lm[TIP[f]];
    const pip = lm[PIP[f]];
    const farther = d(tip, wrist, aspect) > d(pip, wrist, aspect) * 1.04;
    if (f === 0) {
      // The thumb is short and often slightly bent even when open.
      ext[f] = straight[f] > T.thumbStraight && farther;
    } else {
      ext[f] = straight[f] > T.fingerStraight && farther;
    }
  }

  const pinch = d(lm[4], lm[8], aspect) / palmSize;
  const twoFingerGap = d(lm[8], lm[12], aspect) / palmSize;
  const fingerSpread = d(lm[8], lm[20], aspect) / palmSize;
  const thumbOut = d(lm[4], lm[17], aspect) / palmSize;
  // How far the tips reach out from the wrist, in palm widths. A pinch holds
  // index and thumb out in front of the palm; a fist keeps both tucked in.
  const indexReach = d(lm[8], wrist, aspect) / palmSize;
  const thumbReach = d(lm[4], wrist, aspect) / palmSize;
  const thumbIndexGap = d(lm[4], lm[5], aspect) / palmSize;

  // Does the index tip reach *past* the thumb tip along the thumb? In a finger
  // heart the two tips cross, so yes; in a thumbs-up the folded index stops
  // behind the thumb tip. Palm widths, so it is scale free.
  const thumbAxis = unit(sub(lm[2], lm[4], aspect));
  const crossOver = thumbAxis
    ? dot(sub(lm[4], lm[8], aspect), thumbAxis) / palmSize
    : -1;
  // How far the index points away from the palm's long axis (wrist -> middle
  // MCP). A real pointing index stays close to it; a folded index misread as
  // straight sticks out sideways.
  const indexPalmAngle = angleBetween(
    sub(lm[5], lm[8], aspect),
    sub(lm[0], lm[5], aspect),
  );

  const [thumb, index, middle, ring, pinky] = ext;
  const othersCurled = !middle && !ring && !pinky;
  const othersOpen = middle && ring && pinky;
  const pinching = pinch < T.pinch;
  const heartPinch = pinching || (pinch < T.deepPinch && crossOver > 0);
  // A clenched index stays close to the palm even when the thumb tip grazes it.
  const indexOut = indexReach > T.indexReach;
  const thumbOutFlag = thumb && thumbOut > T.thumbOut;
  const pointing = index && indexPalmAngle < T.indexAlongPalm;

  let id = G.IDLE;
  let score = 0;

  if (pinching && othersOpen) {
    // OK sign: thumb/index touching, three fingers up.
    id = G.RING;
    score = 1 - pinch / T.pinch;
  } else if (heartPinch && othersCurled && indexOut) {
    // Finger heart: the thumb and index tips meet *away* from the palm, and on
    // a loose pinch they have to actually cross.
    id = G.HEART;
    // Confidence: how tight the pinch is, or how far the tips cross (a loose
    // pinch that visibly crosses is a better heart than a grazing one).
    score = Math.max(
      1 - Math.min(1, pinch / T.deepPinch),
      Math.min(1, crossOver / 0.1),
    );
  } else if (index && middle && !ring && !pinky) {
    if (twoFingerGap < T.twoFingerGap) {
      id = G.COMET;
      score = 1 - twoFingerGap / T.twoFingerGap;
    } else {
      id = G.VORTEX;
      score = Math.min(1, twoFingerGap / T.twoFingerGap - 0.3);
    }
  } else if (pointing && !middle && !ring && !pinky) {
    id = G.BEAM;
    score = 1 - (straight[2] + straight[3] + straight[4]) / 3;
  } else if (!middle && !ring && !pinky) {
    // Closed palm. Either a fist or a thumbs-up whose folded index was read as
    // extended; both belong in the core formation.
    id = G.CORE;
    score = thumbOutFlag ? Math.min(1, thumbOut - T.thumbOut) : 0.6;
  } else if (index && middle && ring && pinky) {
    id = G.ORBIT;
    score = Math.min(1, (fingerSpread - 0.7) * 2 + 0.4);
  } else {
    id = G.IDLE;
    score = 0;
  }

  const metrics = {
    ext,
    straight,
    pinch,
    twoFingerGap,
    fingerSpread,
    thumbOut,
    indexReach,
    thumbReach,
    thumbIndexGap,
    palmSize,
    crossOver,
    indexPalmAngle,
  };

  // A taught model gets the last word: it only re-labels poses that sit closer
  // to something the user trained by hand (see src/teach.js).
  if (refine) {
    const taught = refine.refine({ id, score, metrics });
    if (taught && taught.id) {
      id = taught.id;
      if (typeof taught.score === 'number') score = taught.score;
    }
  }

  return { id, score, metrics };
}

/**
 * Holds a gesture until it has been seen consistently, and keeps the current
 * gesture for a short grace period so a single bad frame doesn't flicker the
 * whole formation.
 */
export class GestureStabilizer {
  constructor({ holdMs = 140, releaseMs = 240, frames = 3 } = {}) {
    this.holdMs = holdMs;
    this.releaseMs = releaseMs;
    this.frames = frames;
    this.current = G.IDLE;
    this.candidate = G.IDLE;
    this.candidateSince = 0;
    this.candidateFrames = 0;
    this.lastSeen = 0;
  }

  /**
   * @param {string} id observed gesture
   * @param {number} now performance.now()
   */
  update(id, now) {
    if (!id) id = G.IDLE;
    this.lastSeen = now;

    if (id === this.current) {
      this.candidate = id;
      this.candidateFrames = 0;
      return this.current;
    }

    if (id === this.candidate) {
      this.candidateFrames++;
    } else {
      this.candidate = id;
      this.candidateFrames = 1;
      this.candidateSince = now;
    }

    // HEART and CORE are the pair that gets confused most (a pinch whose thumb
    // rests on the index tip looks almost exactly like a fist), so switching
    // between just those two needs extra evidence: more frames, longer hold.
    const pairHold =
      (id === G.HEART && this.current === G.CORE) ||
      (id === G.CORE && this.current === G.HEART);
    const needed = pairHold ? this.frames + 2 : this.frames;
    const wait = pairHold ? Math.max(this.holdMs, 320) : this.holdMs;
    if (this.candidateFrames >= needed && now - this.candidateSince >= wait) {
      this.current = id;
      this.candidateFrames = 0;
    }

    return this.current;
  }

  /** Force a gesture (keyboard / demo mode). */
  force(id, now = 0) {
    this.current = id;
    this.candidate = id;
    this.candidateSince = now;
    this.candidateFrames = this.frames;
    this.lastSeen = now;
    return id;
  }

  /** Returns IDLE if the hand has not been seen for a while. */
  decay(now, lostMs = 900) {
    if (this.current !== G.IDLE && now - this.lastSeen > lostMs) {
      this.current = G.IDLE;
      this.candidate = G.IDLE;
    }
    return this.current;
  }
}
