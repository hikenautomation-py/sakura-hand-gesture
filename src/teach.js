/**
 * Teaching / fine tuning for the gesture classifier.
 *
 * The rule-based classifier in gestures.js is deliberately simple: it is
 * scale-invariant and works out of the box, but every hand is different, so
 * two poses can sit on the same side of a threshold (classically: a fist whose
 * thumb tip rests on the index tip reads as a "love" pinch).
 *
 * Teaching fixes that. You show a pose, press "ajari" and the live feature
 * vector is stored under the label *you* chose. From then on, when the rules
 * land on one of the taught labels, the taught centroids get the last word,
 * but only when the other label is clearly closer, so clear gestures such as
 * open-palm or pointing are never hijacked.
 *
 * The model is pure data, so it round-trips through JSON (localStorage).
 */
import { G } from './gestures.js';

/** Feature order of a stored vector. Keep in sync with metricsToVector(). */
export const FEATURES = [
  'pinch',
  'twoFingerGap',
  'fingerSpread',
  'thumbOut',
  'indexReach',
  'thumbReach',
  'thumbIndexGap',
  'straightThumb',
  'straightIndex',
  'straightMiddle',
  'straightRing',
  'straightPinky',
];

/**
 * Rough spread of each feature in the wild. Dividing by it puts every feature
 * on comparable footing so a single distance metric is meaningful.
 */
const SCALE = {
  pinch: 0.45,
  twoFingerGap: 0.6,
  fingerSpread: 0.5,
  thumbOut: 0.6,
  indexReach: 0.5,
  thumbReach: 0.5,
  thumbIndexGap: 0.5,
  straightThumb: 0.25,
  straightIndex: 0.25,
  straightMiddle: 0.25,
  straightRing: 0.25,
  straightPinky: 0.25,
};

/** Labels the training UI may teach, in dock order. */
export const TEACHABLE = [G.CORE, G.HEART, G.ORBIT, G.RING, G.COMET, G.VORTEX, G.BEAM];

/**
 * Turn classifier metrics into a fixed-length, palm-scale-invariant vector.
 *
 * @param {object} metrics from classify()
 * @returns {number[]|null}
 */
export function metricsToVector(metrics) {
  if (!metrics || !Array.isArray(metrics.straight) || metrics.straight.length < 5) {
    return null;
  }
  const s = metrics.straight;
  const values = [
    metrics.pinch,
    metrics.twoFingerGap,
    metrics.fingerSpread,
    metrics.thumbOut,
    metrics.indexReach,
    metrics.thumbReach,
    metrics.thumbIndexGap,
    s[0],
    s[1],
    s[2],
    s[3],
    s[4],
  ];
  if (!values.every((v) => Number.isFinite(v))) return null;
  return values.map((v, i) => v / SCALE[FEATURES[i]]);
}

function squaredDistance(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i++) {
    const d = a[i] - b[i];
    sum += d * d;
  }
  return sum;
}

function centroid(vectors) {
  const out = new Array(vectors[0].length).fill(0);
  for (const v of vectors) {
    for (let i = 0; i < v.length; i++) out[i] += v[i];
  }
  for (let i = 0; i < out.length; i++) out[i] /= vectors.length;
  return out;
}

export const TEACH_VERSION = 1;

export class GestureTeach {
  /**
   * @param {object} [opts]
   * @param {number} [opts.maxPerClass] samples kept per label (oldest dropped)
   * @param {number} [opts.minSamples] samples needed before a label votes
   * @param {number} [opts.margin] how much closer the other label must be
   * @param {number} [opts.maxDistance] ignore poses that match nothing taught
   */
  constructor({ maxPerClass = 24, minSamples = 2, margin = 1.25, maxDistance = 2.2 } = {}) {
    this.maxPerClass = maxPerClass;
    this.minSamples = minSamples;
    this.margin = margin;
    this.maxDistance = maxDistance;
    /** @type {Map<string, number[][]>} */
    this.samples = new Map();
  }

  /**
   * Record one observation under a user-chosen label.
   * @returns {boolean} true when the sample was stored
   */
  teach(id, metrics) {
    const v = metricsToVector(metrics);
    if (!id || !v) return false;
    const list = this.samples.get(id) || [];
    list.push(v);
    while (list.length > this.maxPerClass) list.shift();
    this.samples.set(id, list);
    return true;
  }

  count(id) {
    return (this.samples.get(id) || []).length;
  }

  counts() {
    const out = {};
    for (const id of this.samples.keys()) out[id] = this.count(id);
    return out;
  }

  get total() {
    let n = 0;
    for (const list of this.samples.values()) n += list.length;
    return n;
  }

  /** Drop everything taught for one label, or for all labels. */
  reset(id = null) {
    if (id === null) this.samples.clear();
    else this.samples.delete(id);
  }

  /** Labels with enough samples to vote. */
  taught() {
    const ids = [];
    for (const [id, list] of this.samples) {
      if (list.length >= this.minSamples) ids.push(id);
    }
    return ids;
  }

  centroids() {
    const out = new Map();
    for (const id of this.taught()) out.set(id, centroid(this.samples.get(id)));
    return out;
  }

  /**
   * Closest taught label for a set of metrics, taught or not.
   * Used both for the override and for the "≈ Genggam" hint in the UI.
   */
  nearest(metrics, { ids = this.taught(), centers = null } = {}) {
    const v = metricsToVector(metrics);
    if (!v || ids.length === 0) return null;
    const map = centers || this.centroids();
    let best = null;
    for (const id of ids) {
      const c = map.get(id);
      if (!c) continue;
      const distance = Math.sqrt(squaredDistance(v, c));
      if (!best || distance < best.distance) best = { id, distance };
    }
    return best;
  }

  /**
   * Last word for classify(): returns {id, score} to override the rules, or
   * null to leave them alone.
   *
   * @param {{id:string, score:number, metrics:object}} result rule-based result
   */
  refine({ id, metrics }) {
    const ids = this.taught();
    if (ids.length < 2) return null; // nothing to correct *against*
    const centers = this.centroids();
    const best = this.nearest(metrics, { ids, centers });
    if (!best || best.id === id) return null;
    if (best.distance > this.maxDistance) return null; // unlike anything taught
    const own = centers.get(id);
    const v = metricsToVector(metrics);
    if (own) {
      const ownDistance = Math.sqrt(squaredDistance(v, own));
      if (best.distance * this.margin > ownDistance) return null; // too close to call
    }
    return {
      id: best.id,
      score: Math.max(0.35, Math.min(1, 1 - best.distance / this.maxDistance)),
    };
  }

  toJSON() {
    const data = {};
    for (const [id, list] of this.samples) data[id] = list;
    return { version: TEACH_VERSION, data };
  }

  static fromJSON(json, opts = {}) {
    const store = new GestureTeach(opts);
    if (!json || json.version !== TEACH_VERSION || !json.data) return store;
    for (const [id, list] of Object.entries(json.data)) {
      if (!Array.isArray(list)) continue;
      const rows = list.filter(
        (v) => Array.isArray(v) && v.length === FEATURES.length && v.every(Number.isFinite),
      );
      if (rows.length) store.samples.set(id, rows.slice(-store.maxPerClass));
    }
    return store;
  }
}
