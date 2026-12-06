import test from 'node:test';
import assert from 'node:assert/strict';
import { G, classify, setGestureModel } from '../src/gestures.js';
import {
  GestureTeach,
  FEATURES,
  TEACH_VERSION,
  metricsToVector,
} from '../src/teach.js';
import { makeHand, curled, straight } from './helpers.mjs';

/** Metrics shaped like a real observation (values from the pose probe). */
const metricsOf = (over = {}) => ({
  ext: [false, false, false, false, false],
  straight: [0.985, 0.734, 0.734, 0.734, 0.734],
  pinch: 0.863,
  twoFingerGap: 1.1,
  fingerSpread: 1.1,
  thumbOut: 0.829,
  indexReach: 1.537,
  thumbReach: 0.881,
  thumbIndexGap: 0.219,
  palmSize: 0.62,
  ...over,
});

const heartMetrics = metricsOf({
  pinch: 0.032,
  indexReach: 2.067,
  thumbReach: 2.056,
  thumbIndexGap: 0.973,
  thumbOut: 1.609,
  fingerSpread: 1.297,
  straight: [0.967, 0.993, 0.734, 0.734, 0.734],
});

test('metricsToVector is fixed length and rejects junk', () => {
  const v = metricsToVector(metricsOf());
  assert.equal(v.length, FEATURES.length);
  assert.ok(v.every(Number.isFinite));
  assert.equal(metricsToVector(null), null);
  assert.equal(metricsToVector({ straight: [1, 2] }), null);
  assert.equal(metricsToVector(metricsOf({ pinch: NaN })), null);
});

test('teaching stores samples per label and caps the list', () => {
  const teach = new GestureTeach({ maxPerClass: 3 });
  for (let i = 0; i < 5; i++) assert.equal(teach.teach(G.HEART, metricsOf({ pinch: 0.03 + i * 0.01 })), true);
  assert.equal(teach.count(G.HEART), 3);
  assert.equal(teach.total, 3);
  assert.equal(teach.teach(G.HEART, { straight: [] }), false, 'unusable metrics are refused');
  assert.equal(teach.teach(null, metricsOf()), false);
});

test('one taught label is never enough to override the rules', () => {
  const teach = new GestureTeach();
  teach.teach(G.CORE, metricsOf());
  teach.teach(G.CORE, metricsOf());
  assert.deepEqual(teach.taught(), [G.CORE]);
  assert.equal(teach.refine({ id: G.HEART, metrics: metricsOf() }), null);
});

test('a pose unlike anything taught is left alone', () => {
  const teach = new GestureTeach();
  teach.teach(G.CORE, metricsOf());
  teach.teach(G.CORE, metricsOf());
  teach.teach(G.HEART, heartMetrics);
  teach.teach(G.HEART, heartMetrics);
  // Metrics far from both centroids: no override, whatever the rules said.
  const openPalm = metricsOf({
    pinch: 1.199,
    indexReach: 2.031,
    thumbReach: 1.171,
    thumbIndexGap: 0.385,
    thumbOut: 1.306,
    fingerSpread: 1.012,
    twoFingerGap: 1.055,
    straight: [0.989, 1, 1, 1, 1],
  });
  assert.equal(teach.refine({ id: G.ORBIT, metrics: openPalm }), null);
});

test('an ambiguous pose in the middle of two taught labels is not overridden', () => {
  const teach = new GestureTeach();
  // Only `pinch` differs, so the midpoint sits exactly between both centroids.
  teach.teach(G.CORE, metricsOf({ pinch: 0.86, indexReach: 1.6, thumbReach: 1.6, thumbIndexGap: 0.5 }));
  teach.teach(G.CORE, metricsOf({ pinch: 0.86, indexReach: 1.6, thumbReach: 1.6, thumbIndexGap: 0.5 }));
  teach.teach(G.HEART, metricsOf({ pinch: 0.04, indexReach: 1.6, thumbReach: 1.6, thumbIndexGap: 0.5 }));
  teach.teach(G.HEART, metricsOf({ pinch: 0.04, indexReach: 1.6, thumbReach: 1.6, thumbIndexGap: 0.5 }));
  const midpoint = metricsOf({ pinch: 0.45, indexReach: 1.6, thumbReach: 1.6, thumbIndexGap: 0.5 });
  assert.equal(teach.refine({ id: G.HEART, metrics: midpoint }), null);
  // Nudged towards a label, it does vote.
  const nearlyFist = metricsOf({ pinch: 0.8, indexReach: 1.6, thumbReach: 1.6, thumbIndexGap: 0.5 });
  assert.equal(teach.refine({ id: G.HEART, metrics: nearlyFist })?.id, G.CORE);
});

test('the model survives a JSON round trip', () => {
  const teach = new GestureTeach();
  teach.teach(G.CORE, metricsOf());
  teach.teach(G.CORE, metricsOf());
  teach.teach(G.HEART, heartMetrics);
  teach.teach(G.HEART, heartMetrics);
  const restored = GestureTeach.fromJSON(JSON.parse(JSON.stringify(teach.toJSON())));
  assert.deepEqual(restored.counts(), teach.counts());
  const corrected = restored.refine({ id: G.CORE, metrics: heartMetrics });
  assert.equal(corrected?.id, G.HEART);
  assert.ok(corrected.score > 0 && corrected.score <= 1);
  assert.deepEqual(GestureTeach.fromJSON({ version: TEACH_VERSION + 1, data: {} }).taught(), []);
  assert.deepEqual(GestureTeach.fromJSON(null).taught(), []);
  assert.deepEqual(GestureTeach.fromJSON({ version: TEACH_VERSION, data: { [G.HEART]: [[1, 2]] } }).taught(), []);
});

test('reset clears one label or everything', () => {
  const teach = new GestureTeach();
  teach.teach(G.CORE, metricsOf());
  teach.teach(G.CORE, metricsOf());
  teach.teach(G.HEART, heartMetrics);
  teach.teach(G.HEART, heartMetrics);
  teach.reset(G.HEART);
  assert.deepEqual(teach.taught(), [G.CORE]);
  teach.reset();
  assert.equal(teach.total, 0);
});

test('nearest() reports the closest taught label for the UI hint', () => {
  const teach = new GestureTeach();
  teach.teach(G.HEART, heartMetrics);
  teach.teach(G.HEART, heartMetrics);
  teach.teach(G.CORE, metricsOf());
  teach.teach(G.CORE, metricsOf());
  const near = teach.nearest(heartMetrics);
  assert.equal(near.id, G.HEART);
  assert.ok(near.distance < 0.001);
});

test('a taught model corrects what the rules get wrong, through classify()', () => {
  const teach = new GestureTeach();
  const fist = makeHand({ curls: curled });
  const fistMetrics = classify(fist, 1).metrics;

  // Same pose taught under the label its own hand means: a real fist whose
  // thumb tip rests on the index tip reads with heart-level `pinch`, so the
  // rules call it a fist and teaching is the only way to say otherwise.
  const pinchy = makeHand({ curls: curled, thumbPinch: 0.03 });
  teach.teach(G.HEART, classify(pinchy, 1).metrics);
  teach.teach(G.HEART, classify(pinchy, 1).metrics);
  teach.teach(G.CORE, fistMetrics);
  teach.teach(G.CORE, fistMetrics);

  setGestureModel(teach);
  try {
    assert.equal(classify(pinchy, 1).id, G.HEART, 'the taught label wins over the rules');
    assert.equal(classify(makeHand({ curls: straight }), 1).id, G.ORBIT, 'clear poses are untouched');
  } finally {
    setGestureModel(null);
  }
  assert.equal(classify(pinchy, 1).id, G.CORE, 'rules take over again once the model is unloaded');
});
